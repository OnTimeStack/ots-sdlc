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
function template() {
  const files = new Map([
    [workflowPath, workflow],
    [policy + "package.json", json(manifest)],
    [policy + "package-lock.json", json(lock)],
  ]);
  files.set(policy + "workflow.yml", workflow);
  const dist = resolve(import.meta.dirname, "..");
  for (const script of ["delivery.mjs", "product-tests.mjs"])
    files.set(
      policy + script,
      readFileSync(join(dist, "../scripts", script), "utf8"),
    );
  for (const name of [
    "adapters/ci-runner",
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
} {
  const files = template();
  files.set("docs/engineering.json", json(engineeringRecord(profiles)));
  const missing: string[] = [],
    conflicts: string[] = [];
  for (const [path, data] of files) {
    let parent = ".";
    for (const part of dirname(path).split("/")) {
      parent = join(parent, part);
      const entry = lstatSync(parent, { throwIfNoEntry: false });
      if (
        entry &&
        (!entry.isDirectory() || realpathSync(parent) !== resolve(parent))
      )
        throw Error();
    }
    const s = lstatSync(path, { throwIfNoEntry: false });
    if (!s) missing.push(path);
    else if (
      !s.isFile() ||
      s.nlink !== 1 ||
      s.size !== Buffer.byteLength(data) ||
      readFileSync(path, "utf8") !== data
    )
      conflicts.push(path);
  }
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
        else if (profiles.length)
          for (const [key, body] of instructions(record, profiles)) {
            files.set(key, body);
            if (!lstatSync(key, { throwIfNoEntry: false })) missing.push(key);
            else if (readProjectFile(key) !== body) conflicts.push(key);
          }
      }
    } catch {
      conflicts.push(path);
    }
  }
  if (
    write &&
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
  const pass = !missing.length && !conflicts.length;
  return {
    pass,
    workflow: workflowPath,
    missing,
    conflicts,
    written: 0,
    authorized: false,
  };
}
