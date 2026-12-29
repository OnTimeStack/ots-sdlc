import { it } from "node:test";
import assert from "node:assert/strict";
import { scoreRegions } from "../plugins/opencode/regions.js";

it("P62-80 Given overlapping targets, when a shared detection has an alternative match, then recover both targets in any order", () => {
  // Given
  const targets = [
    [0, 0, 10, 10],
    [4, 0, 10, 10],
  ];
  const shared = [1, 0, 10, 10];
  // When
  const result = scoreRegions(targets, [shared, targets[0]]);
  // Then
  assert.equal(result.pass, true);
  assert.equal(result.matches.length, 2);
  assert(scoreRegions(targets, [targets[0], shared]).pass);
});

it("P62-81 Given the expected detection count, when a duplicate or unrelated object replaces one target, then fail with the missed region", () => {
  // Given
  const targets = [
    [0, 0, 8, 8],
    [15, 4, 6, 6],
  ];
  // When
  const copy = scoreRegions(targets, [targets[0], targets[0]]);
  const other = scoreRegions(targets, [targets[0], [4, 30, 8, 8]]);
  // Then
  assert.equal(copy.pass, false);
  assert.equal(other.pass, false);
  assert.deepEqual(copy.missed, [1]);
  assert.deepEqual(other.missed, [1]);
  assert.deepEqual(copy.duplicates, [1]);
  assert.deepEqual(other.extras, [1]);
});

it("P62-82 Given a negative control, when scoring empty or malformed results, then accept only valid empty evidence", () => {
  // Given
  const sample = [0, 0, 8, 8];
  // When
  const clean = scoreRegions([], []);
  const falseAlarm = scoreRegions([], [sample]);
  // Then
  assert(clean.pass);
  assert(!falseAlarm.pass);
  assert(!scoreRegions([sample], []).pass);
  assert.throws(() => scoreRegions([sample], [[0, 0, 0, 8]]));
  assert.throws(() => scoreRegions([sample], new Array(1)));
  assert.throws(() => scoreRegions([sample], [sample], 0));
  assert.throws(() => scoreRegions([[0, NaN, 8, 8]], []));
});
