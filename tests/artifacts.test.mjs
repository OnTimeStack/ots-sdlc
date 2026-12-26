import { it } from "node:test";
import assert from "node:assert/strict";
import {
  readFileSync,
  writeFileSync,
  unlinkSync,
  existsSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { withProject } from "../scripts/project-rehearsal.mjs";
import { withFixture, fixtureProfiles, fixture } from "../scripts/fixtures.mjs";
import { engineeringContract } from "../dist/index.js";
const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
function run(cwd, ...args) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd,
    env: {},
    encoding: "utf8",
  });
}
it("P43-01 Given every supported language, when preparing a mixed project, then include all native capabilities in one deterministic profile", async () => {
  // Given
  await withFixture("js-ts", (root) => {
    for (const p of fixtureProfiles()) {
      if (p === "js-ts") continue;
      const item = fixture(p);
      const source = Object.keys(item.files).find((k) =>
        /\.(?:mqh|py|go|cs|java|rs|dart|tf|sql|c|cpp)$/.test(k),
      );
      writeFileSync(join(root, source.split("/").at(-1)), item.files[source]);
    }
    // When
    const preview = JSON.parse(run(root, "devcontainer").stdout);
    const created = JSON.parse(run(root, "devcontainer", "--write").stdout);
    // Then
    assert.deepEqual(created.config, preview.config);
    assert.deepEqual(created.runtimes, [
      "node",
      "python",
      "go",
      "rust",
      "java",
      "dotnet",
      "c",
      "cpp",
      "dart",
      "mql5",
      "sql",
      "terraform",
    ]);
    assert.equal(
      readFileSync(join(root, ".sdlc-container/Dockerfile"), "utf8"),
      preview.dockerfile,
    );
    assert(
      preview.warnings.includes(
        "external-metaeditor-and-strategy-tester-required",
      ),
    );
    assert.equal(run(root, "devcontainer", "--write").status, 2);
  });
});
it("P43-02 Given a changed recipe, when preparing and running generated CI, then reject drift without overwriting the edits", async () => {
  // Given
  await withProject("sql", ({ target, base, prepare, verify }) => {
    const path = ".sdlc-container/Dockerfile";
    for (const dir of [target, base])
      writeFileSync(join(dir, path), "FROM altered");
    // When
    const report = prepare();
    // Then
    assert.equal(report.pass, false);
    assert.equal(report.devcontainer.status, "profile-drift");
    assert.equal(readFileSync(join(base, path), "utf8"), "FROM altered");
    assert(verify().blockers.includes("devcontainer"));
  });
});
it("P43-03 Given a registered checkout, when repeating authorized preparation, then preserve the reviewed files and exclude private descriptions", async () => {
  // Given
  await withProject("python", ({ base, prepare, prepared, local }) => {
    const adr = readFileSync(join(base, "docs/architecture.json"), "utf8");
    // When
    const repeat = prepare();
    // Then
    assert.equal(repeat.exit, 0);
    assert.deepEqual(repeat.artifacts.written, []);
    assert.equal(repeat.ci.written, 0);
    assert.equal(prepared.candidate, local.candidate);
    assert.equal(repeat.candidate, local.candidate);
    assert.doesNotMatch(
      adr,
      /synthetic-owner|Keep the fixture policy isolated/,
    );
    const checklist = JSON.parse(
      readFileSync(join(base, "docs/engineering.json")),
    );
    assert.deepEqual(
      checklist.obligations.map((o) => o.id),
      engineeringContract().rules.map((r) => r.id),
    );
  });
});
it("P43-04 Given a missing checklist, when CI evaluates a candidate, then block deletion and preserve conflicting local content", async () => {
  // Given
  await withProject("go", ({ base, target, verify, prepare }) => {
    const file = "docs/engineering.json";
    unlinkSync(join(target, file));
    writeFileSync(join(base, file), "{}");
    // When
    const r = verify(),
      local = prepare();
    // Then
    assert.deepEqual(r.blockers, ["missing-engineering"]);
    assert(local.blockers.includes("artifact-conflict"));
    assert.equal(readFileSync(join(base, file), "utf8"), "{}");
  });
});
it("P43-05 Given a linked build context, when writing a container, then leave the destination and checkout unchanged", async () => {
  // Given
  await withFixture("cpp", (root) => {
    symlinkSync(root, join(root, ".sdlc-container"), "junction");
    // When
    const r = run(root, "devcontainer", "--write");
    // Then
    assert.equal(r.status, 2);
    assert(!existsSync(join(root, "Dockerfile")));
    assert(!existsSync(join(root, ".devcontainer.json")));
  });
});
it("P43-06 Given a Flutter manifest with embedded commands, when generating a recipe, then include only fixed tools and scoped warnings", async () => {
  // Given
  await withFixture("dart", (root) => {
    writeFileSync(
      join(root, "pubspec.yaml"),
      "dependencies:\n  flutter:\n    sdk: flutter\n  ignored: injected-command\n",
    );
    writeFileSync(join(root, "board.ino"), "void loop(){}");
    // When
    const report = JSON.parse(run(root, "devcontainer").stdout);
    // Then
    assert(report.runtimes.includes("flutter"));
    assert(report.warnings.includes("verify-board-and-hardware"));
    assert(!JSON.stringify(report).includes("injected-command"));
    assert(!report.config.postCreateCommand);
  });
});
it("P43-07 Given a .NET project without an SDK pin, when generating the environment, then honor its target runtime family", async () => {
  // Given
  await withFixture("csharp", (root) => {
    writeFileSync(
      join(root, "Sample.csproj"),
      "<Project><!--<TargetFramework>net9.0</TargetFramework>--><TargetFramework>net8.0</TargetFramework></Project>",
    );
    // When
    const report = JSON.parse(run(root, "devcontainer").stdout);
    // Then
    assert.equal(Object.values(report.config.features)[0].version, "8.0");
    writeFileSync(
      join(root, "Sample.csproj"),
      "<Project><TargetFramework>net9.0</TargetFramework></Project>",
    );
    assert.equal(run(root, "devcontainer").status, 2);
  });
});
