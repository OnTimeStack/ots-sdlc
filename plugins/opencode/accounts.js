// Only owner-selected, local subscription controllers receive bounded metadata.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join, dirname } from "node:path";

export function nativeAccount(row) {
  const m = row.model;
  if (
    row.pricing !== "account" ||
    m.id !== m.modelID ||
    Object.keys(m.headers ?? {}).length
  )
    return false;
  const settings = m.settings ?? {};
  if (m.providerID === "claude-agent")
    return (
      m.package === "aisdk:@opencode/claude-agent" &&
      Object.keys(settings).length === 0
    );
  return (
    m.providerID === "openai" &&
    m.package === "@opencode/ai/providers/openai/responses" &&
    settings.baseURL === "https://api.openai.com/v1" &&
    Object.keys(settings).every((k) => ["baseURL", "compaction"].includes(k))
  );
}
export async function accountStatus(profile, request) {
  try {
    const home = homedir(),
      file = join(home, ".local/share/ots-sdlc/subscriptions/allowance.py");
    if (
      process.platform !== "darwin" ||
      !profile?.controllerHash ||
      realpathSync(file) !== file
    )
      return {};
    for (const path of [dirname(file), file]) {
      const s = lstatSync(path);
      if (
        s.uid !== process.getuid() ||
        s.mode & 0o077 ||
        (path === file && (!s.isFile() || s.nlink !== 1))
      )
        return {};
    }
    if (
      createHash("sha256").update(readFileSync(file)).digest("hex") !==
      profile.controllerHash
    )
      return {};
    if (
      Object.keys(process.env).some(
        (k) =>
          /^(ANTHROPIC_|CLAUDE_CONFIG_DIR|CLAUDE_CODE_(USE_|OAUTH_TOKEN)|OPENAI_(BASE_URL|API_KEY)|CODEX_HOME)/.test(
            k,
          ) && process.env[k],
      )
    )
      return {};
    return await new Promise((resolve) => {
      const child = execFile(
        "/usr/bin/python3",
        ["-I", "-B", file],
        {
          cwd: dirname(file),
          timeout: 35000,
          maxBuffer: 32768,
          env: { HOME: home, PATH: "/usr/bin:/bin" },
        },
        (err, out) => {
          try {
            resolve(err ? {} : JSON.parse(out));
          } catch {
            resolve({});
          }
        },
      );
      child.stdin.on("error", () => resolve({}));
      child.stdin.end(
        JSON.stringify({ ...request, directory: profile.directory }),
      );
    });
  } catch {
    return {};
  }
}

// Bind an automatic choice to one actual child before admitting a model call.
// Explicit host pins have no ticket. A retry needs a new reservation.
export function admissions() {
  const busy = new Map(),
    pending = new Map(),
    bound = new Map(),
    spent = new Set();
  const tag = (parent, agent) => JSON.stringify([parent, agent]);
  return {
    begin(parent, agent, id) {
      const key = tag(parent, agent);
      if (!id || busy.has(key)) throw Error("Concurrent specialist delegation");
      busy.set(key, id);
    },
    end(parent, agent, id) {
      const key = tag(parent, agent);
      if (id && busy.get(key) === id) {
        busy.delete(key);
        pending.delete(key);
      }
    },
    issue(parent, agent, id, decision) {
      const key = tag(parent, agent);
      if (!id || busy.get(key) !== id || pending.has(key))
        throw Error("Ambiguous specialist delegation");
      pending.set(key, { ...decision, expires: Date.now() + 60000 });
    },
    // OpenCode can finish the dispatch tool before resolving the child model.
    bind(parent, agent, sessionID) {
      const key = tag(parent, agent),
        ticket = pending.get(key);
      if (!ticket) return;
      if (!sessionID || bound.has(sessionID) || spent.has(sessionID))
        throw Error("Invalid child session");
      bound.set(sessionID, { ...ticket, key });
      pending.delete(key);
    },
    take(parent, event) {
      const key = tag(parent, event.agent),
        ticket = bound.get(event.sessionID);
      if (spent.has(event.sessionID))
        throw Error("Specialist reservation already consumed");
      if (!ticket) return;
      if (
        key !== ticket.key ||
        ticket.selected !== event.model.providerID + "/" + event.model.id ||
        (event.model.variant != null && event.model.variant !== "default") ||
        ticket.expires <= Date.now()
      )
        throw Error("Specialist reservation mismatch");
      bound.delete(event.sessionID);
      spent.add(event.sessionID);
      return ticket;
    },
    active: (id) => spent.has(id),
    idle(id) {
      for (const key of busy.keys())
        if (JSON.parse(key)[0] === id) {
          pending.delete(key);
          busy.delete(key);
        }
    },
  };
}

// Check text and byte bounds locally. No content goes to the controller.
export function limitContext(event, ticket) {
  const textOnly = (parts) =>
    Array.isArray(parts) &&
    parts.every((p) => p.type === "text" && typeof p.text === "string");
  if (
    ticket.expires <= Date.now() ||
    !textOnly(event.system) ||
    !event.messages.every(
      (m) => typeof m.content === "string" || textOnly(m.content),
    ) ||
    Buffer.byteLength(JSON.stringify([event.system, event.messages])) >
      ticket.input
  )
    throw Error("Specialist context exceeds subscription limits");
  event.tools = {};
  event.options.maxTokens = Math.min(
    event.options.maxTokens ?? ticket.output,
    ticket.output,
  );
}
export function validPayload(route, body) {
  return (
    route.ticket.expires > Date.now() &&
    body?.model === route.id &&
    body.input != null &&
    !body.previous_response_id &&
    !body.conversation &&
    !body.background &&
    (!body.tools || (Array.isArray(body.tools) && !body.tools.length)) &&
    Number.isSafeInteger(body.max_output_tokens) &&
    body.max_output_tokens > 0 &&
    body.max_output_tokens <= route.ticket.output &&
    Buffer.byteLength(JSON.stringify([body.instructions, body.input])) <=
      route.ticket.input
  );
}
