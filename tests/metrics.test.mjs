import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compareMetrics, metricPin } from "../scripts/metric-gate.mjs";
const shared = {
  version: 1,
  dataset: "a".repeat(64),
  evaluator: "b".repeat(64),
  runtime: "c".repeat(64),
};
function fixture() {
  const reference = {
    ...shared,
    artifact: "d".repeat(64),
    cases: ["first", "second"].map((id) => ({
      id,
      category: "flow",
      rules: [
        {
          name: "misses",
          direction: "max",
          limit: 1,
          baseline: 0,
          tolerance: 0,
        },
        {
          name: "score",
          direction: "min",
          limit: 80,
          baseline: 90,
          tolerance: 2,
        },
      ],
    })),
  };
  const run = {
    ...shared,
    artifact: "e".repeat(64),
    cases: reference.cases.map(({ id }) => ({
      id,
      values: { misses: 0, score: 88 },
    })),
  };
  return { reference, run, pin: metricPin(reference) };
}
describe("Offline measurement controls", () => {
  it("P30-01 Given identical inputs, when results arrive out of order, then inclusive limits pass without authorization", () => {
    // Given
    const { reference, pin, run } = fixture();
    run.cases.reverse();
    // When
    const result = compareMetrics(reference, pin, run);
    // Then
    assert.equal(result.outcome, "pass");
    assert.equal(result.authorized, false);
    assert.equal(result.categories.flow.total, 2);
  });
  it("P30-02 Given a better average, when one case regresses within its absolute limit, then the regression still fails", () => {
    // Given
    const { reference, pin, run } = fixture();
    run.cases[0].values.score = 100;
    run.cases[1].values.score = 87;
    // When
    const result = compareMetrics(reference, pin, run);
    // Then
    assert.equal(result.outcome, "fail");
    assert.equal(result.failures[0].id, "second");
    assert.equal(result.failures[0].regression, true);
  });
  it("P30-03 Given a bad comparator, when the candidate matches it, then absolute limits still apply", () => {
    // Given
    const { reference, run } = fixture();
    reference.cases[0].rules[0].baseline = 2;
    run.cases[0].values.misses = 2;
    // When
    const result = compareMetrics(reference, metricPin(reference), run);
    // Then
    assert.equal(result.failures[0].absolute, true);
  });
  it("P30-04 Given a missing case, when comparing evidence, then hold the decision", () => {
    // Given
    let { reference, pin, run } = fixture();
    run.cases.pop();
    // When
    const result = compareMetrics(reference, pin, run);
    // Then
    assert.equal(result.outcome, "unknown");
  });
  it("P30-05 Given a duplicate case, when comparing evidence, then hold the decision", () => {
    // Given
    let { reference, pin, run } = fixture();
    run.cases[1] = run.cases[0];
    // When
    const result = compareMetrics(reference, pin, run);
    // Then
    assert.equal(result.outcome, "unknown");
  });
  it("P30-06 Given a missing measurement, when comparing evidence, then hold the decision", () => {
    // Given
    let { reference, pin, run } = fixture();
    delete run.cases[0].values.score;
    // When
    const result = compareMetrics(reference, pin, run);
    // Then
    assert.equal(result.outcome, "unknown");
  });
  it("P30-07 Given a changed threshold, when comparing evidence, then hold the decision", () => {
    // Given
    let { reference, pin, run } = fixture();
    reference.cases[0].rules[0].limit = 99;
    // When
    const result = compareMetrics(reference, pin, run);
    // Then
    assert.equal(result.outcome, "unknown");
  });
  it("P30-08 Given a stale evaluator, when comparing evidence, then hold the decision", () => {
    // Given
    let { reference, pin, run } = fixture();
    run.evaluator = "f".repeat(64);
    // When
    const result = compareMetrics(reference, pin, run);
    // Then
    assert.equal(result.outcome, "unknown");
  });
  it("P30-09 Given a changed dataset, when comparing evidence, then hold the decision", () => {
    // Given
    let { reference, pin, run } = fixture();
    run.dataset = "f".repeat(64);
    // When
    const result = compareMetrics(reference, pin, run);
    // Then
    assert.equal(result.outcome, "unknown");
  });
  it("P30-10 Given a different runtime, when comparing evidence, then hold the decision", () => {
    // Given
    let { reference, pin, run } = fixture();
    run.runtime = "f".repeat(64);
    // When
    const result = compareMetrics(reference, pin, run);
    // Then
    assert.equal(result.outcome, "unknown");
  });
  it("P30-11 Given a non-finite observation, when comparing evidence, then hold the decision", () => {
    // Given
    let { reference, pin, run } = fixture();
    run.cases[0].values.score = Infinity;
    // When
    const result = compareMetrics(reference, pin, run);
    // Then
    assert.equal(result.outcome, "unknown");
  });
  it("P30-12 Given an unexpected measurement, when comparing evidence, then hold the decision", () => {
    // Given
    let { reference, pin, run } = fixture();
    run.cases[0].values.extra = 0;
    // When
    const result = compareMetrics(reference, pin, run);
    // Then
    assert.equal(result.outcome, "unknown");
  });
  it("P30-13 Given duplicate rules, when comparing evidence, then hold the decision", () => {
    // Given
    let { reference, pin, run } = fixture();
    reference.cases[0].rules.push(reference.cases[0].rules[0]);
    pin = metricPin(reference);
    // When
    const result = compareMetrics(reference, pin, run);
    // Then
    assert.equal(result.outcome, "unknown");
  });
  it("P30-14 Given a sparse array, when comparing evidence, then hold the decision", () => {
    // Given
    let { reference, pin, run } = fixture();
    delete run.cases[0];
    // When
    const result = compareMetrics(reference, pin, run);
    // Then
    assert.equal(result.outcome, "unknown");
  });

  it("P30-15 Given a disguised reference, when custom serialization hides weaker limits, then reject the evidence", () => {
    // Given
    const { reference, pin, run } = fixture();
    const original = structuredClone(reference);
    reference.cases[0].rules[0].limit = 100;
    Object.defineProperty(reference, "toJSON", { value: () => original });
    // When
    const result = compareMetrics(reference, pin, run);
    // Then
    assert.equal(result.outcome, "unknown");
  });
  it("P30-16 Given a critical count, when a larger value is below the ceiling, then the upward regression still fails", () => {
    // Given
    const { reference, pin, run } = fixture();
    run.cases[0].values.misses = 1;
    // When
    const result = compareMetrics(reference, pin, run);
    // Then
    assert.equal(result.outcome, "fail");
    assert.equal(result.failures[0].absolute, false);
  });
});
