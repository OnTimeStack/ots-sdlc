import { it } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { unlinkSync, writeFileSync, existsSync } from "node:fs";
import { withProject, snapshot } from "../scripts/project-rehearsal.mjs";
import { fixtureProfiles } from "../scripts/fixtures.mjs";
import { adapterVersion } from "../dist/index.js";

it("P65-01 Given each prepared profile, when inspecting local coverage, then separate current policy from unobserved execution", async () => {
  for (const profile of fixtureProfiles())
    await withProject(profile, ({ local }) => {
      // Given
      const report = local.audit;
      // When
      const row = report.profiles.find((p) => p.profile === profile);
      // Then
      assert.equal(report.version, adapterVersion);
      assert.equal(report.policy, "current");
      assert.equal(report.verifier, "current");
      assert.equal(report.environment, "generated");
      assert.equal(report.protection, "unverified");
      assert.equal(row.tests, "present");
      assert.equal(row.execution, "unverified");
      assert.equal(row.productJob, "configured");
      assert.equal(report.instructions.length, 4);
      assert(report.instructions.every((x) => x.state === "current"));
      assert.equal(report.registered, true);
      assert.equal(report.authorized, false);
    });
});

it("P65-02 Given an older checkout without registration on any profile, when auditing, then expose every missing instruction and job without writing", async () => {
  for (const profile of fixtureProfiles())
    await withProject(profile, ({ target, runCLI }) => {
      // Given
      for (const path of [
        "AGENTS.md",
        "RULES.md",
        "CLAUDE.md",
        "GEMINI.md",
        "docs/engineering.json",
        ".github/ots-sdlc/product-tests.mjs",
        "docs/architecture.json",
      ])
        unlinkSync(join(target, path));
      const before = snapshot(target);
      // When
      const report = runCLI(target, "auto", "audit");
      // Then
      assert.equal(report.skill, "ots-review");
      assert.equal(report.registered, false);
      assert.notEqual(report.exit, 0);
      assert.equal(report.audit.instructions.length, 4);
      assert(report.audit.instructions.every((x) => x.state === "missing"));
      assert.equal(report.audit.profiles[0].productJob, "missing");
      assert.equal(report.audit.engineering, "missing");
      assert.equal(report.audit.architecture, "missing");
      assert.equal(report.audit.policy, "incomplete");
      assert.equal(snapshot(target), before);
    });
});

it("P65-03 Given an untrusted policy with an unexpected file, when checking CI, then fail without echoing its name or repairing anything", async () => {
  // Given
  await withProject("go", ({ target, runCLI }) => {
    const extra = join(target, ".github/ots-sdlc/private-context.txt");
    writeFileSync(extra, "sensitive example");
    // When
    const report = runCLI(target, "ci", "--write");
    // Then
    assert.equal(report.pass, false);
    assert.equal(report.unexpected, true);
    assert(!JSON.stringify(report).includes("private-context"));
    assert(existsSync(extra));
  });
});

it("P65-04 Given custom instructions and a changed workflow, when inspecting an unregistered checkout, then distinguish drift from missing approval", async () => {
  // Given
  await withProject("js-ts", ({ target, runCLI }) => {
    writeFileSync(join(target, "RULES.md"), "private instructions");
    writeFileSync(
      join(target, ".github/workflows/ots-governance.yml"),
      "custom",
    );
    // When
    const { audit } = runCLI(target, "auto");
    // Then
    assert.equal(
      audit.instructions.find((x) => x.path === "RULES.md").state,
      "different",
    );
    assert.equal(audit.architecture, "present");
    assert.equal(audit.policy, "different");
    assert.equal(audit.verifier, "unrecognized");
    assert.equal(audit.profiles[0].productJob, "unverified");
    assert.equal(audit.registered, false);
    assert(!JSON.stringify(audit).includes("private instructions"));
  });
});
