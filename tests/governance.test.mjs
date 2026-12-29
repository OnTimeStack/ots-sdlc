import {
  experiencePlan,
  experienceReport,
  experienceChecks,
  confirmExperience,
} from "../dist/domain/experience.js";
import { websiteControls } from "../dist/domain/website.js";
import { collectLighthouse, lighthouseRun } from "../scripts/lighthouse.mjs";
const website = {
  kind: "website",
  inventory: "1".repeat(64),
  policy: "2".repeat(64),
  version: "13.5.0",
  budgets: { performance: 90, accessibility: 100, bestPractices: 90, seo: 90 },
  pages: ["indexable", "private", "local", "excluded"].map((visibility, i) => ({
    group: "page-" + i,
    locale: "en",
    visibility,
    target: String(i + 3).repeat(64),
  })),
};
const samplePlan = {
  website,
  surface: "ui",
  journey: "Recover from a missed face and preview.",
  adaptation: "Resize the editing pane and switch input without losing masks.",
  system: "Reuse the shared library and both themes.",
  accessibility: "Use keyboard selection and a spoken list.",
  locales: "Use expanded strings and a fallback locale.",
  acceptance: "a".repeat(64),
};
function sampleReport(candidate) {
  const checks = Object.fromEntries(
    experienceChecks.map((name) => [
      name,
      {
        result: "pass",
        artifact: createHash("sha256").update(name).digest("hex"),
      },
    ]),
  );
  Object.assign(checks.screenReader, {
    method: "screen-reader-session",
    reader: "Synthetic reader",
    platform: "Synthetic desktop",
  });
  return {
    surface: "ui",
    candidate,
    website: {
      kind: website.kind,
      inventory: website.inventory,
      policy: website.policy,
      pages: website.pages.map((page) => ({
        ...page,
        checks: Object.fromEntries(
          websiteControls[page.visibility].map((name) => [
            name,
            {
              result: "pass",
              artifact: createHash("sha256")
                .update(page.group + name)
                .digest("hex"),
            },
          ]),
        ),
        runs: Array.from({ length: 6 }, (_, i) => ({
          artifact: createHash("sha256")
            .update(page.group + i)
            .digest("hex"),
          target: page.target,
          version: website.version,
          profile: i < 3 ? "mobile" : "desktop",
          performance: 95,
          accessibility: 100,
          bestPractices: 100,
          seo: page.visibility === "indexable" ? 95 : 60,
        })),
      })),
    },
    acceptance: samplePlan.acceptance,
    checks,
  };
}
import { preparedFixture, specialistFixture } from "./specialist-fixture.mjs";
import { verifySpecialists } from "../dist/adapters/specialist-proof.js";
import { reviewLoop } from "../scripts/local-review.mjs";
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
  "test.cjs": "assert.equal(1,1); throw Error('never execute')",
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
  file(
    ".devcontainer.json",
    JSON.stringify({ image: "example.org/fixture:1" }),
  );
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
    assert.equal(a.reviewRequests.length, 11);
    assert.ok(
      a.reviewRequests.every(
        (job) => job.candidate === a.candidate && !job.authorized,
      ),
    );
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
    const before = f.run("auto", "prepare", "--write");
    if (process.platform === "win32") {
      assert.equal(before.exit, 2);
      return;
    }
    assert.equal(before.exit, 2);
    assert(before.blockers.includes("specialist-preparation-required"));
    const authority = preparedFixture(before);
    r.specialists = authority.record;
    f.pin(r);
    assert.equal(f.run("auto", "prepare").exit, 0);
    assert.equal(f.run("auto", "finish").exit, 2);
    f.file("public/b.js", fixture["public/b.js"] + "\n// Implemented");
    assert(f.run("auto", "finish").blockers.includes("documentation-unknown"));
    f.file(
      "README.md",
      fixture["README.md"] + "\nTracking is handled by public/b.js.\n",
    );
    const implemented = f.run("auto", "inspect");
    assert.notEqual(implemented.candidate, before.candidate);
    r.verified = { candidate: implemented.candidate, receipt: "b".repeat(64) };
    f.pin(r);
    // Then
    const unsigned = f.run("auto", "finish");
    assert.equal(unsigned.exit, 2);
    assert(unsigned.blockers.includes("specialist-review-required"));
    r.specialists.review = authority.review(
      implemented.candidate,
      r.verified.receipt,
      (b) => {
        b.rows[14].start =
          JSON.parse(r.specialists.preparation.payload).issued - 1;
      },
    );
    f.pin(r);
    assert(
      f.run("auto", "finish").blockers.includes("specialist-review-required"),
    );
    r.specialists.review = authority.review(
      implemented.candidate,
      r.verified.receipt,
    );
    f.pin(r);
    const after = f.run("auto", "finish");
    assert.equal(
      after.exit,
      0,
      JSON.stringify([after.blockers, after.reason, after.documentation]),
    );
    assert.equal(after.authorized, false);
    assert.equal(after.specialists.review, "verified");
    f.file(".private-config", "changed");
    assert(
      f.run("auto", "finish").blockers.includes("specialist-review-required"),
    );
    rmSync(join(f.root, ".private-config"));
    f.file("public/b.js", fixture["public/b.js"] + "\n// New body");
    assert(
      f.run("auto", "finish").blockers.includes("specialist-review-required"),
    );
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
    assert.equal(skills.length, 25);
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
    assert.deepEqual(
      a.discoveryRequests.map((j) => j.role),
      [
        "product",
        "technology",
        "engineering",
        "ux",
        "design-system",
        "accessibility",
        "i18n",
      ],
    );
    assert.equal(a.prototypeOfferRequiredForFeatures, true);
    assert.equal(a.planningRequests.length, 7);
    assert.ok(a.discoveryRequests.every((j) => j.authorized === false));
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

