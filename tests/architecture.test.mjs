import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  linkSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { evaluateArchitecture, proposeArchitecture } from "../dist/index.js";
import { listing } from "../scripts/marketplace.mjs";

function project(t, files) {
  const root = mkdtempSync(join(tmpdir(), "architecture "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), body);
  }
  return root;
}
function run(root, mode, input) {
  const result = spawnSync(
    process.execPath,
    [resolve("dist/cli.js"), "architecture", ...(mode ? [mode] : [])],
    {
      cwd: root,
      env: {},
      timeout: 15000,
      encoding: "utf8",
      input: input ?? "",
    },
  );
  assert.equal(result.stderr, "");
  return { exit: result.status, ...JSON.parse(result.stdout) };
}
const graph = [
  { path: "screen.js", imports: ["rules.js"], effects: ["dom"] },
  { path: "rules.js", imports: [], effects: [] },
];
function fixture() {
  const adr = proposeArchitecture(structuredClone(graph));
  adr.modules[0].role = "presentation";
  adr.modules[1].role = "domain";
  return {
    ...adr,
    status: "accepted",
    owner: "fixture",
    decision: "functional-core",
    rationale: "Isolate rules",
    consequences: "UI owns I/O",
  };
}
describe("Architecture evidence", () => {
  it("P28-01 Given two browser editors with a next button and Node tests, when discovering the stack, then distinguish app modules from tooling and bundles", (t) => {
    // Given
    const root = project(t, {
      "photo.js":
        "import './mask.js'; document.querySelector('#next'); const msg='require(\"next\")';",
      "video.js":
        "import './mask.js'; import './assets/mux/build/codec.js'; document.createElement('canvas').getContext('2d');",
      "assets/mux/build/codec.js": "require('node:fs')",
      "mask.js": "export function area(w,h){return w*h}",
      "mask.test.js": "import {it} from 'node:test'",
    });
    // When
    const r = run(root);
    // Then
    assert.equal(r.exit, 0);
    assert.equal(r.observedShape, "browser-modules");
    assert.equal(r.formalArchitecture, "unverified");
    assert.deepEqual(r.signals, {
      browser: true,
      node: false,
      esm: true,
      tests: 1,
      nodeTests: true,
      bundledFiles: 1,
      bundledNode: true,
    });
    assert.deepEqual(r.frameworks, { declared: [], imported: [] });
    assert(r.review.some((s) => s.includes("SRP")));
  });
  it("P28-02 Given a TypeScript project with declared Next, when inspecting imports, then report independent framework evidence without executing code", (t) => {
    // Given
    const root = project(t, {
      "package.json": '{"dependencies":{"next":"1"}}',
      "page.ts":
        "import 'next/navigation'; import './core.js'; require('node:fs').writeFileSync('ran','unexpected')",
      "core.ts": "export const value:number=1",
    });
    // When
    const r = run(root);
    // Then
    assert.equal(r.exit, 0);
    assert.deepEqual(r.frameworks, { declared: ["next"], imported: ["next"] });
    assert(
      r.modules.find((m) => m.path === "page.ts").imports.includes("core.ts"),
    );
    assert(!existsSync(join(root, "ran")));
  });
  it("P28-03 Given a proposed record, when checking drift, then withhold acceptance without an owner decision", () => {
    // Given
    const proposal = proposeArchitecture(graph);
    // When
    const result = evaluateArchitecture(graph, proposal);
    // Then
    assert.equal(result.verdict, "unknown");
    assert.equal(result.authorized, false);
  });
  it("P28-04 Given a domain rule, when it imports a screen, then report the exact dependency even if it was listed", () => {
    // Given
    const adr = fixture();
    adr.modules[1].imports.push("screen.js");
    // When
    const result = evaluateArchitecture(adr.modules, adr);
    // Then
    assert.equal(result.verdict, "fail");
    assert(
      result.findings.some(
        (f) =>
          f.rule === "domain-dependency" &&
          f.path === "rules.js" &&
          f.target === "screen.js",
      ),
    );
  });
  it("P28-05 Given reviewed boundaries, when an adapter changes dependencies, then return a failing CLI result without editing the baseline", (t) => {
    // Given
    const root = project(t, {
      "screen.js": "import './rules.js';document.title='demo'",
      "rules.js": "export const n=1",
    });
    const { exit, ...proposal } = run(root, "--propose");
    assert.equal(exit, 0);
    assert.equal(proposal.status, "proposed");
    const original = JSON.stringify(fixture());
    assert.equal(run(root, "--check", original).exit, 0);
    // When
    writeFileSync(
      join(root, "screen.js"),
      "import './rules.js'; import 'next/navigation';",
    );
    const changed = run(root, "--check", original);
    // Then
    assert.equal(changed.exit, 1);
    assert(changed.findings.some((f) => f.rule === "new-dependency"));
    assert.equal(original, JSON.stringify(fixture()));
  });
  it("P28-06 Given a dynamic target or missing file, when evaluating a project, then refuse an incomplete pass", (t) => {
    // Given
    const root = project(t, {
      "app.js": "import(variable);export * from './absent.js'",
    });
    // When
    const result = run(root, "--check", JSON.stringify(fixture()));
    // Then
    assert.equal(result.exit, 2);
    assert.deepEqual(result.gaps, ["computed-import", "unresolved-import"]);
  });
  it("P28-07 Given linked source, when collecting evidence, then reject without emitting content", (t) => {
    // Given
    const root = project(t, { "file.txt": "confidential" });
    linkSync(join(root, "file.txt"), join(root, "app.js"));
    // When
    const result = run(root);
    // Then
    assert.equal(result.exit, 2);
    assert(!JSON.stringify(result).includes("confidential"));
  });
  it("P28-08 Given an unchanged graph, when the domain starts using storage, then flag boundary drift", () => {
    // Given
    const current = structuredClone(graph);
    current[1].effects = ["storage"];
    // When
    const result = evaluateArchitecture(current, fixture());
    // Then
    assert.equal(result.verdict, "fail");
    assert(result.findings.some((f) => f.rule === "io-in-core"));
  });
  it("P28-09 Given renamed files, when comparing an approved inventory, then surface both sides of the move", () => {
    // Given
    const current = structuredClone(graph);
    current[0].path = "new.js";
    // When
    const result = evaluateArchitecture(current, fixture());
    // Then
    assert.deepEqual(
      result.findings.map((f) => f.rule),
      ["missing-module", "new-module"],
    );
  });
  it("P28-10 Given malformed or ambiguous architecture decisions, when the CLI receives them, then never select a design", (t) => {
    // Given
    const root = project(t, { "app.js": "export const n=1" });
    const adr = fixture();
    // When
    const checks = [
      '{"version":2,' + JSON.stringify(adr).slice(1),
      JSON.stringify({ ...adr, modules: [...adr.modules, adr.modules[0]] }),
    ].map((input) => run(root, "--check", input));
    // Then
    for (const check of checks) assert.equal(check.exit, 2);
  });
  it("P28-11 Given four editor packages, when the skills guide architecture work, then require an owner decision and separate drift evidence", () => {
    // Given
    const packages = listing("fixture");
    // When
    for (const host of ["claude", "codex", "grok", "antigravity"]) {
      const role = (id) =>
        packages[`plugins/${host}/skills/ots-${id}/SKILL.md`];
      // Then
      assert.match(role("discover"), /test tooling/);
      assert.match(role("plan"), /architecture decision record/);
      assert.match(role("implement"), /approved boundaries/);
      assert.match(role("review"), /SRP and LSP/);
      assert.match(role("deliver"), /architecture drift/);
    }
  });
  it("P28-12 Given a baseline and evidence with a dangling reference, when compared, then an incomplete graph cannot pass", () => {
    // Given
    const adr = fixture();
    adr.modules[0].imports = ["absent.js"];
    // When
    const results = [adr.modules, [null], [], [...graph, graph[0]]].map(
      (rows) => evaluateArchitecture(rows, adr),
    );
    // Then
    assert(results.every((r) => r.verdict === "unknown"));
  });
  it("P28-13 Given a new cycle and an inherited cycle, when evaluating the graph, then identify only the new cycle as drift", () => {
    // Given
    const adr = fixture();
    adr.decision = "modular";
    adr.modules[1].role = "module";
    const change = structuredClone(adr.modules);
    change[1].imports = ["screen.js"];
    // When
    const fresh = evaluateArchitecture(change, adr);
    const inherited = evaluateArchitecture(change, { ...adr, modules: change });
    // Then
    assert(fresh.findings.some((f) => f.rule === "new-cycle"));
    assert.equal(inherited.verdict, "pass");
    assert.deepEqual(inherited.existingCycles, [["rules.js", "screen.js"]]);
  });
  it("P28-14 Given a partially assigned layered design, when checking boundaries, then prevent false conformance", () => {
    // Given
    const adr = fixture();
    adr.modules[0].role = "module";
    // When
    const result = evaluateArchitecture(graph, adr);
    // Then
    assert.equal(result.verdict, "unknown");
  });
  it("P28-15 Given an approved graph, when a required signal disappears, then report the removal", () => {
    // Given
    const change = structuredClone(graph);
    change[0].effects = [];
    // When
    const result = evaluateArchitecture(change, fixture());
    // Then
    assert.equal(result.findings[0].rule, "removed-effect");
  });
  it("P28-16 Given an explicit missing JS import, when only an unrelated directory index exists, then withhold a proposal", (t) => {
    // Given
    const root = project(t, {
      "index.js": "import './missing.js'",
      "missing/index.js": "export default 0",
    });
    // When
    const result = run(root, "--propose");
    // Then
    assert.equal(result.exit, 2);
    assert.deepEqual(result.gaps, ["unresolved-import"]);
  });
  it("P28-17 Given a domain module with an indirect type import, when mapping static dependencies, then include the adapter reference", (t) => {
    // Given
    const root = project(t, {
      "core.ts": "export type Item = import('./adapter.js').Item",
      "adapter.ts": "export type Item = number",
    });
    // When
    const report = run(root);
    // Then
    assert.deepEqual(report.modules.find((m) => m.path === "core.ts").imports, [
      "adapter.ts",
    ]);
  });
  it("P28-18 Given plain browser code importing missing JS, when a same-name TS file exists, then avoid treating it as a browser module", (t) => {
    // Given
    const root = project(t, {
      "editor.js": "import './model.js'",
      "model.ts": "export default 0",
    });
    // When
    const result = run(root);
    // Then
    assert.equal(result.exit, 2);
    assert.deepEqual(result.gaps, ["unresolved-import"]);
  });
  it("P28-19 Given a declared development dependency, when a comment or string names a framework, then retain only the declared package evidence", (t) => {
    // Given
    const root = project(t, {
      "package.json": '{"devDependencies":{"react":"1"}}',
      "screen.js": `// import next from 'next'\nexport const next='require("vue")'`,
    });
    // When
    const result = run(root);
    // Then
    assert.deepEqual(result.frameworks, { declared: ["react"], imported: [] });
    assert.equal(result.formalArchitecture, "unverified");
  });
});
