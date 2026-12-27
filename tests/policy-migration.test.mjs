import { it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  rmSync,
  unlinkSync,
  linkSync,
} from "node:fs";
import { join } from "node:path";
import { fixtureProfiles } from "../scripts/fixtures.mjs";
import { snapshot, withProject } from "../scripts/project-rehearsal.mjs";

const guidance = [
  "AGENTS.md",
  "RULES.md",
  "CLAUDE.md",
  "GEMINI.md",
  "docs/engineering.json",
];
const workflow = ".github/workflows/ots-governance.yml";
function stage({ target, base, runCLI }, name) {
  const pins = ["architecture", "documentation"].map((k) =>
    createHash("sha256")
      .update(readFileSync(join(base, "docs", k + ".json")))
      .digest("hex"),
  );
  return {
    preview: () => runCLI(target, "migrate", name),
    apply: (plan, records = pins) =>
      runCLI(target, "migrate", name, "--apply", plan, ...records),
  };
}
it("P66-01 Given every official profile without managed defaults, when applying separately pinned migrations, then restore only the reviewed files and pass the trusted verifier", async () => {
  for (const profile of fixtureProfiles())
    await withProject(profile, (f) => {
      // Given
      const { target, tree, verify } = f;
      for (const path of [
        ...guidance,
        workflow,
        ".github/ots-sdlc",
        ".devcontainer.json",
        ".sdlc-container",
      ])
        rmSync(join(target, path), { force: true, recursive: true });
      const reports = [];
      // When
      for (const name of ["instructions", "environment", "ci"]) {
        const { preview, apply } = stage(f, name);
        const before = snapshot(target),
          p = preview();
        assert.equal(before, snapshot(target));
        assert.equal(p.exit, 0, JSON.stringify(p.blockers));
        reports.push(apply(p.plan));
      }
      // Then
      for (const r of reports) {
        assert.equal(r.exit, 0, JSON.stringify(r.blockers));
        assert(r.written > 0);
        assert.equal(r.authorized, false);
        assert.equal(r.externalAction, false);
      }
      assert.equal(snapshot(target), tree);
      assert.equal(verify().pass, true);
      assert.deepEqual(stage(f, "ci").preview().changes, []);
    });
});
it("P66-02 Given custom instructions on every profile, when another file is missing, then refuse the entire instruction stage and preserve local content", async () => {
  for (const profile of fixtureProfiles())
    await withProject(profile, (f) => {
      // Given
      writeFileSync(join(f.target, "AGENTS.md"), "private local notes");
      unlinkSync(join(f.target, "RULES.md"));
      const before = snapshot(f.target);
      // When
      const report = stage(f, "instructions").preview();
      // Then
      assert(report.blockers.includes("custom-instructions"));
      assert(!JSON.stringify(report).includes("private local notes"));
      assert.equal(report.plan, null);
      assert.equal(snapshot(f.target), before);
    });
});
it("P66-03 Given an authorized stage, when the snapshot or trusted references change, then reject stale grants before writing", async () => {
  // Given
  await withProject("go", (f) => {
    const file = join(f.target, "RULES.md");
    unlinkSync(file);
    const { preview, apply } = stage(f, "instructions");
    const p = preview();
    // When
    const wrong = apply(p.plan, ["a".repeat(64), "b".repeat(64)]);
    writeFileSync(join(f.target, "README.md"), "changed");
    const stale = apply(p.plan);
    // Then
    assert.notEqual(wrong.exit, 0);
    assert.notEqual(stale.exit, 0);
    assert(!existsSync(file));
  });
});
it("P66-04 Given a changed verifier, when requesting an upgrade, then preserve the policy and reject a mixed installation", async () => {
  // Given
  await withProject("python", (f) => {
    const path = join(f.target, ".github/ots-sdlc/adapters/ci-runner.js");
    writeFileSync(path, "// Local customization");
    const before = snapshot(f.target);
    // When
    const result = stage(f, "ci").preview();
    // Then
    assert(result.blockers.includes("unrecognized-policy"));
    assert.equal(result.plan, null);
    assert.equal(snapshot(f.target), before);
  });
});
it("P66-05 Given a linked instruction file, when requesting changes, then refuse writes including neighboring files", async () => {
  // Given
  await withProject("python", (f) => {
    const file = join(f.target, "AGENTS.md");
    unlinkSync(file);
    linkSync(join(f.base, "AGENTS.md"), file);
    unlinkSync(join(f.target, "RULES.md"));
    // When
    const result = stage(f, "instructions").preview();
    // Then
    assert.notEqual(result.exit, 0);
    assert(!existsSync(join(f.target, "RULES.md")));
  });
});

it("P66-06 Given a stale acceptance snapshot without registration, when both review and migration inspect it, then hold the change even if documentation structure passes", async () => {
  // Given
  await withProject("js-ts", (f) => {
    writeFileSync(
      join(f.target, "PLAN.md"),
      f.plan.replace("return true", "return false"),
    );
    // When
    const report = f.runCLI(f.target, "auto", "audit");
    const preview = stage(f, "instructions").preview();
    // Then
    assert.equal(report.documentation.verdict, "pass");
    assert.equal(report.audit.baseline.scenarios, "different");
    assert(report.blockers.includes("evaluation-design-drift"));
    assert(preview.blockers.includes("evaluation-design-drift"));
    assert.equal(preview.plan, null);
  });
});
it("P66-07 Given a generated rules file that links to a missing engineering checklist, when repairing that record, then restore the exact reviewed tree", async () => {
  // Given
  await withProject("sql", (f) => {
    unlinkSync(join(f.target, "docs/engineering.json"));
    const { preview, apply } = stage(f, "instructions");
    // When
    const result = apply(preview().plan);
    // Then
    assert.equal(result.written, 1);
    assert.equal(snapshot(f.target), f.tree);
  });
});

import { writeStage } from "../dist/adapters/policy-write.js";
import { withFixture } from "../scripts/fixtures.mjs";
it("P66-08 Given a failed postcondition after replacing a verifier file, when reverting the batch, then restore original bytes and remove new files and directories", async () => {
  // Given
  await withFixture("rust", async (dir) => {
    const before = process.cwd();
    process.chdir(dir);
    try {
      const original = snapshot(dir);
      const changes = [
        {
          path: "README.md",
          before: readFileSync("README.md", "utf8"),
          after: "temporary",
        },
        { path: workflow, before: undefined, after: "proposed" },
      ];
      // When
      const status = await writeStage(changes, async () => false);
      // Then
      assert.equal(status, "rolled-back");
      assert.equal(snapshot(dir), original);
      assert(!existsSync(".github"));
    } finally {
      process.chdir(before);
    }
  });
});
it("P66-09 Given a concurrent local edit during verification, when reverting the interrupted write, then preserve the edit and original backup for recovery", async () => {
  // Given
  await withFixture("go", async (dir) => {
    const before = process.cwd();
    process.chdir(dir);
    try {
      const changes = [
        {
          path: "README.md",
          before: readFileSync("README.md", "utf8"),
          after: "temporary",
        },
      ];
      // When
      const status = await writeStage(changes, async () => {
        writeFileSync("README.md", "concurrent");
        return true;
      });
      // Then
      assert.equal(status, "recovery-required");
      assert.equal(readFileSync("README.md", "utf8"), "concurrent");
    } finally {
      process.chdir(before);
    }
  });
});
