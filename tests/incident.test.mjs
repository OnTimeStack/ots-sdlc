import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fingerprint } from "../dist/adapters/store.js";
import { engineeringContract, openIncidents, grade } from "../dist/index.js";
const d = (n) => String(n).repeat(64),
  proof = d(1);
const refusal = JSON.parse(
  readFileSync(new URL("../examples/refusal.json", import.meta.url)),
);
const signal = {
  version: 1,
  id: "one",
  release: d(1),
  impact: "budget",
  owner: "lead",
  source: "alert",
  family: d(2),
  session: d(3),
  evidence: d(4),
  harm: "excess",
  gap: "missing-check",
  stage: "evaluation",
  severity: 2,
  affected: 3,
  at: 8,
  retainUntil: 60,
  privacy: d(5),
};
const labels = [
  { session: d(3), modes: ["reservation", "reservation", "limit"] },
];
const row = {
  id: "batch",
  exposure: 100,
  recurrence: 0,
  safe: 50,
  falseBlocks: 0,
};
const cleanup = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()();
});
function setup() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "lessons-")));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const state = { tenant: "green", time: 10, approved: true };
  const open = () => {
    const api = openIncidents(root, state.tenant, {
      current: () => state.tenant,
      now: () => state.time,
      verify: (_, p) => state.approved && p === proof,
    });
    cleanup.push(api.close);
    return api;
  };
  const api = open();
  const record = (patch = {}) => api.record({ ...signal, ...patch }, proof);
  const { id } = record();
  const lesson = (patch = {}) => ({
    version: 1,
    snapshot: api.inspect(id).snapshot,
    definition: d(2),
    scope: "budget",
    kind: "regression",
    rule: d(6),
    example: d(7),
    privacy: d(8),
    reviewer: "peer",
    expires: 50,
    recheck: 40,
    labels,
    mode: "reservation",
    cause: d(3),
    alternative: "timeout",
    intervention: "check-counter",
    resourceLimit: 0,
    disqualifier: "extra-call",
    before: { failures: 2, exposure: 10 },
    after: { failures: 0, exposure: 10 },
    control: { failures: 0, exposure: 10 },
    baseline: d(1),
    correction: d(2),
    neighbor: d(3),
    reproduced: true,
    fixed: true,
    healthy: true,
    maxFalseRate: 0.04,
    ...patch,
  });
  const approve = (patch = {}) => api.review(id, lesson(patch), proof);
  const read = () => api.select("prepare", "budget").rules;
  return { api, id, open, record, state, lesson, approve, read };
}
describe("incident cases from 1", () => {
  it("P14-01 Given an alert and a support report, when grouped, then one incident holds both signals", () => {
    // Given
    const f = setup();
    f.record({ id: "two", source: "support" });
    // When
    const result = f.api.inspect(f.id);
    // Then
    assert.equal(result.count, 2);
    assert.equal(result.owner, "lead");
  });
  it("P14-02 Given an unreviewed postmortem, when discovery starts, then no rule applies", () => {
    // Given
    const f = setup();
    f.record({ id: "two", source: "postmortem" });
    // When
    const result = f.api.select("discovery", "budget");
    // Then
    assert.deepEqual(result.rules, []);
  });
  it("P14-03 Given a verified budget correction, when the next matching task starts, then the selected regression detects the excess", () => {
    // Given
    const f = setup();
    const bad = structuredClone(refusal);
    bad.observed.reservations++;
    const legacy = (x) =>
      grade({ ...x, observed: { ...x.observed, reservations: 0 } });
    const fault = (x) => grade(x).critical;
    f.approve({
      reproduced: !legacy(bad).critical,
      fixed: fault(bad),
      healthy: !fault(refusal),
    });
    // When
    const result = f.open().select("prepare", "budget");
    // Then
    assert.deepEqual(result.rules, [
      { kind: "regression", rule: d(6), example: d(7) },
    ]);
    assert.equal(grade(bad).outcome, "fail");
  });
  it("P14-04 Given a second tenant, when checking the original record, then the incident stays private", () => {
    // Given
    const f = setup();
    f.approve();
    f.state.tenant = "blue";
    const other = f.open();
    // When
    const result = () => other.inspect(f.id);
    // Then
    assert.throws(result, /Unknown/);
  });
  it("P14-05 Given a known regression family, when composing qualification, then only new families remain", () => {
    // Given
    const f = setup();
    f.approve();
    // When
    const result = f.api.dataset([d(2), d(4)]);
    // Then
    assert.deepEqual(result.independent, [d(4)]);
  });
  it("P14-06 Given withdrawn permission, when rebuilding, then descendants are quarantined", () => {
    // Given
    const f = setup();
    f.approve();
    f.api.retire(f.id, proof);
    // When
    const result = f.open().dataset([d(2)]);
    // Then
    assert.deepEqual(result.regression, []);
    assert.equal(result.quarantined, 1);
  });
  it("P14-07 Given two modes on one session, when relabeled, then each counts once", () => {
    // Given
    const f = setup();
    f.record({ id: "two" });
    // When
    const result = f.approve();
    // Then
    assert.deepEqual(result.counts, { reservation: 1, limit: 1 });
  });
  it("P14-08 Given no control population, when reviewing a suspected cause, then the finding remains provisional", () => {
    // Given
    const f = setup();
    // When
    const result = f.approve({ control: null });
    // Then
    assert.equal(result.supported, false);
    assert.deepEqual(f.read(), []);
  });
  it("P14-09 Given repeated equivalent alerts, when grouped, then only the frequency increases", () => {
    // Given
    const f = setup();
    // When
    const result = f.record({ id: "two" });
    // Then
    assert.equal(result.page, false);
    assert.equal(f.api.inspect(f.id).count, 2);
  });
  it("P14-10 Given a larger cohort, when the alert repeats, then escalation resumes", () => {
    // Given
    const f = setup();
    // When
    const result = f.record({ id: "two", affected: 4 });
    // Then
    assert.equal(result.page, true);
  });
  it("P14-11 Given a repeated delivery, when the host retries after restart, then the record stays unique", () => {
    // Given
    const f = setup();
    // When
    const result = f.open().record(signal, proof);
    // Then
    assert.equal(result.duplicate, true);
    assert.equal(f.api.inspect(f.id).count, 1);
  });
  it("P14-12 Given a changed payload, when reusing an event identifier, then the conflict is rejected", () => {
    // Given
    const f = setup();
    // When
    const result = () => f.record({ affected: 8 });
    // Then
    assert.throws(result, /Conflicting/);
  });
  it("P14-13 Given an expired rule, when preparing a task, then stale advice disappears", () => {
    // Given
    const f = setup();
    f.approve();
    f.state.time = 40;
    // When
    const result = f.read();
    // Then
    assert.deepEqual(result, []);
  });
  it("P14-14 Given a revoked verifier, when resuming discovery, then the prepared scope requires regeneration", () => {
    // Given
    const f = setup();
    f.approve();
    const previous = f.api.select("prepare", "budget");
    f.state.approved = false;
    // When
    const result = f.api.select("discovery", "budget");
    // Then
    assert.notEqual(result.pin, previous.pin);
    assert.deepEqual(result.rules, []);
  });
  it("P14-15 Given another scope, when preparing a task, then unrelated rules are excluded", () => {
    // Given
    const f = setup();
    f.approve();
    // When
    const result = f.api.select("prepare", "storage");
    // Then
    assert.deepEqual(result.rules, []);
  });
  it("P14-16 Given a missing session label, when reviewing, then coverage stays incomplete", () => {
    // Given
    const f = setup();
    f.record({ id: "second", session: d(8) });
    // When
    const result = f.approve();
    // Then
    assert.equal(result.missing, 1);
    assert.equal(result.supported, false);
  });
  it("P14-17 Given a recurrence, when measuring relevant exposures, then the lesson returns to review", () => {
    // Given
    const f = setup();
    const { pin } = f.approve();
    // When
    const result = f.api.monitor(f.id, pin, { ...row, recurrence: 2 }, proof);
    // Then
    assert.equal(result.recurrence, 0.02);
    assert.equal(result.active, false);
  });
  it("P14-18 Given a self review, when promoting a rule, then independent approval is required", () => {
    // Given
    const f = setup();
    // When
    const result = () => f.approve({ reviewer: "lead" });
    // Then
    assert.throws(result, /Invalid/);
  });
  it("P14-19 Given a source record, when raw log data is attached, then ingestion refuses the extra field", () => {
    // Given
    const f = setup();
    // When
    const result = () => f.record({ raw: "text" });
    // Then
    assert.throws(result);
  });
  it("P14-20 Given a sanitized grant, when preparing a separate share, then only the recipient and approved reference leave", () => {
    // Given
    const f = setup();
    f.approve();
    // When
    const result = f.api.share(
      f.id,
      { recipient: "blue", sanitized: d(9), privacy: d(4), expires: 30 },
      proof,
    );
    // Then
    assert.deepEqual(result, {
      recipient: "blue",
      sanitized: d(9),
      expires: 30,
    });
  });
  it("P14-21 Given a reviewed incident, when a new occurrence arrives, then old evidence cannot govern the next task", () => {
    // Given
    const f = setup();
    f.approve();
    f.record({ id: "another" });
    // When
    const result = f.read();
    // Then
    assert.deepEqual(result, []);
  });
  it("P14-22 Given a changed definition, when relabeling the same sample, then both versions remain traceable", () => {
    // Given
    const f = setup();
    f.approve();
    f.approve({ definition: d(8) });
    // When
    const result = f.api.inspect(f.id);
    // Then
    assert.deepEqual(result.versions, [d(2), d(8)]);
  });
  it("P14-23 Given expired observations, when rebuilding the dataset, then the exclusion survives deletion", () => {
    // Given
    const f = setup();
    f.approve();
    f.state.time = 60;
    // When
    const result = f.api.dataset([d(2)]);
    // Then
    assert.deepEqual(result.independent, []);
    assert.throws(() => f.api.inspect(f.id));
  });
});
describe("incident cases from 24", () => {
  it("P14-24 Given a newer inconclusive review, when its retention ends, then superseded approval cannot return", () => {
    // Given
    const f = setup();
    f.approve();
    f.approve({ definition: d(8), control: null, recheck: 15, expires: 20 });
    f.state.time = 21;
    // When
    const result = f.read();
    // Then
    assert.deepEqual(result, []);
  });
  it("P14-25 Given a false block spike, when a quiet batch follows, then the hold still needs review", () => {
    // Given
    const f = setup();
    const { pin } = f.approve();
    f.api.monitor(f.id, pin, { ...row, falseBlocks: 3 }, proof);
    // When
    const result = f.api.monitor(f.id, pin, { ...row, id: "next" }, proof);
    // Then
    assert.equal(result.active, false);
  });
  it("P14-26 Given a known derived example, when relabeled as an independent family, then it cannot qualify", () => {
    // Given
    const f = setup();
    f.approve();
    // When
    const result = f.api.dataset([d(7)]);
    // Then
    assert.deepEqual(result.independent, []);
  });
  it("P14-27 Given a reused private observation, when offered as a share, then the original cannot leave", () => {
    // Given
    const f = setup();
    f.approve();
    // When
    const result = () =>
      f.api.share(
        f.id,
        {
          recipient: "blue",
          sanitized: signal.evidence,
          privacy: d(5),
          expires: 30,
        },
        proof,
      );
    // Then
    assert.throws(result);
  });
  it("P14-28 Given a stale reviewer, when replaying an earlier snapshot, then a new occurrence requires review", () => {
    // Given
    const f = setup();
    const l = f.lesson();
    f.record({ id: "later" });
    // When
    const result = () => f.api.review(f.id, l, proof);
    // Then
    assert.throws(result);
  });
  it("P14-29 Given a recipient without a grant, when exporting a sanitized record, then no reference is returned", () => {
    // Given
    const f = setup();
    f.approve();
    // When
    const result = () =>
      f.api.share(
        f.id,
        { recipient: "blue", sanitized: d(9), privacy: d(5), expires: 30 },
        d(0),
      );
    // Then
    assert.throws(result);
  });
  it("P14-30 Given a clock rollback, when resuming after review, then stale state cannot be used", () => {
    // Given
    const f = setup();
    f.approve();
    f.state.time = 9;
    // When
    const result = () => f.read();
    // Then
    assert.throws(result);
  });
});
describe("incident cases from 31", () => {
  it("P14-31 Given a short lived recurrence, when it expires, then the earlier rule cannot reactivate", () => {
    // Given
    const f = setup();
    f.approve();
    f.record({ id: "late", retainUntil: 15 });
    f.state.time = 16;
    // When
    const result = f.read();
    // Then
    assert.deepEqual(result, []);
  });
});
describe("incident cases from 32", () => {
  it("P14-32 Given a recurring failure, when the group is rechecked, then the failed lesson reopens the incident", () => {
    // Given
    const f = setup();
    const { pin } = f.approve();
    f.api.monitor(f.id, pin, { ...row, recurrence: 1 }, proof);
    // When
    const result = f.api.inspect(f.id);
    // Then
    assert.equal(result.closed, false);
    assert.equal(result.active, false);
  });
});
describe("incident cases from 33", () => {
  it("P14-33 Given a failed monitor batch delivered twice, when replaying the same batch, then only its first delivery requests a page", () => {
    // Given
    const f = setup();
    const { pin } = f.approve();
    const receive = () =>
      f.api.monitor(f.id, pin, { ...row, recurrence: 1 }, proof).page;
    // When
    const result = [receive(), receive()];
    // Then
    assert.deepEqual(result, [true, false]);
  });
});