import { createHash, generateKeyPairSync } from "node:crypto";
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
  const profile = join(candidate, ".devcontainer.json");
  rmSync(profile);
  const absent = check();
  writeFileSync(
    profile,
    JSON.stringify({
      image: "example.org/fixture:1",
      postCreateCommand: "exit 0",
    }),
  );
  const changed = check();
  writeFileSync(profile, JSON.stringify({ image: "example.org/fixture:1" }));
  writeFileSync(
    join(candidate, "public/a.js"),
    fixture["public/a.js"] + "fetch('unused')",
  );
  const drift = check();
  writeFileSync(join(candidate, "docs/architecture.json"), "{}");
  const tamper = check();
  // Then
  assert.equal(initial.status, 0, initial.stdout + initial.stderr);
  for (const bad of [absent, changed])
    assert(JSON.parse(bad.stdout).blockers.includes("devcontainer"));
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
      "cs",
      "dart",
      "c",
      "cpp",
      "sql",
      "vue",
      "tf",
      "mq5",
      "ino",
    ];
    for (const ext of languages)
      f.file(
        "src/main." + ext,
        ext === "go"
          ? "package demo\n"
          : ext === "sql"
            ? "SELECT 1;"
            : ext === "vue"
              ? "<p>Demo</p>"
              : "\n",
      );
    for (const file of [
      "test_api.py",
      "main_test.go",
      "OrderTest.java",
      "main_test.dart",
      "src/lib_test.rs",
      "ModuleTests.cs",
      "tests/firmware.cpp",
    ])
      f.file(file, file.endsWith(".go") ? "package demo\n" : "\n");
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

it("P33-23 Given a static editor without a manifest, when preparing a registered change, then create its test and serving environment only within scope", (t) => {
  // Given
  const f = project(t);
  const path = join(f.root, ".devcontainer.json");
  rmSync(path);
  assert(f.run("auto", "finish").blockers.includes("devcontainer-required"));
  f.run("auto", "prepare", "--write");
  assert(!existsSync(path));
  f.pin(decision(f));
  f.run("auto", "prepare");
  assert(!existsSync(path));
  // When
  const result = f.run("auto", "prepare", "--write");
  const next = f.run("auto", "prepare", "--write");
  // Then
  assert.deepEqual(result.devcontainer.runtimes, ["node", "python"]);
  assert.equal(result.devcontainer.digest, next.devcontainer.digest);
  assert(result.devcontainer.pass);
  f.file(".node-version", "22");
  assert(f.run("auto", "finish").blockers.includes("devcontainer-required"));
  f.file(".devcontainer.json", "{}");
  assert.equal(f.run("auto", "prepare", "--write").devcontainer.pass, false);
});
it("P33-24 Given multiple languages, when one test suite is missing or empty, then require evidence and instructions for each stack", (t) => {
  // Given
  const f = project(t);
  f.file("model.py", "x=1");
  f.file("tests/test_model.py", "def test_model(): pass # assert True");
  // When
  const report = f.run("auto", "finish");
  // Then
  assert.deepEqual(report.missingTests, ["python"]);
  assert(report.blockers.includes("test-evidence-required"));
  assert(
    report.documentation.findings.some(
      (f) => f.rule === "missing-stack-test-command",
    ),
  );
  f.file("tests/test_model.py", "def test_value(): assert 1");
  f.file("README.md", fixture["README.md"] + "    pytest\n");
  const next = f.run("auto", "finish");
  assert.deepEqual(next.missingTests, []);
  assert(
    !next.documentation.findings.some(
      (f) => f.rule === "missing-stack-test-command",
    ),
  );
});

it("P33-25 Given ambiguous environment keys, when checking a custom profile, then refuse an ambiguous configuration without overwriting it", (t) => {
  // Given
  const f = project(t);
  f.file(".devcontainer.json", '{ "image":"first", "image":"second" }');
  f.pin(decision(f));
  // When
  const result = f.run("auto", "prepare", "--write");
  // Then
  assert.equal(result.pass, false);
  assert(result.blockers.includes("devcontainer-required"));
  assert.equal(result.devcontainer.status, "invalid-configuration");
});

import { stacks } from "../dist/domain/project-layout.js";
const samples = {
  "js-ts": [
    "ts",
    "export const model = 1",
    "assert.equal(model,1)",
    "node --test",
  ],
  python: ["py", "model=1", "def test_model(): assert model==1", "pytest"],
  go: [
    "go",
    "package demo\nconst Model=1",
    "package demo\nfunc TestModel(t *testing.T){if Model!=1{t.Fatal(1)}}",
    "go test ./...",
  ],
  rust: [
    "rs",
    "pub const MODEL:i32=1;",
    "#[test] fn test_model(){assert_eq!(MODEL,1);}",
    "cargo test",
  ],
  java: [
    "java",
    "class Model {}",
    "class ModelTest { void testModel(){assertEquals(1,model());} }",
    "mvn test",
  ],
  csharp: [
    "cs",
    "class Model {}",
    "class ModelTest { void TestModel(){Assert.Equal(1,Model());} }",
    "dotnet test",
  ],
  dart: [
    "dart",
    "const model=1;",
    "void main(){expect(model,1);}",
    "flutter test",
  ],
  c: [
    "c",
    "int model(){return 1;}",
    "void test_model(){assert(model()==1);}",
    "ctest",
  ],
  cpp: [
    "cpp",
    "int model(){return 1;}",
    "void test_model(){EXPECT_EQ(1,model());}",
    "ctest",
  ],
  mql5: [
    "mq5",
    "void OnTick(){}",
    "void OnStart(){Assert(Model()==1);}",
    "terminal64.exe /config:tester.ini",
  ],
  sql: ["sql", "SELECT 1;", "SELECT ok(1=1);", "pg_prove tests"],
  terraform: [
    "tf",
    'variable "value" { default = 1 }',
    'run "model" {\n command = plan\n assert {\n condition = var.value == 1\n error_message = "fixture"\n }\n}',
    "terraform test",
  ],
};
it("P33-26 Given every official family, when assertions disappear, then local delivery and the generated verifier require the same evidence", (t) => {
  // Given
  const f = project(t);
  rmSync(join(f.root, "public"), { recursive: true });
  for (const p of ["test.cjs", "video-test.cjs"]) rmSync(join(f.root, p));
  assert.deepEqual(Object.keys(samples).sort(), Object.keys(stacks).sort());
  f.file("tester.ini", "[Tester]\n");
  const paths = [];
  for (const [ext, model, test] of Object.values(samples)) {
    f.file("src/model." + ext, model);
    const path = "tests/model." + (ext === "tf" ? "tftest.hcl" : ext);
    f.file(path, test);
    paths.push(path);
  }
  const guide =
    "# Demo\n\nRun the synthetic examples in a local environment. See [Plan](PLAN.md).\n\n## Local use\n    make start\n## Architecture\nFunctional core.\n## Layout\nSource lives in src.\n## Tests\n";
  f.file(
    "README.md",
    guide +
      Object.values(samples)
        .map((row) => "    " + row[3] + "\n")
        .join(""),
  );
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
  function check() {
    const p = spawnSync(
      process.execPath,
      [join(f.root, ".github/ots-sdlc/adapters/ci-runner.js")],
      { cwd: candidate, encoding: "utf8", timeout: 20000 },
    );
    return JSON.parse(p.stdout);
  }
  // When
  const initial = check();
  for (const file of paths) {
    const source = file.endsWith(".go")
      ? "package demo\n"
      : file.endsWith(".sql")
        ? "SELECT 1;"
        : "\n";
    writeFileSync(join(candidate, file), source);
    f.file(file, source);
  }
  const ci = check(),
    local = f.run("auto", "finish");
  // Then
  assert(initial.pass, JSON.stringify(initial));
  assert.deepEqual(ci.missingTests, Object.keys(stacks).sort());
  assert.deepEqual(ci.missingTests, local.missingTests);
  assert(ci.blockers.includes("missing-tests"));
  assert(local.blockers.includes("test-evidence-required"));
  f.file("README.md", guide + "    make test\n");
  const errors = f
    .run("documentation")
    .findings.filter((x) => x.rule === "missing-stack-test-command");
  assert.equal(errors.length, Object.keys(stacks).length);
});
it("P33-27 Given unrelated extensions, when inspecting an official project, then keep its documentation and environment unchanged", (t) => {
  // Given
  const f = project(t);
  rmSync(join(f.root, ".devcontainer.json"));
  const before = f.run("auto", "draft");
  // When
  f.file("other/source.rb", "unknown");
  f.file("other/source.kt", "unknown");
  f.file("other/source.cr", "unknown");
  f.file("other/source.cob", "unknown");
  const after = f.run("auto", "draft");
  // Then
  assert.deepEqual(before, after);
  assert.deepEqual(f.run("devcontainer").runtimes, ["node", "python"]);
});

