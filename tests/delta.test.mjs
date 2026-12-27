import { it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  existsSync,
  writeFileSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  readFileSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fixtureProfiles, withFixture } from "../scripts/fixtures.mjs";
import { deltaSkills } from "../scripts/delta.mjs";
import { zedSkills } from "../scripts/zed.mjs";
function scratch(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "delta project ")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "AGENTS.md"), "Project rules.");
  return root;
}
function git(root, ...args) {
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Example",
      "-c",
      "user.email=example@example.invalid",
      "-c",
      "core.hooksPath=/dev/null",
      ...args,
    ],
    {
      cwd: root,
      env: {
        PATH: process.env.PATH,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
      },
      stdio: "pipe",
    },
  );
}
function command(root, mode) {
  return spawnSync(process.execPath, [resolve("scripts/delta.mjs"), mode], {
    cwd: root,
    env: { PATH: process.env.PATH },
    encoding: "utf8",
    timeout: 15000,
  });
}
function other(root, dir, metadata) {
  const path = join(root, dir, "skills/category/different");
  mkdirSync(path, { recursive: true });
  writeFileSync(
    join(path, "SKILL.md"),
    "---\n" + metadata + "\ndescription: Reviewed skill.\n---\nPrivate body.",
  );
}
it("P62-12 Given every stack profile, when preparing Delta and Zed together, then share five idempotent skills without granting external access", async () => {
  // Given
  for (const profile of fixtureProfiles())
    await withFixture(profile, async (root) => {
      writeFileSync(join(root, "AGENTS.md"), "Synthetic " + profile);
      // When
      const first = deltaSkills(root, true),
        second = zedSkills(root, true);
      // Then
      assert(first.pass && second.pass && first.skillsReady);
      assert.equal(first.written.length, 5);
      assert.deepEqual(second.written, []);
      assert.deepEqual(deltaSkills(root, true).written, []);
      assert(
        !first.authorized &&
          !first.syncAuthorized &&
          !first.externalAction &&
          !first.liveQualified &&
          !first.versioned,
      );
      assert.equal(first.localMcp, "unsupported");
      assert(!existsSync(join(root, ".delta")));
    });
});
it("P62-13 Given competing project rules, when checking Delta, then honor its first nonempty file independently of Zed", (t) => {
  // Given
  const root = scratch(t),
    file = join(root, "AGENT.md");
  writeFileSync(file, "Custom");
  // When
  const plan = deltaSkills(root, true);
  // Then
  assert.equal(plan.instructions, "shadowed");
  assert(!existsSync(join(root, ".agents")));
  writeFileSync(file, " \n");
  writeFileSync(join(root, ".rules"), "Zed");
  assert(deltaSkills(root, true).pass);
  assert.equal(zedSkills(root).instructions, "shadowed");
  writeFileSync(join(root, "AGENTS.md"), " ");
  assert(!deltaSkills(root).pass);
});
it("P62-14 Given nested skills with alias names, when installing Delta, then block overrides and ambiguous metadata before any writes", (t) => {
  // Given
  for (const dir of [".delta", ".agents"])
    for (const name of [
      "name: ots-review",
      'name: "ots-plan"',
      "name: 'ots-discover' # custom",
      "name: other\nname: ots-deliver",
      "name: >\n  ots-plan",
    ]) {
      const root = scratch(t);
      other(root, dir, name);
      // When
      const plan = deltaSkills(root, true);
      // Then
      assert(!plan.pass && plan.conflicts.length > 0);
      assert.deepEqual(plan.written, []);
      assert(!existsSync(join(root, ".agents/skills/ots-review")));
      assert(!JSON.stringify(plan).includes("Private"));
    }
});
it("P62-15 Given setup scripts and unrelated skills, when planning or installing, then flag scripts without executing or changing them", (t) => {
  // Given
  const root = scratch(t);
  other(root, ".delta", "name: unrelated");
  const setup = join(root, ".delta/prepare");
  writeFileSync(setup, "#!/bin/sh\ntouch unexpected\n", { mode: 0o700 });
  // When
  const plan = command(root, "plan");
  // Then
  assert.equal(plan.status, 0);
  assert(JSON.parse(plan.stdout).reviewWorkspaceHooks);
  assert(!existsSync(join(root, ".agents")));
  assert.equal(command(root, "install").status, 0);
  assert.equal(readFileSync(setup, "utf8"), "#!/bin/sh\ntouch unexpected\n");
  assert(!existsSync(join(root, "unexpected")));
  assert.equal(command(root, "sync").status, 2);
});
it("P62-16 Given a linked override subtree, when scanning Delta, then refuse traversal and preserve the target", (t) => {
  // Given
  const root = scratch(t),
    outside = scratch(t);
  mkdirSync(join(root, ".delta/skills"), { recursive: true });
  symlinkSync(outside, join(root, ".delta/skills/category"), "junction");
  // When
  const out = command(root, "install");
  // Then
  assert.equal(out.status, 2);
  assert(!existsSync(join(root, ".agents")));
  assert(!out.stderr.includes(outside));
});
it("P62-17 Given project skills on disk, when checking a fresh checkout, then require exact committed bytes and reject a locally hidden override", (t) => {
  // Given
  const root = scratch(t);
  git(root, "init", "-q");
  assert(zedSkills(root, true).pass);
  git(root, "add", "AGENTS.md", ".agents");
  // When
  const staged = command(root, "check-head");
  // Then
  assert.equal(staged.status, 2);
  git(root, "commit", "-qm", "test: prepare synthetic guidance");
  assert.equal(command(root, "check-head").status, 0);
  writeFileSync(join(root, "AGENTS.md"), "Changed");
  assert(deltaSkills(root).pass && !deltaSkills(root).versioned);
  writeFileSync(join(root, "AGENTS.md"), "Project rules.");
  other(root, ".delta", "name: ots-plan");
  git(root, "add", ".delta");
  git(root, "commit", "-qm", "test: shadow the planning role");
  rmSync(join(root, ".delta"), { recursive: true });
  assert.equal(command(root, "check-head").status, 2);
});
it("P62-18 Given a committed setup script removed only on disk, when checking Delta, then withhold checkout equivalence", (t) => {
  // Given
  const root = scratch(t);
  git(root, "init", "-q");
  deltaSkills(root, true);
  const setup = join(root, ".agents/setup");
  writeFileSync(setup, "private");
  git(root, "add", "AGENTS.md", ".agents");
  git(root, "commit", "-qm", "test: prepare setup");
  // When
  assert(deltaSkills(root).versioned);
  writeFileSync(setup, "different");
  assert(!deltaSkills(root).versioned);
  rmSync(setup);
  const out = command(root, "check-head");
  // Then
  assert.equal(out.status, 2);
  assert(!out.stdout.includes("private"));
});
