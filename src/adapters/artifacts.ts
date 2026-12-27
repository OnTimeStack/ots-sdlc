import { instructions } from "../domain/instructions.js";
import { lstatSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { engineeringRecord } from "../domain/conformance.js";
import {
  architectureSchema,
  type Architecture,
} from "../domain/architecture.js";
import {
  documentationSchema,
  type DocSnapshot,
} from "../domain/documentation.js";
import { readProjectFile } from "./project-files.js";
import { parseIntegerMessage } from "./projection.js";

const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false });
export function artifacts(
  adr: Architecture,
  baseline: DocSnapshot,
  profiles: string[],
  hasPlan: boolean,
  write: boolean,
) {
  const fingerprint = createHash("sha256");
  const missing: string[] = [],
    conflicts: string[] = [],
    written: string[] = [];
  const directory = stat("docs");
  if (
    directory &&
    (!directory.isDirectory() || realpathSync("docs") !== resolve("docs"))
  )
    throw Error("Unsafe documentation directory");
  // Only project-local graph data and a public description cross the private registration boundary.
  const architecture = {
    ...adr,
    owner: "Project owner",
    rationale: "Preserve the reviewed " + adr.decision + " boundaries.",
    consequences:
      "Reassess dependencies and effects before changing module roles.",
  };
  const engineering = engineeringRecord(profiles);
  const entries = new Map<string, unknown>([
    ...instructions(adr, profiles),
    ["docs/architecture.json", architecture],
    ["docs/documentation.json", baseline],
    ["docs/engineering.json", engineering],
  ]);
  for (const [path, expected] of entries) {
    if (!stat(path)) {
      missing.push(path);
      continue;
    }
    try {
      const text = readProjectFile(path);
      fingerprint.update(JSON.stringify([path, text]));
      if (typeof expected === "string") {
        if (text !== expected) throw Error();
        continue;
      }
      const found = parseIntegerMessage(text);
      if (path === "docs/architecture.json") {
        const current = architectureSchema.parse(found);
        if (
          current.status !== "accepted" ||
          current.decision !== adr.decision ||
          !isDeepStrictEqual(current.modules, adr.modules)
        )
          throw Error();
      } else if (path === "docs/documentation.json") {
        if (!isDeepStrictEqual(documentationSchema.parse(found), baseline))
          throw Error();
      } else if (!isDeepStrictEqual(expected, found)) throw Error();
    } catch {
      conflicts.push(path);
    }
  }
  if (!hasPlan && !stat("PLAN.md")) {
    missing.push("PLAN.md");
    entries.set(
      "PLAN.md",
      "# Acceptance plan\n\nDraft. Record the user outcome and exclusions. Link this plan from the project guide.\n\n## Automated tests\n\nUse Eval-Driven Design (EDD). Describe observable scenarios, synthetic inputs and expected results. Freeze metrics, thresholds, exclusions and holdout cases before comparing designs against a baseline.\n\n## Manual browser checks\n\nRecord applicable accessibility and review steps.\n",
    );
  }
  if (write && !conflicts.length && missing.length) {
    if (!directory) mkdirSync("docs");
    if (realpathSync("docs") !== resolve("docs")) throw Error();
    for (const path of missing) {
      const value = entries.get(path);
      writeFileSync(
        path,
        typeof value === "string"
          ? value
          : JSON.stringify(value, null, 2) + "\n",
        { flag: "wx", mode: 0o644 },
      );
      written.push(path);
    }
  }
  return {
    digest: fingerprint.digest("hex"),
    missing: missing.filter((path) => !written.includes(path)),
    conflicts,
    written,
  };
}
