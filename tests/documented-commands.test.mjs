import { it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { appendFileSync, mkdirSync, existsSync, writeFileSync } from "node:fs";
import { fixtureProfiles, withFixture } from "../scripts/fixtures.mjs";
import { adapterVersion } from "../dist/domain/host-protocol.js";
import { withProject } from "../scripts/project-rehearsal.mjs";

const cli = resolve("dist/cli.js");
function report(
  dir,
  lines,
  intro = "Local examples with synthetic inputs only.",
) {
  writeFileSync(
    join(dir, "README.md"),
    "# Example\n\n" +
      intro +
      "\n\n## Usage\n    make start\n## Tests\n" +
      lines.map((c) => "    " + c + "\n").join(""),
  );
  const result = spawnSync(process.execPath, [cli, "documentation"], {
    cwd: dir,
    env: { HOME: dir },
    encoding: "utf8",
    timeout: 15000,
  });
  return JSON.parse(result.stdout);
}
const commands = {
  "js-ts": "node --test suite/example.test.cjs",
  python: "python3 -m pytest suite/test_example.py",
  go: "go test ./suite/...",
  rust: "cargo test --manifest-path suite/Cargo.toml",
  java: "mvn test -f suite/pom.xml",
  csharp: "dotnet test suite/Example.csproj",
  dart: "dart test suite/example_test.dart",
  c: "ctest --test-dir suite",
  cpp: "ctest --test-dir suite",
  sql: "sqlite3 :memory: < suite/test.sql",
  terraform: "terraform test -test-directory=suite",
  mql5: "terminal64.exe /config:tester.ini",
};
const rules = (r) => r.findings.map((f) => f.rule);
it("P68-01 Given each stack with an explicit local target, when the target disappears, then report the broken reference without crediting execution", async () => {
  // Given
  const profiles = fixtureProfiles();
  // When
  for (const profile of profiles)
    await withFixture(profile, (dir) => {
      const line = commands[profile];
      const missing = report(dir, [line]);
      mkdirSync(join(dir, "suite"));
      if (profile === "mql5")
        writeFileSync(join(dir, "tester.ini"), "[Tester]\n");
      const file = line.match(/suite\/(\w[\w.]+)$/)?.[1];
      if (file) writeFileSync(join(dir, "suite", file), "");
      const present = report(dir, [line]);
      // Then
      assert(rules(missing).includes("missing-command-target"), profile);
      assert(!rules(present).includes("missing-command-target"), profile);
      assert.equal(present.commands.references, 1, profile);
      assert.equal(present.commands.execution, "unverified");
    });
  assert.deepEqual(Object.keys(commands).sort(), [...profiles].sort());
});
it("P68-02 Given a stale engine pin in a guide and a local verifier, when auditing an existing project, then distinguish both incompatible requirements", async () => {
  // Given
  await withProject("js-ts", ({ target: dir, runCLI }) => {
    const verify = (v) =>
      writeFileSync(
        join(dir, "verify.cjs"),
        "assert.equal(pkg.name,'ots-sdlc');assert.strictEqual(pkg.version,'" +
          v +
          "');",
      );
    const run = (v) => {
      writeFileSync(
        join(dir, "README.md"),
        "# Demo\n\nUse Node 24.21 and a trusted OTS SDLC " +
          v +
          " installation.\n\n## Tests\n    node verify.cjs\n",
      );
      return runCLI(dir, "auto", "audit").documentation;
    };
    // When
    verify("0.0.1");
    const old = run("0.0.1");
    verify(adapterVersion);
    const current = run(adapterVersion);
    // Then
    assert.deepEqual(
      old.findings
        .filter((f) => f.rule === "incompatible-engine-version")
        .map((f) => f.path)
        .sort(),
      ["README.md", "verify.cjs"],
    );
    assert(!rules(current).includes("incompatible-engine-version"));
  });
});
it("P68-03 Given shell expressions and private arguments, when auditing documentation, then never execute or repeat untrusted commands", async () => {
  // Given
  await withFixture("js-ts", (dir) => {
    const script = join(dir, "private.cjs");
    writeFileSync(
      script,
      "require('node:fs').writeFileSync('unexpected','1');",
    );
    // When
    const result = report(dir, [
      "node private.cjs && touch unexpected",
      "node $HOME/hidden.cjs",
      "node ../private-value.cjs",
      "node dist/output.js",
    ]);
    // Then
    assert(!existsSync(join(dir, "unexpected")));
    assert(!JSON.stringify(result).includes("private-value"));
    assert(rules(result).includes("unsafe-command-target"));
    assert(result.commands.unverified >= 3);
  });
});
it("P68-04 Given an indirect package command and an unrelated historical pin, when checking the current script, then identify missing targets without treating history as policy", async () => {
  // Given
  await withFixture("js-ts", (dir) => {
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ scripts: { verify: "node unavailable.cjs" } }),
    );
    // When
    const result = report(
      dir,
      ["npm run verify", "pnpm run missing", "yarn run missing"],
      "Older examples used OTS SDLC 0.0.1 in the past.",
    );
    // Then
    assert(rules(result).includes("missing-command-target"));
    assert(rules(result).includes("missing-npm-script"));
    assert(!rules(result).includes("incompatible-engine-version"));
  });
});
it("P68-05 Given an otherwise valid project, when a documented test points to a nonexistent script, then the generated verifier blocks documentation drift", async () => {
  // Given
  await withProject("js-ts", ({ target, verify }) => {
    // When
    const good = verify();

    appendFileSync(join(target, "README.md"), "    node missing.cjs\n");
    const bad = verify();
    // Then
    assert(good.pass);
    assert(bad.blockers.includes("documentation"));
  });
});
it("P68-06 Given version examples and similar package identifiers, when checking literal requirements, then distinguish an active pin from unrelated code", async () => {
  // Given
  await withFixture("js-ts", (dir) => {
    writeFileSync(
      join(dir, "verify.cjs"),
      "assert.equal(pkg.name,'ots-sdlc');assert.equal(other.version,'0.0.1'); // assert.equal(pkg.version,'0.0.1');",
    );
    // When
    const stale = report(
      dir,
      ["node verify.cjs"],
      "Install `OTS SDLC 0.0.1` for local verification.",
    );
    const valid = report(
      dir,
      ["node verify.cjs"],
      "The tutorial covers OTS SDLC 0.0.1. Install OTS SDLC " +
        adapterVersion +
        ".",
    );
    // Then
    assert.deepEqual(
      stale.findings
        .filter((f) => f.rule === "incompatible-engine-version")
        .map((f) => f.path),
      ["README.md"],
    );
    assert(!rules(valid).includes("incompatible-engine-version"));
  });
});
