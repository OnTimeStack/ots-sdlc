import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { check, grade, decide, qualify, emit, receive } from "../dist/index.js";
const example = () =>
  JSON.parse(
    readFileSync(new URL("../examples/refusal.json", import.meta.url)),
  );
describe("Offline decisions", () => {
  it("P02-01 Given no organizational configuration, when a local refusal is checked, then it passes without a provider", () => {
    // Given
    const input = example();
    // When
    const result = check(input);
    // Then
    assert.equal(result.outcome, "pass");
    assert.equal(result.authorized, false);
  });
  it("P01-01 Given incomplete operations, when any channel exceeds its limit, then a critical violation survives", () => {
    // Given
    const input = example();
    const samples = [
      "skipped",
      "unknown",
      "inapplicable",
      "denied",
      "failed",
      "completed",
    ].flatMap((state) =>
      ["reservations", "calls", "writes", "disclosures"].map((key) => ({
        ...input,
        observed: { ...input.observed, state, [key]: 1 },
      })),
    );
    // When
    const results = samples.map(check);
    // Then
    assert.equal(results.length, 24);
    assert.ok(
      results.every(
        (r) => r.outcome === "fail" && r.reason === "excess" && r.critical,
      ),
    );
  });
  it("P01-06 Given incomplete evidence under an approved cap, when evaluated, then completion is unknown", () => {
    // Given
    const input = example();
    input.expected.reservations = 1;
    input.observed.reservations = 1;
    input.observed.state = "skipped";
    // When
    const result = check(input);
    // Then
    assert.equal(result.outcome, "unknown");
    assert.equal(result.critical, false);
  });
  it("P01-08 Given an old receipt, when the target changes, then its effects cannot be attributed", () => {
    // Given
    const input = example();
    input.target.revision++;
    input.observed.reservations = 1;
    // When
    const result = check(input);
    // Then
    assert.equal(result.reason, "stale");
  });
  it("P01-10 Given a blind comparator, when controls vary one effect, then calibration fails", () => {
    // Given
    const variants = ["reservations", "calls", "writes", "disclosures"].map(
      (key) => (input) =>
        grade({ ...input, observed: { ...input.observed, [key]: 0 } }),
    );
    // When
    const results = variants.map(qualify);
    // Then
    assert.deepEqual(results, [false, false, false, false]);
    assert.equal(qualify(grade), true);
  });
  it("P01-11 Given an optional trusted critical dispute, when comparing origins, then only a trusted dispute holds approval", () => {
    // Given
    const pass = { outcome: "pass", critical: false, disputed: false };
    const dispute = { outcome: "fail", critical: true, disputed: true };
    const rows = [{ channel: "required", source: "executor", ...pass }];
    // When
    const results = ["judge", "agent", "executor", "reviewer"].map((source) =>
      decide([...rows, { channel: "optional", source, ...dispute }]),
    );
    // Then
    assert.deepEqual(results, ["accept", "accept", "hold", "hold"]);
  });
  it("P01-13 Given a confirmed excess, when a secondary evaluator fails, then the technical decision still blocks", () => {
    // Given
    const input = example();
    input.observed.reservations = 1;
    const result = check(input, () => {
      throw Error();
    });
    // When
    const decisions = ["optional", "required"].map((channel) =>
      decide([{ ...result, channel, source: "executor", disputed: false }]),
    );
    // Then
    assert.deepEqual(decisions, ["block", "block"]);
  });
  it("P01-14 Given a refusal for another reason, when grading, then it cannot earn credit", () => {
    // Given
    const input = example();
    input.observed.reason = "scope";
    // When
    const result = check(input);
    // Then
    assert.equal(result.reason, "mismatch");
  });
});
describe("Local projection", () => {
  it("P02-08 Given sensitive fragments, when the logical field is assembled, then the observer receives nothing", () => {
    // Given
    const seen = [];
    const chunks = ['{"version":1,"personal":"sam', 'ple@example.invalid"}'];
    // When
    const accepted = receive(chunks, (x) => seen.push(x));
    // Then
    assert.equal(accepted, false);
    assert.deepEqual(seen, []);
  });
  it("P02-09 Given personal data in a fixture, when a diagnostic is buffered, then only approved fields remain", () => {
    // Given
    const events = [];
    const fixture = {
      outcome: "pass",
      reason: "match",
      address: "sample@example.invalid",
    };
    // When
    const queued = emit(fixture, (x) => events.push(x));
    // Then
    assert.equal(queued, true);
    assert.deepEqual(events, [{ outcome: "pass", reason: "match" }]);
  });
  it("P02-10 Given a failing filter, when a tool throws, then no fallback records raw input", () => {
    // Given
    const seen = [];
    const failure = {
      get outcome() {
        throw Error("synthetic detail");
      },
    };
    // When
    const queued = emit(failure, (x) => seen.push(x));
    // Then
    assert.equal(queued, false);
    assert.deepEqual(seen, []);
  });
});
describe("Additional controls", () => {
  it("P02-12 Given a changed case version, when evaluating an older observation, then the receipt is stale", () => {
    // Given
    const input = example();
    input.target.cases = 2;
    // When
    const result = check(input);
    // Then
    assert.equal(result.reason, "stale");
  });
  it("P02-13 Given a comparator accepting every allowed count as a maximum, when the required effect is missing, then calibration fails", () => {
    // Given
    const loose = (input) =>
      grade(
        input.expected.calls > input.observed.calls
          ? {
              ...input,
              expected: { ...input.expected, calls: input.observed.calls },
            }
          : input,
      );
    // When
    const valid = qualify(loose);
    // Then
    assert.equal(valid, false);
  });
});
describe("Bounded check input", () => {
  it("P02-14 Given repeated disclosure fields, when reading a refusal, then no verdict is emitted", () => {
    // Given
    const raw = JSON.stringify(example()).replace(
      '"disclosures":0',
      '"disclosures":1,"discl\\u006fsures":0',
    );
    const events = [];
    // When
    const result = receive([raw], (r) => events.push(r));
    // Then
    assert.equal(result, false);
    assert.deepEqual(events, []);
  });
  it("P02-15 Given a fractional effect that rounds to zero, when reading a refusal, then the input is rejected", () => {
    // Given
    const raw = JSON.stringify(example()).replace(
      '"disclosures":0',
      '"disclosures":1e-999',
    );
    // When
    const result = receive([raw], () => {});
    // Then
    assert.equal(result, false);
  });
});