function splitProtection({
  actor = false,
  effective = true,
  strict = true,
  stale = false,
  source = 15368,
  joined = false,
  duplicate = false,
  savedPR = true,
} = {}) {
  const sha = "a".repeat(40);
  const binding = {
    type: "required_status_checks",
    ruleset_id: 7,
    parameters: {
      strict_required_status_checks_policy: strict,
      required_status_checks: [
        { context: "OTS SDLC governance", integration_id: source },
      ],
    },
  };
  const pr = { type: "pull_request", ruleset_id: joined ? 7 : 9 };
  const check = {
    id: 17,
    name: "OTS SDLC governance",
    head_sha: sha,
    status: "completed",
    app: { id: 15368 },
    conclusion: "success",
  };
  let read = false;
  return (path, body) => {
    assert.equal(body, undefined);
    if (!path) return { default_branch: "main" };
    if (path === "/branches/main") {
      const head = read && stale ? "b".repeat(40) : sha;
      read = true;
      return { commit: { sha: head } };
    }
    if (path.startsWith("/actions/workflows/"))
      return {
        workflow_runs: [
          {
            id: 11,
            head_branch: "main",
            head_sha: sha,
            event: "push",
            conclusion: "success",
          },
        ],
      };
    if (path.startsWith("/actions/runs/")) return { jobs: [check] };
    if (path.startsWith("/commits/"))
      return {
        check_runs: duplicate ? [check, { ...check, id: 18 }] : [check],
      };
    if (path.startsWith("/rulesets?"))
      return [
        { name: check.name, id: 7 },
        { name: "Pull requests", id: 9 },
      ];
    if (path === "/rules/branches/main")
      return effective ? [binding, pr] : [binding];
    if (path === "/rulesets/7" || path === "/rulesets/9") {
      const id = Number(path.split("/").pop());
      return {
        id,
        enforcement: "active",
        target: "branch",
        bypass_actors: actor && id === 9 ? [{}] : [],
        rules: [binding, ...(savedPR ? [pr] : [])].filter(
          (r) => r.ruleset_id === id,
        ),
      };
    }
    throw Error("Unexpected endpoint");
  };
}
it("P33-28 Given strict governance and PR rules, when checking combined or split enforcement, then accept both without writes", () => {
  // Given
  const fixtures = [true, false].map((joined) => splitProtection({ joined }));
  // When
  const results = fixtures.map((api) => protect(api, false));
  // Then
  assert.deepEqual(
    results.map((r) => r.pass),
    [true, true],
  );
});
it("P33-29 Given incomplete or ambiguous split evidence, when verifying branch protection, then reject each missing invariant", () => {
  // Given
  const fixtures = [
    { actor: true },
    { effective: false },
    { strict: false },
    { stale: true },
    { source: 123 },
    { duplicate: true },
    { savedPR: false },
  ];
  // When
  const attempts = fixtures.map(
    (options) => () => protect(splitProtection(options), false),
  );
  // Then
  for (const attempt of attempts)
    assert.throws(
      attempt,
      /protection-not-confirmed|review-existing-ruleset|actions-binding-required/,
    );
});

