import { simulatedExperience } from "../scripts/refinement-fixture.mjs";
import { createHash } from "node:crypto";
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
  openAudit,
  comparisonPin,
  compareFeatures,
  openWorkflow,
  trace,
  controls,
  behavioralRed,
  covered,
  lineage,
  staged,
  incrementalDebt,
  specialistPlan,
} from "../dist/index.js";
import { simulatedRefinement } from "../scripts/refinement-fixture.mjs";
const experienceRoles = ["ux", "design-system", "accessibility", "i18n"];
const refinementRoles = [
  "product",
  "technology",
  "engineering",
  ...experienceRoles,
];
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
function setup({
  attest = () => true,
  proofCurrent = () => true,
  refinement,
  enqueue,
  currentReview = () => true,
  changeRows = (rows) => rows,
  onCurrent,
} = {}) {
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
  const open = (extensions = {}) => {
    const handle = openWorkflow({
      ...extensions,
      directory,
      checkout,
      refinement,
      review: {
        enqueue,
        // Synthetic evidence restricted to this local workflow simulation.
        specialists: (binding, stage) =>
          changeRows(
            specialistPlan
              .slice(0, stage === "verification" ? -1 : undefined)
              .map(({ role }) => ({
                ...binding,
                role,
                ...simulatedExperience(role, binding.revision),
                reviewer: "simulated-" + role,
                context: createHash("sha256")
                  .update(role + " context")
                  .digest("hex"),
                receipt: createHash("sha256")
                  .update(role + " receipt")
                  .digest("hex"),
                output: createHash("sha256")
                  .update(role + " output")
                  .digest("hex"),
                start: role === "integration" ? 3 : 1,
                end: role === "integration" ? 4 : 2,
                result: "pass",
              })),
            stage,
          ),
        attestSpecialist: (row) =>
          currentReview() && row.reviewer === "simulated-" + row.role,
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
        available: true,
        attest,
      },
      now: () => now,
      current: (id) => {
        onCurrent?.();
        return live.get(id);
      },
      verify: (binding, p) =>
        proofCurrent() &&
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
    const spec = evaluationPlan();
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

describe("Automatic specialist handoff", () => {
  it("P04-35 Given an implementation, when verification starts, then request ten reviews before integration", () => {
    // Given
    const f = setup();
    const ticket = f.run();
    // When
    const state = f.w.apply(ticket, { ...advance, tests, ranges: [range] });
    // Then
    assert.equal(state.stage, "verification");
    assert.deepEqual(
      state.assignments.map((a) => a.role),
      [
        "architecture",
        "documentation",
        "agent-guidance",
        "security",
        "qa",
        "platform",
        ...experienceRoles,
      ],
    );
    for (const job of state.assignments) {
      assert.equal(job.revision, f.plan.tree);
      assert.equal(job.pin, planPin(f.plan));
      assert.equal(job.task, f.plan.task);
      assert.equal(job.access, "read-only");
      assert.ok(job.context.length);
    }
  });
});

describe("Revision-bound specialist lifecycle", () => {
  it("P04-36 Given a trusted queue, when an implementation completes, then enqueue each context once after commit", () => {
    // Given
    const jobs = [];
    let missing = true,
      changed = false;
    const f = setup({
      changeRows(rows, stage) {
        if (missing) return rows.slice(1);
        if (changed && stage === "review") rows[0].output = "d".repeat(64);
        return rows;
      },
      enqueue: (job) => {
        const stage = f.w.history("root").at(-1).state.stage;
        jobs.push([stage, job.role, job.revision]);
        return true;
      },
    });
    const ticket = f.run();
    // When
    const event = { ...advance, tests, ranges: [range] };
    const state = f.w.apply(ticket, event);
    const retry = f.w.apply(ticket, event);
    const checks = { ...advance, checks: controls(f.plan) };
    const early = f.w.apply(state.ticket, checks);
    const beforeIntegration = jobs.slice();
    missing = false;
    const ready = f.w.apply(state.ticket, checks);
    const duplicate = f.w.apply(state.ticket, checks);
    changed = true;
    const replaced = f.w.apply(ready.ticket, {
      ...advance,
      choice: "approved",
    });
    // Then
    assert.deepEqual(retry, held);
    assert.deepEqual(early, held);
    assert.deepEqual(duplicate, held);
    assert.deepEqual(replaced, held);
    assert.deepEqual(
      beforeIntegration,
      specialistPlan
        .slice(0, -1)
        .map(({ role }) => ["verification", role, f.plan.tree]),
    );
    assert.deepEqual(
      ready.assignments.map((job) => job.role),
      ["integration"],
    );
    assert.equal(ready.handoff, "queued");
    assert.match(ready.assignments[0].inputs, /^[0-9a-f]{64}$/);
    assert.equal(
      ready.assignments[0].inputs,
      f.w.history("root").at(-1).event.integrationInputs,
    );
    assert.deepEqual(jobs, [
      ...beforeIntegration,
      ["review", "integration", f.plan.tree],
    ]);
    assert.equal(state.handoff, "queued");
  });
  it("P04-37 Given a resumed delivery, when a specialist receipt is revoked, then even a human waiver cannot release it", () => {
    // Given
    let current = true;
    const f = setup({ currentReview: () => current });
    f.plan.grants.push({
      stage: "delivery",
      action: "delete",
      path: range.path,
      criterion: range.criterion,
    });
    const ticket = f.run(f.plan, "skip");
    const implementation = f.w.apply(ticket, {
      ...advance,
      tests,
      ranges: [range],
    });
    const verified = f.w.apply(implementation.ticket, {
      ...advance,
      checks: controls(f.plan),
    });
    const reviewed = f.w.apply(verified.ticket, { ...advance, choice: "skip" });
    assert.equal(reviewed.stage, "delivery");
    const history = f.w.history("root");
    const deletion = request("remove", "delete");
    // When
    current = false;
    const resumed = f.open();
    const reservation = resumed.apply(reviewed.ticket, deletion);
    const outcome = resumed.apply(reviewed.ticket, advance);
    // Then
    assert.deepEqual(reservation, held);
    assert.deepEqual(outcome, held);
    assert.deepEqual(f.w.history("root"), history);
    current = true;
    const accepted = resumed.apply(reviewed.ticket, deletion);
    assert.equal(accepted.pending, "remove");
    assert.equal(
      f.w.history("root").at(-1).event.reviewDigest,
      history.at(-1).event.reviewDigest,
    );
  });

  it("P04-38 Given an uncertain handoff, when the host stops responding, then reconcile without retrying the assignment", () => {
    // Given
    const calls = [];
    const f = setup({
      enqueue: (job) => {
        calls.push(job.role);
        if (calls.length === 2) throw Error();
        return true;
      },
    });
    const ticket = f.run();
    // When
    const state = f.w.apply(ticket, { ...advance, tests, ranges: [range] });
    // Then
    assert.equal(state.handoff, "reconcile");
    assert.deepEqual(calls, ["architecture", "documentation"]);
    assert.equal(state.stage, "verification");
  });
  it("P04-39 Given an existing feature request, when discovery starts, then seven distinct read-only challengers receive its scope", () => {
    // Given
    const f = setup();
    f.plan.mode = "feature";
    f.live.set("root", planPin(f.plan));
    // When
    const state = f.w.start(f.plan);
    // Then
    assert.deepEqual(
      state.challenges.map((c) => c.role),
      refinementRoles,
    );
    assert.ok(
      state.challenges.every(
        (c) => c.access === "read-only" && c.pin === f.live.get("root"),
      ),
    );
  });
  it("P04-40 Given an explicit write grant, when feature discovery is still open, then the grant cannot start implementation", () => {
    // Given
    const f = setup({ refinement: simulatedRefinement() });
    f.plan.mode = "feature";
    f.plan.grants.forEach((g) => (g.stage = "discovery"));
    const t = f.start();
    // When
    const result = f.w.apply(t, request("early", "edit"));
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-41 Given a feature without independent discovery, when the host submits a generic proof, then specification remains blocked", () => {
    // Given
    const f = setup();
    f.plan.mode = "feature";
    const t = f.start();
    // When
    const state = f.w.apply(t, advance);
    // Then
    assert.deepEqual(state, held);
  });
  it("P04-42 Given a current comparison, when the owner chooses a viable alternative, then the journal binds the choice without the discussion", () => {
    // Given
    const f = setup({
      refinement: simulatedRefinement((s) => {
        s.choice = { kind: "select", option: "reserve" };
      }),
    });
    f.plan.mode = "feature";
    const t = f.start();
    // When
    const result = f.w.apply(t, advance);
    // Then
    assert.equal(result.stage, "specification");
    assert.match(f.w.history("root").at(-1).state.refinement, /^[a-f0-9]{64}$/);
    assert.ok(!JSON.stringify(f.w.history("root")).includes("stock"));
  });
  it("P04-43 Given a changed outcome, when an old recommendation is reused, then the choice is stale", () => {
    // Given
    const f = setup({
      refinement: simulatedRefinement((s) => {
        s.comparison.outcome = "Keep stock available until checkout";
      }),
    });
    f.plan.mode = "feature";
    const t = f.start();
    // When
    const result = f.w.apply(t, advance);
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-44 Given a resumed feature, when a decision is revoked before a write, then the operation stays blocked", () => {
    // Given
    let live = true;
    const f = setup({
      refinement: { ...simulatedRefinement(), attest: () => live },
    });
    f.plan.mode = "feature";
    const t = f.run();
    // When
    live = false;
    const result = f.open().apply(t, request("late", "edit"));
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-45 Given two roles with one reviewer, when a feature advances, then repeated identity cannot count twice", () => {
    // Given
    const f = setup({
      refinement: simulatedRefinement((s) => {
        s.reports[1].reviewer = s.reports[0].reviewer;
      }),
    });
    f.plan.mode = "feature";
    const t = f.start();
    // When
    const result = f.w.apply(t, advance);
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-46 Given silence after a recommendation, when the feature advances, then the engine requires an explicit choice", () => {
    // Given
    const f = setup({
      refinement: simulatedRefinement((s) => {
        delete s.choice;
      }),
    });
    f.plan.mode = "feature";
    const t = f.start();
    // When
    const result = f.w.apply(t, advance);
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-47 Given a photo editor with a local constraint, when a remote option leads every ranking, then only local flows are eligible", () => {
    // Given
    const draft = mediaComparison();
    draft.options[1].processing = "remote";
    draft.critiques.forEach((c) => (c.order = ["reference", "direct"]));
    // When
    const result = compareFeatures(draft);
    // Then
    assert.equal(result.recommended, "direct");
    assert.deepEqual(result.excluded, ["reference"]);
  });
  it("P04-48 Given repeated appearances in a long clip, when specialists favor a local reference, then the preferred interaction changes", () => {
    // Given
    const draft = mediaComparison();
    const initial = compareFeatures(draft);
    draft.outcome = "Find repeated appearances across many cuts";
    draft.critiques.slice(0, 4).forEach((c) => c.order.reverse());
    // When
    const result = compareFeatures(draft);
    // Then
    assert.equal(initial.recommended, "direct");
    assert.equal(result.recommended, "reference");
  });
  it("P04-49 Given an unresolved product constraint, when a recommendation is delegated, then a material question holds the decision", () => {
    // Given
    const f = setup({
      refinement: simulatedRefinement((s) => {
        s.comparison.question = "When do we promise the final item?";
        s.comparisonPin = comparisonPin(s.comparison);
      }),
    });
    f.plan.mode = "feature";
    const t = f.start();
    // When
    const result = f.w.apply(t, advance);
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-50 Given an approved discovery queue, when a feature starts, then all roles are requested only once across a resumed claim", () => {
    // Given
    const jobs = [];
    const f = setup({
      refinement: {
        ...simulatedRefinement(),
        enqueue(job) {
          jobs.push(job);
          return true;
        },
      },
    });
    f.plan.mode = "feature";
    f.live.set("root", planPin(f.plan));
    // When
    const state = f.w.start(f.plan);
    f.open().claim("root", identity, 20);
    // Then
    assert.equal(state.discoveryHandoff, "queued");
    assert.deepEqual(jobs, state.challenges);
    assert.equal(jobs.length, refinementRoles.length);
  });
  it("P04-51 Given competing rankings, when all feasible options tie, then no default wins by array order", () => {
    // Given
    const draft = mediaComparison();
    draft.options.push({
      ...draft.options[0],
      id: "all",
      approach: "Keep every face hidden",
    });
    draft.critiques.forEach((c, i) => {
      const ids = ["all", "reference", "direct"];
      // A cyclic trio and two opposing pairs give each option the same score.
      c.order =
        i < 3
          ? ids.slice(i).concat(ids.slice(0, i))
          : i % 2
            ? ids
            : ids.reverse();
    });
    // When
    const result = compareFeatures(draft);
    // Then
    assert.equal(result.recommended, null);
    assert.deepEqual(
      result.ranking.map(({ rankSum }) => rankSum),
      [14, 14, 14],
    );
  });
  it("P04-52 Given a verified constraint, when the owner selects an excluded option, then the feature cannot advance", () => {
    // Given
    const f = setup({
      refinement: simulatedRefinement((s) => {
        s.comparison.options[1].constraint = "No inventory holds allowed";
        s.comparisonPin = comparisonPin(s.comparison);
        s.choice = { kind: "select", option: "reserve" };
      }),
    });
    f.plan.mode = "feature";
    const t = f.start();
    // When
    const result = f.w.apply(t, advance);
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-53 Given evidence withdrawn during verification, when discovery advances, then the transaction leaves no accepted decision", () => {
    // Given
    let reads = 0;
    const f = setup({
      refinement: { ...simulatedRefinement(), attest: () => ++reads === 1 },
    });
    f.plan.mode = "feature";
    const t = f.start();
    // When
    const result = f.w.apply(t, advance);
    // Then
    assert.deepEqual(result, held);
    assert.equal(f.w.history("root").at(-1).state.stage, "discovery");
  });
  it("P04-54 Given a feature with a repair subtask, when the parent decision is withdrawn, then the subtask cannot reach baseline", () => {
    // Given
    let current = true;
    const f = setup({
      refinement: { ...simulatedRefinement(), attest: () => current },
    });
    f.plan.mode = "feature";
    const parent = f.w.apply(f.start(), advance);
    assert.equal(parent.stage, "specification");
    assert.equal(f.w.apply(parent.ticket, advance).stage, "baseline");
    const child = f.start({
      ...f.plan,
      mode: "fix",
      task: "child",
      parent: "root",
    });
    const state = f.w.apply(child, advance);
    assert.equal(state.stage, "specification");
    // When
    current = false;
    const result = f.w.apply(state.ticket, advance);
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-55 Given a shared concern and a verified exclusion, when roles rank the remaining path, then agreement is valid", () => {
    // Given
    const draft = mediaComparison();
    draft.options[1].constraint = "No extra photos allowed";
    draft.critiques.forEach((c) => {
      c.order = ["direct"];
      c.objection = "Manual selection can be repetitive";
    });
    // When
    const result = compareFeatures(draft);
    // Then
    assert.equal(result.recommended, "direct");
  });
  it("P04-56 Given a cancellation during discovery handoff, when one agent accepts, then the remaining agents receive nothing", () => {
    // Given
    const jobs = [];
    const f = setup({
      refinement: {
        ...simulatedRefinement(),
        enqueue(job) {
          jobs.push(job.role);
          const t = f.w.claim("root", identity, 20).ticket;
          f.w.apply(t, { type: "cancel" });
          return true;
        },
      },
    });
    f.plan.mode = "feature";
    f.live.set("root", planPin(f.plan));
    // When
    const result = f.w.start(f.plan);
    // Then
    assert.deepEqual(jobs, ["product"]);
    assert.equal(result.discoveryHandoff, "reconcile");
    assert.equal(f.w.history("root").at(-1).state.status, "cancelled");
  });
  it("P04-57 Given a current review, when the final proof check withdraws a specialist receipt, then delivery stays blocked", () => {
    // Given
    let current = true,
      withdraw = false,
      checksUntilRevocation = 0;
    const f = setup({
      currentReview: () => current,
      onCurrent() {
        if (checksUntilRevocation && --checksUntilRevocation === 0)
          current = false;
      },
      proofCurrent() {
        if (withdraw) current = false;
        return true;
      },
    });
    for (const stage of ["delivery", "observation", "learning"])
      f.plan.grants.push({
        stage,
        action: "edit",
        path: range.path,
        criterion: range.criterion,
      });
    const result = f.w.apply(f.run(), { ...advance, tests, ranges: [range] });
    const verified = f.w.apply(result.ticket, {
      ...advance,
      checks: controls(f.plan),
    });
    const reviewed = f.w.apply(verified.ticket, {
      ...advance,
      choice: "approved",
    });
    assert.equal(reviewed.stage, "delivery");
    // When
    checksUntilRevocation = 2;
    const reservation = f.w.apply(reviewed.ticket, request("write", "edit"));
    assert.equal(current, false);
    current = true;
    withdraw = true;
    const outcome = f.w.apply(reviewed.ticket, advance);
    // Then
    assert.deepEqual(reservation, held);
    assert.deepEqual(outcome, held);
    assert.equal(f.w.history("root").at(-1).state.stage, "delivery");
    withdraw = false;
    current = true;
    const observed = f.w.apply(reviewed.ticket, advance);
    current = false;
    assert.deepEqual(
      f.w.apply(observed.ticket, request("observe", "edit")),
      held,
    );
    assert.deepEqual(f.w.apply(observed.ticket, advance), held);
    current = true;
    const learned = f.w.apply(observed.ticket, advance);
    assert.equal(learned.stage, "learning");
    current = false;
    assert.deepEqual(f.w.apply(learned.ticket, request("learn", "edit")), held);
    assert.deepEqual(f.w.apply(learned.ticket, advance), held);
    current = true;
    assert.equal(f.w.apply(learned.ticket, advance).stage, "complete");
  });
  it("P04-58 Given an agreed direction without an MVP, when the host skips scope planning, then discovery succeeds but baseline stays blocked", () => {
    // Given
    const f = setup({
      refinement: simulatedRefinement(undefined, (s) => {
        delete s.mvp;
      }),
    });
    f.plan.mode = "feature";
    const state = f.w.apply(f.start(), advance);
    // When
    const result = f.w.apply(state.ticket, advance);
    // Then
    assert.equal(state.stage, "specification");
    assert.deepEqual(result, held);
  });
  it("P04-59 Given a selected feature, when specification begins, then planning requests an early prototype offer", () => {
    // Given
    const f = setup({ refinement: simulatedRefinement() });
    f.plan.mode = "feature";
    const t = f.start();
    // When
    const state = f.w.apply(t, advance);
    // Then
    assert.equal(state.prototypeOffer?.required, true);
    assert.equal(
      state.prototypeOffer?.decision,
      f.w.history("root").at(-1).state.refinement,
    );
  });
  it("P04-60 Given no prototype offer, when a feature leaves planning, then baseline is blocked", () => {
    // Given
    const f = setup({
      refinement: { ...simulatedRefinement(), planning: undefined },
    });
    f.plan.mode = "feature";
    const state = f.w.apply(f.start(), advance);
    // When
    const result = f.w.apply(state.ticket, advance);
    // Then
    assert.deepEqual(result, held);
    assert.equal(f.w.history("root").at(-1).state.stage, "specification");
  });
  it("P04-61 Given an accepted offer awaiting feedback, when the host requests execution, then an invitation cannot count as validation", () => {
    // Given
    const f = setup({
      refinement: simulatedRefinement(undefined, (s) => {
        s.response = { kind: "accepted" };
      }),
    });
    f.plan.mode = "feature";
    const state = f.w.apply(f.start(), advance);
    // When
    const result = f.w.apply(state.ticket, advance);
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-62 Given a validated service prototype, when planning ends, then baseline binds the reviewed simulation without storing its contents", () => {
    // Given
    const f = setup({
      refinement: simulatedRefinement(undefined, (s) => {
        s.response = { kind: "validated", artifact: a, feedback: b };
      }),
    });
    f.plan.mode = "feature";
    const state = f.w.apply(f.start(), advance);
    // When
    const result = f.w.apply(state.ticket, advance);
    // Then
    assert.equal(result.stage, "baseline");
    assert.match(
      f.w.history("root").at(-1).state.planningDecision,
      /^[a-f0-9]{64}$/,
    );
    assert.ok(!JSON.stringify(f.w.history("root")).includes("buyers"));
  });
  it("P04-63 Given an explicit decline, when a feature completes planning, then no prototype artifact is required", () => {
    // Given
    const f = setup({ refinement: simulatedRefinement() });
    f.plan.mode = "feature";
    const state = f.w.apply(f.start(), advance);
    // When
    const result = f.w.apply(state.ticket, advance);
    // Then
    assert.equal(result.stage, "baseline");
  });
  it("P04-64 Given an earlier decline, when the prototype offer changes on resume, then the earlier decision cannot authorize edits", () => {
    // Given
    let changed = false;
    const f = setup({
      refinement: simulatedRefinement(undefined, (s) => {
        if (changed) s.offer.scenario = "Try a different journey";
      }),
    });
    f.plan.mode = "feature";
    const t = f.run();
    // When
    changed = true;
    const result = f.open().apply(t, request("early", "edit"));
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-65 Given a specification write grant, when planning is still open, then a prototype offer cannot authorize production edits", () => {
    // Given
    const f = setup({ refinement: simulatedRefinement() });
    f.plan.mode = "feature";
    f.plan.grants.forEach((g) => (g.stage = "specification"));
    const state = f.w.apply(f.start(), advance);
    // When
    const result = f.w.apply(state.ticket, request("early", "edit"));
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-66 Given a chosen masking interaction, when planning starts, then specialists can propose photos first and defer video", () => {
    // Given
    const jobs = [];
    const refinement = simulatedRefinement(
      (s) => {
        s.comparison = mediaComparison();
        s.comparisonPin = comparisonPin(s.comparison);
      },
      (s) => {
        s.experience = {
          surface: "ui",
          website: {
            kind: "non-web",
            inventory: "2".repeat(64),
            reason: "Standalone native editor without web consumers.",
          },
          journey: "Protect faces and review the saved copy.",
          adaptation: "Preserve masks through orientation and input changes.",
          system: "Use local semantic tokens in both themes.",
          accessibility: "Keyboard correction and screen reader review.",
          locales: "Test translated and expanded instructions.",
          acceptance: "a".repeat(64),
        };
        s.mvp.first = "Export a corrected photo locally";
        s.mvp.safeguards = "Hide by default and require review";
        s.mvp.success = "No unintended exposure after export";
        s.mvp.expansion = {
          later: "Video support",
          when: "Repeated clips are common",
        };
        s.offer = {
          format: "interactive",
          scenario: "Select a face in a synthetic group photo",
          question: "Which face stays visible?",
          synthetic: true,
        };
        const probes = [
          [
            "Can photos alone cover the job?",
            "Measure successful local photo exports",
          ],
          ["Can we omit tracking?", "Use a single still image"],
          [
            "Can we verify every exported region?",
            "Compare decoded pixels to the reviewed preview",
          ],
          [
            "Can users recover from a wrong selection?",
            "Offer undo and require fresh review",
          ],
          [
            "Do selection states remain clear across themes?",
            "Compare masked and visible states in both themes",
          ],
          [
            "Can a keyboard user select a face?",
            "Test focus, toggles and announced state in the list",
          ],
          [
            "Can translated labels hide the controls?",
            "Test long labels in a narrow right-to-left layout",
          ],
        ];
        s.reports.forEach((item, i) => {
          [item.challenge, item.response] = probes[i];
        });
      },
    );
    const f = setup({
      refinement: {
        ...refinement,
        enqueue(job) {
          jobs.push(job);
          return true;
        },
      },
    });
    f.plan.mode = "feature";
    const state = f.w.apply(f.start(), advance);
    // When
    const result = f.w.apply(state.ticket, advance);
    // Then
    assert.equal(result.stage, "baseline");
    assert.equal(state.planningHandoff, "queued");
    assert.deepEqual(
      jobs.map(({ phase, role }) => [phase, role]),
      ["discovery", "specification"].flatMap((phase) =>
        refinementRoles.map((role) => [phase, role]),
      ),
    );
    const planning = jobs.slice(refinementRoles.length);
    assert.ok(
      planning.every((j) => j.decision === state.prototypeOffer.decision),
    );
    assert.equal(
      new Set(planning.map((j) => j.focus)).size,
      refinementRoles.length,
    );
  });
  it("P04-67 Given a small self-contained feature, when nothing is deferred, then planning needs no invented expansion", () => {
    // Given
    const f = setup({
      refinement: simulatedRefinement(undefined, (s) => {
        s.mvp.expansion = null;
      }),
    });
    f.plan.mode = "feature";
    const state = f.w.apply(f.start(), advance);
    // When
    const result = f.w.apply(state.ticket, advance);
    // Then
    assert.equal(result.stage, "baseline");
  });
  it("P04-68 Given a completed prototype, when a planning challenger is missing, then the MVP cannot pass on a demonstration alone", () => {
    // Given
    const f = setup({
      refinement: simulatedRefinement(undefined, (s) => {
        s.reports.pop();
        s.response = { kind: "validated", artifact: a, feedback: b };
      }),
    });
    f.plan.mode = "feature";
    const state = f.w.apply(f.start(), advance);
    // When
    const result = f.w.apply(state.ticket, advance);
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-69 Given a prototype decision for a different feature, when the receipt is replayed, then the current plan stays open", () => {
    // Given
    const f = setup({
      refinement: simulatedRefinement(undefined, (s) => {
        s.decision = a;
      }),
    });
    f.plan.mode = "feature";
    const state = f.w.apply(f.start(), advance);
    // When
    const result = f.w.apply(state.ticket, advance);
    // Then
    assert.deepEqual(result, held);
  });
  it("P04-70 Given a superseded parent on the same tree, when an earlier child reserves a read, then the new budget stays free", () => {
    // Given
    const f = setup();
    f.plan.grants = [
      {
        stage: "discovery",
        action: "read",
        path: range.path,
        criterion: range.criterion,
      },
    ];
    f.start();
    const child = f.start({ ...f.plan, parent: "root", task: "child" });
    const current = f.start({ ...f.plan, revision: 2 });
    // When
    const result = f.w.apply(child, request("old", "read"));
    // Then
    assert.deepEqual(result, held);
    assert.equal(f.w.apply(current, request("new", "read")).pending, "new");
  });
  it("P04-71 Given a stateful review provider, when it reads its own attestation policy, then verification keeps the provider context", () => {
    // Given
    const f = setup({
      attest() {
        return this.available;
      },
    });
    const done = f.w.apply(f.run(), { ...advance, tests, ranges: [range] });
    const verified = f.w.apply(done.ticket, {
      ...advance,
      checks: controls(f.plan),
    });
    // When
    const reviewed = f.w.apply(verified.ticket, {
      ...advance,
      choice: "approved",
    });
    // Then
    assert.equal(reviewed.stage, "delivery");
  });
  it("P04-72 Given revoked discovery evidence, when a planning assignment is acknowledged, then remaining dispatch stops for reconciliation", () => {
    // Given
    const calls = [];
    let active = true;
    const f = setup({
      refinement: {
        ...simulatedRefinement(),
        attest: () => active,
        enqueue(job) {
          if (job.phase === "specification") {
            calls.push(job.role);
            active = false;
          }
          return true;
        },
      },
    });
    f.plan.mode = "feature";
    const t = f.start();
    // When
    const result = f.w.apply(t, advance);
    // Then
    assert.equal(result.planningHandoff, "reconcile");
    assert.deepEqual(calls, ["product"]);
  });
});
function mediaComparison() {
  return {
    audience: "Teachers",
    outcome: "Share a group photo while hiding bystanders",
    localOnly: true,
    question: null,
    options: [
      {
        id: "direct",
        approach: "Select permitted faces on the image",
        cost: "Repeat selections across cuts",
        processing: "local",
        data: "Session masks only",
        experiment: "Time correct exports",
        reconsider: "Repeated selections dominate",
        constraint: null,
      },
      {
        id: "reference",
        approach: "Suggest matches using a reference photo",
        cost: "Extra photo and confirmation",
        processing: "local",
        data: "Discard reference after the session",
        experiment: "Measure false suggestions",
        reconsider: "Extra input slows completion",
        constraint: null,
      },
    ],
    critiques: [
      {
        role: "product",
        objection: "Manual selection can be repetitive",
        reconsider: "Repeated input takes longer than a reference",
        response: "Test short and long clips",
        order: ["direct", "reference"],
      },
      {
        role: "technology",
        objection: "Matching can fail on occlusion",
        reconsider: "Local suggestions survive occlusions reliably",
        response: "Keep uncertain regions hidden",
        order: ["direct", "reference"],
      },
      {
        role: "engineering",
        objection: "Selection may exclude keyboard users",
        reconsider: "Keyboard users cannot complete the flow",
        response: "Provide a keyboard list",
        order: ["direct", "reference"],
      },
      {
        role: "ux",
        objection: "An unintended reveal could be hard to undo",
        reconsider: "A reference makes correction faster",
        response: "Test undo and a required preview",
        order: ["direct", "reference"],
      },
      {
        role: "design-system",
        objection: "Color alone can obscure selection",
        reconsider: "Visible labels cannot fit the existing component",
        response: "Pair the state icon with an explicit label",
        order: ["direct", "reference"],
      },
      {
        role: "accessibility",
        objection: "A pointer-only canvas prevents independent navigation",
        reconsider: "A list still leaves the selection ambiguous",
        response: "Test named region toggles and announced state",
        order: ["direct", "reference"],
      },
      {
        role: "i18n",
        objection: "Translated action labels may cover the photo",
        reconsider: "Long labels obstruct direct selection",
        response: "Keep labels outside the preview and test reflow",
        order: ["direct", "reference"],
      },
    ],
  };
}

describe("Local handoff", () => {
  it("P04-73 Given an unresolved operation, when a different host reopens the workflow, then the next action is reconciliation", () => {
    // Given
    const f = setup();
    f.w.apply(f.run(), request("attempt"));
    f.tick();
    // When
    const view = f.open().resume("root");
    // Then
    assert.equal(view.next, "reconcile");
    assert.equal(view.stage, "implementation");
    assert.equal(view.authorized, false);
    assert.ok(!JSON.stringify(view).includes(range.path));
  });
  it("P04-74 Given a changed plan, when the checkout is reopened, then prior progress cannot authorize a handoff", () => {
    // Given
    const f = setup();
    f.run();
    f.live.clear();
    // When
    const view = f.open().resume("root");
    // Then
    assert.deepEqual(view, held);
  });
});

function traceFixture() {
  const f = setup();
  const directory = join(f.temp, "audit");
  mkdirSync(directory, { mode: 0o700 });
  let now = 100,
    active = true;
  const scope = { task: "root", pin: planPin(f.plan), run: "one" };
  const open = (overrides = {}) => {
    const log = openAudit({
      directory,
      checkout: f.checkout,
      ...scope,
      current: () => active,
      now: () => now,
      ...overrides,
    });
    cleanup.push(() => log.close());
    return log;
  };
  const log = open();
  const record = (sequence) =>
    log.record({ ...scope, sequence, type: "advance", stage: "specification" });
  return {
    log,
    open,
    record,
    f,
    scope,
    tick: (n) => (now += n),
    revoke: () => (active = false),
  };
}
describe("Local diagnostic windows", () => {
  it("P04-75 Given no capture grant, when a task advances, then diagnostic events stay off", () => {
    // Given
    const t = traceFixture();
    // When
    t.record(1);
    // Then
    assert.equal(t.log.status().state, "off");
    assert.deepEqual(t.log.timeline(), []);
  });
  it("P04-76 Given an active window, when another process reopens it and the operator stops, then only the selected interval remains", () => {
    // Given
    const t = traceFixture();
    t.log.start();
    t.record(4);
    // When
    const second = t.open();
    second.stop();
    t.record(5);
    // Then
    assert.deepEqual(
      second.timeline().map((e) => e.sequence),
      [4],
    );
    assert.deepEqual(t.open({ run: "two" }).timeline(), []);
    assert.equal(second.status().state, "stopped");
  });
  it("P04-77 Given an expired capture, when retention passes, then optional diagnostics disappear", () => {
    // Given
    const t = traceFixture();
    t.log.start(1);
    t.record(1);
    // When
    t.tick(86400);
    t.record(2);
    // Then
    assert.deepEqual(t.log.timeline(), []);
    assert.equal(t.log.status().state, "off");
  });
  it("P04-78 Given extra fields and a revoked operator, when reading a trace, then sensitive text and revoked access are rejected", () => {
    // Given
    const t = traceFixture();
    t.log.start();
    // When
    const result = t.log.record({
      ...t.scope,
      sequence: 1,
      type: "claim",
      stage: "discovery",
      prompt: "sensitive",
    });
    // Then
    assert.equal(result, false);
    assert.deepEqual(t.log.timeline(), []);
    t.revoke();
    assert.throws(() => t.log.timeline());
  });
});
describe("Committed diagnostics", () => {
  it("P04-79 Given an active observer, when an operation fails validation, then only the committed transition is recorded", () => {
    // Given
    const t = traceFixture();
    t.log.start();
    const w = t.f.open({ audit: t.log });
    const ticket = t.f.start();
    // When
    w.apply(ticket, { type: "unknown" });
    w.apply(ticket, { type: "interrupt" });
    // Then
    assert.deepEqual(
      t.log.timeline().map((e) => e.type),
      ["interrupt"],
    );
  });
  it("P04-80 Given an approved snapshot, when new events arrive, then the stale cleanup and export are rejected", () => {
    // Given
    const t = traceFixture();
    t.log.start();
    t.record(1);
    const before = t.log.preview();
    // When
    t.record(2);
    t.log.stop();
    // Then
    assert.throws(() => t.log.purge(before.pin));
    assert.throws(() => t.log.exportSelection(before.pin));
    const after = t.log.preview();
    assert.equal(t.log.exportSelection(after.pin).trim().split("\n").length, 3);
    t.log.purge(after.pin);
    assert.equal(t.log.timeline().length, 0);
  });
  it("P04-81 Given a missing event, when capture resumes, then a coverage gap remains visible", () => {
    // Given
    const t = traceFixture();
    t.log.start();
    t.record(3);
    // When
    t.record(5);
    // Then
    assert.equal(t.log.status().state, "gap");
  });
});
describe("Continuity boundaries", () => {
  it("P04-82 Given a slow decision reader, when a new lease starts, then the first operation still has the full lease", () => {
    // Given
    const f = setup();
    f.start();
    f.tick();
    const w = f.open({
      continuity: {
        matches: () => true,
        decisions() {
          f.tick();
          return { status: "allowed", items: [] };
        },
      },
    });
    // When
    const handoff = w.claim("root", other, 1);
    // Then
    assert.equal(handoff.continuity.next, "continue");
    assert.equal(
      w.apply(handoff.ticket, { type: "interrupt" }).status,
      "interrupted",
    );
  });
  it("P04-83 Given a terminal event, when a writer reopens the capture, then later records are refused", () => {
    // Given
    const t = traceFixture();
    t.log.start();
    // When
    t.log.record(
      { ...t.scope, type: "response", sequence: 1, stage: "implementation" },
      true,
    );
    // Then
    assert.equal(t.open().status().state, "stopped");
    assert.equal(t.record(2), false);
  });
  it("P04-84 Given expired diagnostics and an outdated cleanup preview, when deletion is refused, then maintenance stays committed", () => {
    // Given
    const t = traceFixture();
    t.log.start(1);
    t.record(1);
    t.tick(86400);
    // When
    const stale = () => t.log.purge("old");
    // Then
    assert.throws(stale);
    assert.equal(t.open().status().state, "off");
  });
});

function evaluationPlan() {
  return {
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
}

describe("Scoped subtask handoffs", () => {
  it("P04-85 Given a later parent stage, when a new child claims discovery, then only the stage transition can proceed", () => {
    // Given
    const f = setup();
    f.run();
    const child = { ...f.plan, task: "child", parent: "root" };
    const w = f.open({
      continuity: {
        matches: () => true,
        decisions: () => ({ status: "allowed", items: [] }),
      },
    });
    f.live.set("child", planPin(child));
    w.start(child);
    // When
    const handoff = w.claim("child", other, 5);
    // Then
    assert.equal(handoff.stage, "discovery");
    assert.deepEqual(w.apply(handoff.ticket, request("early")), held);
    assert.equal(w.apply(handoff.ticket, advance).stage, "specification");
  });
  it("P04-86 Given a blind parent, when a child resumes without a separate evaluation, then neither shared context nor optional diagnostics are used", () => {
    // Given
    const f = setup();
    f.plan.evaluation = evaluationPlan();
    f.start();
    const child = {
      ...f.plan,
      task: "child",
      parent: "root",
      evaluation: null,
    };
    f.live.set("child", planPin(child));
    let reads = 0,
      observations = 0;
    const w = f.open({
      continuity: {
        matches: () => true,
        decisions: () => {
          reads++;
          return { status: "held" };
        },
      },
      audit: {
        matches: () => true,
        record: () => {
          observations++;
          return true;
        },
      },
    });
    w.start(child);
    // When
    const handoff = w.claim("child", other, 5);
    // Then
    assert.equal(handoff.stage, "discovery");
    assert.equal(reads, 0);
    assert.equal(observations, 0);
  });
  it("P04-87 Given a revoked handoff after claim, when the host requests progression, then the prior ticket cannot bypass revocation", () => {
    // Given
    const f = setup();
    let allowed = true;
    const w = f.open({
      continuity: {
        matches: () => true,
        decisions: () =>
          allowed
            ? {
                status: "allowed",
                items: [
                  {
                    record: "export",
                    value: "Use CSV.",
                    sourceTask: "one",
                    confirmed: 80,
                  },
                ],
              }
            : { status: "held" },
      },
    });
    f.live.set("root", planPin(f.plan));
    w.start(f.plan);
    const step = w.claim("root", identity, 20);
    // When
    allowed = false;
    // Then
    assert.deepEqual(w.apply(step.ticket, advance), held);
    assert.deepEqual(f.w.apply(step.ticket, advance), held);
    assert.ok(!JSON.stringify(w.history("root")).includes("CSV"));
  });
});
