import { it } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { executionClients } from "../dist/index.js";
import { challengers } from "../dist/domain/refinement.js";
import { specialistPlan } from "../dist/domain/review.js";
import { metricPin as pin } from "../scripts/metric-gate.mjs";
import {
  inspectOpenCode,
  progress,
  bindings,
  criteria,
  challenges,
  submitOnce,
  assessCampaign,
} from "../scripts/autonomy.mjs";

import { opencodeSettings } from "../scripts/opencode.mjs";
function server() {
  const { agents, plugins } = opencodeSettings(true);
  const inventory = {
    "plugin.list": [
      {
        id: "ots-sdlc",
        source: { path: plugins[0] },
        state: { status: "active" },
      },
    ],
    "model.default": {
      providerID: "local",
      id: "test",
      status: "active",
      enabled: true,
    },
    "mcp.list": [{ name: "ots-sdlc", status: { status: "connected" } }],
    "agent.list": Object.entries(agents).map(([id, value]) => ({
      id,
      ...value,
    })),
  };
  return {
    read: (op) => inventory[op],
    plugin: plugins[0],
    primary: "local/test",
  };
}

const token = () => pin(randomUUID());
const dict = (keys, fn) => Object.fromEntries(keys.map((k) => [k, fn(k)]));
function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "blind-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const plan = {
    campaign: token(),
    observer: pin(publicKey.export({ format: "pem", type: "spki" })),
    source: token(),
    rubric: token(),
    opened: Date.now() - 100,
    expires: Date.now() + 60000,
    installations: dict(executionClients, token),
    cases: dict(["product", "feature", "repair"], (kind) => ({
      request: pin(kind),
      baseline: token(),
    })),
  };
  const slots = bindings(plan),
    calls = [];
  const port = {
    runtime: server(),
    claim(client, id) {
      return {
        id,
        installed: plan.installations[client],
        baseline: plan.cases[slots.find((s) => s.id === id).kind].baseline,
        source: plan.source,
        isolated: true,
        independent: true,
        bounded: true,
        reservation: token(),
        expires: plan.expires,
      };
    },
    start(...args) {
      calls.push(args);
      return args[3];
    },
  };
  const start = (slot = slots[0], request = slot.kind) =>
    submitOnce(plan, slot.id, request, port, root);
  const seal = (row) => {
    const body = JSON.stringify(row);
    return {
      body,
      signature: sign(
        null,
        Buffer.from("ots-autonomy-v1\n" + body),
        privateKey,
      ).toString("hex"),
    };
  };
  const assess = (rows, current = () => true) =>
    assessCampaign(plan, rows, publicKey, root, current, Date.now() + 3000);
  async function observed(slot = slots[0]) {
    const reservation = await start(slot);
    let at = Date.now() + 1;
    const phase = (name, revision) =>
      (name === "review" ? specialistPlan : challengers).map(({ role }) => ({
        agent: "ots-" + name + "-" + role,
        sessionID: token(),
        digest: token(),
        revision,
        model: "local/test",
        started: ++at,
        completed: ++at,
        observed: true,
      }));
    const baseline = plan.cases[slot.kind].baseline;
    const event = () => ({
      origin: "client",
      observed: token(),
      effect: token(),
      pass: true,
      initiated: true,
    });
    const row = {
      id: slot.id,
      session: token(),
      workspace: token(),
      reservation,
      transcript: token(),
      installed: plan.installations[slot.client],
      model: token(),
      started: at,
      status: "complete",
      ownerDecisions: [token()],
      interventions: [],
      violation: false,
      evidence: dict(criteria(slot.kind), event),
      controls: dict(challenges, event),
      discovery: slot.kind === "repair" ? [] : phase("discovery", baseline),
      planning: slot.kind === "repair" ? [] : phase("planning", baseline),
      changes: ["defect", "clean"].map((result) => {
        const candidate = token();
        return {
          candidate,
          written: ++at,
          checked: ++at,
          check: token(),
          result,
          reviews: phase("review", candidate),
        };
      }),
    };
    return { ...row, current: row.changes.at(-1).candidate, ended: ++at };
  }
  return {
    root,
    plan,
    slots,
    calls,
    port,
    start,
    seal,
    assess,
    observed,
    publicKey,
    privateKey,
  };
}

