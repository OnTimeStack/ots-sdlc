import {
  lstatSync,
  readFileSync,
  realpathSync,
  readdirSync,
  mkdirSync,
  writeFileSync,
} from "node:fs";
import { join, dirname, isAbsolute } from "node:path";
import { homedir } from "node:os";
import { skillFiles } from "./plugins.mjs";
import { adapterVersion } from "../dist/index.js";
const stat = (p) => lstatSync(p, { throwIfNoEntry: false });
export function project(root) {
  if (
    !isAbsolute(root) ||
    root === dirname(root) ||
    root === homedir() ||
    realpathSync(root) !== root ||
    !stat(root).isDirectory()
  )
    throw Error("Select one canonical project");
  return root;
}
export function runtime() {
  const node = realpathSync(process.execPath),
    cli = join(import.meta.dirname, "../dist/cli.js");
  for (const p of [node, cli]) {
    if (
      !isAbsolute(p) ||
      realpathSync(p) !== p ||
      !stat(p)?.isFile() ||
      /[\x00-\x1F]/.test(p)
    )
      throw Error("Invalid local runtime");
  }
  return { node, cli };
}
function dir(path) {
  const s = stat(path);
  if (!s) return false;
  if (!s.isDirectory() || realpathSync(path) !== path)
    throw Error("Unsafe skills directory");
  return true;
}
function instructionStatus(root) {
  const path = join(root, "AGENTS.md");
  const file = stat(path);
  if (!file) return "missing";
  if (
    !file.isFile() ||
    file.nlink !== 1 ||
    file.size > 1048576 ||
    realpathSync(path) !== path
  )
    return "invalid";
  return decode(path).trim() ? "present" : "invalid";
}
export function projectSkills(root, install, editor) {
  if (editor !== "opencode") throw Error("Unknown editor");
  project(root);
  const instructions = instructionStatus(root);
  const parent = join(root, ".agents"),
    folder = join(parent, "skills");
  dir(parent);
  dir(folder);
  const files = skillFiles();
  const conflicts = duplicates(root, files),
    missing = [];
  for (const [role, content] of Object.entries(files)) {
    const path = join(folder, role),
      file = join(path, "SKILL.md");
    if (!dir(path)) {
      missing.push(role);
      continue;
    }
    const s = stat(file);
    if (
      !s ||
      !s.isFile() ||
      s.nlink !== 1 ||
      s.size !== Buffer.byteLength(content + "\n") ||
      readdirSync(path).length !== 1 ||
      realpathSync(file) !== file ||
      !readFileSync(file).equals(Buffer.from(content + "\n"))
    )
      conflicts.push(role);
  }
  const result = {
    version: adapterVersion,
    instructions,
    conflicts: [...new Set(conflicts)],
    missing,
    written: [],
    skillsReady: !missing.length && !conflicts.length,
    pass: !missing.length && !conflicts.length && instructions === "present",
    authorized: false,
    externalAction: false,
    liveQualified: false,
  };
  if (
    !install ||
    conflicts.length ||
    !missing.length ||
    ["shadowed", "invalid"].includes(instructions)
  )
    return result;
  for (const d of [parent, folder]) if (!dir(d)) mkdirSync(d, { mode: 0o700 });
  for (const role of missing) {
    const path = join(folder, role);
    dir(parent);
    dir(folder);
    mkdirSync(path, { mode: 0o700 });
    if (!dir(path)) throw Error("Missing destination");
    writeFileSync(join(path, "SKILL.md"), files[role] + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  }
  return { ...projectSkills(root, false, editor), written: missing };
}

function decode(path) {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(
    readFileSync(path),
  );
  if (text.includes("\0")) throw Error("Invalid project guidance");
  return text;
}

// Recognize the simple frontmatter subset only. Unknown YAML needs review.
// An override may be nested and identified by name rather than directory.
function skillName(file) {
  const header = decode(file)
    .replaceAll("\r\n", "\n")
    .match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/)?.[1];
  if (!header) return;
  let name;
  for (const row of header.split("\n")) {
    if (!row.trim() || /^ *#/.test(row)) continue;
    if (!/^[a-zA-Z][a-zA-Z0-9_-]* *:/.test(row)) return;
    if (/^name *:/i.test(row)) {
      if (name) return;
      name = row.match(/^name *: +(["']?)([a-z0-9-]+)\1 *(?: #.*)?$/)?.[2];
      if (!name) return;
    }
  }
  return name;
}
function duplicates(root, files) {
  const conflicts = new Set();
  let entries = 2048,
    bytes = 4194304;
  function scan(folder, depth, shared) {
    if (depth > 12 || !dir(folder)) throw Error("Review skill layout");
    for (const item of readdirSync(folder, { withFileTypes: true })) {
      if (--entries < 0 || item.isSymbolicLink())
        throw Error("Review skill layout");
      const path = join(folder, item.name);
      if (depth === 0) {
        // OpenCode v2 uses the path as the ID. A flat Markdown file can also override a role.
        const id = item.name.toLowerCase();
        if (
          item.isFile() &&
          id.endsWith(".md") &&
          Object.hasOwn(files, id.slice(0, -3))
        )
          conflicts.add(id.slice(0, -3));
        if (
          item.isDirectory() &&
          Object.hasOwn(files, id) &&
          (!shared || item.name !== id)
        )
          conflicts.add(id);
      }
      if (item.isDirectory()) {
        if (depth === 0 && shared && Object.hasOwn(files, item.name)) continue;
        scan(path, depth + 1, shared);
      } else if (item.name.toLowerCase() === "skill.md") {
        const s = stat(path);
        if (
          !s.isFile() ||
          s.nlink !== 1 ||
          s.size > 262144 ||
          (bytes -= s.size) < 0
        )
          throw Error("Review skill metadata");
        const name = skillName(path);
        if (!name) conflicts.add("unverified-metadata");
        else if (Object.hasOwn(files, name)) conflicts.add(name);
      }
    }
  }
  for (const name of [".agents", ".opencode", ".claude"]) {
    const parent = join(root, name),
      folder = join(parent, "skills");
    if (!dir(parent)) continue;
    if (dir(folder)) scan(folder, 0, name === ".agents");
    if (name === ".opencode" && dir(join(parent, "skill")))
      scan(join(parent, "skill"), 0, false);
  }
  return [...conflicts];
}
