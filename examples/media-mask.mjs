// Read only. Use the original or remediated checkout. Never execute its code.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const cwd = process.argv[2];
if (!cwd || process.argv.length !== 3)
  throw Error("Provide the Media Mask checkout");
const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
function inspect(expected, ...args) {
  const r = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: "utf8",
    timeout: 15000,
    env: {},
  });
  assert.equal(r.status, expected);
  return JSON.parse(r.stdout);
}
const report = inspect(0, "architecture");
assert.deepEqual(report.gaps, []);
if (existsSync(join(cwd, "docs/architecture.json"))) {
  assert(report.signals.tests >= 6);
  assert.deepEqual(report.missingTests, []);
  assert.deepEqual(report.cycles, []);
  const docs = inspect(0, "documentation");
  assert(
    docs.coverage.diagrams &&
      docs.coverage.specifications &&
      docs.coverage.entryPoints,
  );
  const state = inspect(0, "auto");
  assert.equal(state.devcontainer.pass, true);
  assert.deepEqual(state.devcontainer.runtimes, ["node", "python"]);
  assert.equal(report.signals.browser, true);
  assert.equal(report.signals.node, false);
  for (const name of ["tracking", "masks", "review"]) {
    const core = report.modules.find(
      (m) => m.path === "public/" + name + ".js",
    );
    assert.deepEqual(core.effects, []);
    assert(
      core.imports.every((p) =>
        /^public\/(tracking|masks|review)\.js$/.test(p),
      ),
    );
  }
  console.log(
    JSON.stringify({
      regression: "pass",
      phase: "remediated",
      authorized: false,
    }),
  );
  process.exit(0);
}
assert.equal(report.signals.tests, 2);
assert.equal(report.signals.node, false);
assert.equal(report.signals.browser, true);
assert.equal(report.opaque.length, 4);
assert.deepEqual(report.cycles, [["public/editor.js", "public/video.js"]]);
assert(
  report.modules
    .find((m) => m.path === "public/video.js")
    .imports.includes("public/tracking.js"),
);
assert.equal(report.recommendation.decision, "functional-core");
const docs = inspect(1, "documentation");
assert.equal(docs.coverage.specifications, 1);
assert.equal(docs.coverage.entryPoints, 1);
assert.deepEqual(docs.findings.map((f) => f.rule).sort(), [
  "architecture",
  "file-privacy",
  "missing-test-instructions",
  "separate-browser-checks",
  "unlinked-spec",
]);
const result = inspect(1, "auto", "finish");
assert.equal(result.pass, false);
assert.equal(result.authorized, false);
assert(result.blockers.includes("documentation-fail"));
console.log(
  JSON.stringify({
    regression: "pass",
    project: result.verdict,
    findings: docs.findings.length,
    authorized: false,
  }),
);