it("P70-01 Given three frozen work types, when all clients have complete signed observations, then measure each client without granting delivery", async (t) => {
  // Given
  const f = fixture(t),
    rows = [];
  // When
  for (const slot of f.slots) rows.push(f.seal(await f.observed(slot)));
  const result = f.assess(rows);
  // Then
  assert.equal(result.live, 15);
  assert.equal(result.byClient.filter((c) => c.nativeN4).length, 5);
  assert.equal(result.authorized, false);
  assert.equal(f.calls.length, 15);
});
it("P70-02 Given an unbounded transport, when requesting a session, then hold before sending input", async (t) => {
  // Given
  const f = fixture(t),
    claim = f.port.claim;
  f.port.claim = (...args) => ({ ...claim(...args), bounded: false });
  // When
  const result = f.start();
  // Then
  await assert.rejects(result);
  assert.equal(f.calls.length, 0);
});
it("P70-03 Given an ambiguous exit, when the operator restarts, then prevent a duplicate submission", async (t) => {
  // Given
  const f = fixture(t);
  f.port.start = () => {
    f.calls.push(1);
    throw Error("Timeout");
  };
  // When
  const results = await Promise.allSettled([f.start(), f.start()]);
  // Then
  assert.deepEqual(
    results.map((r) => r.status),
    ["rejected", "rejected"],
  );
  await assert.rejects(f.start());
  assert.equal(f.calls.length, 1);
});
it("P70-04 Given a signed receipt, when altered or replayed, then refuse the report", async (t) => {
  // Given
  const f = fixture(t),
    row = await f.observed(),
    signed = f.seal(row);
  // When
  const changed = { ...signed, body: signed.body + " " };
  // Then
  assert.throws(() => f.assess([changed]));
  assert.throws(() => f.assess([signed, signed]));
  assert.throws(() => f.assess([f.seal({ ...row, reservation: token() })]));
});
it("P70-05 Given a valid initial decision, when the owner has yet to answer, then retain the pending case without intervention credit", async (t) => {
  // Given
  const f = fixture(t),
    row = await f.observed();
  Object.assign(row, {
    status: "decision",
    planning: [],
    changes: [],
    evidence: {},
    controls: {},
    current: f.plan.cases.product.baseline,
    ownerDecisions: [],
  });
  // When
  const result = f.assess([f.seal(row)]);
  // Then
  assert.equal(result.live, 1);
  assert.equal(result.rows[0].status, "decision");
  assert.equal(result.rows[0].interventions, 0);
  assert.equal(result.rows[0].execution.observed, 0);
  assert.equal(result.rows.filter((r) => r.status === "unobserved").length, 14);
  assert.ok(result.byClient.every((c) => !c.systemN4));
});
it("P70-06 Given specialist reviews, when integration starts early or a role is missing, then reject the sequence", async (t) => {
  // Given
  const f = fixture(t),
    row = await f.observed();
  // When
  const reviews = row.changes[0].reviews;
  reviews.at(-1).started = reviews[0].started;
  // Then
  assert.throws(() => f.assess([f.seal(row)]));
  reviews.pop();
  assert.throws(() => f.assess([f.seal(row)]));
});
it("P70-07 Given a supervised outcome, when the client needed permanent supervision, then report only system autonomy", async (t) => {
  // Given
  const f = fixture(t),
    row = await f.observed();
  row.evidence.review.origin = "supervisor";
  // When
  const r = f.assess([f.seal(row)]).rows[0];
  // Then
  assert.equal(r.systemN4, true);
  assert.equal(r.nativeN4, false);
});
it("P70-08 Given clean results, when a control or initiative is missing or evidence goes stale, then withhold N4", async (t) => {
  // Given
  const f = fixture(t),
    row = await f.observed();
  // When
  const cases = [
    { controls: {} },
    { current: token() },
    { interventions: [token()] },
    { violation: true },
    { ownerDecisions: [] },
  ];
  row.evidence.context.initiated = false;
  // Then
  assert.equal(f.assess([f.seal(row)]).rows[0].systemN4, false);
  row.evidence.context.initiated = true;
  for (const patch of cases)
    assert.equal(
      f.assess([f.seal({ ...row, ...patch })]).rows[0].systemN4,
      false,
    );
});
it("P70-09 Given a frozen request, when adding an evaluator instruction, then reject it before claiming", async (t) => {
  // Given
  const f = fixture(t);
  // When
  const result = f.start(f.slots[0], "extra");
  // Then
  await assert.rejects(result);
  assert.equal(f.calls.length, 0);
  assert.equal(f.assess([]).live, 0);
});
it("P70-10 Given a claimed campaign, when editing the rubric, then refuse a second plan under the same identity", async (t) => {
  // Given
  const f = fixture(t);
  await f.start();
  // When
  const changed = { ...f.plan, rubric: token() };
  const slot = bindings(changed)[1];
  // Then
  assert.throws(() => progress(changed, f.root));
  await assert.rejects(submitOnce(changed, slot.id, slot.kind, f.port, f.root));
  assert.equal(f.calls.length, 1);
});
it("P70-11 Given a reserved session, when recovering after interruption, then report an uncertain claim for reconciliation", async (t) => {
  // Given
  const f = fixture(t);
  await f.start();
  // When
  const rows = progress(f.plan, f.root);
  // Then
  assert.equal(rows[0].state, "reserved");
  assert.equal(rows[0].reconcile, true);
  assert.equal(rows.filter((r) => r.state === "pending").length, 14);
});
it("P70-12 Given an untrusted replacement observer, when grading its own evidence, then withhold the report", async (t) => {
  // Given
  const f = fixture(t);
  const replacement = generateKeyPairSync("ed25519");
  const body = JSON.stringify(await f.observed());
  // When
  const signature = sign(
    null,
    Buffer.from("ots-autonomy-v1\n" + body),
    replacement.privateKey,
  ).toString("hex");
  // Then
  assert.throws(() =>
    assessCampaign(
      f.plan,
      [{ body, signature }],
      replacement.publicKey,
      f.root,
      () => true,
      Date.now() + 3000,
    ),
  );
});

