import { it, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  rolloutPin,
  openRollout,
  decideOutcome,
  assessFeedback,
  trace,
} from "../dist/index.js";
const a = "a".repeat(64),
  b = "b".repeat(64),
  c = "c".repeat(64);
const plan = {
  version: 1,
  release: "booking",
  tenant: "garden",
  artifact: a,
  revision: b,
  environment: "production",
  cohort: "selected",
  flag: "booking",
  owner: "lead",
  monitor: "observer",
  hypothesis: "booking-speed",
  hypothesisPin: a,
  attribution: "observational",
  next: "assess-conflicts",
  objective: "product",
  rationale: "completion",
  metric: "completion",
  direction: "higher",
  baseline: 0.65,
  comparator: "previous",
  denominator: "eligible",
  target: 0.8,
  minimum: 100,
  variance: 0.1,
  acquisition: "census",
  missing: "hold",
  start: 10,
  deadline: 100,
  lag: 5,
  extension: 20,
  ttl: 10,
  dwell: 2,
  stages: [0, 5, 25, 100],
  safety: { maxError: 0.1, maxLatency: 200, maxReverts: 2, maxUnitCost: 100 },
  recovery: {
    kind: "rollback",
    procedure: a,
    tested: true,
    irreversible: false,
    prior: b,
  },
  containment: {
    tested: true,
    signalLoss: true,
    independent: true,
    critical: true,
  },
  funnel: [{ event: "booking-confirmed", retained: true, replacement: null }],
  shadow: { consent: true, suppressEffects: true },
};
const reading = {
  pin: rolloutPin(plan),
  artifact: a,
  cohort: plan.cohort,
  stage: 100,
  at: 100,
  through: 100,
  health: "healthy",
  error: 0.01,
  latency: 40,
  reverts: 0,
  unitCost: 12,
  sample: 120,
  successes: 104,
  variance: 0.02,
  quality: "stable",
  complete: true,
  shadowEffects: 0,
};
const breach = { ...reading, health: "breach", at: 40, through: 40 };
const cleanup = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()();
});
function setup(overrides = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "rollout-")));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const definition = { ...plan, ...overrides },
    pin = rolloutPin(definition);
  const state = { now: 13, current: pin, verified: true };
  const ports = {
    now: () => state.now,
    current: () => state.current,
    verify: (_, proof) => state.verified && proof === a,
  };
  const open = () => {
    const r = openRollout(root, definition, ports);
    cleanup.push(r.close);
    return r;
  };
  const r = open();
  const event = (id = "first", patch = {}, type = "advance") => ({
    id,
    type,
    proof: a,
    reading: {
      ...reading,
      pin,
      stage: r.status().stage,
      at: state.now,
      through: state.now,
      ...patch,
    },
  });
  const grant = (kind = "advance", patch = {}) => ({
    kind,
    pin,
    environment: definition.environment,
    cohort: definition.cohort,
    from: r.status().stage,
    maxExposure: 100,
    fromTime: 10,
    expires: 150,
    proof: a,
    ...patch,
  });
  function expand() {
    for (const id of ["first", "second", "third"]) {
      assert.equal(r.record(event(id), grant()).status, "advanced");
      state.now += 3;
    }
    state.now = 100;
  }
  return { r, state, ports, open, event, grant, expand, root };
}
const feedback = {
  consent: true,
  route: "random",
  eligible: 1000,
  flagged: 78,
  abstained: 0,
  missing: 0,
  prevented: 3,
  falseBlocks: 2,
  safeAttempts: 100,
  curatedFailures: 4,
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

describe("rollout cases from 1", () => {
  it("P13-01 Given a mismatched build, when health arrives, then the event is rejected", () => {
    // Given
    const f = setup();
    // When
    const result = f.r.record(f.event("wrong", { artifact: b }), f.grant());
    // Then
    assert.equal(result.status, "held");
    assert.equal(f.r.status().stage, 0);
  });
  it("P13-02 Given improved conversion and a breach, when a safe rollback exists, then rollback is recommended immediately", () => {
    // Given
    const event = { ...breach, successes: 119 };
    // When
    const result = decideOutcome(plan, event, 40);
    // Then
    assert.equal(result.decision, "recommend-rollback");
    assert.equal(result.freeze, true);
  });
  it("P13-03 Given no safety telemetry, when the deadline expires, then outcomes are inconclusive", () => {
    // Given
    const row = { ...reading, health: "missing" };
    // When
    const result = decideOutcome(plan, row, 100);
    // Then
    assert.equal(result.decision, "inconclusive");
    assert.equal(result.freeze, true);
  });
  it("P13-04 Given no reversal grant, when a safety signal arrives, then exposure freezes without a deployment", () => {
    // Given
    const f = setup();
    f.expand();
    // When
    const result = f.r.record(
      f.event("incident", { health: "breach" }, "observe"),
    );
    // Then
    assert.equal(result.decision, "recommend-rollback");
    assert.equal(result.stage, 100);
    assert.equal(result.authorized, false);
  });
  it("P13-05 Given a duplicate rollout event, when repeated across a restart, then one transition is retained", () => {
    // Given
    const f = setup(),
      event = f.event(),
      grant = f.grant();
    f.r.record(event, grant);
    // When
    const result = f.open().record(event, grant);
    // Then
    assert.equal(result.status, "duplicate");
    assert.equal(f.r.status().stage, 5);
  });
  it("P13-06 Given healthy adoption, when the observation window closes, then the owner receives a keep recommendation", () => {
    // Given
    const row = { ...reading };
    // When
    const result = decideOutcome(plan, row, 100);
    // Then
    assert.equal(result.decision, "keep");
  });
  it("P13-07 Given sufficient evidence below target, when the window closes, then improvement is recommended", () => {
    // Given
    const row = { ...reading, successes: 60 };
    // When
    const result = decideOutcome(plan, row, 100);
    // Then
    assert.equal(result.decision, "improve");
  });
  it("P13-08 Given a small healthy sample, when an extension is available, then observation is extended once", () => {
    // Given
    const row = { ...reading, sample: 30, successes: 20 };
    // When
    const result = decideOutcome(plan, row, 100);
    // Then
    assert.equal(result.decision, "extend-observation");
  });
  it("P13-09 Given an exhausted extension budget, when the sample remains small, then the decision is inconclusive", () => {
    // Given
    const row = {
      ...reading,
      at: 120,
      through: 120,
      sample: 30,
      successes: 20,
    };
    // When
    const result = decideOutcome(plan, row, 120, true);
    // Then
    assert.equal(result.decision, "inconclusive");
  });
  it("P13-10 Given irreversible data, when recovery would destroy changes, then containment escalates", () => {
    // Given
    const p = { ...plan, recovery: { ...plan.recovery, irreversible: true } },
      row = { ...breach, pin: rolloutPin(p) };
    // When
    const result = decideOutcome(p, row, 40);
    // Then
    assert.equal(result.escalate, true);
    assert.equal(result.decision, "inconclusive");
  });
  it("P13-11 Given a disagreement queue, when measuring prevalence, then the biased rate is excluded", () => {
    // Given
    const input = { ...feedback, route: "disagreement" };
    // When
    const result = assessFeedback(input);
    // Then
    assert.equal(result.populationRate, null);
    assert.equal(result.adjustedSuccess, null);
  });
  it("P13-12 Given false blocks, when comparing prevention and product signals, then the rates stay separate", () => {
    // Given
    const input = { ...feedback };
    // When
    const result = assessFeedback(input);
    // Then
    assert.equal(result.prevention.falseBlockRate, 0.02);
    assert.equal(result.prevention.prevented, 3);
    assert.equal(result.curatedFailures, 4);
  });
  it("P13-13 Given a shifted population, when current labels are missing, then no corrected estimate appears", () => {
    // Given
    const input = { ...feedback, shift: true, current: false };
    // When
    const result = assessFeedback(input);
    // Then
    assert.equal(result.adjustedSuccess, null);
    assert.equal(result.requalify, true);
  });
  it("P13-14 Given a lost funnel event, when promotion lacks a replacement, then exposure stays at shadow", () => {
    // Given
    const f = setup({
      funnel: [{ event: "confirmed", retained: false, replacement: null }],
    });
    // When
    const result = f.r.record(f.event(), f.grant());
    // Then
    assert.equal(result.status, "held");
    assert.equal(result.stage, 0);
  });
  it("P13-15 Given a critical flag without rehearsal, when expansion is attempted, then the release is held", () => {
    // Given
    const f = setup({ containment: { ...plan.containment, tested: false } });
    // When
    const result = f.r.record(f.event(), f.grant());
    // Then
    assert.equal(result.status, "held");
  });
  it("P13-16 Given a stale canary receipt, when expanding again, then the cohort remains unchanged", () => {
    // Given
    const f = setup();
    f.r.record(f.event(), f.grant());
    f.state.now = 40;
    // When
    const result = f.r.record(
      f.event("second", { at: 14, through: 14 }),
      f.grant(),
    );
    // Then
    assert.equal(result.status, "held");
    assert.equal(result.stage, 5);
  });
  it("P13-17 Given an incomplete adoption window, when a guardrail trips, then safety takes priority", () => {
    // Given
    const row = {
      ...breach,
      sample: 0,
      successes: 0,
      variance: null,
      complete: false,
    };
    // When
    const result = decideOutcome(plan, row, 40);
    // Then
    assert.equal(result.decision, "recommend-rollback");
    assert.equal(result.freeze, true);
  });
});
describe("rollout cases from 18", () => {
  it("P13-18 Given a complete rollout, when the owner opens the report after restart, then the observed product outcome survives", () => {
    // Given
    const f = setup();
    f.expand();
    f.r.record(f.event("observed", {}, "observe"));
    // When
    const result = f.open().graph();
    // Then
    assert.equal(result.decision, "keep");
    assert.equal(result.history.length, 4);
    assert.deepEqual(trace(result.nodes, "observation", "inputs"), [
      "hypothesis",
      "observation",
      "release",
    ]);
  });
  it("P13-19 Given a poor outcome, when closing the observation window, then discovery is reopened", () => {
    // Given
    const f = setup();
    f.expand();
    f.r.record(f.event("outcome", { successes: 0 }, "observe"));
    // When
    const result = f.open().graph();
    // Then
    assert.equal(result.reopen, true);
    assert.equal(result.next, plan.next);
    assert.equal(result.decision, "improve");
  });
  it("P13-20 Given an unapproved rollback destination, when the safety guard trips, then no reversal is simulated", () => {
    // Given
    const f = setup();
    f.expand();
    // When
    const result = f.r.record(
      f.event("danger", { error: 0.5 }, "observe"),
      f.grant("rollback", { environment: "other" }),
    );
    // Then
    assert.equal(result.status, "contained");
    assert.equal(result.stage, 100);
  });
  it("P13-21 Given a separately scoped recovery, when a guardrail trips, then only the local simulated stage resets", () => {
    // Given
    const f = setup();
    f.expand();
    // When
    const result = f.r.record(
      f.event("danger", { latency: 300 }, "observe"),
      f.grant("rollback"),
    );
    // Then
    assert.equal(result.status, "simulated-rollback");
    assert.equal(result.stage, 0);
    assert.equal(result.authorized, false);
  });
  it("P13-22 Given a missing heartbeat, when a fresh positive reading arrives without resumption, then an explicit pause remains", () => {
    // Given
    const f = setup();
    f.r.record(f.event("loss", { health: "missing" }, "observe"));
    f.state.now++;
    // When
    const result = f.r.record(f.event("positive"), f.grant());
    // Then
    assert.equal(result.status, "held");
    assert.equal(result.stage, 0);
  });
  it("P13-23 Given a fresh independent resume, when a paused release restarts, then the dwell period restarts too", () => {
    // Given
    const f = setup();
    f.r.record(f.event("loss", { health: "missing" }, "observe"));
    f.state.now++;
    f.r.record(f.event("resume", {}, "resume"), f.grant("resume"));
    // When
    const result = f.r.record(f.event("fast"), f.grant());
    // Then
    assert.equal(result.status, "held");
    assert.equal(result.stage, 0);
  });
  it("P13-24 Given an extension already used, when repeated after a restart, then the original cap remains", () => {
    // Given
    const f = setup();
    f.expand();
    f.r.record(f.event("small", { sample: 1, successes: 1 }, "observe"));
    f.state.now = 120;
    // When
    const result = f
      .open()
      .record(f.event("again", { sample: 2, successes: 2 }, "observe"));
    // Then
    assert.equal(result.decision, "inconclusive");
    assert.equal(result.extended, true);
  });
  it("P13-25 Given an undersized sample before the deadline, when inspected, then adoption remains pending", () => {
    // Given
    const row = { ...reading, at: 30, through: 30, sample: 1, successes: 1 };
    // When
    const result = decideOutcome(plan, row, 30);
    // Then
    assert.equal(result.decision, "pending");
  });
  it("P13-26 Given high variance with a strong mean, when the window closes, then the signal cannot support retention", () => {
    // Given
    const row = { ...reading, variance: 0.9 };
    // When
    const result = decideOutcome(plan, row, 100);
    // Then
    assert.equal(result.decision, "inconclusive");
  });
  it("P13-27 Given a recent safety breach arriving out of order, when the previous report was healthy, then containment wins", () => {
    // Given
    const f = setup();
    f.expand();
    f.r.record(f.event("healthy", {}, "observe"));
    // When
    const result = f.r.record(
      f.event("late", { at: 99, through: 99, health: "breach" }, "observe"),
    );
    // Then
    assert.equal(result.decision, "recommend-rollback");
    assert.equal(result.freeze, true);
  });
  it("P13-28 Given a failed optional recovery verifier, when a confirmed breach requires a stop, then containment remains durable", () => {
    // Given
    const f = setup();
    f.expand();
    f.ports.verify = (_, proof) => {
      if (proof === b) throw Error("offline");
      return true;
    };
    // When
    const result = f.r.record(
      f.event("incident", { health: "breach" }, "observe"),
      f.grant("rollback", { proof: b }),
    );
    // Then
    assert.equal(result.status, "contained");
    assert.equal(f.open().status().freeze, true);
  });
  it("P13-29 Given a conflicting pair of health results, when a duplicate ID carries different readings, then the exposure freezes", () => {
    // Given
    const f = setup();
    f.expand();
    f.r.record(f.event("same", {}, "observe"));
    // When
    const result = f.r.record(f.event("same", { successes: 34 }, "observe"));
    // Then
    assert.equal(result.status, "conflict");
    assert.equal(result.freeze, true);
  });
  it("P13-30 Given an expired grant during verification, when the verifier advances the clock, then the rollout cannot advance", () => {
    // Given
    const f = setup();
    let i = 0;
    f.ports.verify = () => {
      if (++i === 2) f.state.now = 17;
      return true;
    };
    // When
    const result = f.r.record(f.event(), f.grant("advance", { expires: 16 }));
    // Then
    assert.equal(result.status, "held");
    assert.equal(result.stage, 0);
  });
  it("P13-31 Given a past deadline during grant verification, when a healthy canary is ready, then the release window cannot expand", () => {
    // Given
    const f = setup();
    f.state.now = 99;
    let i = 0;
    f.ports.verify = () => {
      if (++i === 2) f.state.now = 100;
      return true;
    };
    // When
    const result = f.r.record(f.event(), f.grant());
    // Then
    assert.equal(result.status, "held");
    assert.equal(result.stage, 0);
  });
  it("P13-32 Given a shadow write, when reporting normal conversion, then the violated suppression rule stops exposure", () => {
    // Given
    const f = setup();
    // When
    const result = f.r.record(
      f.event("write", { shadowEffects: 1 }),
      f.grant(),
    );
    // Then
    assert.equal(result.status, "contained");
    assert.equal(result.freeze, true);
  });
  it("P13-33 Given a separate environment, when replaying a canary receipt, then nothing is authorized", () => {
    // Given
    const row = { ...reading, pin: c };
    // When
    const result = decideOutcome(plan, row, 100);
    // Then
    assert.equal(result.matched, false);
    assert.equal(result.freeze, true);
  });
  it("P13-34 Given a stable validation population, when estimating a defect-positive rate, then corrected success keeps the right orientation", () => {
    // Given
    const input = { ...feedback };
    // When
    const result = assessFeedback(input);
    // Then
    assert.ok(Math.abs(result.adjustedSuccess - 0.9) < 1e-10);
    assert.equal(result.authorized, false);
  });
  it("P13-35 Given delayed expert labels, when calculating adjusted success, then the estimate stays open", () => {
    // Given
    const input = { ...feedback, labelDelay: true };
    // When
    const result = assessFeedback(input);
    // Then
    assert.equal(result.adjustedSuccess, null);
    assert.equal(result.requalify, true);
  });
  it("P13-36 Given a future health receipt, when measuring release status, then an inferred safety result is withheld", () => {
    // Given
    const row = { ...reading, at: 110 };
    // When
    const result = decideOutcome(plan, row, 100);
    // Then
    assert.equal(result.matched, false);
  });
  it("P13-37 Given a high-risk rollout without fresh independent controls, when an observer sends a stale event, then expansion is paused", () => {
    // Given
    const f = setup();
    f.expand();
    f.r.record(f.event("ok", {}, "observe"));
    f.state.now = 115;
    // When
    const result = f.r.status();
    // Then
    assert.equal(result.freeze, true);
    assert.equal(result.decision, "inconclusive");
  });
  it("P13-38 Given a target below the threshold, when an extension remains possible, then sufficient evidence cannot buy more time", () => {
    // Given
    const row = { ...reading, successes: 2 };
    // When
    const result = decideOutcome(plan, row, 100);
    // Then
    assert.equal(result.decision, "improve");
  });
  it("P13-39 Given an unapproved actuator grant, when the selected step exceeds the maximum, then exposure does not change", () => {
    // Given
    const f = setup();
    // When
    const result = f.r.record(
      f.event(),
      f.grant("advance", { maxExposure: 3 }),
    );
    // Then
    assert.equal(result.stage, 0);
  });
  it("P13-40 Given a confirmed safety incident, when a later optimistic signal arrives, then the incident remains latched", () => {
    // Given
    const f = setup();
    f.expand();
    f.r.record(f.event("alarm", { health: "breach" }, "observe"));
    // When
    const result = f.r.record(f.event("ok", {}, "observe"));
    // Then
    assert.equal(result.freeze, true);
    assert.equal(result.decision, "recommend-rollback");
  });
  it("P13-41 Given a missing feedback purpose grant, when attempting analytics, then the sample cannot be scored", () => {
    // Given
    const input = { ...feedback, consent: false };
    // When
    const result = () => assessFeedback(input);
    // Then
    assert.throws(result);
  });
});
describe("rollout cases from 42", () => {
  it("P13-42 Given a timed out observation with no product reading, when the owner checks the final cohort, then the result remains inconclusive", () => {
    // Given
    const f = setup();
    f.expand();
    // When
    const result = f.open().status();
    // Then
    assert.equal(result.decision, "inconclusive");
    assert.equal(result.freeze, true);
  });
  it("P13-43 Given a missed decision after extension, when the supervisor resumes, then an old extension cannot remain actionable", () => {
    // Given
    const f = setup();
    f.expand();
    f.r.record(f.event("low", { sample: 1, successes: 1 }, "observe"));
    f.state.now = 120;
    // When
    const result = f.open().status();
    // Then
    assert.equal(result.decision, "inconclusive");
  });
  it("P13-44 Given a receipt predating final exposure, when a full sample appears at the deadline, then it cannot establish a complete window", () => {
    // Given
    const f = setup();
    f.expand();
    // When
    const result = f.r.record(f.event("old", { through: 15 }, "observe"));
    // Then
    assert.equal(result.status, "held");
    assert.equal(result.freeze, true);
  });
  it("P13-45 Given a simulated recovery with the wrong policy, when submitting a grant, then the original cohort remains isolated", () => {
    // Given
    const f = setup();
    f.expand();
    // When
    const result = f.r.record(
      f.event("alarm", { health: "breach" }, "observe"),
      f.grant("rollback", { pin: b }),
    );
    // Then
    assert.equal(result.status, "contained");
    assert.equal(result.stage, 100);
  });
  it("P13-46 Given an already settled release, when changing the approved target under the same identity, then the historical decision cannot be overwritten", () => {
    // Given
    const f = setup();
    f.expand();
    const changed = { ...plan, target: 0.2 };
    f.state.current = rolloutPin(changed);
    const other = openRollout(f.root, changed, f.ports);
    cleanup.push(other.close);
    // When
    const result = () => other.status();
    // Then
    assert.throws(result);
  });
  it("P13-47 Given a healthy current population, when propagating independent sampling error, then uncertainty is reproducible and separate from the approval decision", () => {
    // Given
    const expected = assessFeedback(feedback);
    // When
    const result = assessFeedback(feedback);
    // Then
    assert.equal(result.uncertainty.trials, 512);
    assert.ok(result.uncertainty.low < 0.9 && result.uncertainty.high > 0.9);
    assert.deepEqual(result, expected);
  });
  it("P13-48 Given an infeasible adjustment, when error correction leaves the unit interval, then the estimate is withheld", () => {
    // Given
    const input = { ...feedback, flagged: 0 };
    // When
    const result = assessFeedback(input);
    // Then
    assert.equal(result.adjustedSuccess, null);
    assert.equal(result.requalify, true);
  });
  it("P13-49 Given an operational objective with a recorded rationale, when the availability target is met, then retention is recommended", () => {
    // Given
    const p = {
        ...plan,
        objective: "operational",
        rationale: "reliability",
        metric: "availability",
        direction: "higher",
        target: 0.99,
        funnel: [],
      },
      row = { ...reading, pin: rolloutPin(p), successes: 120 };
    // When
    const result = decideOutcome(p, row, 100);
    // Then
    assert.equal(result.decision, "keep");
  });
  it("P13-50 Given a safety loss during a delay, when observation is extended, then the stop overrides the prior extension", () => {
    // Given
    const f = setup();
    f.expand();
    f.r.record(f.event("postpone", { sample: 2, successes: 1 }, "observe"));
    f.state.now = 110;
    // When
    const result = f.r.record(
      f.event("unsafe", { health: "breach" }, "observe"),
    );
    // Then
    assert.equal(result.decision, "recommend-rollback");
    assert.equal(result.freeze, true);
  });
});
describe("rollout cases from 51", () => {
  it("P13-51 Given a supported shortfall, when a later favorable sample arrives after restart, then the closed decision cannot be replaced", () => {
    // Given
    const f = setup();
    f.expand();
    f.r.record(f.event("outcome", { successes: 0 }, "observe"));
    f.state.now++;
    // When
    const result = f.open().record(f.event("retry", {}, "observe"));
    // Then
    assert.equal(result.decision, "improve");
    assert.equal(f.r.graph().value, 0);
  });
  it("P13-52 Given a closed recommendation, when new safety harm arrives, then containment still wins", () => {
    // Given
    const f = setup();
    f.expand();
    f.r.record(f.event("outcome", {}, "observe"));
    f.state.now++;
    // When
    const result = f
      .open()
      .record(f.event("critical", { health: "breach" }, "observe"));
    // Then
    assert.equal(result.decision, "recommend-rollback");
    assert.equal(result.freeze, true);
  });
});
describe("rollout cases from 53", () => {
  it("P13-53 Given a fresh signed safety breach and a lagging product window, when the watermark predates the release, then exposure is contained", () => {
    // Given
    const f = setup();
    f.expand();
    // When
    const result = f.r.record(
      f.event("stop", { health: "breach", through: 0 }, "observe"),
    );
    // Then
    assert.equal(result.decision, "recommend-rollback");
    assert.equal(result.freeze, true);
  });
});
