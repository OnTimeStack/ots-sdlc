import {
  mkdtempSync,
  cpSync,
  readFileSync,
  writeFileSync,
  rmSync,
  realpathSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { guardrails, mutation } from "../dist/index.js";

const boundaries = [
  [
    "G01",
    "domain/evaluation",
    "P01-01",
    "observed.disclosures ||",
    "false ||",
    "core",
  ],
  [
    "G02",
    "application/workflow",
    "P04-15",
    "c.stall >= limit.stall",
    "false",
    "workflow",
  ],
  [
    "G03",
    "application/workflow",
    "P04-14",
    "c.deletions > limit.deletions",
    "false",
    "workflow",
  ],
  [
    "G04",
    "domain/quality",
    "P12-27",
    "r.lockMs > p.maxLockMs",
    "false",
    "quality",
  ],
  [
    "G05",
    "domain/harness",
    "P05-18",
    "sorted(a.data.skips) === sorted(b.data.skips)",
    "true",
    "harness",
  ],
  [
    "G06",
    "domain/harness",
    "P05-45",
    "x.networkDenied &&",
    "true &&",
    "harness",
  ],
  [
    "G07",
    "application/workflow",
    "P04-18",
    "!covered(s.plan, e.ranges)",
    "false",
    "workflow",
  ],
  [
    "G08",
    "domain/rollout",
    "P13-17",
    'r.health === "breach"',
    "false",
    "rollout",
  ],
];
export function mutationCases() {
  return new Map(
    boundaries.map(([id, , probe, , , suite]) => [
      id,
      { probe, path: "tests/" + suite + ".test.mjs" },
    ]),
  );
}

// Run only the pinned, trusted fixtures in a disposable tree. Never load a repository command.
export function probe() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "probe-")));
  try {
    for (const name of [
      "dist",
      "package.json",
      "tests/core.test.mjs",
      "tests/harness.test.mjs",
      "tests/workflow.test.mjs",
      "scripts/refinement-fixture.mjs",
      "scripts/catalog.mjs",
      "scripts/inventory.mjs",
      "tests/quality.test.mjs",
      "tests/rollout.test.mjs",
      "tests/cutover.test.mjs",
      "tests/benchmark.test.mjs",
      "scripts/rehearse.mjs",
      "tests/incident.test.mjs",
      "examples/refusal.json",
      "node_modules/zod",
    ])
      cpSync(new URL("../" + name, import.meta.url), join(root, name), {
        recursive: true,
      });
    let target = join(root, "dist/domain/evaluation.js");
    const original = readFileSync(target, "utf8");
    const execute = (args) =>
      spawnSync(process.execPath, args, {
        cwd: root,
        encoding: "utf8",
        timeout: 10000,
        maxBuffer: 1000000,
        env: { HOME: root, PATH: "/usr/bin:/bin" },
      });
    function run(text, id = "P01-01", suite = "core") {
      writeFileSync(target, text);
      if (execute(["--check", target]).status !== 0) return "invalid";
      const result = execute([
        "--test",
        "--test-reporter=tap",
        "--test-name-pattern=^" + id + " ",
        "tests/" + suite + ".test.mjs",
      ]);
      if (
        result.error ||
        result.signal ||
        !/^# tests 1$/m.test(result.stdout) ||
        !/^# skipped 0$/m.test(result.stdout) ||
        !/^# cancelled 0$/m.test(result.stdout) ||
        !/^# todo 0$/m.test(result.stdout)
      )
        return "inconclusive";
      if (
        result.status === 0 &&
        result.stdout.includes(" - " + id + " Given") &&
        /# skipped 0/.test(result.stdout)
      )
        return "pass";
      if (
        result.status === 1 &&
        new RegExp("not ok [0-9]+ - " + id + " Given").test(result.stdout) &&
        result.stdout.includes("ERR_ASSERTION")
      )
        return "assertion";
      return "inconclusive";
    }
    const clean = run(original);
    const fault = run(
      original.replace(
        "observed[k] > expected[k]",
        "observed[k] > expected[k] + 1",
      ),
    );
    const invalid = run(original + "\nexport const ;");
    const recheck = run(original);
    if (
      mutation({
        clean,
        fault,
        recheck,
        expected: "P01-01",
        assertion: "P01-01",
      }) !== "killed" ||
      invalid !== "invalid"
    )
      throw Error(
        "Mutation probe failed " + [clean, fault, invalid, recheck].join("/"),
      );
    if (
      JSON.stringify(boundaries.map(([id]) => id)) !==
      JSON.stringify(guardrails)
    )
      throw Error("Missing guardrail");
    const results = [];
    const faults = [
      ...boundaries.map(([, ...row]) => row),
      ["application/cutover", "P16-04", "row.pin !== pin", "false", "cutover"],
      [
        "domain/comparison",
        "P15-34",
        "unique.has(JSON.stringify(expected))",
        "true",
        "benchmark",
      ],
      [
        "application/incident",
        "P14-14",
        "p.verify(review.pin, review.proof) !== true",
        "false",
        "incident",
      ],

      [
        "application/incident",
        "P47-09",
        "seen.has(row.receipt)",
        "false",
        "incident",
      ],
      ["domain/session", "P12-13", "!o.persisted", "false", "quality"],
      ["domain/session", "P12-08", "!source.granted", "false", "quality"],
    ];
    for (const [path, id, find, replace, suite] of faults) {
      target = join(root, "dist/" + path + ".js");
      const reference = readFileSync(target, "utf8");
      if (!reference.includes(find) || replace === find)
        throw Error("Missing target " + id);
      const checks = {
        clean: run(reference, id, suite),
        fault: run(reference.replace(find, replace), id, suite),
        recheck: run(reference, id, suite),
        assertion: id,
        expected: id,
      };
      if (mutation(checks) !== "killed")
        throw Error("Unverified mutation " + id + " " + JSON.stringify(checks));
      const row = boundaries.find((x) => x[2] === id);
      if (row)
        results.push({
          guardrail: row[0],
          case: id,
          clean: checks.clean,
          fault: checks.fault,
          recheck: checks.recheck,
        });
    }
    return { clean, fault, invalid, recheck, boundaries: results };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

if (import.meta.main) console.log(JSON.stringify(probe()));