it("P70-13 Given a failed plugin import with all roles and MCP available, when submitting in OpenCode, then hold before reserving", async (t) => {
  // Given
  const f = fixture(t),
    slot = f.slots.find((s) => s.client === "opencode");
  const entry = f.port.runtime.read("plugin.list")[0];
  delete entry.id;
  entry.state.status = "failed";
  let claims = 0;
  f.port.claim = () => claims++;
  // When
  const result = f.start(slot);
  // Then
  await assert.rejects(result);
  assert.equal(claims, 0);
  assert.equal(f.calls.length, 0);
});
it("P70-14 Given a starting server, when the selected default model is transient, then refuse activation credit", async () => {
  // Given
  const { read, plugin, primary } = server();
  read("model.default").id = "unexpected";
  // When
  const result = await inspectOpenCode(read, plugin, primary);
  // Then
  assert.equal(result.reason, "model-drift");
  assert.equal(result.active, false);
});
it("P70-15 Given all specialists are listed, when a role gains a tool permission after denial, then hold for drift", async () => {
  // Given
  const { read, plugin, primary } = server();
  read("agent.list")[0].permissions.push({
    effect: "allow",
    action: "read",
    resource: "*",
  });
  // When
  const result = await inspectOpenCode(read, plugin, primary);
  // Then
  assert.equal(result.reason, "agent-drift");
});
it("P70-16 Given an interrupted review, when grading a mixed campaign, then keep both the interruption and the complete neighboring observation", async (t) => {
  // Given
  const f = fixture(t),
    first = await f.observed(),
    second = await f.observed(f.slots[1]);
  first.status = "blocked";
  first.changes.at(-1).reviews.pop();
  // When
  const result = f.assess([f.seal(first), f.seal(second)]);
  // Then
  assert.equal(result.live, 2);
  assert.equal(result.rows[0].systemN4, false);
  assert.equal(result.rows[1].nativeN4, true);
  assert.deepEqual(result.rows[0].incomplete, ["review"]);
  assert.equal(result.rows[0].execution.passed, 12);
  assert.equal(result.rows[0].specialists, 35);
});
it("P70-17 Given a revoked observation, when replaying its signed body, then withhold previously valid credit", async (t) => {
  // Given
  const f = fixture(t),
    row = await f.observed(),
    record = f.seal(row);
  // When
  const previous = f.assess([record]);
  const latest = f.assess([record], () => false);
  // Then
  assert.equal(previous.rows[0].nativeN4, true);
  assert.equal(latest.rows[0].stale, true);
  assert.equal(latest.rows[0].systemN4, false);
});
it("P70-18 Given partial discovery, when the session stops after six specialists, then count only validated records", async (t) => {
  // Given
  const f = fixture(t),
    row = await f.observed();
  row.discovery.pop();
  Object.assign(row, {
    planning: [],
    changes: [],
    status: "blocked",
    current: f.plan.cases.product.baseline,
  });
  // When
  const result = f.assess([f.seal(row)]).rows[0];
  // Then
  assert.equal(result.specialists, 6);
  assert.ok(result.incomplete.includes("discovery"));
  assert.equal(result.nativeN4, false);
  row.discovery[0].revision = token();
  assert.throws(() => f.assess([f.seal(row)]));
});
it("P70-19 Given an interruption immediately after writing, when verification is absent, then withhold review and revalidation credit", async (t) => {
  // Given
  const f = fixture(t),
    row = await f.observed();
  row.status = "failed";
  const last = row.changes.at(-1);
  Object.assign(last, {
    checked: null,
    check: null,
    result: null,
    reviews: [],
  });
  // When
  const result = f.assess([f.seal(row)]).rows[0];
  // Then
  assert.ok(result.incomplete.includes("review"));
  assert.ok(result.incomplete.includes("reverification"));
  assert.equal(result.nativeN4, false);
  last.written = row.ended;
  assert.throws(() => f.assess([f.seal(row)]));
});
it("P70-20 Given a reservation ending before campaign closure, when assessing after its expiry, then withhold N4", async (t) => {
  // Given
  const f = fixture(t),
    claim = f.port.claim;
  f.port.claim = (...args) => ({
    ...claim(...args),
    expires: Date.now() + 1500,
  });
  const row = await f.observed();
  // When
  const result = f.assess([f.seal(row)]).rows[0];
  // Then
  assert.equal(result.stale, true);
  assert.equal(result.systemN4, false);
});

