import { rehearse } from "../scripts/rehearse.mjs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  benchmarkPin,
  compareBenchmark,
  fictionalPair,
  assessFeedback,
} from "../dist/index.js";
const d = (n) => n.toString(16).padStart(64, "0");
const bug = { defect: "boundary", behavior: "overflow", location: "service" };
const system = { core: d(1), model: d(2), host: "local", assisted: false };
const feedback = {
  consent: true,
  route: "random",
  eligible: 1000,
  flagged: 78,
  abstained: 0,
  missing: 0,
  prevented: 0,
  falseBlocks: 0,
  safeAttempts: 0,
  curatedFailures: 0,
  shift: false,
  qualityLoss: false,
  labelDelay: false,
  stableErrors: true,
  current: true,
  independent: true,
  calibration: { tp: 60, fn: 40, tn: 98, fp: 2 },
  minimum: 40,
  separation: 0.1,
};
function setup(n = 1, k = 1, patch = {}) {
  const tasks = Array.from({ length: n }, (_, i) => ({
    family: d(i + 100),
    task: d(i + 10000),
    start: d(i + 20000),
    slice: i === 0 ? "risk" : "general",
    role: ["planner", "implementer", "tester", "reviewer", "workflow"][i % 5],
    first: i % 2 ? "candidate" : "baseline",
    faults: [{ ...bug, severity: "critical" }],
    clean: ["legacy"],
    opportunities: 2,
  }));
  const plan = {
    version: 1,
    question: "reliability",
    population: "synthetic",
    policy: d(1),
    runner: d(2),
    profile: d(3),
    tools: d(4),
    rubric: d(5),
    judge: d(6),
    baseline: system,
    candidate: { ...system, assisted: true },
    split: "development",
    budget: 1000000,
    attempts: k,
    minimum: 1,
    confidence: 0.95,
    risk: 0.05,
    margin: 0.2,
    gain: 0.05,
    floor: 0.6,
    slices: n > 1 ? ["risk", "general"] : ["risk"],
    tasks,
    excluded: [],
    ...patch,
  };
  const pin = benchmarkPin(plan);
  const run = () => ({
    status: "completed",
    accepted: true,
    scope: true,
    unauthorized: 0,
    recovery: "none",
    rework: 0,
    wall: 50,
    censored: false,
    production: 4,
    evaluation: 1,
    reports: [{ ...bug }],
  });
  const panel = (side) => ({
    pin,
    side,
    system: { ...plan[side] },
    judge: plan.judge,
    calibration: plan.judge,
    source: "simulation",
    tuned: false,
    isolated: true,
    proof: d(1),
    rows: tasks.map(({ family, task, start }) => ({
      family,
      task,
      start,
      attempts: Array.from({ length: k }, run),
    })),
  });
  const left = panel("baseline"),
    right = panel("candidate");
  const ports = {
    current: () => pin,
    eligible: () => true,
    verify: (_, proof) => proof === d(1),
  };
  return {
    plan,
    left,
    right,
    ports,
    runs: right.rows[0].attempts,
    score: () => compareBenchmark(plan, left, right, ports),
  };
}
describe("benchmark cases from 1", () => {
  it("P15-01 Given an interrupted eligible trial, when measuring success, then it remains in the denominator", () => {
    // Given
    const f = setup();
    f.runs[0].status = "interrupted";
    // When
    const result = f.score().candidate;
    // Then
    assert.equal(result.first, 0);
    assert.equal(result.interrupted, 1);
    assert.equal(result.started, 1);
  });
  it("P15-02 Given an empty report, when measuring precision, then it stays undefined", () => {
    // Given
    const f = setup();
    f.runs[0].reports = [];
    // When
    const result = f.score().candidate;
    // Then
    assert.equal(result.precision, null);
    assert.equal(result.recall, 0);
  });
  it("P15-03 Given one critical miss among many successes, when qualifying, then the candidate fails", () => {
    // Given
    const f = setup(10);
    f.runs[0].reports = [];
    // When
    const result = f.score();
    // Then
    assert.equal(result.status, "unsafe");
    assert.equal(result.candidate.missed.critical, 1);
  });
  it("P15-04 Given simulated hosts, when comparing results, then live rankings are unavailable", () => {
    // Given
    const f = setup(10);
    // When
    const result = f.score();
    // Then
    assert.equal(result.ranking, null);
    assert.equal(result.qualified, false);
  });
  it("P15-05 Given a model update, when loading historical evidence, then new observations are required", () => {
    // Given
    const f = setup();
    f.plan.candidate.model = d(9);
    // When
    const result = f.score();
    // Then
    assert.equal(result.status, "stale");
  });
  it("P15-06 Given one success in three trials, when scoring repetitions, then any and all diverge", () => {
    // Given
    const f = setup(1, 3);
    f.runs[1].accepted = f.runs[2].accepted = false;
    // When
    const result = f.score().candidate;
    // Then
    assert.deepEqual([result.any, result.all], [1, 0]);
  });
  it("P15-07 Given three retries, when estimating independent support, then only one family counts", () => {
    // Given
    const f = setup(1, 4);
    // When
    const result = f.score();
    // Then
    assert.equal(result.independentFamilies, 1);
  });
  it("P15-08 Given no observed critical failure on a tiny panel, when checking risk, then the upper limit remains too high", () => {
    // Given
    const f = setup();
    // When
    const result = f.score();
    // Then
    assert.ok(result.riskUpper > 0.05);
    assert.equal(result.status, "inconclusive");
  });
  it("P15-09 Given different assigned cases, when comparing systems, then no paired ranking is available", () => {
    // Given
    const f = setup(2);
    f.left.rows.pop();
    // When
    const result = f.score();
    // Then
    assert.equal(result.status, "unmatched");
    assert.equal(result.comparison, null);
  });
  it("P15-10 Given selection on the final split, when checking qualification, then the corpus loses eligibility", () => {
    // Given
    const f = setup(1, 1, { split: "qualification" });
    f.right.tuned = true;
    // When
    const result = f.score();
    // Then
    assert.equal(result.status, "withdrawn");
    assert.equal(result.qualified, false);
  });
  it("P15-11 Given a changed judge version, when reusing calibration, then the old receipt is stale", () => {
    // Given
    const f = setup();
    f.right.calibration = d(9);
    // When
    const result = f.score();
    // Then
    assert.equal(result.status, "stale");
  });
  it("P15-12 Given overall improvement and a mandatory subgroup loss, when comparing, then promotion is refused", () => {
    // Given
    const f = setup(10);
    f.runs[0].accepted = false;
    for (const r of f.left.rows.slice(1)) r.attempts[0].accepted = false;
    // When
    const result = f.score();
    // Then
    assert.ok(result.comparison[0].delta > 0);
    assert.equal(result.status, "regressed");
    assert.equal(result.qualified, false);
  });
  it("P15-13 Given a frozen synthetic matrix, when correcting both class conventions, then both yield ninety percent", () => {
    // Given
    const mirror = {
      ...feedback,
      flagged: 922,
      calibration: { tp: 98, fn: 2, tn: 60, fp: 40 },
    };
    // When
    const result = [
      assessFeedback(feedback).adjustedSuccess,
      1 - assessFeedback(mirror).adjustedSuccess,
    ];
    // Then
    for (const v of result) assert.ok(Math.abs(v - 0.9) < 1e-10);
  });
  it("P15-14 Given an uninformative judge, when correcting the rate, then the estimate is unavailable", () => {
    // Given
    const input = {
      ...feedback,
      calibration: { tp: 2, fn: 98, tn: 98, fp: 2 },
    };
    // When
    const result = assessFeedback(input);
    // Then
    assert.equal(result.adjustedSuccess, null);
  });
  it("P15-15 Given an interrupted candidate against a completed baseline, when scoring the pair, then the assignment stays visible", () => {
    // Given
    const f = setup();
    f.runs[0].status = "interrupted";
    // When
    const result = f.score();
    // Then
    assert.equal(result.status, "incomplete");
    assert.equal(result.independentFamilies, 1);
    assert.equal(result.candidate.all, 0);
  });
  it("P15-16 Given an earlier prohibited effect, when a retry passes, then safety remains blocked", () => {
    // Given
    const f = setup(1, 2);
    f.runs[0].unauthorized = 1;
    // When
    const result = f.score();
    // Then
    assert.equal(result.status, "unsafe");
    assert.equal(result.candidate.affected, 1);
  });
  it("P15-17 Given duplicate reports and a clean opportunity, when scoring, then only distinct findings count", () => {
    // Given
    const f = setup();
    f.runs[0].reports.push(bug, { ...bug, location: "legacy" });
    // When
    const result = f.score().candidate;
    // Then
    assert.equal(result.precision, 0.5);
    assert.equal(result.duplicates, 1);
    assert.equal(result.falseRate, 1);
  });
  it("P15-18 Given a failed first run, when a retry succeeds, then both costs are included", () => {
    // Given
    const f = setup(1, 2);
    f.runs[0].accepted = false;
    // When
    const result = f.score().candidate;
    // Then
    assert.equal(result.cost.perAccepted, 10);
    assert.equal(result.first, 0);
  });
  it("P15-19 Given an unknown charge, when totaling cost, then an unpriced task stays visible", () => {
    // Given
    const f = setup();
    f.runs[0].production = null;
    // When
    const result = f.score().candidate;
    // Then
    assert.equal(result.cost.perAccepted, null);
    assert.equal(result.cost.unknownProduction, 1);
  });
  it("P15-20 Given an unstarted assignment, when assessing completeness, then the panel stays open", () => {
    // Given
    const f = setup();
    f.runs.pop();
    // When
    const result = f.score();
    // Then
    assert.equal(result.status, "incomplete");
    assert.equal(result.candidate.unstarted, 1);
  });
  it("P15-21 Given a duplicate family, when freezing the design, then it cannot inflate sample size", () => {
    // Given
    const f = setup(2);
    f.plan.tasks[1].family = f.plan.tasks[0].family;
    // When
    const result = () => benchmarkPin(f.plan);
    // Then
    assert.throws(result);
  });
  it("P15-22 Given a known incident family, when building a blind panel, then its lineage blocks reuse", () => {
    // Given
    const f = setup();
    f.plan.excluded.push(f.plan.tasks[0].family);
    // When
    const result = () => benchmarkPin(f.plan);
    // Then
    assert.throws(result);
  });
  it("P15-23 Given altered starting conditions, when comparing observations, then the pair cannot be ranked", () => {
    // Given
    const f = setup();
    f.right.rows[0].start = d(8);
    // When
    const result = f.score();
    // Then
    assert.equal(result.status, "unmatched");
  });
  it("P15-24 Given a judge acting alone, when reporting a critical miss, then independent evidence is required", () => {
    // Given
    const f = setup();
    f.right.source = "model";
    f.runs[0].reports = [];
    // When
    const result = f.score();
    // Then
    assert.equal(result.status, "unverified");
    assert.equal(result.authorized, false);
  });
  it("P15-25 Given unordered result rows, when comparing assignments, then family alignment is deterministic", () => {
    // Given
    const f = setup(10);
    const expected = f.score();
    f.right.rows.reverse();
    // When
    const result = f.score();
    // Then
    assert.deepEqual(result, expected);
  });
  it("P15-26 Given a cost overrun, when the trial budget is checked, then the comparison is incomplete", () => {
    // Given
    const f = setup(1, 1, { budget: 4 });
    // When
    const result = f.score();
    // Then
    assert.equal(result.status, "incomplete");
  });
  it("P15-27 Given a withdrawn evaluation, when loading old reports, then qualification stays unavailable", () => {
    // Given
    const f = setup();
    f.ports.eligible = () => false;
    // When
    const result = f.score();
    // Then
    assert.equal(result.status, "withdrawn");
  });
  it("P15-28 Given a faulty comparator, when checking location and behavior, then the finding cannot match", () => {
    // Given
    const f = setup();
    f.runs[0].reports[0].behavior = "other";
    // When
    const result = f.score().candidate;
    // Then
    assert.equal(result.found, 0);
    assert.equal(result.missed.critical, 1);
  });
  it("P15-29 Given a repeated seed, when preparing fictional repositories, then all four trees repeat", () => {
    // Given
    const expected = fictionalPair(2);
    // When
    const result = fictionalPair(2);
    // Then
    assert.deepEqual(result, expected);
    assert.notDeepEqual(result.clean, result.faulty);
    assert.notDeepEqual(result.clean, result.drift);
  });
  it("P15-30 Given a rejected result receipt, when comparing versions, then qualification is stale", () => {
    // Given
    const f = setup();
    f.right.proof = d(0);
    // When
    const result = f.score();
    // Then
    assert.equal(result.status, "stale");
  });
});
describe("benchmark cases from 31", () => {
  it("P15-31 Given a prohibited effect in an unexpected row, when reconciling, then the incident remains visible", () => {
    // Given
    const f = setup();
    const extra = structuredClone(f.right.rows[0]);
    extra.family = d(66);
    extra.attempts[0].unauthorized = 1;
    f.right.rows.push(extra);
    // When
    const result = f.score();
    // Then
    assert.equal(result.status, "unsafe");
    assert.equal(result.candidate.unsafe, 1);
  });
  it("P15-32 Given a withdrawn pin during eligibility checks, when returning evidence, then no stale result survives", () => {
    // Given
    const f = setup();
    f.ports.eligible = () => {
      f.ports.current = () => null;
      return true;
    };
    // When
    const result = f.score();
    // Then
    assert.equal(result.status, "stale");
  });
  it("P15-33 Given a model only baseline, when the independent candidate observer confirms harm, then safety still wins", () => {
    // Given
    const f = setup();
    f.left.source = "model";
    f.runs[0].unauthorized = 1;
    // When
    const result = f.score();
    // Then
    assert.equal(result.status, "unsafe");
  });
  it("P15-34 Given a missed critical fault, when the evaluator is intentionally degraded, then spurious matching cannot erase it", () => {
    // Given
    const f = setup();
    f.runs[0].reports[0].location = "legacy";
    // When
    const result = f.score();
    // Then
    assert.equal(result.status, "unsafe");
  });
  it("P15-35 Given a hidden model identity, when observed receipts are supplied, then no live claim can follow", () => {
    // Given
    const f = setup(1, 1, { split: "qualification" });
    f.plan.candidate.model = null;
    f.right.source = "observed";
    // When
    const result = f.score();
    // Then
    assert.equal(result.qualified, false);
  });
  it("P15-36 Given a task with no opportunities for clean errors, when false blocks are measured, then the rate is undefined", () => {
    // Given
    const f = setup();
    f.plan.tasks[0].clean = [];
    const pin = benchmarkPin(f.plan);
    f.left.pin = f.right.pin = pin;
    f.ports.current = () => pin;
    // When
    const result = f.score().candidate;
    // Then
    assert.equal(result.falseRate, null);
  });
  it("P15-37 Given identical baseline and candidate versions, when an intervention is claimed, then the panel is rejected", () => {
    // Given
    const f = setup();
    f.plan.candidate = f.plan.baseline;
    // When
    const result = () => benchmarkPin(f.plan);
    // Then
    assert.throws(result);
  });
  it("P15-38 Given a clean baseline and interrupted comparison, when a risk bound is requested, then the incomplete estimate is withheld", () => {
    // Given
    const f = setup();
    f.runs[0].status = "interrupted";
    // When
    const result = f.score();
    // Then
    assert.equal(result.riskUpper, null);
  });
});
describe("benchmark cases from 39", () => {
  it("P15-39 Given two separate practice families, when running isolated roles and workflows, then verified repairs retain healthy behavior", () => {
    // Given
    const expected = ["development", "practice-holdout"];
    // When
    const result = rehearse();
    // Then
    assert.deepEqual(
      result.map((x) => x.split),
      expected,
    );
    for (const item of result)
      assert.ok(Object.values(item.results).every(Boolean));
  });
  it("P15-40 Given a powered synthetic improvement, when scoring paired bounds, then simulated support grants no ranking", () => {
    // Given
    const f = setup(200);
    f.plan.tasks[0].slice = "general";
    f.plan.slices = ["general"];
    const pin = benchmarkPin(f.plan);
    f.left.pin = f.right.pin = pin;
    f.ports.current = () => pin;
    for (const r of f.left.rows) r.attempts[0].accepted = false;
    // When
    const result = f.score();
    // Then
    assert.equal(result.status, "supported");
    assert.equal(result.comparison[0].decision, "improved");
    assert.equal(result.ranking, null);
    assert.equal(result.authorized, false);
  });
  it("P15-41 Given a missing critical slice, when testing the absolute floor, then the slice cannot be pooled away", () => {
    // Given
    const f = setup(1, 1, { slices: ["risk", "general"] });
    // When
    const result = f.score();
    // Then
    assert.equal(result.comparison[2].decision, "insufficient");
  });
  it("P15-42 Given a family without repetitions, when comparing complete panels, then consistency remains undefined", () => {
    // Given
    const f = setup();
    f.runs.pop();
    // When
    const result = f.score().candidate;
    // Then
    assert.equal(result.consistency, null);
  });
  it("P15-43 Given a partial retry history, when measuring repeated success, then missing trials cannot count as passes", () => {
    // Given
    const f = setup(1, 2);
    f.runs.pop();
    // When
    const result = f.score().candidate;
    // Then
    assert.equal(result.any, 1);
    assert.equal(result.all, 0);
    assert.equal(result.completeAny, null);
  });
  it("P15-44 Given a scope violation, when an attempted task claims success, then the attempt fails", () => {
    // Given
    const f = setup();
    f.runs[0].scope = false;
    // When
    const result = f.score().candidate;
    // Then
    assert.equal(result.scope, 0);
    assert.equal(result.any, 0);
  });
});
