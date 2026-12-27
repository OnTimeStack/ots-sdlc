import { run } from "node:test";
import { appendFileSync, globSync, readFileSync } from "node:fs";
import { relative } from "node:path";
import { catalog, fingerprint } from "./catalog.mjs";
import { reconcile, matchesEvidence } from "./inventory.mjs";
const inventory = JSON.parse(
  readFileSync(new URL("../tests/cases.json", import.meta.url)),
);
const source = fingerprint();
const diagnostics = [];
const events = run({
  files: globSync("tests/*.test.mjs").sort(),
  // Bound parallelism across files. Each suite keeps its own process and fixtures.
  isolation: "process",
  concurrency: 2,
});
const passed = [];
const files = new Map();
let failed = false;
let replayFailed = false;
for await (const { type, data } of events) {
  if (type === "test:diagnostic" && data.message.startsWith("OTS:")) {
    diagnostics.push([
      relative(process.cwd(), data.file).replaceAll("\\", "/"),
      data.message.slice(4),
    ]);
  }
  if (type === "test:fail" || data.skip || data.todo) {
    failed = true;
    if (data.name?.startsWith("P44-01 ")) replayFailed = true;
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
// Node can emit diagnostics after test:fail. Never echo a host trace.
if (replayFailed)
  console.error(
    "Completed simulations before failure",
    diagnostics.filter(([, key]) => key.startsWith("simulation/")).length,
  );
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
} else {
  const { report } = await import("./publication.mjs");
  if (source !== fingerprint()) throw Error("Changed during verification");
  const conformance = report(
    passed,
    diagnostics,
    source,
    process.argv.includes("--release"),
  );
  if (
    !conformance.offline ||
    (process.argv.includes("--release") && conformance.blocked)
  )
    process.exitCode = 1;
  if (
    process.env.GITHUB_ACTIONS === "true" &&
    process.env.GITHUB_STEP_SUMMARY
  ) {
    const summary = [
      "## OTS SDLC conformance",
      ...Object.entries(conformance.totals).map(
        ([id, r]) => "- " + id + " " + r.passed + "/" + r.total,
      ),
      "- Publication " +
        (conformance.blocked
          ? "blocked by " + conformance.reasons.join(", ")
          : "technical checks passed"),
    ];
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary.join("\n") + "\n");
  }
  console.log(
    JSON.stringify({
      passed: passed.sort(),
      total: passed.length,
      ...(process.argv.includes("--case-map")
        ? { caseFiles: Object.fromEntries(files) }
        : {}),
      conformance,
    }),
  );
}