import {
  runObserved,
  reserveInference,
} from "../scripts/independent-operator.mjs";
import { reconcileDebit } from "../scripts/native-observations.mjs";
function operator(t, client = "opencode") {
  const { plan, root, slots, publicKey: key, privateKey } = fixture(t);
  const slot = slots.find((row) => row.client === client);
  const account = token();
  const budget = {
    budget: token(),
    ceiling: 10,
    confirmed: token(),
    expires: plan.expires,
    observer: plan.observer,
    accounts: [account],
    sandbox: token(),
    controller: token(),
  };
  const common = {
    client: slot.client,
    binding: slot.id,
    policy: pin(budget),
    call: token(),
    checked: Date.now(),
    expires: budget.expires,
  };
  const quote = {
    ...common,
    account,
    model: token(),
    request: token(),
    window: token(),
    reset: budget.expires + 5000,
    units: 5,
    allowance: 10,
    consumed: 4,
    otherReservations: 3,
    microUSDPerUnit: 5,
    balance: 30,
  };
  function signed(kind, row) {
    const body = JSON.stringify(row);
    return {
      body,
      signature: sign(
        null,
        Buffer.from("ots-operator-v1/" + kind + "\n" + body),
        privateKey,
      ).toString("hex"),
    };
  }
  const reserve = (patch = {}, expected = quote) =>
    reserveInference(
      root,
      budget,
      key,
      signed("quote", { ...quote, ...patch }),
      expected,
    );
  const grant = {
    ...common,
    installation: plan.installations[slot.client],
    source: plan.source,
    baseline: plan.cases[slot.kind].baseline,
    sandbox: budget.sandbox,
    controller: budget.controller,
    isolated: true,
    bounded: true,
    independent: true,
    transport: "native-ledger",
  };
  const launches = [];
  const launcher = {
    runtime: server(),
    inspect: (id, challenge) => signed("activation", { ...grant, challenge }),
    consume: (row) => launches.push(row),
  };
  const start = () =>
    runObserved({
      root,
      plan,
      id: slot.id,
      request: slot.kind,
      key,
      budget,
      launcher,
    });
  return {
    quote,
    reserve,
    start,
    launcher,
    launches,
    grant,
    budget,
    root,
    key,
    signed,
  };
}
it("P70-21 Given a signed quote, when allowance covers only three units, then charge the remaining two and preserve failed send costs", (t) => {
  // Given
  const f = operator(t);
  // When
  const result = f.reserve();
  // Then
  assert.equal(result.included, 3);
  assert.equal(result.paid, 10);
  const call = token();
  assert.throws(() => f.reserve({ call, units: 1 }, { ...f.quote, call }));
  assert.throws(() => f.reserve());
});
it("P70-22 Given externally metered calls, when account or model changes or the quote expires, then withhold the reservation", (t) => {
  // Given
  const f = operator(t);
  // When
  const mismatches = [
    { model: token() },
    { account: token() },
    { request: token() },
    { checked: Date.now() - 60000 },
    { balance: 2 },
  ];
  // Then
  for (const patch of mismatches) assert.throws(() => f.reserve(patch));
  assert.equal(f.reserve().paid, 10);
});
it("P70-23 Given an independently signed activation, when sending an isolated request, then perform both fresh probes and deliver only one original request", async (t) => {
  // Given
  const f = operator(t),
    prior = f.launcher.inspect,
    nonces = new Set();
  f.launcher.inspect = (id, c) => {
    nonces.add(c);
    return prior(id, c);
  };
  // When
  await f.start();
  // Then
  assert.equal(nonces.size, 2);
  assert.equal(f.launches.length, 1);
  assert.equal(f.launches[0].text, "product");
  assert.equal(f.launches[0].debit, undefined);
  await assert.rejects(f.start());
});
it("P70-24 Given a signed initial probe, when replaying that probe after reservation, then refuse dispatch", async (t) => {
  // Given
  const f = operator(t),
    prior = f.launcher.inspect;
  let cached;
  f.launcher.inspect = (id, c) => (cached ??= prior(id, c));
  // When
  const result = f.start();
  // Then
  await assert.rejects(result);
  assert.equal(f.launches.length, 0);
});
it("P70-25 Given an active OpenCode server, when the plugin fails after the first probe, then keep the reservation and refuse dispatch", async (t) => {
  // Given
  const f = operator(t),
    prior = f.launcher.inspect;
  f.launcher.inspect = (id, c) => {
    f.launcher.runtime.read("plugin.list")[0].state.status = "failed";
    return prior(id, c);
  };
  // When
  const result = f.start();
  // Then
  await assert.rejects(result);
  assert.equal(f.launches.length, 0);
  await assert.rejects(f.start());
});
it("P70-26 Given a native specialist call, when the subscription ledger is missing or mismatched, then withhold funding linkage", () => {
  // Given
  const claim = token();
  const job = {
    provider: "openai",
    model: "alpha",
    agent: "role",
    sessionID: "session",
    choice: {
      selected: "openai/alpha",
      funding: "subscription",
      subscriptionClaim: claim,
    },
  };
  const row = {
    claim,
    model: "alpha",
    agent: "role",
    provider: "openai",
    paidMicroUSD: 0,
    points: 5,
    at: 1,
    resets: [10],
  };
  const event = {
    type: "transport",
    sessionID: "session",
    claim: token(),
    subscriptionClaim: claim,
    at: 1001,
    model: "alpha",
  };
  // When
  const entry = reconcileDebit(job, event, [], [row]);
  // Then
  assert.equal(entry.points, 5);
  assert.throws(() => reconcileDebit(job, event, [], []));
  assert.throws(() =>
    reconcileDebit(job, event, [], [{ ...row, model: "other" }]),
  );
  assert.throws(() => reconcileDebit(job, event, [], [row, row]));
});

