// Optional read-only check against the public example. Never load project modules.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
if (process.argv.length !== 3)
  throw Error("Provide the example checkout directory");
const cwd = process.argv[2];
function inspect(...args) {
  return JSON.parse(
    execFileSync(process.execPath, [cli, "architecture", ...args], {
      cwd,
      env: {},
      encoding: "utf8",
      timeout: 15000,
    }),
  );
}
const report = inspect();
assert.deepEqual(report.gaps, []);
assert.equal(report.observedShape, "browser-modules");
assert.equal(report.formalArchitecture, "unverified");
assert.deepEqual(report.frameworks, { declared: [], imported: [] });
assert.equal(report.signals.node, false);
assert.equal(report.signals.nodeTests, true);
assert.equal(report.signals.bundledNode, true);
// Additional offline evaluations can live under tests/ without changing the app graph.
import { statSync } from "node:fs";
import { join } from "node:path";
for (const test of ["tracking", "masks", "tiles"]) {
  assert.ok(statSync(join(cwd, test + ".test.js")).isFile());
}
assert.ok(report.signals.tests >= 3);
assert.deepEqual(report.cycles, []);
const modules = new Map(report.modules.map((m) => [m.path, m]));
assert.deepEqual(modules.get("editor.js").imports, ["detector.js", "masks.js"]);
assert.deepEqual(modules.get("video.js").imports, [
  "detector.js",
  "encode.js",
  "masks.js",
  "tracking.js",
]);
assert.deepEqual(modules.get("encode.js").imports, [
  "assets/mux/build/webm-muxer.mjs",
]);
for (const name of ["masks.js", "tiles.js", "tracking.js"]) {
  assert.deepEqual(modules.get(name).imports, []);
  assert.deepEqual(modules.get(name).effects, []);
}
const draft = inspect("--propose");
assert.equal(draft.status, "proposed");
assert.equal(draft.decision, "undecided");
assert.equal(draft.owner, "");
assert.deepEqual(
  draft.modules.map(({ role, ...m }) => m),
  report.modules,
);
console.log(
  JSON.stringify({
    result: "pass",
    modules: modules.size,
    signals: report.signals,
    formalArchitecture: report.formalArchitecture,
    authorized: false,
  }),
);
