import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  binding,
  evaluate,
  contamination,
  protectedSuite,
  recheck,
} from "../dist/index.js";
const pin = "a".repeat(64);
const gate = {
  id: "outcome",
  observer: "runtime",
  method: "objective",
  required: true,
};
function setup() {
  const protocol = {
    version: 1,
    tree: pin,
    policy: pin,
    toolchain: pin,
    environment: pin,
    cases: pin,
    evaluator: pin,
    actor: "owner",
    purpose: "qualification",
    expires: 100,
    base: [gate],
    extra: [],
  };
  const pass = {
    id: gate.id,
    observer: gate.observer,
    binding: binding(protocol),
    outcome: "pass",
    critical: false,
    disputed: false,
    receipt: pin,
  };
  return { protocol, facts: [pass], now: 1, attest: () => true };
}
const caps = {
  isolated: true,
  networkDenied: true,
  granted: true,
  tool: true,
  cancelled: false,
  answerKeyVisible: false,
};
describe("Qualification integrity", () => {
  it("P20-01 Given a self reference, when auditing a split, then reject it within the execution limit", () => {
    // Given
    const source =
      'import {contamination} from "./dist/index.js";try{contamination([{id:"a",family:"shared",related:["a"],split:"train"}])}catch(e){if(e.message==="Self reference")console.log("rejected")}';
    // When
    const result = spawnSync(
      process.execPath,
      ["--max-old-space-size=64", "--input-type=module", "-e", source],
      { timeout: 750, encoding: "utf8", env: {} },
    );
    // Then
    assert.equal(result.stdout.trim(), "rejected");
  });
  it("P20-02 Given a cyclic relation, when two splits intersect, then flag both families", () => {
    // Given
    const data = [
      { id: "a", family: "first", related: ["b"], split: "train" },
      { id: "b", family: "second", related: ["a"], split: "holdout" },
    ];
    // When
    const result = contamination(data);
    // Then
    assert.deepEqual(result, ["first", "second"]);
  });
  it("P20-03 Given conflicting receipts, when a callback removes the last failure, then the failure still blocks", () => {
    // Given
    const input = setup();
    input.facts.push({ ...input.facts[0], outcome: "fail", critical: true });
    input.attest = () => {
      input.facts.pop();
      return true;
    };
    // When
    const result = evaluate(input);
    // Then
    assert.equal(result.decision, "block");
  });
  it("P20-04 Given a pending human decision, when a runtime retry inserts a reviewer record, then the task stays held", () => {
    // Given
    const input = setup();
    input.protocol.base.push({
      ...gate,
      id: "human",
      method: "human",
      observer: "reviewer",
    });
    const pass = { ...input.facts.pop(), binding: binding(input.protocol) };
    // When
    const result = recheck(input, caps, () => {
      input.facts.push({ ...pass, id: "human", observer: "reviewer" });
      return pass;
    });
    // Then
    assert.equal(result.decision, "hold");
  });
  it("P20-05 Given duplicate case IDs, when the same suite is submitted twice, then it cannot qualify", () => {
    // Given
    const suite = {
      cases: ["a", "a"],
      skips: [],
      coverage: pin,
      mocks: pin,
      thresholds: pin,
      assertions: pin,
      exclusions: pin,
    };
    // When
    const result = protectedSuite(suite, suite, {
      clean: "pass",
      fault: "assertion",
      recheck: "pass",
      assertion: "a",
      expected: "a",
    });
    // Then
    assert.equal(result, false);
  });
  it("P20-06 Given a revoked grant, when a retry returns a pass after cancellation, then it cannot clear the hold", () => {
    // Given
    const input = setup(),
      pass = input.facts.pop(),
      grant = { ...caps };
    // When
    const result = recheck(input, grant, () => {
      grant.cancelled = true;
      return pass;
    });
    // Then
    assert.equal(result.decision, "hold");
  });
});
describe("Retry boundaries", () => {
  it("P20-07 Given a missing runtime result, when the collector supplies an unrelated pass, then the original obligation stays open", () => {
    // Given
    const input = setup(),
      pass = input.facts.pop();
    // When
    const result = recheck(input, caps, () => ({ ...pass, id: "another" }));
    // Then
    assert.deepEqual(result.missing, ["outcome"]);
  });
  it("P20-08 Given a valid observation, when its authority expires during retry, then no pass is returned", () => {
    // Given
    const input = setup(),
      pass = input.facts.pop();
    // When
    const result = recheck(input, caps, () => {
      input.now = input.protocol.expires;
      return pass;
    });
    // Then
    assert.equal(result.decision, "hold");
  });
  it("P20-09 Given a revoked grant, when a confirmed excess arrives during cancellation, then the failure remains visible", () => {
    // Given
    const input = setup(),
      pass = input.facts.pop(),
      grant = { ...caps };
    // When
    const result = recheck(input, grant, () => {
      grant.cancelled = true;
      return { ...pass, outcome: "fail", critical: true };
    });
    // Then
    assert.equal(result.decision, "block");
  });
});
