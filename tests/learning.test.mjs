import { it } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { fixtureProfiles } from "../scripts/fixtures.mjs";
import { passed, regressions } from "../scripts/learning.mjs";
import { measure, requirements } from "../scripts/publication.mjs";
import cases from "./cases.json" with { type: "json" };
const runner = fileURLToPath(
  new URL("../scripts/learning.mjs", import.meta.url),
);
it("P47-01 Given each supported family, when reproducing reviewed defects, then catch the fault and preserve the repaired and neighboring cases", async (t) => {
  // Given
  const profiles = fixtureProfiles();
  // When
  const runs = await Promise.all(
    [0, 1, 2].map(async (i) => {
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [runner, ...profiles.filter((_, j) => j % 3 === i)],
        { timeout: 360000, env: {} },
      );
      return stdout.trim().split("\n").map(JSON.parse);
    }),
  );
  // Then
  assert.deepEqual(
    runs
      .flat()
      .map((r) => r.profile)
      .sort(),
    profiles,
  );
  for (const { rows, profile, authorized } of runs.flat()) {
    assert.equal(authorized, false);
    assert.deepEqual(
      rows.map((r) => r.id),
      regressions,
    );
    for (const row of rows) {
      assert.equal(passed(row), true);
      t.diagnostic("OTS:regression/" + profile + "/" + row.id);
    }
  }
});
it("P47-02 Given a repair, when a reproduction or healthy control is absent, then withhold regression credit", () => {
  // Given
  const good = {
    id: "new-cycle",
    reproduced: true,
    corrected: true,
    neighbor: true,
  };
  // When
  for (const patch of [
    { id: "unrelated" },
    { reproduced: false },
    { corrected: "true" },
    { neighbor: undefined },
  ]) {
    // Then
    assert.equal(passed({ ...good, ...patch }), false);
  }
});
it("P47-03 Given complete CI evidence, when a regression row is removed or duplicated, then fail the report", () => {
  // Given
  const all = requirements(),
    rows = all.filter(([, id]) => id.startsWith("regression/"));
  // When
  const missing = all.filter((row) => row !== rows[0]);
  // Then
  assert.equal(rows.length, 48);
  assert.equal(measure(cases.cases, missing).offline, false);
  assert.equal(measure(cases.cases, [...missing, rows[1]]).offline, false);
});