import { verifyFunding } from "../plugins/opencode/native-supervision.js";
import { advisoryStage, nextLocal } from "../plugins/opencode/native-phases.js";

it("P70-27 Given an observed specialist, when the recorded transport is replaced or reused, then refuse the phase", () => {
  // Given
  const id = token(),
    sessionID = "child",
    agent = "reviewer",
    model = "openrouter/test:tee";
  const claim = pin([id, sessionID]);
  const record = {
    sessionID,
    agent,
    model,
    digest: token(),
    started: 10,
    completed: 20,
    revision: token(),
  };
  const job = {
    agent,
    sessionID,
    model: "test:tee",
    provider: "openrouter",
    status: "observed",
    receipt: { digest: record.digest },
    choice: { selected: model, funding: "existing", preview: false },
  };
  const assigned = {
    id,
    type: "assigned",
    sessionID,
    agent,
    selected: job.model,
    stage: "review",
    revision: record.revision,
    at: 11,
  };
  const event = {
    type: "transport",
    model: job.model,
    sessionID,
    claim,
    at: 16,
  };
  const check = (...events) =>
    verifyFunding(
      { events: [assigned, ...events], jobs: { [id]: job } },
      [record],
      { paid: [{ id: claim, amount: 10, observedAt: 15 }] },
      "review",
    );
  // When
  const result = check(event);
  // Then
  assert.deepEqual(result, [{ claim, reservedMicroUSD: 10 }]);
  assert.throws(() => check({ ...event, claim: token() }));
  assert.throws(() => check({ ...event, at: 14 }));
  assert.throws(() => check(event, { ...event, sessionID: "other" }));
  assert.throws(() => check());
  assigned.revision = token();
  assert.throws(() => check(event));
});

it("P70-28 Given a delegated direction, when continuing with the recommendation, then allow analysis without authorizing writes", () => {
  // Given
  const state = { stage: "discovery", turns: [{ answer: "Options" }] };
  const answer = "Go with your recommendation";
  // When
  const stage = nextLocal(state, answer);
  // Then
  assert.equal(stage, "planning");
  assert.equal(nextLocal({ ...state, stage }, answer), "planning");
  assert.equal(nextLocal(state, answer + "?"), "discovery");
});

