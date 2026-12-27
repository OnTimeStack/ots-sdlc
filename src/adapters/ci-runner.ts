import { instructions } from "../domain/instructions.js";
import { architectureSchema } from "../domain/architecture.js";
import { engineeringRecord } from "../domain/conformance.js";
import { isDeepStrictEqual } from "node:util";
// Executed from the base checkout. The candidate is data only.
import {
  appendFileSync,
  readFileSync,
  lstatSync,
  readdirSync,
  realpathSync,
} from "node:fs";
import { join, resolve, sep } from "node:path";
import { parseIntegerMessage } from "./strict-json.js";
import { familyOf, nodeTestEntry } from "../domain/project-layout.js";
import { environment } from "./dev-container.js";
import { inspectArchitecture } from "./architecture.js";
import { inspectDocumentation } from "./documentation.js";
import { evaluateArchitecture } from "../domain/architecture.js";
import {
  auditDocumentation,
  spec,
  documentationSchema,
} from "../domain/documentation.js";
import { readProjectFile } from "./project-files.js";

async function gate() {
  const base = realpathSync(resolve(import.meta.dirname, "../../.."));
  const target = realpathSync(process.cwd());
  if (
    target === base ||
    target.startsWith(base + sep) ||
    base.startsWith(target + sep)
  )
    throw Error();
  const policy = ".github/ots-sdlc";
  function files(root: string, dir: string): string[] {
    const path = join(root, dir);
    if (realpathSync(path) !== path) throw Error();
    return readdirSync(path, { withFileTypes: true })
      .flatMap((e) => {
        const file = dir + "/" + e.name;
        if (e.name === "node_modules" && dir === policy && root === base)
          return [];
        if (
          e.isDirectory() &&
          dir === policy &&
          ["adapters", "domain"].includes(e.name)
        )
          return files(root, file);
        if (!e.isFile()) throw Error();
        return [file];
      })
      .sort();
  }
  const pinned = files(base, policy);
  if (JSON.stringify(pinned) !== JSON.stringify(files(target, policy)))
    throw Error();
  for (const name of [
    ...pinned,
    ".github/workflows/ots-governance.yml",
    "docs/architecture.json",
    "docs/documentation.json",
    "docs/engineering.json",
  ]) {
    const file = join(target, name);
    if (
      !lstatSync(file, { throwIfNoEntry: false }) &&
      !name.startsWith(policy + "/")
    ) {
      return {
        pass: false,
        authorized: false,
        blockers: [
          name === "docs/architecture.json"
            ? "missing-architecture"
            : name === "docs/documentation.json"
              ? "missing-documentation"
              : name === "docs/engineering.json"
                ? "missing-engineering"
                : "missing-workflow",
        ],
      };
    }
    if (
      realpathSync(file) !== file ||
      !lstatSync(file).isFile() ||
      lstatSync(file).size > 1048576 ||
      !readFileSync(
        join(
          base,
          name === ".github/workflows/ots-governance.yml"
            ? policy + "/workflow.yml"
            : name,
        ),
      ).equals(readFileSync(file))
    )
      throw Error();
  }
  const record = (name: string) =>
    parseIntegerMessage(readProjectFile(join(base, "docs", name + ".json")));
  const adr = record("architecture");
  const snapshot = documentationSchema.parse(record("documentation"));
  const graph = await inspectArchitecture();
  const architecture = evaluateArchitecture(graph.modules, adr);
  const evidence = inspectDocumentation();
  const assets = (s: typeof snapshot) =>
    JSON.stringify(
      s.files.filter((f) => f.kind === "asset").map((f) => [f.path, f.digest]),
    );
  // Compare changes against the actual previous revision, not a stale README.
  const profile = environment();
  process.chdir(base);
  const previous = environment();
  const before = inspectDocumentation();
  const previousGraph = await inspectArchitecture();
  const prior = before.snapshot;
  process.chdir(target);
  const docs = auditDocumentation(evidence, prior);
  const blockers: string[] = [];
  if (graph.families.length)
    for (const [file, body] of instructions(
      architectureSchema.parse(adr),
      graph.families,
    )) {
      if (
        !lstatSync(file, { throwIfNoEntry: false }) ||
        readProjectFile(file) !== body ||
        readProjectFile(join(base, file)) !== body
      )
        blockers.push("agent-instruction-drift");
    }
  if (
    !graph.families.length ||
    !isDeepStrictEqual(record("engineering"), engineeringRecord(graph.families))
  )
    blockers.push("engineering-drift");
  // Credit a byte-identical relocation once, never a pre-existing duplicate.
  const remaining = new Set(evidence.snapshot.files.map((f) => f.path));
  const originals = new Map(prior.files.map((f) => [f.path, f]));
  const moves = evidence.snapshot.files.filter((f) => !originals.has(f.path));
  function successor(path: string) {
    if (remaining.has(path)) return path;
    const old = originals.get(path);
    if (!old) return path;
    const i = moves.findIndex(
      (f) =>
        f.kind === old.kind &&
        f.digest === old.digest &&
        familyOf(f.path) === familyOf(path) &&
        spec.test(f.path) === spec.test(path),
    );
    return i < 0 ? path : moves.splice(i, 1)[0]!.path;
  }
  if (
    Object.entries(previousGraph.assertions).some(
      ([path, count]) => count > (graph.assertions[successor(path)] ?? 0),
    )
  )
    blockers.push("assertion-regression");
  for (const [path, page] of before.pages) {
    if (!spec.test(path)) continue;
    const counts = new Map<string, number>();
    for (const key of evidence.pages.get(successor(path))?.cases ?? [])
      counts.set(key, (counts.get(key) ?? 0) + 1);
    if (
      page.cases.some((key) => {
        const n = counts.get(key) ?? 0;
        counts.set(key, n - 1);
        return n === 0;
      })
    ) {
      blockers.push("acceptance-regression");
      break;
    }
  }
  if (
    !profile.pass ||
    (profile.status === "custom" && profile.digest !== previous.digest)
  )
    blockers.push("devcontainer");
  if (graph.gaps.length || architecture.verdict !== "pass")
    blockers.push("architecture");
  if (assets(snapshot) !== assets(evidence.snapshot)) blockers.push("bundles");
  if (
    docs.verdict !== "pass" ||
    !docs.coverage?.specifications ||
    (graph.signals.browser && !docs.coverage.diagrams)
  )
    blockers.push("documentation");
  if (!graph.signals.tests || graph.missingTests.length)
    blockers.push("missing-tests");
  if (!blockers.length && process.argv[2] === "--inventory") {
    const entries = Object.entries(graph.assertions);
    const inventory = Object.fromEntries(
      graph.families.map((profile) => [
        profile,
        entries
          .filter(
            ([path, n]) =>
              familyOf(path) === profile &&
              (n > 0 || (profile === "js-ts" && nodeTestEntry.test(path))),
          )
          .map(([path]) => path)
          .sort(),
      ]),
    );
    appendFileSync(
      process.env.GITHUB_OUTPUT!,
      "inventory=" + JSON.stringify(inventory) + "\n",
    );
  }
  return {
    scope: "static-inspection",
    execution: "unverified",
    pass: !blockers.length,
    blockers,
    portableModules: graph.portable.length,
    missingTests: graph.missingTests,
    authorized: false,
  };
}
try {
  const report = await gate();
  console.log(JSON.stringify(report));
  if (!report.pass) process.exitCode = 1;
} catch {
  console.log(
    JSON.stringify({
      pass: false,
      authorized: false,
      reason: "review-policy-or-incomplete-input",
    }),
  );
  process.exitCode = 2;
}
