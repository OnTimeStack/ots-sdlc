// Project files only. No Delta login, sync, runner, setup hooks or remote MCP.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { projectSkills } from "./project-skills.mjs";
import { skillFiles } from "./plugins.mjs";

const hooks = [".agents", ".delta"].flatMap((dir) =>
  ["prepare", "setup", "linked"].map((name) => dir + "/" + name),
);
const stat = (path) => lstatSync(path, { throwIfNoEntry: false });
function versioned(root) {
  // Inspect raw Git objects. Never invoke checkout, filters, hooks or a lazy fetch.
  try {
    const gitDir = stat(join(root, ".git"));
    if (!gitDir || gitDir.isSymbolicLink()) return false;
    const roles = skillFiles();
    const expected = new Set([
      "AGENTS.md",
      ...Object.keys(roles).map(
        (role) => ".agents/skills/" + role + "/SKILL.md",
      ),
    ]);
    const tree = execFileSync(
      "git",
      [
        "--no-replace-objects",
        "--no-lazy-fetch",
        "ls-tree",
        "-rz",
        "--full-tree",
        "HEAD",
        "--",
        "AGENTS.md",
        "AGENT.md",
        ".agents/skills",
        ".delta/skills",
        ...hooks,
      ],
      {
        cwd: root,
        timeout: 5000,
        maxBuffer: 524288,
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          PATH: process.env.PATH,
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_CONFIG_GLOBAL: "/dev/null",
          GIT_ALLOW_PROTOCOL: "",
          GIT_TERMINAL_PROMPT: "0",
        },
      },
    );
    const rows = new TextDecoder("utf-8", { fatal: true })
      .decode(tree)
      .split("\0");
    const pendingHooks = new Set(
      hooks.filter((path) => stat(join(root, path))),
    );
    let remaining = 6291456;
    for (const row of rows) {
      if (!row) continue;
      const match = row.match(
        /^100(?:644|755) blob ([a-f0-9]{40}|[a-f0-9]{64})\t([^\x00-\x1f\\]+)$/,
      );
      if (!match) return false;
      const [, oid, path] = match;
      if (hooks.includes(path)) {
        // A hook that exists only in Git would be invisible during local review.
        if (!pendingHooks.delete(path)) return false;
      }
      if (
        !expected.has(path) &&
        path.startsWith(".agents/skills/") &&
        Object.hasOwn(roles, path.split("/")[2])
      )
        return false;
      if (
        !expected.has(path) &&
        !hooks.includes(path) &&
        path !== "AGENT.md" &&
        !path.toLowerCase().endsWith("/skill.md")
      )
        continue;
      if (
        path.split("/").some((part) => !part || part === ".." || part === ".")
      )
        return false;
      const file = join(root, path),
        s = stat(file);
      if (!s?.isFile() || s.nlink !== 1 || (remaining -= s.size) < 0)
        return false;
      if (
        hooks.includes(path) &&
        process.platform !== "win32" &&
        Boolean(s.mode & 0o100) !== row.startsWith("100755 ")
      )
        return false;
      const hash = createHash(oid.length === 40 ? "sha1" : "sha256")
        .update("blob " + s.size + "\0")
        .update(readFileSync(file))
        .digest("hex");
      if (hash !== oid) return false;
      expected.delete(path);
    }
    return expected.size === 0 && pendingHooks.size === 0;
  } catch {
    return false;
  }
}
export function deltaSkills(root, install = false) {
  const layout = projectSkills(root, install, "delta");

  return {
    ...layout,
    mode: "project-skills",
    versioned: layout.pass && versioned(root),
    reviewWorkspaceHooks: hooks.some((path) => stat(join(root, path))),
    localMcp: "unsupported",
    remoteMcp: "unconfigured-by-adapter",
    syncAuthorized: false,
  };
}
if (import.meta.main) {
  try {
    const mode = process.argv[2];
    if (
      process.argv.length !== 3 ||
      !["plan", "install", "check", "check-head"].includes(mode)
    )
      throw Error();
    const result = deltaSkills(process.cwd(), mode === "install");
    if (mode === "check-head") result.pass = result.versioned;
    console.log(JSON.stringify(result));
    if (mode !== "plan" && !result.pass) process.exitCode = 2;
  } catch {
    console.error(
      "Review project rules, skill metadata and directory boundaries. Delta synchronization was not started.",
    );
    process.exitCode = 2;
  }
}