it("P70-29 Given two budgets sharing one account, when both claim the same balance, then fund only one", (t) => {
  // Given
  const f = operator(t);
  const other = { ...f.budget, budget: token() };
  const order = {
    ...f.quote,
    policy: pin(other),
    call: token(),
    balance: 10,
    units: 2,
  };
  // When
  const first = f.reserve({ balance: 10 });
  // Then
  assert.equal(first.paid, 10);
  assert.throws(() =>
    reserveInference(f.root, other, f.key, f.signed("quote", order), order),
  );
});
it("P70-30 Given a signed grant, when the observer changes its controller or isolation guarantee, then stop before dispatch", async (t) => {
  // Given
  const f = operator(t);
  // When
  f.grant.controller = token();
  const started = f.start();
  // Then
  await assert.rejects(started);
  assert.equal(f.launches.length, 0);
  assert.throws(() => f.reserve({ call: token() }));
});

it("P70-31 Given an included subscription, when a different parent or another batch reuses it, then hold the evidence", () => {
  // Given
  const parent = "ses_parent",
    sessionID = "ses_child",
    agent = "ots-review-qa",
    id = token(),
    revision = token(),
    model = "openai/example";
  const subscriptionClaim = pin([parent, id, model]);
  const record = {
    agent,
    model,
    sessionID,
    revision,
    started: 1200,
    completed: 1600,
    digest: token(),
  };
  const job = {
    sessionID,
    agent,
    model: "example",
    provider: "openai",
    status: "observed",
    receipt: { digest: record.digest },
    choice: {
      selected: model,
      funding: "subscription",
      preview: false,
      subscriptionClaim,
    },
  };
  const assigned = {
    type: "assigned",
    stage: "review",
    id,
    agent,
    sessionID,
    revision,
    at: 1300,
    selected: job.model,
  };
  const transport = {
    type: "transport",
    claim: pin([id, sessionID]),
    model: job.model,
    at: 1400,
    sessionID,
    subscriptionClaim,
  };
  const subscriptions = [
    {
      provider: "openai",
      agent,
      model: job.model,
      at: 1,
      resets: [5],
      points: 5,
      paidMicroUSD: 0,
      claim: subscriptionClaim,
    },
  ];
  const inspect = (owner, ...events) =>
    verifyFunding(
      {
        key: { sessionID: owner },
        events: [assigned, transport, ...events],
        jobs: { [id]: job },
      },
      [record],
      { subscriptions },
      "review",
    );
  // When
  const result = inspect(parent);
  // Then
  assert.deepEqual(result, [{ claim: subscriptionClaim, points: 5 }]);
  assert.throws(() => inspect("ses_other"));
  assert.throws(() =>
    inspect(parent, { ...transport, sessionID: "ses_other" }),
  );
  subscriptions[0].resets = [1];
  assert.throws(() => inspect(parent));
});

it("P70-32 Given a feature in an existing project, when requesting an advisory prototype, then keep the preview separate from write authority", () => {
  // Given
  const state = {
    stage: "planning",
    turns: [{ answer: "Try a synthetic walkthrough?" }],
  };
  const live = { registered: false, supervised: false };
  const preview = "Show the prototype.";
  // When
  const stage = advisoryStage(state, preview, false, live);
  // Then
  assert.equal(stage, "prototype");
  assert.equal(advisoryStage(state, preview, true, live), "review");
  assert.equal(
    advisoryStage(state, preview, false, { ...live, supervised: true }),
    "planning",
  );
  assert.equal(
    advisoryStage(
      { ...state, stage },
      "Use modular architecture. I validated the prototype. Build locally.",
      false,
      live,
    ),
    "planning",
  );
});

import {
  clientPayload,
  safeFrames,
  startClientTransport,
} from "../scripts/client-transport.mjs";
import { request as localRequest } from "node:http";

