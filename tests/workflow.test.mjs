import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  realpathSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  symlinkSync,
  renameSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  planPin,
  openWorkflow,
  trace,
  controls,
  behavioralRed,
  covered,
  lineage,
  staged,
  incrementalDebt,
} from "../dist/index.js";
const cleanup = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()();
});
const a = "a".repeat(64),
  b = "b".repeat(64);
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
const artifacts = kinds.map((kind, i) => ({
  kind,
  id: kind,
  digest: a,
  depends: i ? [{ id: kinds[i - 1], digest: a }] : [],
}));
const limits = {
  attempts: 8,
  stall: 2,
  deletions: 1,
  bytes: 500,
  seconds: 500,
  output: 50,
};
const proof = { signer: "reviewer", receipt: b };
const advance = { type: "advance", proof };
const range = {
  path: "src/page.ts",
  first: 1,
  last: 2,
  criterion: "requirement",
  scenario: "scenario",
  run: "one",
  origin: "mixed",
  witness: null,
};
const tests = ["assertion", "pass", "pass"].map((outcome, i) => ({
  outcome,
  tree: i ? b : a,
  scenario: "scenario",
  assertion: a,
}));
const identity = { host: "alpha", run: "one", model: null },
  other = { host: "beta", run: "two", model: null };
const request = (attempt, action = "test", args = {}) => ({
  type: "reserve",
  request: {
    attempt,
    operation: "build",
    action,
    path: range.path,
    criterion: "requirement",
    bytes: 20,
    output: 1,
    ...args,
  },
});
function setup() {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "steps-")));
  cleanup.push(() => rmSync(temp, { force: true, recursive: true }));
  const dir = (name) => {
    const p = join(temp, name);
    mkdirSync(p, { mode: 0o700 });
    return p;
  };
  const directory = dir("receipts"),
    checkout = dir("project");
  dir("project/src");
  writeFileSync(join(checkout, range.path), "first");
  const live = new Map();
  let now = 100;
  const open = () => {
    const handle = openWorkflow({
      directory,
      checkout,
      review: {
        snapshot: (binding) => ({
          ...binding,
          scope: "task",
          version: 1,
          base: null,
          context: a,
          reviewer: { id: "reviewer", context: b, exposed: false, receipt: b },
          total: 1,
          visited: 1,
          excluded: 0,
          unresolved: 0,
          required: ["reservations"],
          probes: [
            {
              kind: "reservations",
              limit: 0,
              observed: 0,
              scenario: "guard",
              requirement: "budget",
              location: "ledger",
              line: 1,
              evidence: a,
            },
          ],
          baseline: [],
          suggestions: [],
        }),
        attest: () => true,
      },
      now: () => now,
      current: (id) => live.get(id),
      verify: (binding, p) =>
        p.receipt === b &&
        (binding.type === "recover"
          ? binding.current === live.get(binding.task)
          : binding.pin === live.get(binding.ticket.task)),
    });
    cleanup.push(() => handle.close());
    return handle;
  };
  const w = open();
  const plan = {
    tenant: "sample",
    task: "root",
    parent: null,
    actor: "author",
    environment: "local",
    version: 1,
    revision: 1,
    spec: a,
    tree: b,
    policy: a,
    tools: a,
    skill: a,
    evaluator: b,
    mode: "fix",
    architecture: "clean",
    profile: "standard",
    obligations: [],
    invariants: ["green"],
    artifacts: structuredClone(artifacts),
    evaluation: null,
    limits: { ...limits },
    phaseLimits: { ...limits },
    expires: 1000,
    grants: ["edit", "test", "move", "delete"].map((action) => ({
      stage: "implementation",
      action,
      path: range.path,
      criterion: range.criterion,
    })),
  };
  const start = (p = plan) => {
    live.set(p.task, planPin(p));
    assert.equal(w.start(p).status, "active");
    return w.claim(p.task, identity, 20).ticket;
  };
  const run = (p = plan, choice = "approved") => {
    let t = start(p);
    for (const stage of [
      "discovery",
      "specification",
      "baseline",
      "preparation",
    ])
      t = w.apply(
        t,
        stage === "baseline" ? { ...advance, choice } : advance,
      ).ticket;
    return t;
  };
  const attempt = (t, id, milestone = null, action = "test", args = {}) => {
    const next = w.apply(t, request(id, action, args));
    assert.equal(next.status, "active");
    return w.apply(next.ticket, {
      type: "settle",
      attempt: id,
      milestone,
      proof,
    }).ticket;
  };
  return {
    temp,
    checkout,
    w,
    plan,
    open,
    live,
    start,
    run,
    attempt,
    tick: () => (now += 21),
  };
}
function git(root, ...args) {
  return execFileSync("git", ["-C", root, ...args], {
    env: {
      PATH: "/usr/bin:/bin",
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
    },
  });
}
const held = { status: "held" };
describe("workflow cases from 1", () => {
  it("P04-01 Given an interrupted implementation, when a second host resumes, then it finishes the same task", () => {
    // Given
    const f = setup(),
      t = f.run();
    f.w.apply(t, { type: "interrupt" });
    const second = f.open();
    // When
    const result = second.claim("root", other, 15);
    // Then
    assert.equal(result.stage, "implementation");
    let step = result;
    for (const event of [
      { ...advance, tests, ranges: [range] },
      { ...advance, checks: controls(f.plan) },
      { ...advance, choice: "approved" },
      advance,
      advance,
      advance,
    ])
      step = second.apply(step.ticket, event);
    assert.equal(step.stage, "complete");
    assert.equal(second.history("root").at(-1).state.host.host, "beta");
  });
  it("P04-02 Given two writers, when they submit the same transition, then only one wins", () => {
    // Given
    const f = setup(),
      t = f.start();
    // When
    const result = [f.w, f.open()].map((w) => w.apply(t, advance).status);
    // Then
    assert.deepEqual(result, ["active", "held"]);
  });
  it("P04-03 Given changed spec bytes, when verification resumes, then old proof is withheld", () => {
    // Given
    const f = setup(),
      t = f.run();
    const step = f.w.apply(t, { ...advance, tests, ranges: [range] });
    f.live.set("root", planPin({ ...f.plan, spec: b }));
    // When
    const result = f.w.apply(step.ticket, {
      ...advance,
      checks: controls(f.plan),
    });
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-04 Given a scoped skip, when another task starts, then it awaits review", () => {
    // Given
    const f = setup(),
      t = f.run(f.plan, "skip");
    let step = f.w.apply(t, { ...advance, tests, ranges: [range] });
    step = f.w.apply(step.ticket, { ...advance, checks: controls(f.plan) });
    assert.equal(
      f.w.apply(step.ticket, { ...advance, choice: "skip" }).review,
      "skip",
    );
    const plan = { ...f.plan, task: "next" };
    f.live.set("next", planPin(plan));
    // When
    const result = f.w.start(plan);
    // Then
    assert.equal(result.review, "pending");
  });
  it("P04-05 Given a tested contract, when rebuilding its index, then links are traversable both ways", () => {
    // Given
    const nodes = structuredClone(artifacts);
    // When
    const result = trace(nodes, "metric", "impact");
    // Then
    assert.ok(
      ["code", "contract", "scenario", "requirement"].every((n) =>
        result.includes(n),
      ),
    );
    assert.ok(trace(nodes, "code", "inputs").includes("metric"));
  });
  it("P04-06 Given a partial Git edit, when the index is inspected, then hooks and unrelated changes are preserved", () => {
    // Given
    const { checkout } = setup();
    git(checkout, "init", "--template=", "-q");
    const hook = join(checkout, ".git/hooks/pre-commit");
    mkdirSync(join(checkout, ".git/hooks"));
    writeFileSync(hook, "existing");
    git(checkout, "add", range.path);
    writeFileSync(join(checkout, range.path), "second");
    // When
    const result = staged(checkout);
    // Then
    assert.equal(result[0].blob.toString(), "first");
    assert.equal(readFileSync(hook, "utf8"), "existing");
    assert.equal(readFileSync(join(checkout, range.path), "utf8"), "second");
  });
  it("P04-07 Given a compile failure, when checking regression evidence, then no behavioral red is credited", () => {
    // Given
    const rows = structuredClone(tests);
    rows[0].outcome = "compile";
    // When
    const result = behavioralRed(rows);
    // Then
    assert.equal(result, false);
  });
  it("P04-08 Given a lost lease, when the first host writes late, then no transition is appended", () => {
    // Given
    const f = setup(),
      t = f.start();
    f.tick();
    f.w.claim("root", other, 15);
    const count = f.w.history("root").length;
    // When
    const result = f.w.apply(t, advance);
    // Then
    assert.deepEqual(result, held);
    assert.equal(f.w.history("root").length, count);
  });
  it("P04-09 Given an uncertain attempt, when another host takes over, then reconciliation precedes further attempts", () => {
    // Given
    const f = setup(),
      t = f.run();
    f.w.apply(t, request("prior"));
    f.tick();
    const token = f.open().claim("root", other, 15).ticket;
    // When
    const result = f.w.apply(token, request("again"));
    // Then
    assert.deepEqual(result, held);
    const next = f.w.apply(token, {
      type: "reconcile",
      outcome: "confirmed",
      attempt: "prior",
      proof,
      milestone: null,
    });
    assert.equal(f.w.apply(next.ticket, request("again")).status, "active");
  });
  it("P04-10 Given a frozen AI metric, when a threshold changes, then its prior value survives", () => {
    // Given
    const f = setup();
    const spec = {
      version: 1,
      owner: "team",
      job: "search",
      user: "reader",
      failure: "empty",
      explanations: ["index"],
      observations: ["note"],
      harms: ["lost"],
      population: "all",
      period: "week",
      languages: ["en"],
      excluded: ["bots"],
      criticalSlices: ["new"],
      baseline: a,
      candidate: b,
      failures: ["empty"],
      metric: "recall",
      direction: "higher",
      threshold: 0.9,
      tolerance: 0,
      minimumPerSlice: 5,
      repetitions: 3,
      budget: 15,
      uncertainty: "interval",
      stop: "fixed",
      missing: "hold",
      adjudicator: "owner",
      expires: 800,
    };
    f.plan.evaluation = spec;
    const t = f.start();
    spec.threshold = 0.1;
    f.live.set("root", planPin(f.plan));
    // When
    const result = f.w.apply(t, advance);
    // Then
    assert.deepEqual(result, held);
    assert.equal(f.w.history("root")[0].state.plan.evaluation.threshold, 0.9);
  });
  it("P04-11 Given ambiguous intent, when trusted reviewers disagree, then specification is reopened", () => {
    // Given
    const f = setup(),
      t = f.run();
    // When
    const result = f.w.apply(t, { type: "ambiguous", proof });
    // Then
    assert.equal(result.stage, "specification");
    assert.equal(result.status, "rejected");
  });
  it("P04-12 Given a novel observation, when recorded before taxonomy, then its original note reference survives", () => {
    // Given
    const f = setup(),
      t = f.start();
    f.w.apply(t, { type: "observe", note: "opaque-note" });
    // When
    const result = f.w.history("root").at(-1).event;
    // Then
    assert.equal(result.note, "opaque-note");
    assert.equal(result.category, undefined);
  });
  it("P04-13 Given a protected move target, when dispatch is requested, then no move is reserved", () => {
    // Given
    const f = setup(),
      destination = "auth.ts";
    f.plan.grants.push({ ...f.plan.grants[2], path: destination });
    const t = f.run();
    // When
    const result = f.w.apply(t, request("move", "move", { destination }));
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-14 Given a consumed deletion allowance, when a second removal is requested, then it is denied", () => {
    // Given
    const f = setup(),
      t = f.attempt(f.run(), "first", null, "delete");
    // When
    const result = f.w.apply(t, request("again", "delete"));
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-15 Given repeated zero cost failures, when a new attempt ID is used, then the stall persists", () => {
    // Given
    const f = setup(),
      t = f.attempt(f.attempt(f.run(), "x"), "y");
    // When
    const result = f.w.apply(t, request("z"));
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-16 Given alternating tools, when neither makes progress, then work stops", () => {
    // Given
    const f = setup(),
      t = f.attempt(f.attempt(f.run(), "x"), "y", null, "test", {
        operation: "lint",
      });
    // When
    const result = f.w.apply(t, request("z"));
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-17 Given a resumed child, when it requests more work, then it inherits parent counters", () => {
    // Given
    const f = setup();
    f.attempt(f.run(), "first", null, "delete");
    const child = { ...f.plan, parent: "root", task: "child" };
    const t = f.run(child);
    f.w.apply(t, { type: "interrupt" });
    const next = f.open().claim("child", other, 20);
    // When
    const result = f.w.apply(next.ticket, request("more", "delete"));
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-18 Given an unlinked change, when evaluating green evidence, then its promotion is held", () => {
    // Given
    const f = setup(),
      t = f.run();
    // When
    const result = f.w.apply(t, {
      ...advance,
      tests,
      ranges: [{ ...range, criterion: "unapproved" }],
    });
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-19 Given mixed edits, when attribution lacks a witness, then origin stays unknown", () => {
    // Given
    const edit = { ...range };
    // When
    const result = lineage(edit);
    // Then
    assert.equal(result.origin, "unknown");
  });
  it("P04-20 Given an oscillating check, when it repeats a prior pass, then it cannot reset progress", () => {
    // Given
    const f = setup(),
      t = f.attempt(
        f.attempt(f.attempt(f.run(), "x", "green"), "y"),
        "z",
        "green",
      );
    // When
    const result = f.w.apply(t, request("four"));
    // Then
    assert.deepEqual(result, held);
  });
});
describe("workflow cases from 21", () => {
  it("P04-21 Given a substituted checkout, when opening its existing journal, then a new root cannot inherit authority", () => {
    // Given
    const f = setup();
    f.start();
    renameSync(f.checkout, f.checkout + "-old");
    mkdirSync(f.checkout);
    // When
    const result = () => f.open();
    // Then
    assert.throws(result);
  });
  it("P04-22 Given a parent phase ceiling, when a child starts with a fresh ID, then inherited phase usage still counts", () => {
    // Given
    const f = setup();
    f.plan.phaseLimits.attempts = 1;
    f.attempt(f.run(), "x");
    const t = f.run({
      ...f.plan,
      parent: "root",
      task: "child",
      phaseLimits: limits,
    });
    // When
    const result = f.w.apply(t, request("y"));
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-23 Given a dangling link, when validating the graph, then planning is withheld", () => {
    // Given
    const f = setup();
    f.plan.artifacts[1].depends[0].digest = b;
    f.live.set("root", planPin(f.plan));
    // When
    const result = f.w.start(f.plan);
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-24 Given an aliased source, when reserving access, then a linked target is withheld", () => {
    // Given
    const f = setup();
    const p = join(f.checkout, range.path);
    renameSync(p, p + "-copy");
    symlinkSync(p + "-copy", p);
    const t = f.run();
    // When
    const result = f.w.apply(t, request("x"));
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-25 Given a different scenario in the same change, when only one regression cycle was witnessed, then evidence is incomplete", () => {
    // Given
    const f = setup();
    f.plan.artifacts.push({ ...artifacts[8], id: "second" });
    const t = f.run();
    // When
    const result = f.w.apply(t, {
      ...advance,
      tests,
      ranges: [range, { ...range, scenario: "second" }],
    });
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-26 Given a stale specification, when its owner rejects that revision, then a new plan can be pinned", () => {
    // Given
    const f = setup(),
      t = f.run();
    f.plan.spec = b;
    f.plan.revision++;
    f.live.set("root", planPin(f.plan));
    // When
    const result = f.w.start(f.plan);
    // Then
    assert.equal(result.status, "active");
    assert.equal(result.stage, "discovery");
    assert.equal(result.review, "pending");
    assert.deepEqual(f.w.apply(t, advance), held);
  });
  it("P04-27 Given a verifier returning a promise, when accessing a signed transition, then a pending value cannot grant access", () => {
    // Given
    const f = setup(),
      t = f.start();
    const w = openWorkflow({
      directory: join(f.temp, "receipts"),
      checkout: f.checkout,
      current: (id) => f.live.get(id),
      now: () => 100,
      verify: async () => false,
    });
    cleanup.push(() => w.close());
    // When
    const result = w.apply(t, advance);
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-28 Given a recorded skip with invalid proof, when used at baseline, then the transition fails", () => {
    // Given
    const f = setup(),
      t = f.w.apply(f.w.apply(f.start(), advance).ticket, advance).ticket;
    // When
    const result = f.w.apply(t, {
      ...advance,
      choice: "skip",
      proof: { signer: "other", receipt: a },
    });
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-29 Given two identical inherited issues, when another is introduced, then multiplicity is preserved", () => {
    // Given
    const old = ["rule", "rule"];
    // When
    const result = incrementalDebt(old, [...old, "rule"]);
    // Then
    assert.deepEqual(result, {
      retained: old,
      introduced: ["rule"],
      resolved: [],
    });
  });
});
describe("workflow cases from 30", () => {
  it("P04-30 Given changed authority and an unknown effect, when independently reconciled, then only a new revision can start", () => {
    // Given
    const f = setup(),
      t = f.run();
    f.w.apply(t, request("prior"));
    f.plan.revision++;
    f.live.set("root", planPin(f.plan));
    assert.deepEqual(f.w.start(f.plan), held);
    // When
    const result = f.w.recover("root", "prior", "confirmed", proof);
    // Then
    assert.equal(result.status, "rejected");
    assert.equal(f.w.start(f.plan).stage, "discovery");
  });
  it("P04-31 Given a linked Git worktree, when staged changes are inspected, then the main index stays separate", () => {
    // Given
    const { temp, checkout } = setup();
    git(checkout, "init", "--template=", "-q");
    git(
      checkout,
      "-c",
      "user.email=author@example.invalid",
      "-c",
      "user.name=Example",
      "commit",
      "--allow-empty",
      "-qm",
      "Fixture",
    );
    const linked = join(temp, "linked");
    git(checkout, "worktree", "add", "--quiet", "--detach", linked);
    writeFileSync(join(linked, "change"), "linked");
    git(linked, "add", "change");
    // When
    const result = staged(linked);
    // Then
    assert.equal(result[0].blob.toString(), "linked");
    assert.deepEqual(staged(checkout), []);
  });
  it("P04-32 Given a cancelled run, when a host tries to reacquire it, then it stays closed", () => {
    // Given
    const f = setup(),
      t = f.start();
    f.w.apply(t, { type: "cancel" });
    f.tick();
    // When
    const result = f.w.claim("root", other, 20);
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-34 Given a signed verification without governance checks, when advancing, then a review skip cannot replace them", () => {
    // Given
    const f = setup();
    const ticket = f.run(f.plan, "skip");
    const step = f.w.apply(ticket, { ...advance, tests, ranges: [range] });
    // When
    const checks = controls(f.plan).filter(
      (c) =>
        ![
          "registration",
          "architecture",
          "design-patterns",
          "documentation",
        ].includes(c),
    );
    // Then
    assert.deepEqual(f.w.apply(step.ticket, { ...advance, checks }), held);
  });
  it("P04-33 Given a cyclic graph, when indexing requirements, then no result is accepted", () => {
    // Given
    const nodes = structuredClone(artifacts);
    nodes[0].depends.push({ id: "code", digest: a });
    // When
    const result = () => trace(nodes, "problem", "impact");
    // Then
    assert.throws(result);
  });
});
describe("adapter continuity", () => {
  it("P08-34 Given three simulated adapters, when a task changes hands twice, then one plan remains current and both old leases expire", () => {
    // Given
    const f = setup(),
      handles = [f.w, f.open(), f.open()];
    f.live.set("root", planPin(f.plan));
    assert.equal(f.w.start(f.plan).status, "active");
    const claim = (i, host) =>
      handles[i].claim("root", { host, run: host, model: null }, 15);
    const first = claim(0, "claude");
    handles[0].apply(first.ticket, { type: "interrupt" });
    const second = claim(1, "codex");
    handles[1].apply(second.ticket, { type: "interrupt" });
    // When
    const result = claim(2, "antigravity");
    // Then
    assert.equal(result.stage, first.stage);
    assert.deepEqual(handles[0].apply(first.ticket, advance), held);
    assert.deepEqual(handles[1].apply(second.ticket, advance), held);
    assert.equal(handles[2].apply(result.ticket, advance).status, "active");
  });
});
