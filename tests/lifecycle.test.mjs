import { it } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { behavioralRed, engineeringContract } from "../dist/index.js";
import { exercise, replay } from "../scripts/lifecycle.mjs";
import { withProject } from "../scripts/project-rehearsal.mjs";
import { metricPin } from "../scripts/metric-gate.mjs";
it("P41-01 Given all profiles and work contexts, when exercising generated CI and workflow transitions, then visit every milestone without granting release", async (t) => {
  // Given
  const contract = engineeringContract();
  let count = 0;
  // When
  for (const { profile } of contract.matrix) {
    const r = await exercise(profile);
    // Then
    assert.equal(r.structure, true);
    assert.equal(r.authorized, false);
    assert.equal(r.environment, "generated");
    assert.deepEqual(
      r.journeys.map((j) => j.work),
      contract.work,
    );
    for (const j of r.journeys) {
      assert.deepEqual(j.stages, contract.stages);
      assert.equal(j.live, "UNKNOWN");
      assert(j.trace.includes("problem") && j.trace.includes("scenario"));
      t.diagnostic("OTS:journey/" + profile + "/" + j.work);
      count++;
    }
  }
  assert.equal(count, 120);
});
it("P41-02 Given a missing required control, when verification runs, then stop before review", async () => {
  // Given
  await withProject("python", (p) => {
    // When
    const r = replay(p, "fix", "EVAL-02");
    // Then
    assert.equal(r.held, "verification");
    assert(!r.stages.includes("review"));
    assert.equal(replay(p, "feature", "LEARN-01").held, "learning");
    assert.equal(replay(p, "migration", "G04").held, "verification");
    assert.equal(replay(p, "existing", "OBS-01").held, null);
    assert.equal(replay(p, "dependency", "CI-01").held, "delivery");
  });
});
it("P41-03 Given a stale positive observation, when replaying the test cycle, then require both greens to cover the same tree", () => {
  // Given
  const rows = ["assertion", "pass", "pass"].map((outcome, i) => ({
    outcome,
    tree: metricPin(i),
    scenario: "example",
    assertion: metricPin("expected"),
  }));
  // When
  const result = behavioralRed(rows);
  // Then
  assert.equal(result, false);
});
it("P41-04 Given a changed test after inspection, when advancing, then detect drift beyond the source file", async () => {
  // Given
  await withProject("js-ts", (p) => {
    // When
    writeFileSync(join(p.target, "model.test.ts"), "");
    // Then
    assert.throws(() => replay(p, "feature"), /Candidate drift/);
  });
});
it("P41-05 Given a technical review finding, when a simulated waiver exists, then withhold delivery", async () => {
  // Given
  await withProject("go", (p) => {
    // When
    p.initial.blockers.push("documentation");
    // Then
    assert.equal(replay(p, "resume").held, "review");
  });
});
