import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  rmSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  realpathSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { listing } from "../scripts/marketplace.mjs";
const cli = resolve("dist/cli.js");
const pattern =
  "Keep one implementation until a second rendering strategy is needed.";
const fixture = {
  "public/index.html":
    '<input type=file><script src="vendor/lib.js"></script><script src="a.js"></script><script src="b.js"></script>',
  "public/vendor/lib.js": "x".repeat(550000),
  "public/a.js":
    "const canvas=document.createElement('canvas');function draw(){track()}",
  "public/b.js":
    "function track(){draw()} const encoder={process(sample){return sample}};",
  "test.cjs": "throw Error('never execute')",
  "video-test.cjs": "require('node:fs')",
  "PLAN.md":
    "# Project\n\n## Automated tests\n- Given a mask, when toggled, then hide the region.\n## Browser checks\nTry the fixture.",
  "README.md":
    "# Demo\n\nReview recordings in the browser with synthetic data only. Requires Chrome.\n\n## Local use\n    python3 -m http.server --directory public\n\nOpen http://127.0.0.1:8174/ and see [Plan](PLAN.md).\n## Architecture\n\n```mermaid\nflowchart TD\n A-->B\n```\n## Layout\nShared scripts.\n## Privacy\nUse synthetic data.\n## Tests\n    node test.cjs\n    node video-test.cjs input.mp4 output.webm\n",
};
function project(t) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "govern-")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = join(home, "checkout");
  const write = (p, text) => {
    mkdirSync(dirname(p), { recursive: true, mode: 0o700 });
    writeFileSync(p, text, { mode: 0o600 });
  };
  const file = (p, text) => write(join(root, p), text);
  for (const [p, text] of Object.entries(fixture)) file(p, text);
  function run(...args) {
    const r = spawnSync(process.execPath, [cli, ...args], {
      cwd: root,
      env: { HOME: home, USERPROFILE: home },
      encoding: "utf8",
      timeout: 15000,
    });
    assert.equal(r.stderr, "");
    return { exit: r.status, ...JSON.parse(r.stdout) };
  }
  const reg = join(home, ".local/share/ots-sdlc/governance");
  const pin = (r) => write(join(reg, r.checkout + ".json"), JSON.stringify(r));
  return { file, run, pin, reg, root };
}
function decision(f) {
  const { exit, ...record } = f.run("auto", "draft");
  assert.equal(exit, 0);
  Object.assign(record.architecture, {
    status: "accepted",
    decision: "modular",
    owner: "fixture",
    rationale: "Retain the reviewed cycle temporarily.",
    consequences: "Extract the rendering boundary next.",
  });
  return { ...record, patterns: pattern, selection: { by: "owner" } };
}
describe("Project governance", () => {
  it("P33-01 Given the static editor layout, when inspecting, then detect cycles and separate tests from browser code", (t) => {
    // Given
    const f = project(t);
    // When
    const a = f.run("architecture");
    // Then
    assert.equal(a.exit, 0);
    assert.deepEqual(a.cycles, [["public/a.js", "public/b.js"]]);
    assert.equal(a.signals.tests, 2);
    assert.equal(a.signals.node, false);
    assert.equal(a.opaque.length, 1);
    assert.equal(a.recommendation.decision, "functional-core");
  });
  it("P33-02 Given a passing guide without registration, when finishing, then refuse delivery without writing state", (t) => {
    // Given
    const f = project(t);
    // When
    const a = f.run("auto", "finish");
    // Then
    assert.equal(a.documentation.verdict, "pass");
    assert.equal(a.exit, 2);
    assert.equal(a.pass, false);
    assert(a.blockers.includes("registration-required"));
    assert(!existsSync(f.reg));
  });
  it("P33-03 Given a browser plan with list scenarios, when a direct video test is undocumented, then report the missing command", (t) => {
    // Given
    const f = project(t);
    f.file("README.md", fixture["README.md"].split("    node video")[0]);
    // When
    const a = f.run("documentation");
    // Then
    assert.equal(a.exit, 1);
    assert.deepEqual(a.findings, [
      { path: "video-test.cjs", rule: "missing-test-instructions" },
    ]);
    assert.equal(a.coverage.entryPoints, 1);
    assert.equal(a.coverage.specifications, 1);
  });
  it("P33-04 Given a proposed choice in the checkout, when preparing, then never treat it as trusted registration", (t) => {
    // Given
    const f = project(t);
    const r = decision(f);
    f.file("governance.json", JSON.stringify(r));
    // When
    const a = f.run("auto", "prepare");
    // Then
    assert.equal(a.exit, 2);
    assert.equal(a.registered, false);
    assert(!a.authorized);
  });
  it("P33-05 Given explicit delegation with reviewed controls, when the verified tree changes, then withhold stale evidence", (t) => {
    // Given
    const f = project(t);
    const r = decision(f);
    r.selection = { by: "delegation", reference: "a".repeat(64) };
    f.pin(r);
    // When
    const before = f.run("auto", "prepare");
    if (process.platform === "win32") {
      assert.equal(before.exit, 2);
      return;
    }
    assert.equal(before.exit, 0);
    assert.equal(f.run("auto", "finish").exit, 2);
    r.verified = { candidate: before.candidate, receipt: "b".repeat(64) };
    f.pin(r);
    // Then
    const after = f.run("auto", "finish");
    assert.equal(
      after.exit,
      0,
      JSON.stringify([after.blockers, after.reason, after.documentation]),
    );
    assert.equal(after.authorized, false);
    f.file("public/vendor/model.bin", "changed");
    const drift = f.run("auto", "finish");
    assert(drift.blockers.includes("bundle-review-required"));
    assert(drift.blockers.includes("current-verification-required"));
  });
  it("P33-06 Given silent delegation without a reference, when preparing, then do not select on behalf of the owner", (t) => {
    // Given
    const f = project(t);
    const r = decision(f);
    r.selection = { by: "delegation" };
    f.pin(r);
    // When
    const a = f.run("auto", "prepare");
    // Then
    assert.equal(a.exit, 2);
    assert.equal(a.pass, false);
  });
  it("P33-07 Given oversized application code, when auditing, then preserve the source limit", (t) => {
    // Given
    const f = project(t);
    f.file("public/a.js", "x".repeat(524289));
    // When
    const a = f.run("auto", "finish");
    // Then
    assert.equal(a.exit, 2);
    assert.equal(a.verdict, "unknown");
  });
  it("P33-08 Given an unresolved page script, when drafting, then never pin a partial graph", (t) => {
    // Given
    const f = project(t);
    f.file("public/index.html", '<script src="missing.js"></script>');
    // When
    const a = f.run("auto", "draft");
    // Then
    assert.equal(a.exit, 2);
    assert.equal(a.verdict, "unknown");
  });
  it("P33-09 Given any editor entry stage, when selected directly, then cover governance without a second prompt", () => {
    // Given
    const files = listing("fixture");
    // When
    const skills = Object.entries(files).filter(([p]) =>
      p.endsWith("/SKILL.md"),
    );
    // Then
    assert.equal(skills.length, 20);
    for (const [path, text] of skills) {
      assert.match(
        text,
        /architecture, design patterns and documentation by default/,
      );
      if (path.includes("ots-plan/")) assert.match(text, /explicitly delegate/);
      if (path.includes("ots-deliver/"))
        assert.match(text, /Withhold release readiness/);
    }
  });

  it("P33-10 Given a checkout with no source yet, when inspecting, then offer planning without inventing a registration", (t) => {
    // Given
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "empty-")));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    // When
    const r = spawnSync(process.execPath, [cli, "auto"], {
      cwd: dir,
      encoding: "utf8",
      env: {},
    });
    // Then
    const a = JSON.parse(r.stdout);
    assert.equal(a.registered, false);
    assert(a.gaps.includes("no-supported-source"));
    assert(a.alternatives.modular);
    assert.equal(a.pass, false);
  });
  it("P33-11 Given an unfamiliar heading with a server and start URL, when inspecting, then recognize concrete setup evidence", (t) => {
    // Given
    const f = project(t);
    f.file(
      "README.md",
      fixture["README.md"].replace("Local use", "First session"),
    );
    // When
    const a = f.run("documentation");
    // Then
    assert.equal(a.exit, 0);
  });
  it("P33-12 Given a changed pattern decision, when replaying the previous receipt, then refuse delivery", (t) => {
    // Given
    const f = project(t),
      r = decision(f);
    f.pin(r);
    const before = f.run("auto", "prepare");
    // When
    if (process.platform === "win32") {
      assert.equal(before.exit, 2);
      return;
    }
    r.verified = { candidate: before.candidate, receipt: "b".repeat(64) };
    r.patterns = "Use a second implementation for browser integration";
    f.pin(r);
    // Then
    const a = f.run("auto", "finish");
    assert.equal(a.exit, 2);
    assert(a.blockers.includes("current-verification-required"));
  });
  it("P33-13 Given duplicate page bindings, when inspecting, then keep script order ambiguity open", (t) => {
    // Given
    const f = project(t);
    f.file(
      "public/index.html",
      fixture["public/index.html"] + '<script src="a.js"></script>',
    );
    // When
    const a = f.run("architecture");
    // Then
    assert.equal(a.exit, 2);
    assert(a.gaps.includes("duplicate-script"));
  });
});

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { languageAssets } from "../dist/adapters/language-assets.js";
describe("Default governance checks", () => {
  it("P33-14 Given a project without CI, when previewing and applying the default, then require an explicit write and preserve repeatability", (t) => {
    // Given
    const f = project(t);
    // When
    const r = decision(f);
    f.file("docs/architecture.json", JSON.stringify(r.architecture));
    f.file("docs/documentation.json", JSON.stringify(r.documentation));
    const preview = f.run("ci");
    const write = f.run("ci", "--write");
    // Then
    assert.equal(preview.exit, 1);
    assert.equal(preview.written, 0);
    assert.ok(write.written > 0);
    assert.equal(f.run("ci", "--write").written, 0);
    assert.equal(f.run("auto").ci.pass, true);
    const workflow = readFileSync(join(f.root, preview.workflow), "utf8");
    assert.match(workflow, /pull_request\.base\.sha/);
    assert.match(workflow, /contents: read/);
    assert.doesNotMatch(workflow, /pull_request_target|secrets\.|npm test/);
  });
  it("P33-15 Given an existing workflow, when generating CI, then preserve the workflow and avoid partial installation", (t) => {
    // Given
    const f = project(t);
    f.file(".github/workflows/ots-governance.yml", "existing");
    // When
    const report = f.run("ci", "--write");
    // Then
    assert.equal(report.exit, 1);
    assert.equal(report.conflicts.length, 1);
    assert(!existsSync(join(f.root, ".github/ots-sdlc")));
    assert(f.run("auto", "finish").blockers.includes("versioned-ci-required"));
  });
  it("P33-16 Given a pinned binary, when auditing language, then recognize only the unchanged asset", () => {
    // Given
    const data = Buffer.from("0061736d01000000", "hex"),
      path = "public/vendor/runtime.wasm";
    const digest = createHash("sha1")
      .update("blob 8\0")
      .update(data)
      .digest("hex");
    // When
    const inspect = languageAssets(new Map([[path, digest]]));
    // Then
    assert(inspect(path, data));
    assert.throws(() => inspect(path, Buffer.concat([data, Buffer.of(1)])));
    assert.throws(() => inspect("public/vendor/new.wasm", data));
    assert.throws(() => inspect("public/vendor/app.js", data));
    assert.throws(() => inspect(path, Buffer.from("invalid")));
    assert.equal(inspect("public/app.js", data), false);
  });
});

