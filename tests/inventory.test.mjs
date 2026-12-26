import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { reconcile, matchesEvidence } from "../scripts/inventory.mjs";
describe("Coverage", () => {
  it("P02-04 Given a missing case and a duplicate, when compared with the inventory, then the check fails", () => {
    // Given
    const manifest = { version: 1, cases: ["Q01-01", "Q01-02"] };
    // When
    const ok = reconcile(manifest, ["Q01-01", "Q01-01"]);
    // Then
    assert.equal(ok, false);
  });
  it("P02-16 Given a shared test file, when one group omits it, then its evidence is incomplete", () => {
    // Given
    const files = new Map([
      ["a", "one"],
      ["b", "shared"],
      ["c", "shared"],
    ]);
    const group = { cases: ["a", "b"], evidencePaths: ["one"] };
    // When
    const complete = matchesEvidence(group, files);
    // Then
    assert.equal(complete, false);
    assert(matchesEvidence({ cases: ["c"], evidencePaths: ["shared"] }, files));
  });
});
