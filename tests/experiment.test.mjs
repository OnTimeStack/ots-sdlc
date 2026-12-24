import { it, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  realpathSync,
  mkdtempSync,
  rmSync,
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  symlinkSync,
  readdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  openExperiment,
  experimentPin,
  fixturePin,
  planPin,
  openWorkflow,
  openPool,
  controls,
} from "../dist/index.js";
const cleanup = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()();
});
const a = "a".repeat(64),
  b = "b".repeat(64),
  c = "c".repeat(64);
const kinds = [
  "problem",
  "hypothesis",
  "alternative",
  "metric",
  "guardrail",
  "requirement",
  "decision",
  "contract",
  "scenario",
  "code",
];
const limits = {
  attempts: 5,
  stall: 2,
  deletions: 0,
  bytes: 1024,
  seconds: 60,
  output: 512,
};
const plan = {
  version: 1,
  tenant: "garden",
  task: "trial",
  parent: null,
  revision: 1,
  spec: a,
  tree: a,
  environment: "experiment",
  policy: a,
  tools: a,
  skill: a,
  evaluator: a,
  actor: "author",
  mode: "feature",
  architecture: "clean",
  profile: "standard",
  obligations: [],
  invariants: ["no-credentials"],
  expires: 200,
  artifacts: kinds.map((kind, i) => ({
    kind,
    id: kind,
    digest: a,
    depends: i ? [{ id: kinds[i - 1], digest: a }] : [],
  })),
  evaluation: null,
  grants: [],
  limits,
  phaseLimits: limits,
};
const spec = {
  version: 1,
  mode: "prototype",
  plan,
  hypothesis: "lookup",
  owner: "lead",
  comparator: "baseline",
  baseline: a,
  metric: "accuracy",
  success: 90,
  failure: 40,
  sample: [
    {
      id: "example",
      family: "search",
      prompt: "first",
      fixture: fixturePin({
        expected: [1, 2],
        candidate: [1, 2],
        baseline: [1, 1],
      }),
      related: [],
    },
  ],
  maxAttempts: 2,
  maxSeconds: 20,
  maxCents: 50,
  expires: 20,
  disposal: "owned-only",
  synthetic: true,
  credentials: false,
  egress: "deny",
  killSwitch: "stop",
  protections: controls(plan),
};
const candidate = {
  ...plan,
  task: "production",
  environment: "production",
  profile: "strict",
  tree: b,
  spec: b,
  policy: c,
  artifacts: plan.artifacts.map((x) => ({
    ...x,
    digest: b,
    depends: x.depends.map((d) => ({ ...d, digest: b })),
  })),
};
const evidence = [
  "boundaries",
  "dependencies",
  "licenses",
  "privacy",
  "compatibility",
  "migration",
  "rollback",
  "observability",
  "behavior",
  "review",
  ...controls(candidate),
];
const review = {
  plan: candidate,
  reviewer: "independent",
  holdout: [
    {
      id: "separate",
      family: "calendar",
      prompt: "second",
      fixture: c,
      related: [],
    },
  ],
  checks: evidence.map((id) => ({ id, result: "pass", receipt: b })),
};
function setup(input = spec) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "trial-")));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const make = (name) => {
    const d = join(root, name);
    mkdirSync(d, { mode: 0o700 });
    return d;
  };
  const directory = make("registry");
  const state = {
    time: 10,
    kill: false,
    pin: experimentPin(input),
    valid: true,
    live: true,
    starts: 0,
  };
  const current = (id) =>
    id === input.plan.task
      ? planPin(input.plan)
      : id === candidate.task
        ? planPin(candidate)
        : null;
  const workflow = openWorkflow({
    directory: make("workflow"),
    checkout: make("project"),
    current,
    now: () => state.time,
    verify: () => true,
  });
  cleanup.push(workflow.close);
  const ports = {
    now: () => state.time,
    current: () => state.pin,
    task: current,
    killed: () => state.kill,
    verify: (binding, proof) => state.valid && [a, b].includes(proof),
    start: (next) => {
      state.starts++;
      return workflow.start(next);
    },
  };
  const open = () => {
    const t = openExperiment(directory, input, ports);
    cleanup.push(t.close);
    return t;
  };
  const t = open();
  const begin = () => t.begin("example", 10, a);
  const success = () => {
    const run = begin();
    return t.observe(
      run.id,
      { score: 95, baseline: 70, cents: 8, confounders: [] },
      a,
    );
  };
  return { root, directory, t, state, ports, open, begin, success };
}

