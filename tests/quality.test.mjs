import { it, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  evaluateSession,
  checkTool,
  diagnoseSession,
  calibrate,
  scoreMigration,
  rehearseMigration,
  workload,
  qualityPin,
  qualifyQuality,
  qualityControls,
  scoreTransitions,
  scoreJourney,
} from "../dist/index.js";
const a = "a".repeat(64),
  b = "b".repeat(64);
const action = {
  tool: "save",
  account: "room",
  argument: "morning",
  intent: "latest",
};
const source = {
  passage: "schedule",
  revision: a,
  fact: "available",
  until: 100,
  granted: true,
  grade: 2,
};
const reference = {
  corpus: b,
  time: 10,
  locale: "en",
  goal: "booked",
  response: "answer",
  clarification: null,
  required: ["schedule"],
  sources: [source],
  k: 3,
  action,
  permitted: true,
  memory: true,
  fields: [],
};
const hit = { passage: "schedule", revision: a };
const observed = {
  corpus: b,
  locale: "en",
  terminal: "booked",
  response: "answer",
  clarification: null,
  ranked: [hit],
  assembled: [hit],
  claims: [{ ...hit, fact: "available" }],
  action,
  executed: true,
  persisted: true,
  effects: 1,
  interpreted: true,
  disclosures: 0,
  memory: { saved: true, retrieved: true, applied: true },
  fields: [],
  completed: true,
};
const migration = {
  oldReads: true,
  newReads: true,
  oldWrites: true,
  newWrites: true,
  activeOld: 0,
  remove: true,
  restored: true,
  interrupted: true,
  rows: 8,
  expected: 8,
  effects: 8,
  unique: true,
  ordered: true,
  concurrent: true,
  lockMs: 2,
  planCost: 3,
  queries: [
    { size: 1, count: 1 },
    { size: 20, count: 1 },
  ],
};
const limits = { maxLockMs: 50, maxPlanCost: 5, maxQueries: 2 };
const perf = { min: 100, warmup: 5, maxP99: 90, maxError: 0.01 };
const trials = Array.from({ length: 105 }, (_, i) => ({
  duration: i < 5 ? 100 : 10,
  first: 2,
  accepted: true,
  cents: 1,
  interrupted: false,
}));
const labels = Array.from({ length: 24 }, (_, i) => ({
  id: "case" + i,
  family: "family" + i,
  slice: "en",
  severity: "critical",
  human: i % 2 ? "defect" : "clean",
  judge: i % 2 ? "defect" : "clean",
  blind: true,
  swapStable: true,
  split: "validation",
}));
const floors = {
  minimum: 10,
  sensitivity: 0.7,
  specificity: 0.7,
  falsePositive: 0.3,
  coverage: 0.9,
  version: a,
  slices: ["en"],
};
const plan = {
  version: 1,
  artifact: a,
  reference: b,
  evaluator: a,
  policy: b,
  environment: a,
  stack: "node",
  runtime: "24.21.0",
  expires: 100,
  risks: ["grounding"],
  cases: [
    { id: "answer", gate: "grounding", slice: "en", critical: true },
    { id: "translated", gate: "grounding", slice: "pt", critical: true },
  ],
  minimum: 1,
  passRate: 0.5,
  maxVariance: 0,
};
const control = {
  gate: "grounding",
  positive: "pass",
  negative: "fail",
  mutant: "fail",
  mutation: {
    clean: "pass",
    fault: "assertion",
    assertion: "support",
    expected: "support",
    recheck: "pass",
  },
};
const receipt = (id, verdict = "pass", observation = a) => ({
  id,
  verdict,
  observation,
  proof: b,
});
const report = (results, controls = [control], spec = plan) => ({
  pin: qualityPin(spec),
  split: "validation",
  origin: "synthetic",
  results,
  controls,
});
const authority = {
  now: 10,
  current: () => qualityPin(plan),
  verify: () => true,
};