import { cpSync, symlinkSync } from "node:fs";
it("P33-17 Given independent checkouts, when a change replaces policy or breaks a boundary, then the base verifier rejects it without running project code", (t) => {
  // Given
  const f = project(t);
  const r = decision(f);
  f.file("docs/architecture.json", JSON.stringify(r.architecture));
  f.file("docs/documentation.json", JSON.stringify(r.documentation));
  assert.equal(f.run("ci", "--write").exit, 0);
  const candidate = join(dirname(f.root), "candidate");
  cpSync(f.root, candidate, { recursive: true });
  symlinkSync(
    resolve("node_modules"),
    join(f.root, ".github/ots-sdlc/node_modules"),
    "junction",
  );
  const check = () =>
    spawnSync(
      process.execPath,
      [join(f.root, ".github/ots-sdlc/adapters/ci-runner.js")],
      { cwd: candidate, encoding: "utf8", timeout: 15000 },
    );
  // When
  const initial = check();
  writeFileSync(
    join(candidate, "public/a.js"),
    fixture["public/a.js"] + "fetch('unused')",
  );
  const drift = check();
  writeFileSync(join(candidate, "docs/architecture.json"), "{}");
  const tamper = check();
  // Then
  assert.equal(initial.status, 0, initial.stdout + initial.stderr);
  assert.equal(drift.status, 1);
  assert(JSON.parse(drift.stdout).blockers.includes("architecture"));
  assert.equal(tamper.status, 2);
});

