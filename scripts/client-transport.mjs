// Operator process only. No control channel, account headers or redirects
// are exposed to the client. Each instance serves one sandboxed trial.
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { holdClientRequest } from "../plugins/opencode/native-budget.js";

const hash = (text) => createHash("sha256").update(text).digest("hex");
const routes = new Map([
  ["antigravity", "streamGenerateContent"],
  ["codex", "responses"],
  ["claude", "messages"],
]);
const maximum = 150000;
function check(ok) {
  if (!ok) throw Error("Client transport denied");
}

function text(value, claude = false) {
  if (typeof value === "string") return true;
  return (
    Array.isArray(value) &&
    value.every((block) => {
      if (claude && block.type === "thinking")
        return (
          typeof block.thinking === "string" &&
          typeof block.signature === "string"
        );
      if (claude && block.type === "tool_result") return text(block.content);
      if (claude && block.type === "tool_use")
        return typeof block.name === "string";
      return (
        ["text", "input_text", "output_text"].includes(block.type) &&
        typeof block.text === "string"
      );
    })
  );
}
function localTool(tool) {
  return tool.type === "function" && typeof tool.name === "string";
}

function geminiPayload(raw, limit) {
  const parts = (message) =>
    Array.isArray(message?.parts) &&
    message.parts.every((part) => {
      const fields = Object.keys(part).filter(
        (key) => key !== "thoughtSignature",
      );
      if (fields.length !== 1) return false;
      if (fields[0] === "text") return typeof part.text === "string";
      if (fields[0] === "functionCall")
        return typeof part.functionCall.name === "string";
      return (
        fields[0] === "functionResponse" &&
        typeof part.functionResponse.name === "string" &&
        !part.functionResponse.parts
      );
    });
  check(
    raw.tools.every(
      (t) =>
        Object.keys(t).length === 1 && Array.isArray(t.functionDeclarations),
    ) &&
      parts(raw.systemInstruction) &&
      Array.isArray(raw.contents) &&
      raw.contents.length &&
      raw.contents.every(parts),
  );
  const maxOutputTokens = Math.min(limit, raw.generationConfig.maxOutputTokens);
  check(Number.isSafeInteger(maxOutputTokens) && maxOutputTokens > 0);
  return {
    contents: raw.contents,
    systemInstruction: raw.systemInstruction,
    tools: raw.tools,
    generationConfig: { maxOutputTokens },
  };
}

export function clientPayload(client, raw, model, limit) {
  check(Number.isSafeInteger(limit) && limit > 0 && limit <= 8192);
  if (client === "antigravity") return geminiPayload(raw, limit);
  check(
    routes.has(client) &&
      raw.model === model &&
      raw.stream === true &&
      Array.isArray(raw.tools),
  );
  const claude = client === "claude";
  const cap = claude ? raw.max_tokens : raw.max_output_tokens;
  const output = Math.min(limit, cap === undefined ? limit : cap);
  check(Number.isSafeInteger(output) && output > 0);
  const common = { model, stream: true, tools: raw.tools };
  if (claude) {
    check(
      raw.tools.every(
        (t) => !t.type && typeof t.name === "string" && t.input_schema,
      ) &&
        text(raw.system) &&
        Array.isArray(raw.messages) &&
        raw.messages.length &&
        raw.messages.every(
          (m) =>
            ["assistant", "user", "system"].includes(m.role) &&
            text(m.content, m.role !== "system"),
        ),
    );
    // The Messages API represents system instructions outside the dialogue.
    const system =
      typeof raw.system === "string"
        ? [{ type: "text", text: raw.system }]
        : [...raw.system];
    const messages = [];
    for (const message of raw.messages) {
      if (message.role !== "system") messages.push(message);
      else if (typeof message.content === "string")
        system.push({ type: "text", text: message.content });
      else system.push(...message.content);
    }
    check(messages.length);
    return {
      ...common,
      system,
      messages,
      max_tokens: output,
    };
  }
  check(
    raw.tools.every(
      (t) =>
        localTool(t) ||
        (t.type === "namespace" &&
          Array.isArray(t.tools) &&
          t.tools.every(localTool)),
    ) &&
      Array.isArray(raw.input) &&
      raw.input.length &&
      raw.input.every((i) => {
        if (i.type === "reasoning")
          return (
            !i.encrypted_content &&
            Array.isArray(i.summary) &&
            i.summary.every(
              (s) => s.type === "summary_text" && typeof s.text === "string",
            )
          );
        if (i.type === "function_call") return typeof i.arguments === "string";
        if (i.type === "function_call_output") return text(i.output);
        return i.type === "message" && text(i.content);
      }),
  );
  return {
    ...common,
    input: raw.input,
    store: false,
    max_output_tokens: output,
  };
}