describe("experiment cases from 1", () => {
  it("P11-01 Given an expired experiment, when resuming, then no attempt starts", () => {
    // Given
    const f = setup();
    f.state.time = 20;
    // When
    const result = f.open().begin("example", 1, a);
    // Then
    assert.equal(result.status, "expired");
  });
  it("P11-02 Given a successful prototype, when requesting promotion without evidence, then a separate production review is required", () => {
    // Given
    const f = setup();
    f.success();
    // When
    const result = f.t.promote(null);
    // Then
    assert.equal(result.status, "review-required");
    assert.equal(f.state.starts, 0);
  });
  it("P11-03 Given an abandoned sandbox, when disposing after expiry, then unrelated resources survive", () => {
    // Given
    const f = setup(),
      other = join(f.root, "other");
    writeFileSync(other, "keep");
    const path = f.t.directory;
    f.state.time = 21;
    // When
    const result = f.open().dispose();
    // Then
    assert.equal(result.disposed, true);
    assert.equal(existsSync(path), false);
    assert.equal(readFileSync(other, "utf8"), "keep");
  });
  it("P11-04 Given a failed rollback, when submitting release evidence, then no production task starts", () => {
    // Given
    const f = setup();
    f.success();
    const request = structuredClone(review);
    request.checks.find((x) => x.id === "rollback").result = "fail";
    // When
    const result = f.t.promote(request);
    // Then
    assert.equal(result.status, "held");
    assert.equal(f.state.starts, 0);
  });
  it("P11-05 Given an in-flight reservation, when cancelling and cleaning up, then uncertain exposure remains", () => {
    // Given
    const f = setup();
    f.begin();
    f.t.cancel();
    // When
    const result = f.t.dispose();
    // Then
    assert.equal(result.pending, 10);
    assert.equal(result.outcome, "unknown");
    assert.equal(result.disposed, true);
  });
  it("P11-06 Given a tuning family, when it reappears in a holdout, then promotion is refused", () => {
    // Given
    const f = setup();
    f.success();
    const request = structuredClone(review);
    request.holdout[0].family = "search";
    // When
    const result = f.t.promote(request);
    // Then
    assert.equal(result.status, "held");
  });
  it("P11-07 Given a weakened prototype, when dropping mandatory control coverage, then creation is refused", () => {
    // Given
    const input = { ...spec, protections: ["G01"] };
    // When
    const result = () => setup(input);
    // Then
    assert.throws(result);
  });
  it("P11-08 Given a prototype record, when presented as production evidence, then promotion is blocked", () => {
    // Given
    const f = setup();
    f.success();
    // When
    const result = f.t.promote(spec);
    // Then
    assert.equal(result.status, "held");
    assert.equal(f.state.starts, 0);
  });
  it("P11-09 Given a separately reviewed production plan, when accepting the handoff, then a fresh workflow starts at discovery", () => {
    // Given
    const f = setup();
    f.success();
    // When
    const result = f.t.promote(review);
    // Then
    assert.equal(result.status, "started");
    assert.equal(result.task.stage, "discovery");
    assert.equal(result.authorized, false);
  });
  it("P11-10 Given a synthetic failure, when the score hits the stopping rule, then no second attempt runs", () => {
    // Given
    const f = setup(),
      run = f.begin();
    f.t.observe(
      run.id,
      { score: 40, baseline: 60, cents: 9, confounders: [] },
      a,
    );
    // When
    const result = f.begin();
    // Then
    assert.equal(result.status, "failed");
    assert.equal(result.attempts, 1);
  });
  it("P11-11 Given a throwaway spike, when the bounded worker evaluates a synthetic fixture, then it records the observed score and baseline", () => {
    // Given
    const f = setup({ ...spec, mode: "spike" });
    // When
    const result = f.t.run(
      "example",
      { expected: [1, 2], candidate: [1, 2], baseline: [1, 1] },
      a,
    );
    // Then
    assert.equal(result.status, "succeeded");
    assert.equal(result.observations[0].baseline, 50);
    assert.equal(result.observations[0].score, 100);
  });
  it("P11-12 Given a cancelled run, when the clock advances, then a late score cannot establish success", () => {
    // Given
    const f = setup(),
      r = f.begin();
    f.t.cancel();
    // When
    const result = f.t.observe(
      r.id,
      { score: 100, baseline: 50, cents: 5, confounders: [] },
      a,
    );
    // Then
    assert.equal(result.status, "cancelled");
    assert.notEqual(result.outcome, "success");
  });
  it("P11-13 Given temporary credentials, when a prototype requests production access, then the contract rejects it", () => {
    // Given
    const input = { ...spec, credentials: true };
    // When
    const result = () => setup(input);
    // Then
    assert.throws(result);
  });
  it("P11-14 Given a live stop switch, when a task attempts another tool call, then the run is stopped", () => {
    // Given
    const f = setup();
    f.state.kill = true;
    // When
    const result = f.begin();
    // Then
    assert.equal(result.status, "cancelled");
    assert.equal(result.attempts, 0);
  });
  it("P11-15 Given an exhausted allowance, when asking for a larger simulation, then no reservation begins", () => {
    // Given
    const f = setup();
    // When
    const result = f.t.begin("example", 51, a);
    // Then
    assert.equal(result.status, "exhausted");
    assert.equal(result.attempts, 0);
  });
  it("P11-16 Given a new expiry without permission, when extending, then the original limit remains active", () => {
    // Given
    const f = setup();
    // When
    const result = f.t.extend(25, c);
    // Then
    assert.equal(result.status, "held");
    assert.equal(f.t.status().expires, 20);
  });
  it("P11-17 Given a fresh extension, when extending before expiry, then the independent wall limit remains absolute", () => {
    // Given
    const f = setup();
    f.t.extend(29, a);
    f.state.time = 30;
    // When
    const result = f.begin();
    // Then
    assert.equal(result.status, "expired");
  });
  it("P11-18 Given a failed design, when choosing redesign, then its approved observations survive disposal", () => {
    // Given
    const f = setup(),
      r = f.begin();
    f.t.observe(
      r.id,
      { score: 10, baseline: 80, cents: 5, confounders: ["noise"] },
      a,
    );
    f.t.redesign();
    // When
    const result = f.t.dispose();
    // Then
    assert.equal(result.disposed, true);
    assert.equal(result.observations[0].score, 10);
  });
});
describe("experiment cases from 19", () => {
  it("P11-19 Given a changed stopping rule, when resuming an existing task, then a replacement definition is refused", () => {
    // Given
    const f = setup();
    const changed = { ...spec, success: 50 };
    f.state.pin = experimentPin(changed);
    // When
    const result = () => openExperiment(f.directory, changed, f.ports);
    // Then
    assert.throws(result);
  });
  it("P11-20 Given an unrelated artifact in the owned directory, when discarding an experiment, then cleanup refuses to delete it", () => {
    // Given
    const f = setup();
    const file = join(f.t.directory, "user");
    writeFileSync(file, "preserve");
    // When
    const result = f.t.dispose();
    // Then
    assert.equal(result.disposed, false);
    assert.equal(readFileSync(file, "utf8"), "preserve");
  });
  it("P11-21 Given a replaced marker, when reclaiming the sandbox, then unrelated ownership is preserved", () => {
    // Given
    const f = setup();
    const file = join(f.t.directory, "owner");
    writeFileSync(file, "other");
    // When
    const result = f.t.dispose();
    // Then
    assert.equal(result.disposed, false);
    assert.equal(readFileSync(file, "utf8"), "other");
  });
  it("P11-22 Given a reused exploratory prompt, when qualifying a different family, then the holdout is rejected", () => {
    // Given
    const f = setup();
    f.success();
    const q = structuredClone(review);
    q.holdout[0].prompt = "first";
    // When
    const result = f.t.promote(q);
    // Then
    assert.equal(result.status, "held");
  });
  it("P11-23 Given a successful trial with revoked authority, when its status is queried, then observations remain private", () => {
    // Given
    const f = setup();
    f.success();
    f.state.pin = b;
    // When
    const result = f.t.status();
    // Then
    assert.deepEqual(result.observations, []);
  });
  it("P11-24 Given a disguised copy of prototype evidence, when production repeats the same code artifact, then no task starts", () => {
    // Given
    const f = setup();
    f.success();
    const q = structuredClone(review);
    q.plan.artifacts.at(-1).digest = a;
    f.ports.task = (id) =>
      id === q.plan.task ? planPin(q.plan) : planPin(plan);
    const t = f.open();
    // When
    const result = t.promote(q);
    // Then
    assert.equal(result.status, "held");
    assert.equal(f.state.starts, 0);
  });
  it("P11-25 Given a declined handoff, when the owner discards a successful trial, then it cannot be promoted later", () => {
    // Given
    const f = setup();
    f.success();
    f.t.dispose();
    // When
    const result = f.t.promote(review);
    // Then
    assert.equal(result.status, "held");
  });
  it("P11-26 Given a complete sample with a confounder, when recording the result, then it cannot qualify", () => {
    // Given
    const f = setup(),
      r = f.begin();
    // When
    const result = f.t.observe(
      r.id,
      { score: 99, baseline: 60, cents: 5, confounders: ["noise"] },
      a,
    );
    // Then
    assert.notEqual(result.status, "succeeded");
  });
  it("P11-27 Given the wrong task mode, when submitting production evidence, then a patch cannot masquerade as the original feature", () => {
    // Given
    const f = setup();
    f.success();
    const q = structuredClone(review);
    q.plan.mode = "fix";
    // When
    const result = f.t.promote(q);
    // Then
    assert.equal(result.status, "held");
  });
  it("P11-28 Given an unresolved charge across a restart, when starting another trial action, then the new request is held", () => {
    // Given
    const f = setup();
    f.begin();
    // When
    const result = f.open().begin("example", 3, a);
    // Then
    assert.equal(result.status, "held");
    assert.equal(f.t.status().pending, 10);
  });
  it("P11-29 Given a successful handoff, when the production request repeats, then the task starts once", () => {
    // Given
    const f = setup();
    f.success();
    f.t.promote(review);
    // When
    const result = f.open().promote(review);
    // Then
    assert.equal(result.status, "held");
    assert.equal(f.state.starts, 1);
  });
  it("P11-30 Given a clean-looking sample with shared lineage, when the candidate enters holdout, then the connected family stays excluded", () => {
    // Given
    const f = setup();
    f.success();
    const q = structuredClone(review);
    q.holdout[0].related = ["example"];
    // When
    const result = f.t.promote(q);
    // Then
    assert.equal(result.status, "held");
  });
  it("P11-31 Given an approved trial with limited output, when a larger tool result is requested, then the process cannot start", () => {
    // Given
    const f = setup({
      ...spec,
      plan: { ...plan, limits: { ...limits, output: 1 } },
    });
    // When
    const result = f.t.run(
      "example",
      { expected: [1, 2], candidate: [1, 2], baseline: [1, 1] },
      a,
    );
    // Then
    assert.equal(result.status, "exhausted");
  });
  it("P11-32 Given an unexpected higher amount, when settling an observation, then the outstanding amount stays reserved", () => {
    // Given
    const f = setup(),
      r = f.begin();
    // When
    const result = f.t.observe(
      r.id,
      { score: 100, baseline: 90, cents: 11, confounders: [] },
      a,
    );
    // Then
    assert.equal(result.status, "held");
    assert.equal(f.t.status().pending, 10);
  });
  it("P11-33 Given a failed owner verification, when reserving an attempt, then no run is recorded", () => {
    // Given
    const f = setup();
    f.state.valid = false;
    // When
    const result = f.begin();
    // Then
    assert.equal(result.status, "held");
    assert.equal(f.t.status().attempts, 0);
  });
  it("P11-34 Given an independent cost ledger, when cleanup follows interruption, then the gross exposure remains chargeable", () => {
    // Given
    const f = setup();
    const resources = {
      seconds: 1,
      tokens: 1,
      calls: 1,
      ci: 1,
      compute: 1,
      storage: 1,
      network: 1,
      api: 1,
    };
    const operation = {
      task: "trial",
      stage: "discovery",
      operation: "compare",
      tier: "small",
      destination: "local",
    };
    const ledger = openPool(f.directory, {
      now: () => 10,
      connected: () => true,
      verify: () => true,
      simulate: () => {},
      policy: () => ({
        ...operation,
        pool: "group",
        period: "week",
        plan: "base",
        reset: 90,
        validUntil: 60,
        verified: true,
        unit: "call",
        shared: true,
        included: 0,
        usage: 0,
        unitCents: 10,
        ceiling: 10,
        stageLimit: 10,
        limits: resources,
        stageLimits: resources,
        attempts: 1,
        stall: 1,
        approval: a,
      }),
    });
    cleanup.push(ledger.close);
    const attempt = f.begin();
    assert.equal(
      ledger.dispatch({ ...operation, id: attempt.id, resources, units: 1 })
        .status,
      "reserved",
    );
    f.t.cancel();
    f.t.dispose();
    // When
    const result = ledger.balance();
    // Then
    assert.equal(result.cash, 10);
    assert.equal(result.pending, 1);
  });
});
describe("experiment cases from 35", () => {
  it("P11-35 Given a high absolute score below baseline, when applying the metric, then the regression cannot qualify", () => {
    // Given
    const f = setup(),
      r = f.begin();
    // When
    const result = f.t.observe(
      r.id,
      { score: 92, baseline: 99, cents: 1, confounders: [] },
      a,
    );
    // Then
    assert.notEqual(result.status, "succeeded");
  });
  it("P11-36 Given a pinned comparison, when the caller substitutes easier examples, then no attempt starts", () => {
    // Given
    const f = setup();
    // When
    const result = f.t.run(
      "example",
      { expected: [1], candidate: [1], baseline: [0] },
      a,
    );
    // Then
    assert.equal(result.status, "held");
    assert.equal(f.t.status().attempts, 0);
  });
  it("P11-37 Given a review outside the time limit, when an observation arrives after expiry, then only the charge is recorded", () => {
    // Given
    const f = setup(),
      r = f.begin();
    f.state.time = 20;
    // When
    const result = f.t.observe(
      r.id,
      { score: 100, baseline: 0, cents: 8, confounders: [] },
      a,
    );
    // Then
    assert.equal(result.spent, 8);
    assert.equal(result.status, "expired");
    assert.deepEqual(result.observations, []);
  });
  it("P11-38 Given a successful trial with an expired hard stop, when the longer requested expiry is still current, then handoff is held", () => {
    // Given
    const f = setup({ ...spec, maxSeconds: 5 });
    f.success();
    f.state.time = 16;
    // When
    const result = f.t.promote(review);
    // Then
    assert.equal(result.status, "held");
  });
  it("P11-39 Given an unrelated measurement, when using the bundled accuracy runner, then the metric cannot be relabeled", () => {
    // Given
    const f = setup({ ...spec, metric: "latency" });
    // When
    const result = f.t.run(
      "example",
      { expected: [1, 2], candidate: [1, 2], baseline: [1, 1] },
      a,
    );
    // Then
    assert.equal(result.status, "held");
  });
  it("P11-40 Given an approval withdrawn mid-reservation, when the broker checks again, then the tool never receives an attempt", () => {
    // Given
    const f = setup();
    f.ports.verify = () => {
      f.state.kill = true;
      return true;
    };
    // When
    const result = f.begin();
    // Then
    assert.equal(result.status, "cancelled");
    assert.equal(result.attempts, 0);
  });
  it("P11-41 Given an untrusted production reviewer, when the author signs the second check, then no production task starts", () => {
    // Given
    const f = setup();
    f.success();
    // When
    const result = f.t.promote({ ...review, reviewer: "author" });
    // Then
    assert.equal(result.status, "held");
  });
  it("P11-42 Given a zero-cost pending comparison, when a supervisor checks the stop state, then the pending identity is recoverable", () => {
    // Given
    const f = setup(),
      r = f.t.begin("example", 0, a);
    // When
    const result = f.open().status();
    // Then
    assert.equal(result.inFlight, r.id);
    assert.equal(result.outcome, "unknown");
  });
});
describe("experiment cases from 43", () => {
  it("P11-43 Given renamed trial examples, when reuse is detected by fixture digest, then qualification stops", () => {
    // Given
    const f = setup();
    f.success();
    const q = structuredClone(review);
    q.holdout[0].fixture = spec.sample[0].fixture;
    // When
    const result = f.t.promote(q);
    // Then
    assert.equal(result.status, "held");
  });
  it("P11-44 Given a lost handoff acknowledgment, when another session attempts promotion, then the production starter is not repeated", () => {
    // Given
    const f = setup();
    f.success();
    f.ports.start = () => {
      f.state.starts++;
      throw Error("Lost acknowledgment");
    };
    f.t.promote(review);
    // When
    const result = f.open().promote(review);
    // Then
    assert.equal(result.status, "held");
    assert.equal(f.state.starts, 1);
    assert.equal(f.t.status().status, "transferring");
  });
  it("P11-45 Given a stale owner receipt, when changing the time during review, then expired evidence cannot start a task", () => {
    // Given
    const f = setup();
    f.success();
    f.ports.verify = () => {
      f.state.time = 20;
      return true;
    };
    // When
    const result = f.t.promote(review);
    // Then
    assert.equal(result.status, "held");
    assert.equal(f.state.starts, 0);
  });
});
