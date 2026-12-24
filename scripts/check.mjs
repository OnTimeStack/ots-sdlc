import { run } from "node:test";
import { globSync, readFileSync } from "node:fs";
import { reconcile } from "./inventory.mjs";
const inventory = JSON.parse(
  readFileSync(new URL("../tests/cases.json", import.meta.url)),
);
const events = run({
  files: globSync("tests/*.test.mjs").sort(),
  concurrency: 1,
});
const passed = [];
let failed = false;
for await (const { type, data } of events) {
  if (type === "test:fail" || data.skip || data.todo) {
    failed = true;
    console.error(
      "Failed check",
      data.name?.match(/^[A-Z]+\d+-\d+/)?.[0] ?? "suite",
    );
  }
  if (type === "test:pass" && data.details.type !== "suite") {
    const id = data.name.match(
      /^([A-Z]+\d+-\d+) Given .+, when .+, then .+$/,
    )?.[1];
    if (!id) failed = true;
    else passed.push(id);
  }
}
if (failed || !reconcile(inventory, passed)) {
  console.error("Incomplete check inventory");
  process.exitCode = 1;
} else
  console.log(JSON.stringify({ passed: passed.sort(), total: passed.length }));
