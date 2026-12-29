import { inspectPolicy, managedText } from "./policy-inventory.js";
import { instructions } from "../domain/instructions.js";
import { engineeringRecord } from "../domain/conformance.js";
import { readProjectFile } from "./project-files.js";
import { architectureSchema } from "../domain/architecture.js";
import { documentationSchema } from "../domain/documentation.js";
import { parseIntegerMessage } from "./projection.js";
import { dirname, join, resolve } from "node:path";
import {
  lstatSync,
  readFileSync,
  realpathSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { manifest, workflow, lock } from "./ci-template.js";

const policy = ".github/ots-sdlc/";
const workflowPath = ".github/workflows/ots-governance.yml";
const json = (x: unknown) => JSON.stringify(x, null, 2) + "\n";
export function template() {
  const files = new Map([
    [workflowPath, workflow],
    [policy + "package.json", json(manifest)],
    [policy + "package-lock.json", json(lock)],
  ]);
  files.set(policy + "workflow.yml", workflow);
  const dist = resolve(import.meta.dirname, "..");
  for (const script of ["delivery.mjs", "product-tests.mjs", "standard.mjs"])
    files.set(
      policy + script,
      readFileSync(join(dist, "../scripts", script), "utf8"),
    );
  for (const name of [
    "adapters/ci-runner",
    "adapters/specialist-proof",
    "adapters/strict-json",
    "adapters/dev-container",
    "domain/dev-container",
    "adapters/portable",
    "adapters/native-parser",
    "adapters/native-worker",
    "adapters/native-resolution",
    "adapters/architecture",
    "adapters/browser-scripts",
    "adapters/documentation",
    "adapters/documented-commands",
    "domain/version",
    "adapters/project-files",
    "domain/project-layout",
    "domain/instructions",
    "domain/conformance",
    "domain/harness",
    "domain/workflow",
    "domain/native-tools",
    "domain/architecture",
    "domain/documentation",
  ]) {
    files.set(
      policy + name + ".js",
      readFileSync(join(dist, name + ".js"), "utf8"),
    );
  }
  files.set(policy + "LICENSE", readFileSync(join(dist, "../LICENSE"), "utf8"));
  return files;
}
export function governanceCI(
  profiles: string[],
  write = false,
): {
  pass: boolean;
  workflow: string;
  missing: string[];
  conflicts: string[];
  written: number;
  authorized: false;
  unexpected: boolean;
  template: string;
  policyDigest: string;
  guidance: boolean;
} {
  const files = template();
  const {
    observed,
    unexpected,
    template: revision,
    digest,
  } = inspectPolicy(files);
  const missing: string[] = [],
    conflicts: string[] = [];
  const compare = (path: string, body: string, actual: string | undefined) => {
    if (actual === undefined) missing.push(path);
    else if (actual !== body) conflicts.push(path);
  };
  for (const [path, body] of files) compare(path, body, observed.get(path));
  function projectFile(path: string, body: string) {
    files.set(path, body);
    try {
      compare(path, body, managedText(path));
    } catch {
      conflicts.push(path);
    }
  }
  projectFile("docs/engineering.json", json(engineeringRecord(profiles)));
  let guidance = false;
  for (const [name, schema] of [
    ["architecture", architectureSchema],
    ["documentation", documentationSchema],
  ] as const) {
    const path = "docs/" + name + ".json";
    const dir = lstatSync("docs", { throwIfNoEntry: false });
    if (dir && !dir.isDirectory()) throw Error();
    if (!lstatSync(path, { throwIfNoEntry: false })) {
      missing.push(path);
      continue;
    }
    try {
      const record = schema.parse(parseIntegerMessage(readProjectFile(path)));
      if ("status" in record) {
        if (record.status !== "accepted" || record.decision === "undecided")
          conflicts.push(path);
        else if (profiles.length) {
          for (const [key, body] of instructions(record, profiles)) {
            projectFile(key, body);
          }
          guidance = true;
        }
      }
    } catch {
      conflicts.push(path);
    }
  }
  if (
    write &&
    !unexpected &&
    !conflicts.length &&
    missing.length &&
    profiles.length > 0 &&
    !missing.some((p) => !files.has(p))
  ) {
    for (const path of missing.sort(
      (a, b) => Number(a === workflowPath) - Number(b === workflowPath),
    )) {
      mkdirSync(dirname(path), { recursive: true });
      if (realpathSync(dirname(path)) !== resolve(dirname(path))) throw Error();
      writeFileSync(path, files.get(path)!, { flag: "wx" });
    }
    return { ...governanceCI(profiles), written: missing.length };
  }
  const pass = guidance && !unexpected && !missing.length && !conflicts.length;
  return {
    pass,
    unexpected,
    template: revision,
    policyDigest: digest,
    guidance,
    workflow: workflowPath,
    missing,
    conflicts,
    written: 0,
    authorized: false,
  };
}
