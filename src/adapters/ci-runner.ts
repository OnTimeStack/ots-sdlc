// Executed from the base checkout. The candidate is data only.
import { readFileSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { inspectArchitecture } from "./architecture.js";
import { inspectDocumentation } from "./documentation.js";
import { evaluateArchitecture } from "../domain/architecture.js";
import {
  auditDocumentation,
  documentationSchema,
} from "../domain/documentation.js";
import { readProjectFile } from "./project-files.js";

function gate() {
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
  ]) {
    const file = join(target, name);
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
    JSON.parse(readProjectFile(join(base, "docs", name + ".json")));
  const adr = record("architecture");
  const snapshot = documentationSchema.parse(record("documentation"));
  const graph = inspectArchitecture();
  const architecture = evaluateArchitecture(graph.modules, adr);
  const evidence = inspectDocumentation();
  const assets = (s: typeof snapshot) =>
    JSON.stringify(
      s.files.filter((f) => f.kind === "asset").map((f) => [f.path, f.digest]),
    );
  // Compare changes against the actual previous revision, not a stale README.
  process.chdir(base);
  const prior = inspectDocumentation().snapshot;
  process.chdir(target);
  const docs = auditDocumentation(evidence, prior);
  const blockers: string[] = [];
  if (graph.gaps.length || architecture.verdict !== "pass")
    blockers.push("architecture");
  if (assets(snapshot) !== assets(evidence.snapshot)) blockers.push("bundles");
  if (
    docs.verdict !== "pass" ||
    !docs.coverage?.specifications ||
    (graph.signals.browser && !docs.coverage.diagrams)
  )
    blockers.push("documentation");
  if (!graph.signals.tests) blockers.push("missing-tests");
  return {
    pass: !blockers.length,
    blockers,
    portableModules: graph.portable.length,
    authorized: false,
  };
}
try {
  const report = gate();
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