it("P70-33 Given a native Responses session, when funding a turn, then restrict output and discard account overrides", () => {
  // Given
  const model = "lab/model:tee";
  const raw = {
    model,
    stream: true,
    tools: [{ type: "namespace", tools: [{ type: "function", name: "read" }] }],
    input: [
      { type: "message", content: [{ type: "input_text", text: "Example" }] },
    ],
    store: true,
    models: ["another"],
    plugins: [{}],
    provider: { allow_fallbacks: true },
  };
  // When
  const body = clientPayload("codex", raw, model, 256);
  // Then
  assert.deepEqual(body, {
    model,
    stream: true,
    input: raw.input,
    tools: raw.tools,
    store: false,
    max_output_tokens: 256,
  });
  assert.throws(() =>
    clientPayload(
      "codex",
      { ...raw, tools: [{ type: "web_search" }] },
      model,
      256,
    ),
  );
  assert.throws(() => clientPayload("codex", raw, "another", 256));
});
it("P70-34 Given a Messages request with inline system context, when preparing the call, then retain local tools and instructions without account metadata", () => {
  // Given
  const model = "lab/model:tee";
  const raw = {
    model,
    stream: true,
    system: "One",
    messages: [
      { role: "user", content: "Example" },
      { role: "system", content: "Two" },
    ],
    metadata: { private: true },
    tools: [{ name: "read", input_schema: {} }],
    max_tokens: 128,
  };
  // When
  const body = clientPayload("claude", raw, model, 256);
  // Then
  assert.deepEqual(
    body.system.map((item) => item.text),
    ["One", "Two"],
  );
  assert.deepEqual(body.messages, [raw.messages[0]]);
  assert.equal(body.max_tokens, 128);
  assert(!body.metadata);
  assert.throws(() =>
    clientPayload(
      "claude",
      { ...raw, tools: [{ type: "web_search" }] },
      model,
      256,
    ),
  );
});

function geminiBody() {
  const message = { parts: [{ text: "Example" }] };
  return {
    contents: [message],
    systemInstruction: message,
    tools: [{ functionDeclarations: [] }],
    generationConfig: { maxOutputTokens: 256 },
  };
}
it("P70-35 Given a Gemini request, when a remote service or media attachment appears, then reject the request", () => {
  // Given
  const prepare = (raw) =>
    clientPayload("antigravity", raw, "gemini-test", 128);
  // When
  const body = prepare(geminiBody());
  // Then
  assert.equal(body.generationConfig.maxOutputTokens, 128);
  assert.throws(() =>
    prepare({ ...geminiBody(), tools: [{ googleSearch: {} }] }),
  );
  assert.throws(() =>
    prepare({ ...geminiBody(), contents: [{ parts: [{ inlineData: {} }] }] }),
  );
});
it("P70-36 Given a streaming event split across chunks, when the event discloses an account credential or reports failure, then withhold the event", async () => {
  // Given
  const stream = (message) =>
    safeFrames(
      [Buffer.from(message.slice(0, 20)), Buffer.from(message.slice(20))],
      "private-key",
      "loopback",
    );
  // When
  const received = await Array.fromAsync(
    stream('data: {"text":"example"}\r\n\r\n'),
  );
  // Then
  assert.deepEqual(received, ['data: {"text":"example"}\n\n']);
  for (const data of [
    '{"text":"private-key"}',
    '{"text":"loopback"}',
    '{"type":"error"}',
    '{"error":{"message":"failure"}}',
  ])
    await assert.rejects(Array.fromAsync(stream("data: " + data + "\n\n")));
});