it("P33-18 Given a GitHub project without workflows, when finishing, then require versioned checks without installing or exposing the remote", (t) => {
  // Given
  const f = project(t);
  f.file(
    ".git/config",
    '[remote "origin"]\n url = git@github.com:demo/fixture-private-name.git\n',
  );
  // When
  const result = f.run("auto", "finish");
  // Then
  assert(result.ci.required);
  assert(!JSON.stringify(result).includes("fixture-private-name"));
  assert(result.blockers.includes("versioned-ci-required"));
  assert(!existsSync(join(f.root, ".github")));
  assert.equal(f.run("ci", "--write").written, 0);
});

import { protect } from "../scripts/require-governance.mjs";
describe("Cross-stack governance", () => {
  it("P33-19 Given a repository without JavaScript, when adding mixed-language modules, then require coverage and detect native test conventions", (t) => {
    // Given
    const f = project(t);
    rmSync(join(f.root, "public"), { recursive: true });
    for (const path of ["test.cjs", "video-test.cjs"])
      rmSync(join(f.root, path));
    f.file(".github/README.md", "Project");
    const languages = [
      "py",
      "go",
      "rs",
      "java",
      "kt",
      "cs",
      "swift",
      "dart",
      "rb",
      "php",
      "c",
      "cpp",
      "ex",
      "sh",
      "sql",
      "vue",
      "svelte",
      "scala",
      "tf",
    ];
    for (const ext of languages) f.file("src/main." + ext, "// module");
    for (const file of [
      "test_api.py",
      "main_test.go",
      "OrderTest.java",
      "main_test.dart",
      "src/lib_test.rs",
      "ModuleTests.cs",
      "service_spec.rb",
    ])
      f.file(file, "// example");
    // When
    const graph = f.run("architecture");
    const result = f.run("auto", "finish");
    // Then
    assert.equal(graph.exit, 0);
    assert.equal(graph.portable.length, languages.length);
    assert.equal(graph.signals.tests, 7);
    assert(result.blockers.includes("versioned-ci-required"));
    assert.equal(
      f.run("auto", "draft").architecture.modules.length,
      languages.length,
    );
  });
  it("P33-20 Given Python domain and adapter code, when adding an outward dependency, then report the new edge", (t) => {
    // Given
    const f = project(t);
    f.file("service/rules.py", "from .storage import read");
    f.file("service/storage.py", "def read(): return open('file')");
    // When
    const graph = f.run("architecture");
    // Then
    assert.deepEqual(
      graph.modules.find((m) => m.path === "service/rules.py").imports,
      ["service/storage.py"],
    );
    assert.deepEqual(
      graph.modules.find((m) => m.path === "service/storage.py").effects,
      ["storage"],
    );
  });
  it("P33-21 Given a failed default-branch run, when requesting activation, then leave branch settings intact", () => {
    // Given
    const sha = "1".repeat(40);
    const api = (path, body) => {
      assert.equal(body, undefined);
      if (!path) return { default_branch: "main" };
      if (path.startsWith("/branches/")) return { commit: { sha } };
      return {
        workflow_runs: [
          {
            id: 1,
            head_branch: "main",
            head_sha: sha,
            event: "push",
            conclusion: "failure",
          },
        ],
      };
    };
    // When
    const apply = () => protect(api, true);
    // Then
    assert.throws(apply, /successful-default-branch-run-required/);
  });
});

it("P33-22 Given GitHub delivery, when proof belongs to a different project, then keep delivery blocked", (t) => {
  // Given
  const f = project(t);
  f.file(
    ".git/config",
    '[remote "origin"]\n url = git@github.com:demo/repo.git\n',
  );
  const finish = (repository) =>
    JSON.parse(
      spawnSync(process.execPath, [cli, "auto", "finish", "--github"], {
        cwd: f.root,
        encoding: "utf8",
        input: JSON.stringify({
          pass: true,
          repository,
          branch: "main",
          sha: "1".repeat(40),
          ruleset: 99,
          run: 101,
          check: "OTS SDLC governance",
        }),
      }).stdout,
    );
  // When
  const wrong = finish("demo/elsewhere");
  const bound = finish("demo/repo");
  // Then
  assert(wrong.blockers.includes("required-check-unverified"));
  assert(!bound.blockers.includes("required-check-unverified"));
  assert(bound.blockers.includes("registration-required"));
  assert.equal(bound.pass, false);
});
