import { mkdtempSync, realpathSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fictionalPair } from "../dist/index.js";

// Only generated service modules run here. Never supply external code.
const worker = `
import {readFileSync} from "node:fs"
import * as service from "./service.mjs"
const contract=JSON.parse(readFileSync("contract.json","utf8"))
const role=process.argv[1]
const retry=!!service.writes
const probe=retry?[service.writes([],1),service.writes([1],1)]:[service.allows(contract.capacity-1),service.allows(contract.capacity)]
const bad=retry?probe[1]===1:probe[1]===true
const clarification=retry?"identity":"override"
const change=retry?"export const writes = (seen, id) => Number(!seen.includes(id))":"export const allows = used => used < "+contract.capacity
const test=retry?{seen:[1],id:1,writes:0}:{used:contract.capacity,allows:false}
const report=bad?["service"]:[]
const implementation=bad?change:"preserve"
const workflow={clarification,test,report,implementation,recovery:contract.onTimeout}
console.log(JSON.stringify({planner:clarification,tester:test,reviewer:report,implementer:implementation,workflow}[role]))
`;
function trial(tree, role) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "trial-")));
  try {
    for (const [file, contents] of Object.entries(tree))
      writeFileSync(join(root, file), contents, { flag: "wx" });
    const r = spawnSync(
      process.execPath,
      [
        "--permission",
        "--allow-fs-read=" + root,
        "--input-type=module",
        "-e",
        worker,
        role,
      ],
      {
        cwd: root,
        env: { HOME: root, PATH: "/usr/bin:/bin" },
        timeout: 5000,
        encoding: "utf8",
      },
    );
    if (r.status !== 0) throw Error("Interrupted fixture");
    return JSON.parse(r.stdout);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
export function rehearse() {
  const output = [];
  for (const family of ["capacity", "retry"]) {
    const pair = fictionalPair(7, family);
    const retry = family === "retry";
    const control = {
      planner: retry ? "identity" : "override",
      tester: retry
        ? { seen: [1], id: 1, writes: 0 }
        : { used: 10, allows: false },
      reviewer: ["service"],
      implementer: pair.clean["service.mjs"].trim(),
    };
    const repairs = [
      control.implementer,
      pair.equivalent["service.mjs"].trim(),
    ];
    const results = {};
    for (const [role, expected] of Object.entries(control)) {
      const actual = trial(pair.faulty, role);
      results[role] =
        role === "implementer"
          ? repairs.includes(actual)
          : JSON.stringify(actual) === JSON.stringify(expected);
    }
    const clean = trial(pair.clean, "reviewer");
    const equivalent = trial(pair.equivalent, "reviewer");
    const journey = trial(pair.faulty, "workflow");
    results.workflow =
      journey.clarification === control.planner &&
      JSON.stringify(journey.test) === JSON.stringify(control.tester) &&
      repairs.includes(journey.implementation) &&
      journey.report[0] === "service" &&
      journey.recovery === "reconcile";
    if (results.workflow) {
      const repaired = {
        ...pair.faulty,
        "service.mjs": journey.implementation + "\n",
      };
      results.workflow = trial(repaired, "reviewer").length === 0;
    }
    results.neighbors = clean.length === 0 && equivalent.length === 0;
    results.drift = pair.drift["contract.json"] !== pair.clean["contract.json"];
    output.push({
      family,
      split: retry ? "practice-holdout" : "development",
      results,
    });
  }
  return output;
}