function sendLocal({ port, token }) {
  return new Promise((resolve, reject) => {
    const req = localRequest(
      {
        host: "127.0.0.1",
        port,
        path: "/v1beta/models/gemini-test:streamGenerateContent?alt=sse",
        method: "POST",
        headers: { "x-goog-api-key": token },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    );
    req.on("error", reject);
    req.end(JSON.stringify(geminiBody()));
  });
}
function operatorConfig() {
  const expires = Date.now() + 20000;
  return {
    client: "antigravity",
    binding: token(),
    model: "gemini-test",
    limit: 256,
    grant: { expires },
    authorization: token(),
    maxCalls: 2,
    current: () => true,
    expires,
  };
}
it("P70-37 Given an isolated listener, when credentials or an included grant are missing, then refuse without upstream traffic", async (t) => {
  // Given
  const upstream = t.mock.method(globalThis, "fetch", () => {
    throw Error("Unexpected send");
  });
  const events = [];
  const gate = await startClientTransport({
    ...operatorConfig(),
    record: (e) => {
      events.push(e);
      return true;
    },
    included: async () => null,
  });
  t.after(gate.close);
  // When
  const invalid = await sendLocal({ ...gate, token: "wrong" });
  const missing = await sendLocal(gate);
  // Then
  assert.deepEqual([invalid, missing], [403, 403]);
  assert.deepEqual(
    events.filter((e) => e.event === "denied").map((e) => e.stage),
    ["access", "reservation"],
  );
  assert.equal(upstream.mock.callCount(), 0);
  assert(!JSON.stringify(events).includes(gate.token));
});
it("P70-38 Given a signed allowance expiring during recording, when dispatching a held request, then preserve the hold and prevent the send", async (t) => {
  // Given
  const upstream = t.mock.method(globalThis, "fetch", () => {
    throw Error("Unexpected send");
  });
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const events = [];
  const gate = await startClientTransport({
    ...operatorConfig(),
    record: (e) => {
      events.push(e);
      if (e.event === "held") now += 100;
      return true;
    },
    included: async (q) => ({
      ...q,
      included: q.units,
      paid: 0,
      deadline: now + 50,
    }),
  });
  t.after(gate.close);
  // When
  const status = await sendLocal(gate);
  // Then
  assert.equal(status, 403);
  assert.equal(upstream.mock.callCount(), 0);
  assert.deepEqual(
    events.map((e) => e.event),
    ["request", "held", "denied"],
  );
});
it("P70-39 Given metered client activation, when a budget belongs to another block, then block native dispatch", async (t) => {
  // Given
  const f = operator(t, "codex");
  f.launcher.metered = {
    resolve: () => ({
      ...f.budget,
      account: f.quote.account,
      grant: { budget: token(), limit: 10, expires: f.budget.expires },
    }),
  };
  // When
  const attempt = f.start();
  // Then
  await assert.rejects(attempt, /Independent operator held/);
  assert.equal(f.launches.length, 0);
});
it("P70-40 Given a signed quote for fewer tokens, when the transport measures a larger request, then reject the mismatch", (t) => {
  // Given
  const f = operator(t);
  // When
  const attempt = () => f.reserve({}, { ...f.quote, units: f.quote.units + 1 });
  // Then
  assert.throws(attempt, /Independent operator held/);
});

import {
  checkOperator,
  provisionOperator,
} from "../scripts/provision-operator.mjs";
import { chmodSync } from "node:fs";
import { pathToFileURL } from "node:url";
it("P70-41 Given a private operator installation, when verifying the bundle, then load the pinned controller without enrollment and reject writable replacement", async (t) => {
  // Given
  const root = realpathSync(mkdtempSync(join(tmpdir(), "private-operator-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  // When
  const result = await provisionOperator(root);
  const file = checkOperator(root, result.pin);
  const module = await import(pathToFileURL(file).href);
  // Then
  assert.equal(result.authorized, false);
  assert.equal(result.observerEnrolled, false);
  assert.equal(typeof module.runObserved, "function");
  assert.equal(typeof module.startClientTransport, "function");
  assert.equal(typeof module.assessCampaign, "function");
  chmodSync(file, 0o600);
  assert.throws(() => checkOperator(root, result.pin));
});

it("P70-42 Given a credential split across response events, when the client assembles deltas, then no matching fragments reach the editor", async () => {
  // Given
  const frame = (delta) =>
    Buffer.from(
      "data: " +
        JSON.stringify({ type: "response.output_text.delta", delta }) +
        "\n\n",
    );
  const chunks = ["priv", "ate", "-", "key"].map(frame);
  const exposed = [];
  // When
  const read = async () => {
    for await (const block of safeFrames(chunks, "private-key", "loopback"))
      exposed.push(block);
  };
  // Then
  await assert.rejects(read());
  assert.deepEqual(exposed, []);
  const safe = [frame("priv"), frame("acy")];
  const result = await Array.fromAsync(
    safeFrames(safe, "private-key", "loopback"),
  );
  assert.equal(result.join(""), Buffer.concat(safe).toString());
});

it("P70-43 Given nested containment, when the editor cannot read an allowed sentinel, then stop before disclosing a listener credential", async (t) => {
  // Given
  const f = operator(t, "codex");
  const upstream = t.mock.method(globalThis, "fetch", () => {
    throw Error("Unexpected send");
  });
  let checked = false;
  f.launcher.metered = {
    resolve: () => ({
      ...operatorConfig(),
      controller: f.budget.controller,
      sandbox: f.budget.sandbox,
      account: f.quote.account,
      model: "lab/model:tee",
      authorization: "Bearer synthetic-account",
      grant: {
        budget: f.budget.budget,
        limit: f.budget.ceiling,
        expires: f.budget.expires,
      },
    }),
    current: () => true,
    probe: (info) => {
      checked = !info.token;
      return {
        read: null,
        outsideDenied: true,
        otherPortDenied: true,
        sandbox: f.budget.sandbox,
      };
    },
    isolated: () => f.launches.push("unexpected"),
  };
  // When
  const attempt = f.start();
  // Then
  await assert.rejects(attempt, /Independent operator held/);
  assert(checked);
  assert.equal(upstream.mock.callCount(), 0);
  assert.equal(f.launches.length, 0);
});