describe("Local review loop", () => {
  it("P33-30 Given an unavailable check, when verifying, then reject incomplete evidence", async () => {
    // Given
    const checks = {
      incomplete: () => undefined,
      missing: () => {
        throw Error();
      },
    };
    // When
    const reports = [];
    const pass = await reviewLoop({
      snapshot: () => "A",
      required: ["incomplete", "missing"],
      checks,
      report: (r) => reports.push(r),
    });
    // Then
    assert.equal(pass, false);
    await assert.rejects(
      reviewLoop({
        snapshot: () => "A",
        required: ["test", "review"],
        checks: { test: () => true },
        report() {},
      }),
    );
    assert.deepEqual(reports.at(-1).failed, [
      "incomplete",
      "missing",
      "specialist-evidence",
    ]);
    await assert.rejects(
      reviewLoop({
        snapshot: () => "A",
        required: ["test"],
        checks: {},
        report() {},
      }),
    );
  });
  it("P33-31 Given a concurrent change, when verifying, then discard the stale pass", async () => {
    // Given
    let version = "A";
    const checks = {
      test: () => {
        version = "B";
        return true;
      },
    };
    const reports = [];
    // When
    const pass = await reviewLoop({
      snapshot: () => version,
      required: ["test"],
      checks,
      report: (r) => reports.push(r),
    });
    // Then
    assert.equal(pass, false);
    assert.deepEqual(
      reports.map((r) => r.status),
      ["running", "stale"],
    );
  });
  it("P33-32 Given a failing tree, when a correction arrives, then review the correction once", async () => {
    // Given
    const stop = new AbortController();
    const A = "a".repeat(64),
      B = "b".repeat(64);
    const authority = preparedFixture({
      checkout: "c".repeat(64),
      candidate: A,
    });
    const { publicKey, preparation, task, author, base, pin } =
      authority.record;
    const verification = "d".repeat(64);
    const review = authority.review(B, verification);
    let version = A,
      polls = 0;
    const reports = [];
    const checks = { test: async () => version === B };
    // When
    await reviewLoop({
      snapshot: () => version,
      required: ["test"],
      checks,
      publicKey,
      evidence: () => ({
        preparation,
        review: polls === 3 ? review : null,
        binding: {
          task,
          author,
          base,
          pin,
          verification,
          repository: "c".repeat(64),
        },
      }),
      signal: stop.signal,
      report: (r) => reports.push(r),
      wait: async () => {
        if (++polls === 2) version = B;
        if (polls === 5) stop.abort();
      },
    });
    // Then
    assert.deepEqual(
      reports.map((r) => r.status),
      [
        "running",
        "failed",
        "running",
        "failed",
        "running",
        "passed",
        "running",
        "failed",
      ],
    );
    assert.equal(reports.at(-1).revision, B);
    assert.deepEqual(reports.at(-1).failed, ["specialist-evidence"]);
    assert.equal(reports.at(-3).authorized, false);
  });

  it("P33-33 Given alternating working files, when evaluating a pinned version, then no mixed result passes", async () => {
    // Given
    let version = "A";
    const checks = {
      first: (revision) => {
        version = "B";
        return revision === "B";
      },
      second: (revision) => {
        version = "A";
        return revision === "A";
      },
    };
    // When
    const pass = await reviewLoop({
      snapshot: () => version,
      required: ["first", "second"],
      checks,
      report() {},
    });
    // Then
    assert.equal(pass, false);
  });
});

