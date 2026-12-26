import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const [current, original] = process.argv.slice(2);
assert.ok(
  current,
  "Provide the revised Privacy Lens checkout and optionally the original export.",
);
function inspect(cwd, status, mode, input = "") {
  const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
  const r = spawnSync(
    process.execPath,
    [cli, "documentation", ...(mode ? [mode] : [])],
    { cwd, env: {}, input, encoding: "utf8", timeout: 15000 },
  );
  assert.equal(r.status, status, "Unexpected documentation verdict");
  return JSON.parse(r.stdout);
}
if (original) {
  const before = inspect(original, 1);
  for (const rule of [
    "file-privacy",
    "project-layout",
    "architecture",
    "unlinked-spec",
    "separate-browser-checks",
  ])
    assert.ok(
      before.findings.some((f) => f.rule === rule),
      rule,
    );
  console.log("Original structural findings", before.findings.length);
}
const revised = inspect(current, 0);
assert.equal(revised.coverage.entryPoints, 2);
assert.equal(revised.coverage.specifications, 2);
assert.ok(revised.coverage.diagrams >= 1);
const baseline = inspect(current, 0, "--snapshot");
const stable = inspect(current, 0, "--check", JSON.stringify(baseline));
assert.deepEqual(stable.changed, []);
assert.equal(stable.authorized, false);
const source = baseline.files.find((f) => f.path === "tracking.js");
assert.ok(source);
source.digest = "0".repeat(64);
const drift = inspect(current, 2, "--check", JSON.stringify(baseline));
assert.deepEqual(drift.pending, ["tracking.js"]);
console.log(
  "Revised documentation",
  revised.coverage,
  "Simulated tracking change requires review.",
);
