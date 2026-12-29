import assert from "node:assert/strict";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  realpathSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { dirname, join, resolve, isAbsolute } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { views, checkDirectory, probe } from "./plugins.mjs";
import { hosts, adapterVersion } from "../dist/index.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (name) => readFileSync(join(root, name), "utf8");
const json = (x) => JSON.stringify(x, null, 2) + "\n";
const author = { name: "OTS SDLC contributors" };
const description =
  "Scope product work, plan tests, implement approved changes, challenge defects and review delivery evidence.";
const prompts = [
  "Explore an unpriced room booking scope.",
  "Review a reservation change for double bookings.",
  "Plan a reversible release with a recovery check.",
];
const logo = "./assets/mark.svg";
export const launch = {
  type: "stdio",
  command: "node",
  args: ["server/runtime.mjs"],
  cwd: ".",
};

// Check the entire submitted directory, including unchanged text. The remote
// reviewer can reject skill edits because of links elsewhere in the package.
export function checkClaudeText(files) {
  const prefix = "plugins/claude/";
  const flagged =
    /(?:[a-z][a-z0-9+.-]*:\/\/|\bwww\.|\b[a-z0-9][a-z0-9-]*\.[a-z]{2,}\b|\]\(|\x60{3}|~{3}|\b(?:npm|npx|pnpm|yarn|curl|wget|SessionStart|CLAUDE\.md)\b|--allowedTools|\$(?:\{|[A-Z_])|&#(?:x[0-9a-f]+|\d+);)/i;
  for (const [path, value] of Object.entries(files)) {
    if (!path.startsWith(prefix) || path === prefix + ".claude-plugin/icon.png")
      continue;
    const text = path.endsWith(".json")
      ? JSON.stringify(JSON.parse(value))
      : value;
    if (typeof text !== "string" || flagged.test(text)) {
      throw Error("Claude directory text requires review in " + path);
    }
  }
}

export function listing(server) {
  assert(typeof server === "string" && server.length > 0);
  const files = views("directory");
  const catalog = ".cursor-plugin/marketplace.json";
  files[catalog] = json({
    ...JSON.parse(files[catalog]),
    owner: { name: "OnTimeStack" },
  });
  for (const h of hosts) {
    const base = "plugins/" + h + "/";
    const path =
      base +
      {
        codex: ".codex-plugin/",
        claude: ".claude-plugin/",
        grok: ".cursor-plugin/",
        antigravity: "",
      }[h] +
      "plugin.json";
    const manifest = {
      ...JSON.parse(files[path]),
      author: h === "codex" ? author : { name: "OnTimeStack" },
      license: "MIT",
      description,
      keywords: ["engineering", "testing", "review"],
    };
    if (h === "claude") {
      manifest.displayName = "OTS SDLC";
      files[base + ".claude-plugin/icon.png"] = readFileSync(
        join(root, "docs/mark.png"),
      );
      files[base + "README.md"] = read("docs/claude-directory.md");
    } else files[base + "assets/mark.svg"] = read("docs/mark.svg");
    if (h === "grok") {
      manifest.logo = logo;
      files[base + "README.md"] =
        "# OTS SDLC for Grok Build\n\nFive shared skills cover discovery, planning, implementation, adversarial review and delivery. Use synthetic inputs. This catalog edition has no MCP server, hooks or automatic enforcement. Verify the publisher and version before enabling it. Disable and remove the plugin from your editor to retire it.\n";
    }
    if (h === "antigravity") {
      Object.assign(manifest, { logo, suggestedPrompts: prompts });
      files[base + "README.md"] =
        "# OTS SDLC for Antigravity\n\nStart with /ots-discover for a scope draft. Use /ots-plan, /ots-implement, /ots-review and /ots-deliver for engineering work. Use sanitized inputs only. This edition provides guidance without MCP or automatic enforcement. Disable and remove the plugin in the editor after testing.\n";
    }
    if (h === "codex") {
      manifest.mcpServers = "./mcp.json";
      manifest.interface = {
        displayName: "OTS SDLC",
        shortDescription: "Plan and review software",
        longDescription:
          description +
          " For product and software teams. Includes a local read-only MCP server requiring Node 24.21 or later in the 24 series. No automatic enforcement.",
        developerName: author.name,
        category: "Productivity",
        capabilities: [
          "Check observations",
          "Review a change",
          "Route a task",
          "Inspect capabilities",
        ],
        defaultPrompt: prompts,
        composerIcon: logo,
        logo,
      };
      files[base + "mcp.json"] = json({ mcpServers: { "ots-sdlc": launch } });
      files[base + "server/runtime.mjs"] = server;
      files[base + "server/ZOD-LICENSE.txt"] = readFileSync(
        new URL("LICENSE", import.meta.resolve("zod/package.json")),
        "utf8",
      );
      files[base + "README.md"] =
        "# OTS SDLC for desktop\n\nRequires Node 24.21.0 or later in the 24 series on a trusted PATH. The bundled local MCP server offers ots_status, ots_route, ots_review and ots_check. Use sanitized inputs only. No outbound requests, automatic enforcement, human approvals or workspace changes. Your client may send context to its provider. Disable the plugin to stop routing and uninstall it to remove registration.\n";
    }
    if (h === "grok" || h === "antigravity")
      files[base + "README.md"] +=
        "\n## Support\n\nContact OnTimeStack via [GitHub Issues](https://github.com/OnTimeStack/ots-sdlc/issues). Use [private reporting](https://github.com/OnTimeStack/ots-sdlc/security/advisories/new) for vulnerabilities.\n";
    files[path] = json(manifest);
  }
  checkClaudeText(files);
  return files;
}

export async function bundle() {
  const { build } = await import("esbuild");
  const result = await build({
    absWorkingDir: root,
    stdin: {
      contents: 'import {serve} from "./dist/adapters/host.js"; await serve();',
      resolveDir: root,
    },
    platform: "node",
    target: "node24",
    format: "esm",
    bundle: true,
    write: false,
    metafile: true,
    minify: true,
    legalComments: "inline",
  });
  assert.deepEqual(
    Object.values(result.metafile.outputs)
      .flatMap((x) => x.imports)
      .filter((x) => !x.path.startsWith("node:")),
    [],
  );
  return result.outputFiles[0].text;
}
export async function generate(mode, destination) {
  assert(["build", "check"].includes(mode) && isAbsolute(destination));
  const dir = resolve(destination);
  assert.equal(realpathSync(dirname(dir)), dirname(dir));
  const server = await bundle();
  const files = listing(server);
  if (mode === "build") {
    mkdirSync(dir, { mode: 0o700 });
    for (const [name, text] of Object.entries(files)) {
      const path = join(dir, name);
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      writeFileSync(path, text, { flag: "wx", mode: 0o600 });
    }
  }
  checkDirectory(dir, files);
  // Execute only the independently rebuilt bytes in a fresh directory.
  const scratch = mkdtempSync(join(tmpdir(), "desktop probe "));
  try {
    const path = join(scratch, "runtime.mjs");
    writeFileSync(path, server, { flag: "wx", mode: 0o600 });
    probe({ node: process.execPath }, [path]);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  return {
    version: adapterVersion,
    hosts,
    localProbe: true,
    submitted: false,
    authorized: false,
  };
}
if (import.meta.main) {
  try {
    assert.equal(process.argv.length, 4);
    console.log(json(await generate(process.argv[2], process.argv[3])));
  } catch {
    console.error("Unverified marketplace build");
    process.exitCode = 1;
  }
}