describe("Independent execution records", () => {
  it("P33-34 Given an isolated verifier, when a role is omitted or forged, then reject the batch even when the host signed it", () => {
    // Given
    const binding = {
      scope: "github",
      repository: "123",
      revision: "a".repeat(40),
      base: "b".repeat(40),
    };
    const valid = specialistFixture(binding);
    const corrupt = [
      (b) => b.rows.pop(),
      (b) => delete b.experienceReport,
      (b) => delete b.experiencePlan,
      (b) => delete b.websiteScope,
      (b) => (b.websiteScope = "non-ui"),
      (b) => (b.surface = "unknown"),
      (b) => (b.rows[7].start = b.rows[6].start),
      (b) => (b.rows[14].start = b.rows[13].start),
      ...Array.from({ length: 25 }, (_, index) => (b) => {
        b.rows.splice(index, 1);
      }),
      (b) => (b.rows[3].role = "engineering"),
      (b) => (b.rows[6].agent = b.author),
      (b) => (b.rows[6].agent = b.author.toUpperCase()),
      (b) => (b.rows[8].agent = b.rows[7].agent.toUpperCase()),
      (b) => (b.rows[8].agent = b.rows[7].agent),
      (b) => (b.rows[2].receipt = b.rows[1].receipt),
      (b) => (b.rows[10].context = b.rows[9].context),
      (b) => (b.rows.at(-1).start = b.rows.at(-2).start),
      (b) => (b.rows.at(-1).start = b.rows.at(-2).end),
      (b) => (b.rows[0].end = b.rows[0].start),
      (b) => (b.rows[4].result = "queued"),
      (b) => (b.rows[7].result = "blocked"),
      (b) => (b.prototype = "pending"),
      (b) => (b.source = "simulated"),
      (b) => (b.expires = 1),
      (b) => (b.isolated = false),
      (b) => (b.grants = false),
    ];
    // When
    const check = (v) =>
      verifySpecialists(v.publicKey, v.proof, binding, "review");
    const results = corrupt.map((fn) =>
      check(specialistFixture(binding, undefined, fn)),
    );
    // Then
    assert(check(valid));
    const { task, author, pin, verification } = JSON.parse(valid.proof.payload);
    const expected = { task, author, pin, verification };
    const invoke = (revision, proof, constraints = expected) =>
      spawnSync(process.execPath, ["dist/adapters/specialist-proof.js"], {
        env: {
          GITHUB_REPOSITORY_ID: binding.repository,
          GITHUB_SHA: revision,
          OTS_BASE: binding.base,
          OTS_SPECIALIST_KEY: valid.publicKey,
          OTS_SPECIALIST_BINDING: JSON.stringify(constraints),
          OTS_SPECIALIST_PROOF: JSON.stringify(proof),
        },
      });
    assert.equal(invoke(binding.revision, valid.proof).status, 0);
    assert.equal(invoke(binding.revision, {}).status, 2);
    for (const change of [
      { task: "other" },
      { author: "other" },
      { pin: "b".repeat(64) },
      { verification: "e".repeat(64) },
      { task: undefined },
    ])
      assert.equal(
        invoke(binding.revision, valid.proof, { ...expected, ...change })
          .status,
        2,
      );
    assert.equal(invoke("e".repeat(40), valid.proof).status, 2);
    assert(results.every((x) => !x));
    assert(
      !check({ ...valid, publicKey: specialistFixture(binding).publicKey }),
    );
    assert(
      !check({
        ...valid,
        proof: { ...valid.proof, payload: valid.proof.payload + " " },
      }),
    );
    assert(
      !verifySpecialists(
        valid.publicKey,
        valid.proof,
        { ...binding, revision: "c".repeat(40) },
        "review",
      ),
    );
  });
  for (const [id, client] of [
    ["P33-35", "opencode"],
    ["P33-57", "codex"],
    ["P33-58", "claude"],
    ["P33-59", "antigravity"],
    ["P33-60", "grok"],
  ]) it(id + " Given a registered supervisor for " + client + ", when resuming a reviewed change, then reuse each execution only while the grant is active", (t) => {
    // Given
    const nativeScope = {
      kind: "non-web",
      inventory: "c".repeat(64),
      reason: "Native application session only.",
    };
    const nativePlan = { ...samplePlan, website: nativeScope };
    if (process.platform === "win32")
      return t.skip("Requires POSIX file permissions");
    const f = project(t);
    const r = decision(f);
    f.pin(r);
    const before = f.run("auto", "prepare", "--write");
    assert(before.blockers.includes("specialist-preparation-required"));
    const home = dirname(f.root);
    const supervision = join(dirname(f.reg), "supervision");
    const workers = join(supervision, "workers");
    mkdirSync(workers, { recursive: true, mode: 0o700 });
    const calls = join(home, "calls.log");
    const executable = `#!${process.execPath}
const fs = require("node:fs");
const {id, phase, role} = JSON.parse(fs.readFileSync(0, "utf8"));
fs.appendFileSync(${JSON.stringify(calls)}, phase + ":" + role + "\\n", {mode: 0o600});
console.log(JSON.stringify({
  id, phase, role, verdict: "pass", finding: phase + " finding for " + role,
  action: "Keep the fixture isolated", check: "Inspect the synthetic project"
}));`;
    const sha = (text) => createHash("sha256").update(text).digest("hex");
    const worker = sha(executable);
    writeFileSync(join(workers, worker), executable, { mode: 0o700 });
    const keys = generateKeyPairSync("ed25519");
    const binding = {
      task: "DEMO-01",
      pin: sha("plan"),
      author: "implementation",
      publicKey: keys.publicKey
        .export({ type: "spki", format: "der" })
        .toString("base64"),
    };
    const grant = {
      version: 1,
      mode: "registered",
      client,
      root: f.root,
      checkout: r.checkout,
      ...binding,
      worker,
      goal: "Verify tracking in the synthetic editor.",
      expires: Date.now() + 300000,
      limit: 25,
      approvedLocalOnly: true,
    };
    const supervisor = sha(JSON.stringify(grant));
    const dir = join(supervision, supervisor);
    mkdirSync(dir, { mode: 0o700 });
    const save = (name, value) =>
      writeFileSync(join(dir, name + ".json"), JSON.stringify(value), {
        mode: 0o600,
      });
    save("grant", grant);
    r.specialists = {
      supervisor,
      ...binding,
      base: before.candidate,
      preparation: null,
      review: null,
    };
    f.pin(r);
    function once(stage, executions) {
      const result = spawnSync(
        process.execPath,
        ["scripts/supervisor.mjs", "once", supervisor],
        {
          input: keys.privateKey.export({ type: "pkcs8", format: "pem" }),
          env: { HOME: home, USERPROFILE: home },
          encoding: "utf8",
          timeout: 15000,
        },
      );
      assert.equal(result.status, 0, result.stderr);
      const status = JSON.parse(result.stdout);
      assert.equal(status.stage, stage);
      assert.equal(status.executions, executions);
      assert.equal(status.authorized, false);
      return status;
    }
    // When
    const { discovery } = once("choice", 7);
    save("choice", {
      input: discovery,
      summary: "Keep the current rendering flow.",
      reference: sha("choice"),
    });
    const { planning } = once("prototype", 14);
    save("prototype", {
      input: planning,
      experience: nativePlan,
      summary: "Validated the local tracking scenario.",
      reference: sha("demo"),
      outcome: "validated",
    });
    once("verification", 14);
    const prepared = f.run("auto", "prepare");
    assert.equal(prepared.exit, 0);
    assert.equal(prepared.specialists.implementationReady, true);
    f.file("public/b.js", fixture["public/b.js"] + "\n// Implemented");
    f.file(
      "README.md",
      fixture["README.md"] + "\nTracking is handled by public/b.js.\n",
    );
    const { candidate, reviewRequests } = f.run("auto", "finish");
    assert.notEqual(candidate, before.candidate);
    const roles = Object.fromEntries(
      reviewRequests
        .slice(0, -1)
        .map(({ role }) => [role, "Synthetic checks for " + role]),
    );
    const experience = experienceReport.parse({
      ...sampleReport(candidate),
      website: nativeScope,
    });
    const receipt = sha(
      JSON.stringify({
        candidate,
        roles,
        plan: sha(JSON.stringify(experiencePlan.parse(nativePlan))),
        experience,
      }),
    );
    save("verification", { candidate, roles, experience, receipt });
    once("verification", 14);
    r.verified = { candidate, receipt };
    f.pin(r);
    once("reviewed", 25);
    once("reviewed", 25);
    // Then
    const reviewed = f.run("auto", "finish");
    assert.equal(reviewed.exit, 0);
    assert.equal(reviewed.specialists.review, "verified");
    assert.equal(reviewed.authorized, false);
    assert.deepEqual(readFileSync(calls, "utf8").trim().split("\n"), [
      ...before.discoveryRequests.map(({ role }) => "discovery:" + role),
      ...before.planningRequests.map(({ role }) => "planning:" + role),
      ...reviewRequests.map(({ role }) => "review:" + role),
    ]);
    const proof = join(dir, "proof.json");
    const original = readFileSync(proof);
    save("proof", { ...JSON.parse(original), signature: "x".repeat(86) });
    assert(
      f.run("auto", "finish").blockers.includes("specialist-review-required"),
    );
    writeFileSync(proof, original);
    assert.equal(f.run("auto", "finish").exit, 0);
    rmSync(join(dir, "grant.json"));
    const withdrawn = f.run("auto", "finish");
    assert.equal(withdrawn.exit, 2);
    assert.equal(withdrawn.specialists.preparation, "pending");
    assert.equal(withdrawn.specialists.review, "pending");
  });
});

