import { strategyCases } from "../scripts/strategy-probe.mjs";
import { matchesTag } from "../scripts/release-tag.mjs";
import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { panel, source, now } from "./observation-fixture.mjs";
import { metricPin as pin } from "../scripts/metric-gate.mjs";
import {
  runtimeBinding,
  obligations,
  measure,
  requirements,
  evaluate,
} from "../scripts/publication.mjs";
import { engineeringContract, adapterVersion } from "../dist/index.js";
import { checks } from "../dist/domain/release.js";
import { fixture } from "../scripts/fixtures.mjs";
const passed = JSON.parse(
  readFileSync(new URL("cases.json", import.meta.url)),
).cases;
const rows = requirements(),
  artifact = pin("archive"),
  measured = measure(passed, rows);
async function proof() {
  const target = {
    host: "local",
    version: adapterVersion,
    artifact,
    edition: "core",
    surface: "cli",
    hostVersion: "example",
    capability: "check",
  };
  const receipts = checks.map((id) => ({
    scope: target,
    id,
    proof: pin(id),
    issued: now - 1,
    expires: now + 100,
    status: "observed",
  }));
  return {
    source,
    version: 1,
    observed: now,
    live: await panel(),
    release: { protocol: 1, target, receipts },
    profiles: engineeringContract().matrix.map(({ profile, checks }) => {
      const step = (phase) => ({
        ...(profile === "mql5"
          ? {
              strategy: strategyCases().map((c) => ({
                source: c.source,
                compile: pin([phase, c.stage, "compile"]),
                run: pin([phase, c.stage, "run"]),
                offline: true,
                trading: false,
                failures: c.expected,
              })),
            }
          : {}),
        runner: profile === "mql5" ? "strategy-tester" : "fixture",
        receipt: pin([profile, phase]),
        observed: ["pass", "assertion", "pass"],
      });
      const row = {
        profile,
        fixture: fixture(profile).tree,
        native: step("native"),
        environment: {
          image: pin(["image", profile]),
          build: pin(["build", profile]),
          start: step("start"),
          restart: step("restart"),
        },
        controls: checks.map((id) => ({ id, receipt: pin([profile, id]) })),
      };
      return { ...row, binding: runtimeBinding(source, row) };
    }),
  };
}
const gate = (b) => evaluate(measured, source, b, artifact, () => now);
it("P46-01 Given all offline checks, when live and runtime proof is absent, then allow CI but block publication", () => {
  // Given
  const m = measure(passed, rows);
  // When
  const result = evaluate(m, source);
  // Then
  assert.equal(result.offline, true);
  assert.equal(result.blocked, true);
  assert.equal(result.liveMissing.length, 48);
  assert.deepEqual(
    Object.values(m.totals).map((r) => r.passed),
    [12, 120, 192, 48, 384, 48,84,768],
  );
});
it("P46-02 Given an incomplete run, when a diagnostic is repeated or misplaced, then fail the mandatory check", () => {
  // Given
  const missing = rows.slice(1);
  // When
  for (const observed of [
    missing,
    [...missing, rows[1]],
    [...rows, rows[0]],
    [...missing, ["unrelated", rows[0][1]]],
  ]) {
    // Then
    assert.equal(measure(passed, observed).offline, false);
  }
  assert.equal(measure(passed.slice(1), rows).offline, false);
});
it("P46-03 Given a new profile or rule, when enforcement coverage is missing, then reject the contract", () => {
  // Given
  for (const change of [
    (c) => c.matrix.pop(),
    (c) => c.matrix[0].checks.pop(),
    (c) => (c.rules[0].runner = "P99"),
  ]) {
    const contract = engineeringContract();
    // When
    change(contract);
    // Then
    assert.equal(obligations(contract), false);
  }
});
it("P46-04 Given a complete synthetic panel, when assessing a specific artifact, then limit the result to technical readiness", async () => {
  // Given
  const b = await proof();
  // When
  const result = gate(b);
  // Then
  assert.equal(result.blocked, false);
  assert.equal(result.authorized, false);
  let tick = now;
  assert.equal(
    evaluate(measured, source, b, artifact, () => tick--).blocked,
    true,
  );
  const plugin = structuredClone(b);
  const target = {
    ...plugin.release.target,
    host: b.live.runs[0].host,
    edition: "manual",
    hostVersion: "editor",
    capability: "skills",
  };
  plugin.release.target = target;
  plugin.release.receipts.push({
    ...plugin.release.receipts[0],
    id: "live",
    proof: pin("live"),
  });
  for (const r of plugin.release.receipts) r.scope = target;
  assert.equal(gate(plugin).blocked, false);
  target.hostVersion = "unrelated";
  assert.equal(gate(plugin).blocked, true);
  assert.equal(
    evaluate(measured, source, b, pin("other"), () => now).blocked,
    true,
  );
});
it("P46-05 Given a reviewed artifact, when runtime or control evidence is duplicated or omitted, then block publication", async () => {
  // Given
  const b = await proof();
  for (const change of [
    (r) => r.pop(),
    (r) => r[0].controls.pop(),
    (r) => (r[1].native = r[0].native),
    (r) => (r[0].environment.restart = r[0].environment.start),
    (r) => (r[0].fixture = pin("other")),
    (r) => r[0].native.observed.fill("pass"),
  ]) {
    // When
    const copy = structuredClone(b);
    change(copy.profiles);
    // Then
    assert.equal(gate(copy).blocked, true);
  }
});
it("P46-06 Given missing live evidence or changed source, when checking the release, then reject stale readiness", async () => {
  // Given
  const b = await proof();
  // When
  const live = { ...b.live, runs: b.live.runs.slice(1) };
  // Then
  assert.equal(gate({ ...b, live }).blocked, true);
  assert.equal(gate({ ...b, source: pin("other") }).blocked, true);
  assert.equal(gate({ ...b, observed: now + 1 }).blocked, true);
  assert.equal(gate({ ...b, observed: 1 }).blocked, true);
});
it("P46-07 Given an independent review, when the receipt expires or is simulated, then fail even with passing tests", async () => {
  // Given
  const b = await proof();
  for (const patch of [
    { status: "simulated" },
    { expires: now },
    { proof: b.release.receipts[1].proof },
  ]) {
    // When
    const copy = structuredClone(b);
    Object.assign(copy.release.receipts[0], patch);
    // Then
    assert.equal(gate(copy).blocked, true);
  }
});

it("P46-08 Given a tag approval, when the name or commit or expiry differs, then fail the tag check", () => {
  // Given
  const commit = "a".repeat(40),
    seconds = 1800000000;
  const env = {
    QUALIFIED_COMMIT: commit,
    QUALIFIED_TAG: "fixture",
    GITHUB_REF_NAME: "fixture",
    EXPIRES: String(seconds + 30),
  };
  // When
  const attempts = [
    { GITHUB_REF_NAME: "other" },
    { QUALIFIED_COMMIT: "b".repeat(40) },
    { QUALIFIED_TAG: "" },
    { EXPIRES: String(seconds) },
    { EXPIRES: "9999999999" },
    { EXPIRES: "x+1" },
  ];
  // Then
  assert.equal(matchesTag(env, commit, seconds), true);
  for (const patch of attempts)
    assert.equal(matchesTag({ ...env, ...patch }, commit, seconds), false);
});

it("P46-09 Given a valid release, when a native result reuses a review receipt, then deny promotion", async (t) => {
  // Given
  const b = await proof();
  // When
  b.profiles[0].native.receipt = b.release.receipts[0].proof;
  // Then
  assert.equal(gate(b).blocked, true);
});