// A Gemini key is a separate account. An OpenRouter cash grant is never
// transferable. Require a signed, fully included reservation for each call.
async function holdIncluded(included, binding, call, model, body, output) {
  const units = Buffer.byteLength(body) * 2 + 4096 + output;
  const expected = {
    binding,
    call,
    model: hash(model),
    request: hash(body),
    units,
  };
  const row = await included(expected);
  check(
    Object.entries(expected).every(([key, value]) => row[key] === value) &&
      row.included === units &&
      row.paid === 0,
  );
  return { body, amount: 0, deadline: row.deadline };
}

// Keep frames that could end in a credential prefix. A delta may contain
// just one character. Track the decoded fields across network chunks and
// intervening event metadata. Never send a pending prefix on invalid input.
function fragmentGuard(secret, token) {
  const tails = new Map();
  const credentials = [secret, token];
  const visit = (value, key) => {
    if (Array.isArray(value)) return value.forEach((item) => visit(item, key));
    if (value && typeof value === "object")
      return Object.entries(value).forEach(([name, item]) => visit(item, name));
    if (typeof value !== "string" || !value) return;
    const text = (tails.get(key) ?? "") + value;
    let keep = 0;
    for (const credential of credentials) {
      check(!text.includes(credential));
      for (
        let n = Math.min(credential.length - 1, text.length);
        n > keep;
        n--
      ) {
        if (text.endsWith(credential.slice(0, n))) {
          keep = n;
          break;
        }
      }
    }
    if (keep) tails.set(key, text.slice(-keep));
    else tails.delete(key);
    check(tails.size <= 256);
  };
  return (frame) => {
    visit(frame, "");
    return tails.size > 0;
  };
}

// Inspect complete SSE frames, including data split across TCP chunks.
// A failed provider frame is never an editor event or a successful stream.
export async function* safeFrames(source, secret, token) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const pendingPrefix = fragmentGuard(secret, token);
  let held = "",
    waiting = false;
  let pending = "",
    sent = false;
  for await (const chunk of source) {
    pending += decoder.decode(chunk, { stream: true });
    check(pending.length < 2097152);
    let match;
    while ((match = /\r?\n\r?\n/.exec(pending))) {
      const frame = pending.slice(0, match.index);
      pending = pending.slice(match.index + match[0].length);
      if (!frame) continue;
      check(!frame.includes(secret) && !frame.includes(token));
      const lines = frame.split(/\r?\n/);
      const data = lines
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      check(!lines.some((l) => /^event:\s*(error|response.failed)/.test(l)));
      if (!data) continue;
      if (data !== "[DONE]") {
        const parsed = JSON.parse(data);
        const normalized = JSON.stringify(parsed);
        waiting = pendingPrefix(parsed);
        check(
          !parsed.error &&
            !parsed.response?.error &&
            !["error", "response.failed"].includes(parsed.type) &&
            !normalized.includes(secret) &&
            !normalized.includes(token),
        );
      }
      sent = true;
      held += frame + "\n\n";
      check(held.length <= 4194304);
      if (!waiting) {
        yield held;
        held = "";
      }
    }
  }
  check(sent && !(pending + decoder.decode()).trim());
  if (held) yield held;
}