describe("Supervisor failure and recovery", () => {
  it("P33-36 Given a private observer, when a worker fails or a dispatch is uncertain, then hold without duplicate launches", (t) => {
    // Given
    const f = project(t);
    const home = dirname(f.root);
    const base = join(dirname(f.reg), "supervision");
    const workers = join(base, "workers");
    mkdirSync(workers, { recursive: true, mode: 0o700 });
    const root = f.root;
    const checkout = f.run("auto", "inspect").checkout;
    const calls = join(home, "count");
    const sha = (v) => createHash("sha256").update(v).digest("hex");
    const source =
      "#!" +
      process.execPath +
      "\n" +
      'require("node:fs").appendFileSync(' +
      JSON.stringify(calls) +
      ',"x");process.exit(1);';
    const worker = sha(source);
    writeFileSync(join(workers, worker), source, { mode: 0o700 });
    const keys = generateKeyPairSync("ed25519");
    const grant = {
      version: 1,
      worker,
      mode: "trial",
      root,
      checkout,
      task: "DEMO",
      author: "developer",
      pin: sha("plan"),
      goal: "Test a synthetic failure.",
      publicKey: keys.publicKey
        .export({ type: "spki", format: "der" })
        .toString("base64"),
      expires: Date.now() + 90000,
      limit: 25,
      approvedLocalOnly: true,
    };
    const id = sha(JSON.stringify(grant)),
      dir = join(base, id);
    mkdirSync(dir, { mode: 0o700 });
    writeFileSync(join(dir, "grant.json"), JSON.stringify(grant), {
      mode: 0o600,
    });
    writeFileSync(
      join(dir, "signer.pem"),
      keys.privateKey.export({ type: "pkcs8", format: "pem" }),
      { mode: 0o600 },
    );
    const launch = () =>
      spawnSync(process.execPath, ["scripts/supervisor.mjs", "once", id], {
        encoding: "utf8",
        timeout: 15000,
        env: { HOME: home, USERPROFILE: home },
      });
    // When
    const first = launch(),
      second = launch();
    // Then
    assert.equal(first.status, 2);
    assert.equal(second.status, 2);
    assert(!existsSync(join(dir, "proof.json")));
    if (process.platform !== "win32") {
      assert.equal(readFileSync(calls, "utf8"), "x");
      const ledger = join(dir, "ledger.json");
      const data = JSON.parse(readFileSync(ledger));
      assert.equal(data.pending.role, "product");
      writeFileSync(ledger, JSON.stringify({ ...data, pending: null }));
      assert.equal(launch().status, 2);
      assert.equal(readFileSync(calls, "utf8"), "x");
    }
  });
});
describe("Experience acceptance", () => {
  const candidate = "b".repeat(64);
  it("P33-37 Given a visual product, when a planning area is omitted, then the specification cannot be frozen", () => {
    // Given
    const incomplete = Object.keys(samplePlan).map((field) => {
      const draft = { ...samplePlan };
      delete draft[field];
      return draft;
    });
    // When
    const results = incomplete.map(
      (draft) => experiencePlan.safeParse(draft).success,
    );
    // Then
    assert(experiencePlan.safeParse(samplePlan).success);
    assert(results.every((ok) => !ok));
  });
  it("P33-38 Given a rendered interface, when a required observation is missing or failed, then review cannot pass", () => {
    // Given
    const complete = sampleReport(candidate);
    // When
    const check = (input) => confirmExperience(samplePlan, candidate, input);
    // Then
    assert.equal(experienceChecks.length, 40);
    assert.deepEqual(check(complete), complete);
    assert.throws(() =>
      confirmExperience(
        { ...samplePlan, acceptance: "c".repeat(64) },
        candidate,
        complete,
      ),
    );
    for (const name of experienceChecks) {
      const partial = structuredClone(complete);
      partial.checks[name].result = "fail";
      assert.throws(() => check(partial));
      delete partial.checks[name];
      assert.throws(() => check(partial));
    }
  });
  it("P33-39 Given only an automated accessibility tree, when a screen reader session is required, then evidence is incomplete", () => {
    // Given
    const input = sampleReport(candidate);
    // When
    input.checks.screenReader.method = "accessibility-tree";
    // Then
    assert.throws(() => confirmExperience(samplePlan, candidate, input));
  });
  it("P33-40 Given an internal service, when omitting the interface, then scope must remain supported by the reviewed inventory", () => {
    // Given
    const plan = experiencePlan.parse({
      surface: "non-ui",
      reason: "Scheduled job with no human interaction.",
      inventory: "c".repeat(64),
    });
    // When
    const verify = (report) => confirmExperience(plan, candidate, report);
    // Then
    const report = { ...plan, candidate };
    assert.deepEqual(verify(report), report);
    assert.throws(() => verify({ ...report, inventory: candidate }));
    assert.throws(() => verify({ ...report, reason: "" }));
    assert.throws(() => confirmExperience(samplePlan, candidate, report));
  });
  it("P33-41 Given visual results for a prior revision, when reviewing a correction, then the old report is rejected", () => {
    // Given
    const prior = sampleReport("c".repeat(64));
    // When
    const verify = () => confirmExperience(samplePlan, candidate, prior);
    // Then
    assert.throws(verify);
  });
});

