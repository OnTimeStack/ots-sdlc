import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const fixture = (id) =>
  JSON.parse(
    readFileSync(new URL("../examples/" + id + ".json", import.meta.url)),
  );
function run(command, data, status) {
  const out = spawnSync(process.execPath, [cli, command], {
    input: JSON.stringify(data),
    encoding: "utf8",
    env: {},
    timeout: 10000,
    maxBuffer: 16384,
  });
  assert.equal(out.status, status);
  const result = JSON.parse(out.stdout);
  assert.equal(result.authorized, false);
  return result;
}
const scope = run("measure", fixture("sizing"), 0);
assert.equal(scope.points, 13);
assert.equal(scope.ready, true);
console.log(
  "Community room booking | " + scope.points + " FP | Reminders excluded",
);
console.log(scope.question);
const original = fixture("refusal");
for (const [label, status, outcome] of [
  ["Refusal without side effects", 0, "pass"],
  ["Unexpected reservation", 1, "fail"],
  ["Observation from a previous revision", 2, "unknown"],
]) {
  const input = structuredClone(original);
  if (status === 1) input.observed.reservations++;
  if (status === 2) input.target.revision++;
  const result = run("check", input, status);
  assert.equal(result.outcome, outcome);
  console.log(
    [label, result.outcome, result.reason, "exit " + status].join(" | "),
  );
}