export async function startClientTransport({
  client,
  binding,
  model,
  limit,
  grant,
  included,
  authorization,
  maxCalls,
  record,
  current,
  expires,
}) {
  check(
    routes.has(client) &&
      /^[0-9a-f]{64}$/.test(binding) &&
      Number.isSafeInteger(maxCalls) &&
      maxCalls > 0 &&
      maxCalls <= 64 &&
      Number.isSafeInteger(expires) &&
      expires <= grant.expires &&
      expires > Date.now() &&
      expires <= Date.now() + 900000,
  );
  const token = randomBytes(32).toString("hex");
  const route = routes.get(client);
  const gemini = client === "antigravity";
  if (gemini)
    check(
      /^gemini-[a-z0-9.-]+$/.test(model) &&
        typeof included === "function" &&
        /^[a-zA-Z0-9_-]{24,}$/.test(authorization),
    );
  const path = gemini
    ? "/v1beta/models/" + model + ":streamGenerateContent?alt=sse"
    : "/v1/" + route;
  const endpoint = gemini
    ? "https://generativelanguage.googleapis.com" + path
    : "https://openrouter.ai/api" + path;
  const headers = gemini
    ? { "x-goog-api-key": authorization }
    : { authorization };
  const stop = new AbortController();
  const live = () =>
    check(
      !stop.signal.aborted && Date.now() < expires && current(binding) === true,
    );
  live();
  let calls = 0;
  const server = createServer(
    { maxHeaderSize: 16384, requestTimeout: 15000 },
    async (req, res) => {
      let id,
        stage = "access";
      const cancel = new AbortController();
      res.once("close", () => cancel.abort());
      const signal = AbortSignal.any([
        cancel.signal,
        stop.signal,
        AbortSignal.timeout(90000),
      ]);
      const report = (event, fields = {}) =>
        check(
          record({ client, binding, at: Date.now(), id, event, ...fields }) ===
            true,
        );
      try {
        live();
        check(
          req.method === "POST" &&
            (gemini
              ? req.headers["x-goog-api-key"] === token
              : req.headers.authorization === "Bearer " + token) &&
            req.headers.host === "127.0.0.1:" + server.address().port &&
            (req.url === path ||
              (client === "claude" && req.url === "/v1/messages?beta=true")) &&
            !req.headers.origin &&
            !req.headers["content-encoding"] &&
            ++calls <= maxCalls,
        );
        const turn = calls;
        stage = "input";
        const chunks = [];
        let size = 0;
        for await (const part of req) {
          size += part.length;
          check(size <= maximum);
          chunks.push(part);
        }
        const raw = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        stage = "format";
        const payload = clientPayload(client, raw, model, limit);
        stage = "privacy";
        const wire = JSON.stringify(payload);
        check(
          !wire.includes(token) &&
            !wire.includes(authorization.slice(7)) &&
            !/\/Users\/|sk-(?:or-|ant-)|-----BEGIN .*PRIVATE KEY/.test(wire),
        );
        id = hash(binding + ":" + turn + ":" + hash(wire));
        report("request", { bytes: size, request: hash(wire), model });
        stage = "reservation";
        live();
        const { body, amount, deadline } = gemini
          ? await holdIncluded(
              included,
              binding,
              id,
              model,
              wire,
              payload.generationConfig.maxOutputTokens,
            )
          : await holdClientRequest({
              grant,
              id,
              authorization,
              model,
              output: payload.max_tokens ?? payload.max_output_tokens,
              signal,
              build: (provider) => ({ ...payload, provider }),
            });
        report("held", { amount, body: hash(body) });
        stage = "send";
        live();
        signal.throwIfAborted();
        check(Number.isSafeInteger(deadline) && Date.now() < deadline);
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { ...headers, "content-type": "application/json" },
          redirect: "error",
          signal,
          body,
        });
        report("provider", { status: response.status });
        if (!response.ok) {
          const error = await response.json().catch(() => null);
          const message = String(error?.error?.message ?? "").toLowerCase();
          report("refusal", {
            issues: [
              "provider",
              "model",
              "messages",
              "invalid",
              "role",
              "system",
              "cache",
              "beta",
              "tools",
              "parameter",
              "stream",
              "limit",
              "available",
              "input",
              "policy",
              "support",
              "format",
              "schema",
              "token",
              "max_price",
            ].filter((word) => message.includes(word)),
          });
        }
        check(
          response.ok &&
            response.headers
              .get("content-type")
              ?.startsWith("text/event-stream"),
        );
        res.writeHead(200, {
          "content-type": "text/event-stream",
          "cache-control": "no-store",
        });
        await pipeline(
          Readable.from(
            safeFrames(
              response.body,
              gemini ? authorization : authorization.slice(7),
              token,
            ),
          ),
          res,
        );
        report("stream");
      } catch {
        try {
          report("denied", { stage });
        } catch {
          stop.abort();
        }
        if (!res.headersSent) res.writeHead(403).end();
        else res.destroy();
      }
    },
  );
  server.maxConnections = 8;
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  function close() {
    clearTimeout(timer);
    stop.abort();
    server.close();
    server.closeAllConnections();
  }
  const timer = setTimeout(close, Math.max(1, expires - Date.now()));
  return { port: server.address().port, token, close };
}
