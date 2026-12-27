// Project-local skill distribution and optional stdio forwarding for Zed.
import { realpathSync, lstatSync } from "node:fs";
import { join, isAbsolute } from "node:path";
import { project, projectSkills } from "./project-skills.mjs";
import { isDeepStrictEqual } from "node:util";
import { probe } from "./plugins.mjs";
import { parseIntegerMessage } from "../dist/adapters/strict-json.js";
const name = "ots-sdlc";
const stat = (p) => lstatSync(p, { throwIfNoEntry: false });
const tools = ["ots_check", "ots_review", "ots_route", "ots_status"];
function runtime() {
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
export function zedSettings() {
  const { node, cli } = runtime();
  return {
    context_servers: { [name]: { command: node, args: [cli, "mcp"], env: {} } },
  };
}
export function acpRequest(root) {
  const { command, args } = zedSettings().context_servers[name];
  return {
    jsonrpc: "2.0",
    id: 1,
    method: "session/new",
    params: {
      cwd: project(root),
      mcpServers: [{ name, command, args, env: [] }],
    },
  };
}
export function checkACP(root, input) {
  const expected = acpRequest(root);
  const result = {
    pass: false,
    mode: "unverified",
    liveQualified: false,
    authorized: false,
    externalAction: false,
  };
  // Accept only a minimized transcript. The editor owns ACP, sessions and prompts.
  if (
    !input ||
    typeof input !== "object" ||
    !Array.isArray(input.tools) ||
    !input.tools.every((tool) => typeof tool === "string") ||
    !(
      Number.isSafeInteger(input.request?.id) ||
      (typeof input.request?.id === "string" &&
        input.request.id.length > 0 &&
        input.request.id.length <= 128)
    )
  )
    return result;
  expected.id = input.request.id;
  const contract = {
    protocolVersion: 1,
    request: expected,
    tools,
    nativeServer: false,
  };
  if (
    !isDeepStrictEqual({ ...input, tools: [...input.tools].sort() }, contract)
  )
    return result;
  return { ...result, pass: true, mode: "acp-forwarding-contract" };
}
export function zedSkills(root, install = false) {
  return projectSkills(root, install, "zed");
}
if (import.meta.main) {
  try {
    const mode = process.argv[2];
    if (process.argv.length !== 3) throw Error();
    const root = process.cwd();
    let out;
    if (mode === "settings") out = zedSettings();
    else if (mode === "probe") {
      probe(runtime());
      out = {
        pass: true,
        tools,
        mode: "local-stdio",
        liveQualified: false,
        authorized: false,
        externalAction: false,
      };
    } else if (mode === "acp-example")
      out = {
        protocolVersion: 1,
        request: acpRequest(root),
        tools,
        nativeServer: false,
      };
    else if (mode === "acp-check") {
      const chunks = [];
      let bytes = 0;
      for await (const b of process.stdin) {
        if ((bytes += b.length) > 65536) throw Error();
        chunks.push(b);
      }
      const raw = new TextDecoder("utf8", { fatal: true }).decode(
        Buffer.concat(chunks),
      );
      out = checkACP(root, parseIntegerMessage(raw));
    } else if (["plan", "install", "check"].includes(mode))
      out = zedSkills(root, mode === "install");
    else throw Error();
    console.log(JSON.stringify(out));
    if (mode !== "plan" && out.pass === false) process.exitCode = 2;
  } catch {
    console.error(
      "Review the project, conflicting instructions and local Zed configuration. No live qualification was granted.",
    );
    process.exitCode = 2;
  }
}
