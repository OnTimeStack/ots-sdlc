import { createHash } from "node:crypto";
import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { readProjectFile } from "./project-files.js";

// Public generator outputs at a276b62, 9544d5b, 833685c and f1a3cae.
// Only a complete, exact set can identify an older template.
const known = new Map([
  ["fa7ce6d0bd7f050fca4f9bbd78c181e079829f028837424135a96a3b49e894b4", "rc13"],
  [
    "c0c3d345ea0a30bf3b3e49b3fe45e905ccd60bb4f9456c5a2a5c624085f9c137",
    "rc10-initial",
  ],
  ["95424c40b5c21bd2a89a46ed3b9d017628be287eb81c0d26214df27bb972d16e", "rc10"],
  ["0850796ab86b00fe2fd549bdb03a10066c18afad76433b6aff80b1b4950463ef", "rc11"],
  ["51490d43033370f4183745d5d21005912fd499e6ed1c147a15659c2112ee3478", "rc12"],
]);
export function policyDigest(files: Map<string, string>) {
  return createHash("sha256")
    .update(JSON.stringify([...files].sort(([a], [b]) => (a < b ? -1 : 1))))
    .digest("hex");
}

export function managedText(path: string) {
  let parent = ".";
  for (const part of dirname(path).split("/")) {
    parent = join(parent, part);
    const entry = lstatSync(parent, { throwIfNoEntry: false });
    if (!entry) return;
    if (!entry.isDirectory() || realpathSync(parent) !== resolve(parent))
      throw Error();
  }
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (!entry) return;
  const text = readProjectFile(path);
  if (Buffer.byteLength(text) !== entry.size) throw Error();
  return text;
}

export function inspectPolicy(files: Map<string, string>) {
  const observed = new Map<string, string>();
  for (const path of files.keys()) {
    const body = managedText(path);
    if (body !== undefined) observed.set(path, body);
  }
  // Match the pinned verifier layout without exposing unexpected file names.
  const policy = ".github/ots-sdlc/";
  function extra(dir: string): boolean {
    return (
      !!lstatSync(dir, { throwIfNoEntry: false }) &&
      readdirSync(dir, { withFileTypes: true }).some((entry) => {
        if (
          dir === policy &&
          entry.name === "node_modules" &&
          (entry.isDirectory() || entry.isSymbolicLink())
        )
          return false;
        const path = dir + entry.name;
        if (dir === policy && ["adapters", "domain"].includes(entry.name))
          return !entry.isDirectory() || extra(path + "/");
        return !entry.isFile() || !files.has(path);
      })
    );
  }
  const unexpected = extra(policy);
  const digest = policyDigest(observed);
  const template = unexpected
    ? "unrecognized"
    : !observed.size
      ? "absent"
      : digest === policyDigest(files)
        ? "current"
        : (known.get(digest) ?? "unrecognized");
  return { observed, unexpected, template, digest };
}
