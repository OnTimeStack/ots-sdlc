import { run } from "node:test";
import { globSync, readFileSync } from "node:fs";
import { relative } from "node:path";
import { catalog } from "./catalog.mjs";
import { reconcile, matchesEvidence } from "./inventory.mjs";
const inventory = JSON.parse(
  readFileSync(new URL("../tests/cases.json", import.meta.url)),
);
const events = run({
  files: globSync("tests/*.test.mjs").sort(),
  concurrency: 1,
});
const passed = [];
const files = new Map();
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
    else {
      passed.push(id);
      files.set(id, relative(process.cwd(), data.file).replaceAll("\\", "/"));
    }
  }
}
const groups = catalog(passed);
for (const group of groups) {
  if (!matchesEvidence(group, files)) {
    failed = true;
    console.error("Incorrect test file inventory", group.runner);
  }
}
if (
  failed ||
  !reconcile(inventory, passed) ||
  !reconcile(
    inventory,
    groups.flatMap((group) => group.cases),
  )
) {
  console.error("Incomplete check inventory");
  process.exitCode = 1;
} else
  console.log(JSON.stringify({ passed: passed.sort(), total: passed.length }));