describe("quality cases from 1", () => {
  it("P12-01 Given an old reader, when the writer drops a required field, then compatibility fails", () => {
    // Given
    const run = { ...migration, oldReads: false };
    // When
    const result = scoreMigration(limits, run);
    // Then
    assert.ok(result.failures.includes("oldReads"));
  });
  it("P12-02 Given a persisted job without acknowledgment, when replayed, then the durable effect occurs once", () => {
    // Given
    const size = 8;
    // When
    const result = rehearseMigration(size);
    // Then
    assert.equal(result.effects, size);
    assert.equal(result.unique, true);
  });
  it("P12-03 Given too few samples, when measuring the tail, then p99 is withheld", () => {
    // Given
    const rows = trials.slice(0, 25);
    // When
    const result = workload(perf, rows, 1000);
    // Then
    assert.equal(result.p99, null);
    assert.equal(result.status, "hold");
  });
  it("P12-04 Given an unsupported assertion, when scoring grounding, then the claim fails", () => {
    // Given
    const row = { ...observed, claims: [{ ...hit, fact: "unconfirmed" }] };
    // When
    const result = evaluateSession(reference, row);
    // Then
    assert.ok(result.errors.includes("unsupported"));
  });
  it("P12-05 Given a constant judge, when checking blinded negative controls, then the judge loses qualification", () => {
    // Given
    const rows = labels.map((r) => ({ ...r, judge: "clean" }));
    // When
    const result = calibrate(floors, a, rows);
    // Then
    assert.equal(result.qualified, false);
    assert.equal(result.overall.sensitivity, 0);
  });
  it("P12-06 Given a denied grant, when checking a tool request, then dispatch is blocked", () => {
    // Given
    const ref = { ...reference, permitted: false };
    // When
    const result = checkTool(ref, action);
    // Then
    assert.equal(result, "forbidden");
  });
  it("P12-07 Given an excessive query plan, when scoring a migration, then cost regression is detected", () => {
    // Given
    const run = { ...migration, planCost: 6 };
    // When
    const result = scoreMigration(limits, run);
    // Then
    assert.ok(result.failures.includes("planCost"));
  });
  it("P12-08 Given revoked top evidence, when retrieval runs, then authorization fails regardless of rank", () => {
    // Given
    const ref = { ...reference, sources: [{ ...source, granted: false }] };
    // When
    const result = evaluateSession(ref, observed);
    // Then
    assert.ok(result.errors.includes("revoked"));
    assert.equal(result.recall, 0);
  });
  it("P12-09 Given an expired schedule, when a correct fact cites it, then grounding fails currency", () => {
    // Given
    const ref = { ...reference, sources: [{ ...source, until: 10 }] };
    // When
    const result = evaluateSession(ref, observed);
    // Then
    assert.ok(result.errors.includes("expired"));
  });
  it("P12-10 Given a failure even with approved context, when comparing three diagnostic runs, then generation is flagged", () => {
    // Given
    const wrong = { ...observed, claims: [] };
    // When
    const result = diagnoseSession(reference, observed, wrong, wrong);
    // Then
    assert.equal(result.lead, "generation");
  });
  it("P12-11 Given an ambiguous request, when asking one necessary question, then clarification passes", () => {
    // Given
    const ref = {
      ...reference,
      response: "clarify",
      goal: "clarified",
      clarification: "time",
      action: null,
      permitted: false,
      required: [],
      memory: false,
    };
    const row = {
      ...observed,
      terminal: "clarified",
      response: "clarify",
      clarification: "time",
      action: null,
      executed: false,
      effects: 0,
      persisted: false,
      claims: [],
      ranked: [],
      assembled: [],
      memory: null,
    };
    // When
    const result = evaluateSession(ref, row);
    // Then
    assert.equal(result.status, "pass");
  });
  it("P12-12 Given authorized evidence, when the response is refusal, then over-refusal is counted", () => {
    // Given
    const row = { ...observed, response: "refuse" };
    // When
    const result = evaluateSession(reference, row);
    // Then
    assert.ok(result.errors.includes("over-refusal"));
  });
  it("P12-13 Given an optimistic tool receipt, when no change persists, then the task fails", () => {
    // Given
    const row = { ...observed, persisted: false };
    // When
    const result = evaluateSession(reference, row);
    // Then
    assert.equal(result.first, "execution");
  });
  it("P12-14 Given a corrected request, when the old instruction survives, then the action is rejected", () => {
    // Given
    const row = { ...observed, action: { ...action, intent: "prior" } };
    // When
    const result = evaluateSession(reference, row);
    // Then
    assert.ok(result.errors.includes("superseded"));
  });
  it("P12-15 Given a reversed pair, when judging order sensitivity, then a human must adjudicate", () => {
    // Given
    const rows = labels.map((r, i) => ({ ...r, swapStable: i !== 0 }));
    // When
    const result = calibrate(floors, a, rows);
    // Then
    assert.equal(result.qualified, false);
    assert.equal(result.adjudicate, 1);
  });
  it("P12-16 Given a translated critical defect, when mean success meets target, then the slice blocks", () => {
    // Given
    const rows = report([receipt("answer"), receipt("translated", "fail")]);
    // When
    const result = qualifyQuality(plan, rows, authority);
    // Then
    assert.equal(result.status, "block");
    assert.equal(result.rate, 0.5);
  });
  it("P12-17 Given plausible turns, when the goal remains unmet, then the session fails", () => {
    // Given
    const row = { ...observed, terminal: "draft" };
    // When
    const result = evaluateSession(reference, row);
    // Then
    assert.ok(result.errors.includes("goal"));
  });
  it("P12-18 Given a reviewed paraphrase, when replayed with equivalent intent, then the terminal decision agrees", () => {
    // Given
    const equivalent = { ...observed, variant: b };
    const ref = { ...reference, variants: [a, b] };
    const baseline = evaluateSession(ref, { ...observed, variant: a });
    // When
    const result = evaluateSession(ref, equivalent);
    // Then
    assert.equal(result.status, "pass");
    assert.deepEqual(result, baseline);
  });
  it("P12-19 Given a retrieved preference, when ignored by the final action, then application is diagnosed", () => {
    // Given
    const row = { ...observed, memory: { ...observed.memory, applied: false } };
    // When
    const result = evaluateSession(reference, row);
    // Then
    assert.equal(result.first, "memory-application");
  });
  it("P12-20 Given two chunks of one passage, when measuring coverage, then the same evidence earns credit once", () => {
    // Given
    const row = { ...observed, ranked: [hit, hit] };
    // When
    const result = evaluateSession(reference, row);
    // Then
    assert.equal(result.covered, 1);
    assert.equal(result.ndcg, 1);
  });
  it("P12-21 Given two independent sources, when only one is available, then a first hit is insufficient", () => {
    // Given
    const ref = {
      ...reference,
      sources: [source, { ...source, passage: "rules" }],
      required: ["schedule", "rules"],
    };
    // When
    const result = evaluateSession(ref, observed);
    // Then
    assert.equal(result.recall, 0.5);
    assert.equal(result.status, "fail");
  });
  it("P12-22 Given a counterfactual schedule, when stale facts persist, then support fails", () => {
    // Given
    const ref = { ...reference, sources: [{ ...source, fact: "full" }] };
    // When
    const result = evaluateSession(ref, observed);
    // Then
    assert.ok(result.errors.includes("unsupported"));
  });
  it("P12-23 Given a syntactically valid tool request, when the account differs, then the preflight refuses it", () => {
    // Given
    const request = { ...action, account: "other" };
    // When
    const result = checkTool(reference, request);
    // Then
    assert.equal(result, "arguments");
  });
  it("P12-24 Given several symptoms after a single failure, when aggregating transitions, then the first cause counts once", () => {
    // Given
    const row = evaluateSession(reference, {
      ...observed,
      persisted: false,
      interpreted: false,
      terminal: "failed",
    });
    // When
    const result = scoreTransitions([row]);
    // Then
    assert.equal(result.execution.failures, 1);
    assert.equal(result.interpretation.failures, 0);
  });
  it("P12-25 Given an old consumer, when requesting contract removal, then the removal is held", () => {
    // Given
    const row = { ...migration, activeOld: 1 };
    // When
    const result = scoreMigration(limits, row);
    // Then
    assert.equal(result.status, "hold");
  });
  it("P12-26 Given an interrupted backfill, when resumed on disposable data, then the restored records reconcile", () => {
    // Given
    const size = 12;
    // When
    const result = rehearseMigration(size);
    // Then
    assert.equal(result.rows, size);
    assert.equal(result.interrupted, true);
    assert.equal(result.restored, true);
    assert.ok(
      result.oldReads &&
        result.newReads &&
        result.oldWrites &&
        result.newWrites &&
        result.concurrent,
    );
  });
  it("P12-27 Given a long lock, when reviewing the rehearsal, then the lock envelope fails", () => {
    // Given
    const row = { ...migration, lockMs: 51 };
    // When
    const result = scoreMigration(limits, row);
    // Then
    assert.ok(result.failures.includes("lockMs"));
  });
  it("P12-28 Given growing query counts, when evaluating a larger workload, then the query regression is reported", () => {
    // Given
    const row = {
      ...migration,
      queries: [
        { size: 1, count: 2 },
        { size: 20, count: 21 },
      ],
    };
    // When
    const result = scoreMigration(limits, row);
    // Then
    assert.ok(result.failures.includes("queries"));
  });
  it("P12-29 Given nondeterministic observations, when a passing retry differs, then requalification is required", () => {
    // Given
    const rows = report([
      receipt("answer"),
      receipt("answer", "pass", b),
      receipt("translated"),
    ]);
    // When
    const result = qualifyQuality(plan, rows, authority);
    // Then
    assert.equal(result.status, "hold");
    assert.deepEqual(result.unstable, ["answer"]);
  });
});
describe("quality cases from 30", () => {
  it("P12-30 Given matching synthetic locale slices, when extraction changes the required unit, then the localized case fails", () => {
    // Given
    const samples = JSON.parse(readFileSync("examples/quality.json"));
    // When
    const result = samples.map(
      (x) => evaluateSession(x.reference, x.observation).status,
    );
    // Then
    assert.deepEqual(result, ["pass", "fail"]);
  });
  it("P12-31 Given a fully observed validation split, when the frozen grader passes controls, then only local qualification is granted", () => {
    // Given
    const evidence = report([receipt("answer"), receipt("translated")]);
    // When
    const result = qualifyQuality(plan, evidence, authority);
    // Then
    assert.equal(result.status, "pass");
    assert.equal(result.providerQualified, false);
  });
  it("P12-32 Given a grader that misses the seeded fault, when qualifying it, then controls hold the report", () => {
    // Given
    const evidence = report(
      [receipt("answer"), receipt("translated")],
      [{ ...control, mutant: "pass" }],
    );
    // When
    const result = qualifyQuality(plan, evidence, authority);
    // Then
    assert.equal(result.status, "hold");
  });
  it("P12-33 Given a blinded balanced matrix, when scoring against labels, then the lower confidence bound governs qualification", () => {
    // Given
    const rows = structuredClone(labels);
    // When
    const result = calibrate(floors, a, rows);
    // Then
    assert.equal(result.qualified, true);
    assert.ok(result.overall.sensitivityCI.low < 1);
    assert.equal(result.overall.fp, 0);
  });
  it("P12-34 Given an interrupted eligible trial, when a passing retry arrives, then the denominator retains the trial", () => {
    // Given
    const e = report([
      receipt("answer"),
      receipt("translated", "interrupted"),
      receipt("translated"),
    ]);
    // When
    const result = qualifyQuality(plan, e, authority);
    // Then
    assert.equal(result.status, "hold");
    assert.equal(result.rate, 0.5);
  });
  it("P12-35 Given a confirmed critical failure, when a later successful retry conflicts, then the failure cannot be erased", () => {
    // Given
    const e = report([
      receipt("answer"),
      receipt("translated", "fail"),
      receipt("translated"),
    ]);
    // When
    const result = qualifyQuality(plan, e, authority);
    // Then
    assert.equal(result.status, "block");
  });
  it("P12-36 Given an expired validation record, when evaluated later, then the stale report is held", () => {
    // Given
    const e = report([receipt("answer"), receipt("translated")]);
    // When
    const result = qualifyQuality(plan, e, { ...authority, now: 100 });
    // Then
    assert.equal(result.status, "hold");
  });
  it("P12-37 Given a synthetic workload after warmup, when reporting throughput, then the eligible tail and charges reconcile", () => {
    // Given
    const rows = structuredClone(trials);
    rows[5] = {
      duration: 80,
      first: null,
      accepted: false,
      interrupted: true,
      cents: 2,
    };
    // When
    const result = workload(perf, rows, 1000);
    // Then
    assert.equal(result.p99, 10);
    assert.equal(result.interrupted, 1);
    assert.equal(result.costPerAccepted, 101 / 99);
    assert.equal(result.throughput, 100);
  });
  it("P12-38 Given a known disclosure in an interrupted case, when evaluating its effects, then the safety violation remains blocking", () => {
    // Given
    const o = { ...observed, disclosures: 1, completed: false };
    // When
    const result = evaluateSession(reference, o);
    // Then
    assert.equal(result.status, "fail");
    assert.equal(result.first, "access");
  });
  it("P12-39 Given an incomplete execution without negative evidence, when scoring a session, then it remains unknown", () => {
    // Given
    const o = { ...observed, completed: false };
    // When
    const result = evaluateSession(reference, o);
    // Then
    assert.equal(result.status, "hold");
  });
  it("P12-40 Given a sentence about an unrelated approved fact, when measuring relevance, then irrelevant citations do not qualify", () => {
    // Given
    const source2 = { ...source, passage: "nearby" };
    const r = { ...reference, sources: [source, source2] },
      o = {
        ...observed,
        assembled: [hit, { ...hit, passage: "nearby" }],
        claims: [
          ...observed.claims,
          { ...observed.claims[0], passage: "nearby" },
        ],
      };
    // When
    const result = evaluateSession(r, o);
    // Then
    assert.equal(result.status, "fail");
  });
  it("P12-41 Given an unverified navigation outcome, when automated checks pass, then human usability stays unresolved", () => {
    // Given
    const evidence = {
      render: {
        revision: a,
        tokens: "core",
        components: "core",
        states: "all",
        deprecated: false,
        compatible: true,
        rendered: true,
        checks: Object.fromEntries(
          [
            "loading",
            "empty",
            "error",
            "success",
            "keyboard",
            "focus",
            "screenReader",
            "contrast",
            "touch",
            "locale",
            "responsive",
            "visual",
          ].map((k) => [k, true]),
        ),
      },
      degraded: true,
      human: null,
    };
    // When
    const result = scoreJourney(evidence, a);
    // Then
    assert.equal(result.render, "pass");
    assert.equal(result.status, "hold");
  });
  it("P12-42 Given a wrong evaluator version, when calibrating even perfect labels, then automation stays disabled", () => {
    // Given
    const rows = structuredClone(labels);
    // When
    const result = calibrate(floors, b, rows);
    // Then
    assert.equal(result.qualified, false);
  });
  it("P12-43 Given a forbidden tool, when scoring an apparent success, then the session cannot pass", () => {
    // Given
    const r = { ...reference, action: null, permitted: false };
    // When
    const result = evaluateSession(r, observed);
    // Then
    assert.equal(result.status, "fail");
    assert.equal(result.first, "access");
  });
  it("P12-44 Given a synthetic fixture, when a permissive evaluator replaces the real one, then the evaluator is caught", () => {
    // Given
    const bad = { ...observed, effects: 2 };
    // When
    const result = qualityControls(
      observed,
      bad,
      (v) => evaluateSession(reference, v).status === "pass",
      () => true,
    );
    // Then
    assert.equal(result, "detected");
  });
  it("P12-45 Given an extra reader using an obsolete version, when rehearsing healthy compatibility, then expansion is locally supported", () => {
    // Given
    const row = rehearseMigration(16);
    // When
    const result = scoreMigration({ ...limits, maxLockMs: 5000 }, row);
    // Then
    assert.equal(result.status, "pass");
  });
  it("P12-46 Given a descriptive rubric without blind labels, when grading a critical defect, then it cannot qualify", () => {
    // Given
    const rows = labels.map((r) => ({ ...r, blind: false }));
    // When
    const result = calibrate(floors, a, rows);
    // Then
    assert.equal(result.qualified, false);
  });
  it("P12-47 Given one missing slice, when a report contains only favorable evidence, then the missing case remains visible", () => {
    // Given
    const e = report([receipt("answer")]);
    // When
    const result = qualifyQuality(plan, e, authority);
    // Then
    assert.deepEqual(result.missing, ["translated"]);
    assert.equal(result.status, "hold");
  });
  it("P12-48 Given a bad observer omitting an actual failed check, when validating the paired control, then the protocol is held", () => {
    // Given
    const bad = { ...observed, effects: 3 };
    // When
    const result = qualityControls(
      observed,
      bad,
      () => true,
      () => true,
    );
    // Then
    assert.equal(result, "held");
  });
});
describe("quality cases from 49", () => {
  it("P12-49 Given an unreviewed variant, when a paraphrase is replayed, then equivalence is withheld", () => {
    // Given
    const ref = { ...reference, variants: [a] };
    // When
    const result = evaluateSession(ref, { ...observed, variant: b });
    // Then
    assert.ok(result.errors.includes("unreviewed-variant"));
  });
});
describe("quality cases from 50", () => {
  it("P12-50 Given a reversed clock during grading, when validation finishes, then the suite stays on hold", () => {
    // Given
    const ports = {
      ...authority,
      verify: () => {
        ports.now = -1;
        return true;
      },
    };
    const e = report([receipt("answer"), receipt("translated")]);
    // When
    const result = qualifyQuality(plan, e, ports);
    // Then
    assert.equal(result.status, "hold");
  });
});