const target = {
  version: 1,
  scope: "budget",
  task: "TEST-47",
  attempt: d(1),
  tree: d(4),
  evaluator: d(5),
  profiles: engineeringContract().matrix.map((m) => m.profile),
  expires: 39,
};
function observation(api, subject = target) {
  const plan = api.regressionPlan(subject);
  return {
    version: 1,
    plan: plan.pin,
    rows: plan.checks.map(({ id }) => ({
      check: id,
      receipt: fingerprint(["fixture", id]),
      reproduced: true,
      corrected: true,
      neighbor: true,
    })),
  };
}
it("P47-04 Given one reviewed regression, when replaying the same trusted batch after restart, then count each profile once", () => {
  // Given
  const f = setup();
  f.approve();
  const batch = observation(f.api);
  // When
  const first = f.api.verifyRegressions(target, batch, proof);
  const next = f
    .open()
    .verifyRegressions(
      { ...target, profiles: target.profiles.toReversed() },
      batch,
      proof,
    );
  // Then
  assert.deepEqual(first, { status: "PASS", failures: [], authorized: false });
  assert.deepEqual(next, first);
  assert.equal(f.api.inspect(f.id).monitor.exposure, 12);
});
it("P47-05 Given a mixed plan, when an observation is omitted or reused, then reject the entire batch before updating metrics", () => {
  // Given
  const f = setup();
  f.approve();
  const batch = observation(f.api);
  // When
  for (const patch of [
    (rows) => rows.pop(),
    (rows) => rows.push(rows[0]),
    (rows) => (rows[0].receipt = rows[1].receipt),
    (rows) => (rows[0].text = "untrusted"),
    (rows) => (rows[0].check = d(9)),
  ]) {
    const copy = structuredClone(batch);
    patch(copy.rows);
    // Then
    assert.throws(() => f.api.verifyRegressions(target, copy, proof));
  }
  assert.throws(() => f.api.verifyRegressions(target, batch, d(9)));
  assert.equal(f.api.inspect(f.id).monitor.exposure, 0);
});
it("P47-06 Given valid evidence, when the task or reviewed lesson changes, then invalidate the old plan", () => {
  // Given
  const f = setup();
  f.approve();
  const batch = observation(f.api);
  // When
  for (const patch of [
    { task: "OTHER" },
    { attempt: d(2) },
    { tree: d(9) },
    { evaluator: d(8) },
    { scope: "storage" },
    { profiles: ["c", "c"] },
    { profiles: ["unknown"] },
    { expires: 10 },
  ]) {
    // Then
    assert.throws(() =>
      f.api.verifyRegressions({ ...target, ...patch }, batch, proof),
    );
  }
  const before = f.api.select("discovery", "budget").pin;
  f.approve({ definition: d(9) });
  assert.notEqual(f.api.select("prepare", "budget").pin, before);
  assert.throws(() => f.api.verifyRegressions(target, batch, proof));
});
it("P47-07 Given a confirmed recurrence or false block, when recording results, then suspend the lesson and reopen the incident", () => {
  // Given
  for (const key of ["reproduced", "corrected", "neighbor"]) {
    const f = setup();
    f.approve({ maxFalseRate: 1 });
    const batch = observation(f.api);
    batch.rows[0][key] = false;
    // When
    const result = f.api.verifyRegressions(target, batch, proof);
    // Then
    assert.equal(result.status, "FAIL");
    assert.deepEqual(result.failures, [batch.rows[0].check]);
    const api = f.open();
    assert.equal(api.inspect(f.id).closed, false);
    assert.equal(api.regressionPlan(target).pending, 1);
    assert.deepEqual(f.read(), []);
    assert.throws(() => api.verifyRegressions(target, batch, proof));
  }
});
it("P47-08 Given a sanitized derivative, when selecting independent data after withdrawal, then exclude the shared family", () => {
  // Given
  const f = setup();
  f.approve();
  f.api.share(
    f.id,
    { recipient: "blue", sanitized: d(9), privacy: d(4), expires: 30 },
    proof,
  );
  // When
  f.api.retire(f.id, proof);
  const data = f.open().dataset([d(9), d(8)]);
  // Then
  assert.deepEqual(data.independent, [d(8)]);
});
it("P47-09 Given a receipt from another task, when the last row conflicts, then roll back earlier rows and keep the original counts", () => {
  // Given
  const f = setup();
  f.approve();
  const first = observation(f.api);
  f.api.verifyRegressions(target, first, proof);
  const second = { ...target, task: "OTHER", attempt: d(2) },
    batch = observation(f.api, second);
  batch.rows.at(-1).receipt = first.rows[0].receipt;
  // When
  const save = () => f.api.verifyRegressions(second, batch, proof);
  // Then
  assert.throws(save, /Conflicting/);
  assert.equal(f.open().inspect(f.id).monitor.exposure, 12);
});

it("P47-10 Given a previous passing run, when a separate attempt on the same tree fails, then the failure reopens the lesson", () => {
  // Given
  const f = setup();
  f.approve();
  f.api.verifyRegressions(target, observation(f.api), proof);
  const retry = { ...target, attempt: d(2) };
  const batch = observation(f.api, retry);
  batch.rows[0].corrected = false;
  // When
  const result = f.api.verifyRegressions(retry, batch, proof);
  // Then
  assert.equal(result.status, "FAIL");
  assert.equal(f.api.inspect(f.id).monitor.exposure, 24);
  assert.equal(f.api.regressionPlan(target).pending, 1);
});

it("P47-11 Given a verified attempt, when rebinding it to another plan, then reject even fresh receipts", async (t) => {
  // Given
  const f = setup();
  f.approve();
  f.api.verifyRegressions(target, observation(f.api), proof);
  // When
  const changed = { ...target, expires: 38 };
  const batch = observation(f.api, changed);
  // Then
  assert.throws(
    () => f.api.verifyRegressions(changed, batch, proof),
    /Conflicting/,
  );
});
