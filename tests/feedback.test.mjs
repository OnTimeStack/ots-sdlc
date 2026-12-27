import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  openFeedback,
  feedbackPreview,
  issueApprovalPin,
} from "../dist/index.js";
import { fingerprint as pin } from "../dist/adapters/store.js";
import { monitorTick, monitoringPreview } from "../scripts/monitor.mjs";
import { fixtureProfiles } from "../scripts/fixtures.mjs";
const profiles = fixtureProfiles();
async function observation(names = profiles, reason = "errors") {
  const { window: w, data } = JSON.parse(
    readFileSync("examples/monitoring-replay.json"),
  );
  w.profiles = names;
  w.families = names.map((profile) => ({
    id: pin(profile),
    profile,
    requests: 1,
  }));
  w.monitoring.openTelemetry = w.monitoring.monitoringAgent = "reuse";
  const values = w.families.flatMap(({ id }) =>
    data.map((s) => ({
      ...s,
      event: pin(["sample", id]),
      family: id,
      ...(s.kind === "trace"
        ? { ms: reason === "errors" ? 100 : 300 }
        : s.kind === "metric"
          ? { error: reason === "errors" }
          : {}),
    })),
  );
  const { binding } = monitoringPreview(w);
  const review = await monitorTick(
    w,
    { binding, consent: pin(1), budget: pin(2), expires: w.until + 300 },
    w.until,
    {
      verify: () => true,
      reserveOnce: () => true,
      read: (i) => ({ binding, slot: i.slot, data: values, receipt: pin(3) }),
      authenticate: () => true,
    },
  );
  return {
    version: 1,
    tenant: "example",
    repository: "demo/app",
    window: w,
    review,
    family: w.families[0].id,
    reason,
    assessment: "localized",
    owner: "team",
    privacy: pin(4),
    severity: 1,
    affected: 1,
    retainUntil: w.until + 200000,
  };
}
function setup(t, x) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "feedback-")));
  const plan = feedbackPreview(x);
  const state = { now: x.window.until, tenant: x.tenant };
  const permits = new Set([plan.pin, plan.recordPin]);
  const proof = pin("approval");
  const api = () =>
    openFeedback(root, x.tenant, {
      current: () => state.tenant,
      now: () => state.now,
      verify: (p, v) => v === proof && permits.has(p),
    });
  let db = api();
  t.after(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  const grant = {
    pin: plan.pin,
    budget: pin("budget"),
    consent: proof,
    expires: x.window.until + 900,
  };
  const request = {
    method: "POST",
    path: "/repos/demo/app/issues",
    body: plan.issue,
  };
  const response = {
    number: 7,
    repository_url: "https://api.github.com/repos/demo/app",
    ...plan.issue,
  };
  const approve = (number) =>
    permits.add(
      issueApprovalPin(
        x.tenant,
        number ? { method: "GET", path: request.path + "/" + number } : request,
        grant,
      ),
    );
  const record = () => db.record(x, proof, proof);
  const publish = (send, number) => db.publish(x, proof, grant, send, number);
  return {
    get db() {
      return db;
    },
    state,
    plan,
    proof,
    permits,
    grant,
    request,
    response,
    approve,
    publish,
    record,
    restart() {
      db.close();
      db = api();
    },
  };
}
it("P61-01 Given a confirmed finding, when triaging each profile, then reserve scoped fixes for local errors", async () => {
  // Given
  for (const profile of profiles) {
    const x = await observation([profile]);
    // When
    const plan = feedbackPreview(x);
    // Then
    assert.equal(plan.route, "fix");
    for (const value of [x.family, x.window.project, x.owner, x.review.receipt])
      assert(!JSON.stringify(plan.issue).includes(value));
    assert.equal(
      feedbackPreview({ ...x, assessment: "unconfirmed" }).issue,
      null,
    );
    assert.equal(feedbackPreview({ ...x, severity: 4 }).route, "specification");
    assert.equal(
      feedbackPreview({ ...x, assessment: "structural" }).route,
      "specification",
    );
    assert.equal(
      feedbackPreview(await observation([profile], "latency")).route,
      "specification",
    );
  }
});
it("P61-02 Given a monitored alert, when evidence is incomplete or restricted, then refuse incident promotion", async () => {
  // Given
  const x = await observation();
  // When
  for (const delta of [
    { incomplete: true },
    { replay: true },
    { privateReview: true },
    { hold: false },
    { profiles: profiles.slice(1) },
    { slot: pin("wrong") },
    { findings: [] },
    { findings: [...x.review.findings, x.review.findings[0]] },
    { text: "private" },
  ]) {
    const changed = { ...x, review: { ...x.review, ...delta } };
    // Then
    assert.throws(() => feedbackPreview(changed));
  }
});
it("P61-03 Given independent record and issue grants, when repeating concurrent submissions after restart, then persist a single issue", async (t) => {
  // Given
  const f = setup(t, await observation());
  let calls = 0;
  const send = async (req) => {
    calls++;
    assert.deepEqual(req, f.request);
    return f.response;
  };
  assert(!f.record().duplicate);
  assert.equal((await f.publish(send)).status, "not-approved");
  f.approve();
  // When
  const results = await Promise.all([f.publish(send), f.publish(send)]);
  f.restart();
  // Then
  assert.equal(results.filter((r) => r.status === "created").length, 1);
  assert(f.record().duplicate);
  assert.equal((await f.publish(send)).status, "existing");
  assert.equal(calls, 1);
});
it("P61-04 Given a lost POST response, when reconciling an existing issue, then require a distinct read grant and exact content", async (t) => {
  // Given
  const f = setup(t, await observation());
  f.record();
  f.approve();
  const uncertain = async () => {
    throw Error("connection lost");
  };
  // When
  const result = await f.publish(uncertain);
  f.restart();
  // Then
  assert.equal(result.status, "reconcile");
  let calls = 0;
  const send = async () => {
    calls++;
    return f.response;
  };
  assert.equal((await f.publish(send)).status, "reconcile");
  assert.equal((await f.publish(send, 7)).status, "not-approved");
  assert.equal(calls, 0);
  f.approve(7);
  for (const patch of [
    { number: 8 },
    { repository_url: "https://api.github.com/repos/other/app" },
    { body: "foreign" },
    { pull_request: {} },
  ])
    assert.equal(
      (await f.publish(async () => ({ ...f.response, ...patch }), 7)).status,
      "reconcile",
    );
  assert.equal((await f.publish(send, 7)).status, "reconciled");
  assert.equal(calls, 1);
});
it("P61-05 Given a scoped grant, when the grant expires or the tenant or observed payload changes, then withhold external writes", async (t) => {
  // Given
  const x = await observation(),
    f = setup(t, x);
  f.record();
  f.approve();
  let calls = 0;
  const send = async () => {
    calls++;
    return f.response;
  };
  // When
  f.state.tenant = "other";
  await f.publish(send);
  f.state.tenant = x.tenant;
  const receipt = x.review.receipt;
  x.review.receipt = pin("changed");
  await f.publish(send);
  x.review.receipt = receipt;
  f.state.now = f.grant.expires;
  await f.publish(send);
  // Then
  assert.equal(calls, 0);
});
it("P61-06 Given an active lesson from monitoring, when preparing the next task, then require the original scope and suspend on any failed regression", async (t) => {
  // Given
  const x = await observation(),
    f = setup(t, x),
    { id } = f.record();
  const target = {
    version: 1,
    scope: f.plan.scope,
    task: "next",
    attempt: pin("attempt"),
    tree: pin("tree"),
    evaluator: pin("judge"),
    profiles,
    expires: f.state.now + 300,
  };
  assert.throws(() => f.db.context(x, target));
  const a = f.db.incidents;
  const lesson = {
    version: 1,
    snapshot: a.inspect(id).snapshot,
    definition: pin(1),
    scope: f.plan.scope,
    kind: "regression",
    rule: pin(2),
    example: pin(3),
    privacy: pin(4),
    reviewer: "peer",
    expires: f.state.now + 500,
    recheck: f.state.now + 400,
    labels: [{ session: f.plan.signal.session, modes: ["failure"] }],
    mode: "failure",
    cause: pin(5),
    alternative: "load",
    intervention: "check",
    resourceLimit: 1,
    disqualifier: "unknown",
    before: { failures: 3, exposure: 4 },
    after: { failures: 0, exposure: 4 },
    control: { failures: 0, exposure: 4 },
    baseline: pin(6),
    correction: pin(7),
    neighbor: pin(8),
    reproduced: true,
    fixed: true,
    healthy: true,
    maxFalseRate: 0,
  };
  f.permits.add(pin([x.tenant, "review", [id, null, lesson]]));
  a.review(id, lesson, f.proof);
  f.restart();
  // When
  const { design, discovery } = f.db.context(x, target);
  // Then
  assert.equal(discovery.rules.length, 1);
  assert.equal(design.checks.length, profiles.length);
  const narrowed = await observation([profiles[0]]);
  assert.throws(() =>
    f.db.context(narrowed, { ...target, profiles: [profiles[0]] }),
  );
  assert.throws(() =>
    f.db.context(x, { ...target, profiles: profiles.slice(1) }),
  );
  const later = setup(t, x);
  later.record();
  later.permits.add(pin([x.tenant, "review", [id, null, lesson]]));
  later.db.incidents.review(id, lesson, later.proof);
  const recurrence = {
    ...later.plan.signal,
    release: pin("new release"),
    id: pin("new alert"),
  };
  later.permits.add(pin([x.tenant, "record", recurrence]));
  later.db.incidents.record(recurrence, later.proof);
  assert.throws(() => later.db.context(x, target));
  assert.equal(
    later.db.incidents.select("discovery", later.plan.scope).rules.length,
    0,
  );
  const batch = {
    version: 1,
    plan: design.pin,
    rows: design.checks.map((c, i) => ({
      check: c.id,
      receipt: pin([i]),
      reproduced: true,
      corrected: true,
      neighbor: i !== 0,
    })),
  };
  f.permits.add(pin([x.tenant, "regressions", batch]));
  assert.equal(
    f.db.incidents.verifyRegressions(target, batch, f.proof).status,
    "FAIL",
  );
  assert.throws(() => f.db.context(x, target));
});