describe("Website quality by route and locale", () => {
  const candidate = "b".repeat(64);
  const inspect = (report) =>
    confirmExperience(experiencePlan.parse(samplePlan), candidate, report);
  it("P33-42 Given perfect technical scores, when a search or answer observation is absent, then public delivery is held", () => {
    // Given
    const report = sampleReport(candidate);
    for (const run of report.website.pages[0].runs)
      run.performance = run.seo = 100;
    // When
    const omit = (name) => {
      const copy = structuredClone(report);
      delete copy.website.pages[0].checks[name];
      return copy;
    };
    // Then
    assert.equal(inspect(report).candidate, candidate);
    for (const name of [
      "crawlAndRender",
      "metadata",
      "canonicalAndLocales",
      "linksAndSitemap",
      "structuredData",
      "directAnswer",
      "supportedClaims",
      "sourcesAndFreshness",
    ])
      assert.throws(() => inspect(omit(name)));
  });
  it("P33-43 Given deliberately hidden content, when indexing is disabled, then exposure controls replace the SEO score gate", () => {
    // Given
    const report = sampleReport(candidate);
    // When
    for (const page of report.website.pages.slice(1))
      for (const run of page.runs) run.seo = 0;
    // Then
    assert.equal(inspect(report).website.pages.length, 4);
    for (const [i, name] of [
      [1, "accessDenied"],
      [1, "noPublicDisclosure"],
      [2, "localBoundary"],
      [3, "readableNoindex"],
      [3, "sitemapExclusion"],
    ]) {
      const copy = structuredClone(report);
      delete copy.website.pages[i].checks[name];
      assert.throws(() => inspect(copy));
    }
    report.website.pages[0].runs[0].seo = 89;
    assert.throws(() => inspect(report));
  });
  it("P33-44 Given a mixed website, when policy or route coverage drifts, then old observations are rejected", () => {
    // Given
    const mutations = [
      (w) => w.pages.pop(),
      (w) => (w.inventory = candidate),
      (w) => (w.policy = candidate),
      (w) => (w.pages[0].locale = "fr"),
      (w) => (w.pages[0].visibility = "local"),
      (w) => (w.pages[0].group = "changed"),
      (w) => (w.pages[0].target = candidate),
    ];
    // When
    const reports = mutations.map((mutate) => {
      const r = sampleReport(candidate);
      mutate(r.website);
      return r;
    });
    // Then
    reports.forEach((r) => assert.throws(() => inspect(r)));
    const duplicate = structuredClone(samplePlan);
    duplicate.website.pages.push(duplicate.website.pages[0]);
    assert.throws(() => experiencePlan.parse(duplicate));
  });
  it("P33-45 Given two device profiles, when a slow mobile majority misses its budget, then desktop cannot hide the regression", () => {
    // Given
    const report = sampleReport(candidate),
      runs = report.website.pages[0].runs;
    // When
    runs[0].performance = 10;
    runs[1].performance = 90;
    // Then
    assert.equal(inspect(report).candidate, candidate);
    runs[1].performance = 89;
    assert.throws(() => inspect(report));
    runs[1].performance = 90;
    for (const name of ["accessibility", "bestPractices"]) {
      const r = structuredClone(report);
      r.website.pages[1].runs[3][name] = 80;
      assert.throws(() => inspect(r));
    }
  });
  it("P33-46 Given a pinned page, when any Lighthouse run is missing, repeated or substituted, then the group cannot pass", () => {
    // Given
    const changes = [
      (rows) => rows.pop(),
      (rows) => (rows[0].profile = "desktop"),
      (rows) => (rows[0].target = candidate),
      (rows) => (rows[1].artifact = rows[0].artifact),
      (rows) => (rows[0].version = "9.0.0"),
    ];
    // When
    const invalid = changes.map((change) => {
      const r = sampleReport(candidate);
      change(r.website.pages[0].runs);
      return r;
    });
    // Then
    for (const report of invalid) assert.throws(() => inspect(report));
  });
  it("P33-47 Given a native interface, when the website exclusion matches its inventory, then browser audits are unnecessary", () => {
    // Given
    const exclusion = {
      kind: "non-web",
      inventory: candidate,
      reason: "Native client without any affected public or private website.",
    };
    const plan = experiencePlan.parse({ ...samplePlan, website: exclusion });
    // When
    const report = { ...sampleReport(candidate), website: exclusion };
    // Then
    assert.deepEqual(
      confirmExperience(plan, candidate, report).website,
      exclusion,
    );
    assert.throws(() => inspect(report));
    assert.throws(() =>
      confirmExperience(plan, candidate, {
        ...report,
        website: { ...exclusion, inventory: "f".repeat(64) },
      }),
    );
  });
  const expectedUrl = "http://127.0.0.1:4800/guide";
  const categories = ["performance", "accessibility", "best-practices", "seo"];
  const bytes = (report) => Buffer.from(JSON.stringify(report));
  function raw(profile, attempt = 1) {
    return {
      gatherMode: "navigation",
      fetchTime: new Date(1700000000000 + attempt * 10000).toISOString(),
      lighthouseVersion: "13.5.0",
      configSettings: { formFactor: profile },
      requestedUrl: expectedUrl,
      finalDisplayedUrl: expectedUrl,
      categories: Object.fromEntries(
        categories.map((id) => [
          id,
          { id, score: 0.95, auditRefs: [{ id, weight: 1 }] },
        ]),
      ),
      audits: Object.fromEntries(
        categories.map((id) => [
          id,
          { id, score: 0.95, scoreDisplayMode: "numeric" },
        ]),
      ),
    };
  }
  it("P33-48 Given a raw browser audit, when redirected or incomplete, then no score projection is accepted", () => {
    // Given
    const report = raw("mobile");
    // When
    const project = (r) => lighthouseRun(bytes(r), expectedUrl, "mobile");
    // Then
    assert.equal(project(report).bestPractices, 95);
    assert.throws(() =>
      project({ ...report, finalDisplayedUrl: expectedUrl + "/login" }),
    );
    assert.throws(() =>
      project({ ...report, runtimeError: { code: "timeout" } }),
    );
    assert.throws(() => project(raw("desktop")));
    assert.throws(() => project({ ...report, audits: {} }));
    report.categories.seo.score = null;
    assert.throws(() => project(report));
  });
  const collector = {
    candidate,
    target: createHash("sha256").update(expectedUrl).digest("hex"),
    expectedUrl,
    version: "13.5.0",
    snapshot: () => candidate,
    measure: ({ profile, attempt }) => bytes(raw(profile, attempt)),
    archive: () => true,
  };
  it("P33-49 Given a stable page, when collecting evidence, then archive three independent runs per device profile", async () => {
    // Given
    const archived = new Set();
    // When
    const runs = await collectLighthouse({
      ...collector,
      archive: (data, id) => {
        archived.add(id);
        return true;
      },
    });
    // Then
    assert.equal(archived.size, 6);
    for (const profile of ["mobile", "desktop"])
      assert.equal(runs.filter((r) => r.profile === profile).length, 3);
  });
  it("P33-50 Given a page that changes during collection, when the candidate differs, then stop before archiving a stale run", async () => {
    // Given
    let count = 0,
      stored = 0;
    // When
    const run = collectLighthouse({
      ...collector,
      snapshot: () => (count++ ? "e".repeat(64) : candidate),
      archive: () => {
        stored++;
        return true;
      },
    });
    // Then
    await assert.rejects(run);
    assert.equal(stored, 0);
  });
});

