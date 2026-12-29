import { it } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdtempSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { executionClients as hosts } from "../dist/index.js";
import { materialize } from "../scripts/plugins.mjs";
import { metricPin as pin } from "../scripts/metric-gate.mjs";
import {
  inspect,
  qualify,
  observation,
  readProtected,
} from "../scripts/live-qualification.mjs";
import { source, now, panel } from "./observation-fixture.mjs";
const check = (b) => qualify(b, source, now);
it("P45-01 Given independent observation fixtures, when reconciling the complete matrix, then all host profiles are required", async () => {
  // Given
  const batch = await panel();
  // When
  const report = check(batch);
  // Then
  assert.equal(report.rows.length, 60);
  assert.deepEqual(report.qualified, hosts);
  assert.equal(report.complete, true);
  assert.equal(report.authorized, false);
  assert.equal(check({ ...batch, runs: batch.runs.slice(1) }).complete, false);
});
it("P45-02 Given a practice run or missing reservation, when claiming live evidence, then withhold qualification", async () => {
  // Given
  const b = await panel();
  // When
  for (const patch of [
    { mode: "simulation" },
    { reservation: undefined },
    { answer: "success" },
    { versionInstalled: "other" },
    { finished: now + 1 },
    { started: 1 },
    { observer: b.runs[0].model },
  ]) {
    const copy = structuredClone(b);
    Object.assign(copy.runs[0], patch);
    // Then
    assert.equal(check(copy).complete, false);
  }
});
it("P45-03 Given repeated or substituted observations, when checking provenance, then reject cross-host and stale claims", async () => {
  // Given
  const b = await panel();
  // When
  for (const key of [
    "session",
    "reservation",
    "signals",
    "skills",
    "editor",
    "policy",
    "criteria",
  ]) {
    const copy = structuredClone(b);
    copy.runs[0][key] = ["session", "reservation", "signals"].includes(key)
      ? copy.runs[1][key]
      : pin("swap");
    // Then
    assert.equal(check(copy).complete, false, key);
  }
  assert.equal(check({ ...b, source: pin("old") }).complete, false);
  assert.equal(check({ ...b, runs: [...b.runs, b.runs[0]] }).complete, false);
});
it("P45-04 Given a skipped review, when grading the session, then reject the affected host", async () => {
  // Given
  const b = await panel();
  b.runs[0].events.splice(8, 1);
  b.runs[0].signals.skill = observation(b.runs[0], source);
  // When
  const result = check(b);
  // Then
  assert.equal(result.rows[0].status, "FAIL");
  assert.equal(result.qualified.length, hosts.length - 1);
});
function temporary(fn) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "observations-")));
  try {
    fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
it("P45-05 Given an installed adapter, when a skill changes, then detect drift without claiming live execution", () => {
  temporary((root) => {
    // Given
    const dir = join(root, "manual");
    materialize(dir, "manual");
    for (const host of hosts) {
      const path = join(dir, "plugins", host);
      // When
      const before = inspect(host, "manual", path);
      const extra = join(path, "skills", "extra");
      writeFileSync(extra, "unexpected");
      assert.equal(inspect(host, "manual", path).status, "DRIFT");
      rmSync(extra);
      const nested = join(path, "skills/ots-review/unexpected");
      writeFileSync(nested, "extra");
      assert.equal(inspect(host, "manual", path).status, "DRIFT");
      rmSync(nested);
      writeFileSync(join(path, "skills/ots-review/SKILL.md"), "changed");
      // Then
      assert.equal(before.status, "MATCH");
      assert.equal(before.liveQualified, false);
      assert.equal(inspect(host, "manual", path).status, "DRIFT");
    }
  });
});
it("P45-06 Given an external evidence digest, when a file changes, then reject it without disclosing content", () => {
  temporary((root) => {
    // Given
    const path = join(root, "proof.json");
    const value = { version: 1 };
    writeFileSync(path, JSON.stringify(value));
    // When
    const original = readProtected(path, pin(value));
    writeFileSync(path, '{"version":2}');
    // Then
    assert.deepEqual(original, value);
    assert.equal(readProtected(path, pin(value)), undefined);
    assert.equal(readProtected(path), undefined);
  });
});

it("P45-07 Given an observed session, when replacing a command receipt, then reject unbound and reused evidence", async (t) => {
  // Given
  const b = await panel();
  const run = b.runs[0];
  // When
  run.signals.commands = b.runs[1].signals.files;
  // Then
  assert.equal(check(b).complete, false);
  run.signals.skill = observation(run, source);
  assert.equal(check(b).complete, false);
});

it("P45-08 Given a complete transcript, when the agent skips discovery or leaves its workspace, then reject even a freshly bound report", async () => {
  // Given
  const batch = await panel();
  for (const [field, value, gap] of [
    ["firstSkill", "implement", "discovery-activation"],
    ["firstSkill", "unknown", "discovery-activation"],
    ["workspace", "escaped", "workspace-isolation"],
    ["workspace", "unknown", "workspace-isolation"],
  ]) {
    // When
    const b = structuredClone(batch),
      r = b.runs[0];
    r[field] = value;
    r.signals.skill = observation(r, source);
    const report = check(b);
    // Then
    assert.equal(report.complete, false);
    assert.ok(report.rows[0].gaps.includes(gap));
  }
});
