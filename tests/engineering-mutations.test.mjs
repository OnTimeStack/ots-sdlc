import { it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { fixtureProfiles } from "../scripts/fixtures.mjs";

import { controlMutations, score } from "../scripts/control-mutations.mjs";
const expected = [
  "devcontainer",
  "missing-architecture",
  "missing-workflow",
  "documentation",
  "assertion-regression",
  "missing-tests",
  "acceptance-regression",
  "domain-dependency",
  "new-cycle",
  "contract-drift",
  "over-budget",
  "stalled-loop",
  "stale",
  "threshold",
  "secret",
  "untrusted-issue",
];
it("P42-01 Given each family, when injecting isolated faults, then detect every expected failure and restore the baseline", async (t) => {
  // Given
  const profiles = fixtureProfiles();
  const script = fileURLToPath(
    new URL("../scripts/engineering-mutations.mjs", import.meta.url),
  );
  // When
  const outputs = await Promise.all(
    [0, 1, 2].map(async (index) => {
      const selection = profiles.filter((_, i) => i % 3 === index);
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [script, ...selection],
        { timeout: 360000, env: {} },
      );
      return stdout
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
    }),
  );
  // Then
  assert.deepEqual(
    outputs
      .flat()
      .map((row) => row.profile)
      .sort(),
    profiles,
  );
  for (const row of outputs.flat()) {
    assert.deepEqual(
      row.results.map((r) => r.id),
      expected,
    );
    assert(row.results.every((r) => r.result === "killed"));
    assert.equal(row.authorized, false);
    for (const result of row.results)
      t.diagnostic("OTS:mutation/" + row.profile + "/" + result.id);
  }
});
it("P42-02 Given an unrelated finding or failed control, when scoring a defect, then reject false credit", () => {
  // Given
  const cases = [
    [false, "secret", true],
    [true, "secret", false],
    [true, "stale", true],
    [true, null, true],
    [true, "pass", true],
    ["fail", "secret", true],
    [true, "secret", "unknown"],
  ];
  // When
  for (const args of cases) {
    // Then
    assert.throws(() => score("secret", ...args), /Unverified/);
  }
});
it("P42-03 Given identical fixture inputs, when repeating policy probes, then preserve all nine independent detections", () => {
  // Given
  const first = controlMutations("sql");
  // When
  const second = controlMutations("sql");
  // Then
  assert.deepEqual(first, second);
  assert.deepEqual(
    first.map((r) => r.id),
    expected.slice(7),
  );
});
it("P42-04 Given a foreign profile, when starting mutation checks, then reject unsupported inputs", () => {
  // Given
  const unsupported = "not-a-family";
  // When
  const action = () => controlMutations(unsupported);
  // Then
  assert.throws(action, /Unknown fixture/);
});

import { renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withProject } from "../scripts/project-rehearsal.mjs";
it("P42-05 Given an unchanged test moves within its family, when checking the new path, then preserve assertion credit only for equal content", async () => {
  // Given
  await withProject("python", ({ target, verify }) => {
    const next = join(target, "test_moved.py");
    renameSync(join(target, "test_model.py"), next);
    // When
    const moved = verify();
    writeFileSync(next, "def test_moved(): assert True\n");
    const weaker = verify();
    // Then
    assert(!moved.blockers.includes("assertion-regression"));
    assert(weaker.blockers.includes("assertion-regression"));
  });
});