import {
  bindPreview,
  mergeBrowser,
  collectBrowser,
} from "../scripts/browser-collector.mjs";
import { checkBrowserArchive } from "../dist/adapters/browser-evidence.js";
import { observeOrca } from "../scripts/orca-reader.mjs";
describe("Trusted preview collection", () => {
  const sha = (v) => createHash("sha256").update(v).digest("hex");
  const binary = { path: "/unavailable", sha256: sha("unavailable") };
  const target = sha("http://127.0.0.1:4173/");
  const web = { pages: [{ target }] };
  const config = {
    version: 1,
    syntheticOnly: true,
    port: 4173,
    directory: "dist",
    files: ["index.html"],
    pages: [{ route: "/", phrases: ["Mask image", "Reveal face"] }],
    lighthouse: binary,
    chrome: binary,
    reader: { kind: "orca", additionalScenarios: [], docker: binary, image: "sha256:" + sha("test") },
  };
  it("P33-51 Given a planned synthetic route, when resolving the preview, then use its exact loopback URL", () => {
    // Given
    const plan = structuredClone(web);
    // When
    const pages = bindPreview(config, plan);
    // Then
    assert.equal(pages[0].expectedUrl, "http://127.0.0.1:4173/");
  });
  it("P33-52 Given private launch settings, when a project attempts to replace the target or command, then reject the preview", () => {
    // Given
    const invalid = [
      { directory: "../private" },
      { files: ["index.html", ".env"] },
      { port: 4174 },
      { syntheticOnly: false },
      { command: "npm start" },
      { reader: { ...config.reader, additionalScenarios: undefined } },
      { pages: [] },
      { pages: [{ route: "//example.org", phrases: ["one", "two"] }] },
      { files: ["index.html", "node_modules/leak.js"] },
    ];
    // When
    const invoke = (update) => bindPreview({ ...config, ...update }, web);
    // Then
    for (const item of invalid) assert.throws(() => invoke(item));
  });
  it("P33-53 Given a native report, when the editor submits its own reader or browser evidence, then reject the substitution", () => {
    // Given
    const input = {
      surface: "ui",
      candidate: sha("current"),
      website: { kind: "website", pages: [{ target }] },
      checks: {},
    };
    const browser = {
      candidate: input.candidate,
      readerSessions: [],
      pages: [{ target, runs: [] }],
      screenReader: { reader: "Orca" },
    };
    // When
    const result = mergeBrowser(input, browser, []);
    // Then
    assert.equal(result.checks.screenReader.reader, "Orca");
    assert.throws(() =>
      mergeBrowser({ ...input, checks: result.checks }, browser, []),
    );
    assert.throws(() =>
      mergeBrowser({ ...input, website: result.website }, browser, []),
    );
    assert.throws(() =>
      mergeBrowser(input, { ...browser, pages: [{ target: sha("changed") }] }, []),
    );
  });
  it("P33-61 Given an additional reader scenario, when only the automatic preview passes, then hold the review until matching native evidence arrives", () => {
    // Given
    const scenario = sha("keyboard recovery");
    const candidate = sha("current");
    const row = {
      scenario, candidate, reader: "VoiceOver", platform: "macOS",
      method: "screen-reader-session", result: "pass", artifact: sha("session"),
    };
    const input = {
      candidate, surface: "ui", checks: {},
      website: { kind: "website", pages: [{ target }] },
    };
    const observed = {
      candidate, pages: [{ target, runs: [] }],
      screenReader: { reader: "Orca" }, readerSessions: [row],
    };
    // When
    const merge = (rows) => mergeBrowser(
      { ...input, readerSessions: rows }, observed, [scenario],
    );
    // Then
    assert.throws(() => merge([]));
    for (const delta of [{ scenario: sha("other") }, { candidate: sha("old") },
      { method: "automated" }, { result: "failed" }, { artifact: sha("other") }])
      assert.throws(() => merge([{ ...row, ...delta }]));
    assert.equal(merge([row]).checks.screenReader.reader, "Orca");
  });
  it("P33-54 Given an archived review, when any original is modified or withdrawn, then invalidate consumption", (t) => {
    // Given
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "evidence-")));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, "artifacts"), { mode: 0o700 });
    const [screenReader, ...runs] = Array.from({ length: 7 }, (_, i) => {
      const data = "synthetic " + i,
        artifact = sha(data);
      writeFileSync(join(dir, "artifacts", artifact), data, { mode: 0o600 });
      return { artifact };
    });
    const manifest = {
      screenReader,
      candidate: sha("candidate"),
      pages: [{ runs }],
    };
    // When
    const verify = () => checkBrowserArchive(dir, manifest);
    // Then
    verify();
    writeFileSync(join(dir, "artifacts", screenReader.artifact), "changed");
    assert.throws(verify);
    rmSync(join(dir, "artifacts", screenReader.artifact));
    assert.throws(verify);
  });
  it("P33-55 Given a stale checkout, when starting a collection, then hold before accessing a browser", async (t) => {
    // Given
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "stale-")));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    let snapshots = 0;
    // When
    const pending = collectBrowser({
      dir,
      config,
      web,
      candidate: sha("candidate"),
      snapshot: () => {
        snapshots++;
        return sha("changed");
      },
    });
    // Then
    await assert.rejects(pending, /Browser collection held/);
    assert.equal(snapshots, 1);
    assert(!existsSync(join(dir, "artifacts")));
  });
  it("P33-56 Given a nonlocal screen reader target, when an observation is requested, then withhold the receipt", async () => {
    // Given
    const request = {
      expectedUrl: "https://example.org/",
      phrases: config.pages[0].phrases,
    };
    // When
    const pending = observeOrca(request);
    // Then
    await assert.rejects(pending, /Screen reader evidence missing/);
  });
});
