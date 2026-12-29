// Shared project skills and optional local server. No project commands are executed.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { challengers, planners } from "../dist/domain/refinement.js";
import { specialistPlan } from "../dist/domain/review.js";
import { join } from "node:path";
import { projectSkills, runtime } from "./project-skills.mjs";
import { skillFiles, probe } from "./plugins.mjs";

const configuration = [
  "opencode.json",
  "opencode.jsonc",
  ".opencode/opencode.json",
  ".opencode/opencode.jsonc",
];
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
        ".agents/skills",
        ".opencode/skills",
        ".opencode/skill",
        ".claude/skills",
        ...configuration,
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
    const pendingConfiguration = new Set(
      configuration.filter((path) => stat(join(root, path))),
    );
    let remaining = 6291456;
    for (const row of rows) {
      if (!row) continue;
      const match = row.match(
        /^100(?:644|755) blob ([a-f0-9]{40}|[a-f0-9]{64})\t([^\x00-\x1f\\]+)$/,
      );
      if (!match) return false;
      const [, oid, path] = match;
      if (configuration.includes(path)) {
        // A configuration hidden locally can change a new checkout.
        if (!pendingConfiguration.delete(path)) return false;
      }
      if (
        !expected.has(path) &&
        path.startsWith(".agents/skills/") &&
        Object.hasOwn(roles, path.split("/")[2])
      )
        return false;
      if (
        !expected.has(path) &&
        !configuration.includes(path) &&
        !path.toLowerCase().endsWith(".md")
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
      const hash = createHash(oid.length === 40 ? "sha1" : "sha256")
        .update("blob " + s.size + "\0")
        .update(readFileSync(file))
        .digest("hex");
      if (hash !== oid) return false;
      expected.delete(path);
    }
    return expected.size === 0 && pendingConfiguration.size === 0;
  } catch {
    return false;
  }
}
export function opencodeSkills(root, install = false) {
  const layout = projectSkills(root, install, "opencode");
  return {
    ...layout,
    mode: "project-skills",
    versioned: layout.pass && versioned(root),
    reviewConfiguration: configuration.some((path) => stat(join(root, path))),
    localMcp: "optional",
  };
}

export function opencodeSettings(v2 = false) {
  const { node, cli } = runtime();
  const servers = {
    "ots-sdlc": { type: "local", command: [node, cli, "mcp"] },
  };
  if (!v2) return { mcp: servers };
  const agents = {};
  for (const [phase, specialists] of Object.entries({
    discovery: challengers,
    planning: planners,
    review: specialistPlan,
  })) {
    for (const { role, focus, context } of specialists) {
      agents["ots-" + phase + "-" + role] = {
        mode: "subagent",
        description: "OTS SDLC " + phase + " specialist for " + role,
        system: [
          focus ?? context,
          "Use only the supplied redacted context. Return evidence, tradeoffs, unresolved risks and the next check. Never approve work or claim supervisor execution.",
        ].join("\n"),
        permissions: [{ action: "*", resource: "*", effect: "deny" }],
      };
    }
  }
  return {
    plugins: [join(import.meta.dirname, "../plugins/opencode")],
    agents,
    mcp: { servers },
  };
}

if (import.meta.main) {
  try {
    const mode = process.argv[2];
    if (process.argv.length !== 3) throw Error();
    let result;
    if (["settings", "settings-v2"].includes(mode))
      result = opencodeSettings(mode === "settings-v2");
    else if (mode === "probe") {
      probe(runtime());
      result = {
        pass: true,
        tools: ["ots_check", "ots_review", "ots_route", "ots_status"],
        mode: "local-stdio",
        liveQualified: false,
        authorized: false,
        externalAction: false,
      };
    } else if (["plan", "install", "check", "check-head"].includes(mode)) {
      result = opencodeSkills(process.cwd(), mode === "install");
      if (mode === "check-head") result.pass = result.versioned;
    } else throw Error();
    console.log(JSON.stringify(result));
    if (mode !== "plan" && result.pass === false) process.exitCode = 2;
  } catch {
    console.error(
      "Review project guidance, skill metadata and OpenCode configuration. No live qualification was granted.",
    );
    process.exitCode = 2;
  }
}
