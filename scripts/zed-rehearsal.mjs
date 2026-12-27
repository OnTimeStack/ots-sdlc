// A bounded ACP test peer. No model, prompt processing, editor tools or network.
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { join } from "node:path";
import { parseIntegerMessage } from "../dist/adapters/strict-json.js";
import { acpRequest, zedSettings, zedSkills } from "./zed.mjs";
import { probe } from "./plugins.mjs";

const label = "OTS local verification";
export function rehearsalSettings(root) {
  if (!zedSkills(root).pass) throw Error("Review project setup");
  return {
    ...zedSettings(),
    agent_servers: {
      [label]: {
        type: "custom",
        command: process.execPath,
        args: [join(import.meta.dirname, "zed-rehearsal.mjs"), "serve", root],
      },
    },
  };
}
export function peer(root) {
  const expected = acpRequest(root).params;
  let state = "start",
    remaining = 16;
  return (request) => {
    const { id, jsonrpc, method, params } = request;
    const validId =
      Number.isSafeInteger(id) ||
      (typeof id === "string" && /^[\w.-]{1,128}$/.test(id));
    const ok = (result) => ({ jsonrpc, id, result });
    const reject = () => {
      state = "closed";
      return {
        jsonrpc: "2.0",
        id: validId ? id : null,
        error: {
          code: -32602,
          message:
            "Check the project skills and single local OTS registration.",
        },
      };
    };
    if (jsonrpc !== "2.0" || !validId) return reject();
    if (
      state === "start" &&
      method === "initialize" &&
      params?.protocolVersion === 1
    ) {
      state = "ready";
      return ok({
        protocolVersion: 1,
        agentCapabilities: {
          loadSession: false,
          promptCapabilities: {},
          mcpCapabilities: {},
        },
        agentInfo: { name: label, version: "1.0.0" },
      });
    }
    if (state !== "ready" || method !== "session/new") return reject();
    if (!remaining--) return reject();
    // Never launch a command supplied by the client, even after comparison.
    if (
      params?.cwd !== expected.cwd ||
      !isDeepStrictEqual(params.mcpServers, expected.mcpServers) ||
      !zedSkills(root).pass
    )
      return reject();
    const [server] = expected.mcpServers;
    probe({ node: server.command, cli: server.args[0] });
    return ok({
      sessionId: randomUUID(),
      _meta: {
        skills: 5,
        tools: 4,
        syntheticCheck: "pass",
        liveQualified: false,
        authorized: false,
      },
    });
  };
}
async function serve(root) {
  const handle = peer(root);
  let verified = false,
    pending = Buffer.alloc(0),
    remaining = 65536;
  for await (const chunk of process.stdin) {
    if ((remaining -= chunk.length) < 0) throw Error();
    pending = Buffer.concat([pending, chunk]);
    let end;
    while ((end = pending.indexOf(10)) !== -1) {
      const line = new TextDecoder("utf-8", { fatal: true }).decode(
        pending.subarray(0, end),
      );
      pending = pending.subarray(end + 1);
      const response = handle(parseIntegerMessage(line));
      console.log(JSON.stringify(response));
      if (response.error) throw Error();
      if (response.result.sessionId) {
        verified = true;
        console.log(
          JSON.stringify({
            jsonrpc: "2.0",
            method: "session/update",
            params: {
              sessionId: response.result.sessionId,
              update: {
                sessionUpdate: "agent_message_chunk",
                content: {
                  type: "text",
                  text: "Local verification passed. Five project skills, one forwarded MCP server, four read-only tools and a synthetic check. No model or release approval. Close this thread.",
                },
              },
            },
          }),
        );
      }
    }
  }
  if (!verified || pending.length) throw Error();
}
if (import.meta.main) {
  try {
    if (process.argv[2] === "settings" && process.argv.length === 3)
      console.log(JSON.stringify(rehearsalSettings(process.cwd())));
    else if (process.argv[2] === "serve" && process.argv.length === 4)
      await serve(process.argv[3]);
    else throw Error();
  } catch {
    console.error(
      "Local Zed verification stopped. Review project setup and ACP forwarding.",
    );
    process.exitCode = 2;
  }
}
