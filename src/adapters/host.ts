import { stages } from "../domain/workflow.js";
import { parseIntegerMessage } from "./projection.js";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { closeSync, openSync, realpathSync, lstatSync } from "node:fs";
import { join, dirname } from "node:path";
import { z } from "zod";
import {
  capabilities,
  publicTools,
  adapterVersion,
  type Tool,
} from "../domain/host-protocol.js";
import {
  broker,
  invoke,
  type BrokerPorts,
  type Journal,
} from "../application/host.js";

function hash(v: unknown) {
  return createHash("sha256").update(JSON.stringify(v)).digest("hex");
}
function openJournal(root: string): Journal {
  const meta = lstatSync(root);
  if (
    !meta.isDirectory() ||
    meta.mode & 0o077 ||
    meta.uid !== process.getuid?.() ||
    root !== realpathSync(root)
  )
    throw Error("Unsafe broker root");
  for (let dir = root; ; dir = dirname(dir)) {
    if (lstatSync(join(dir, ".git"), { throwIfNoEntry: false }))
      throw Error("Use private storage");
    if (dir === dirname(dir)) break;
  }
  const file = join(root, "events.sqlite");
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    const s = lstatSync(file + suffix, { throwIfNoEntry: false });
    if (
      s &&
      (!s.isFile() || s.uid !== meta.uid || s.mode & 0o077 || s.nlink !== 1)
    )
      throw Error("Unsafe event store");
  }
  if (!lstatSync(file, { throwIfNoEntry: false }))
    closeSync(openSync(file, "wx", 0o600));
  const db = new DatabaseSync(file, { allowExtension: false });
  db.exec(`PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=1000;
 CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY,binding TEXT NOT NULL,result TEXT) STRICT;
 CREATE TABLE IF NOT EXISTS attempts (id TEXT PRIMARY KEY,binding TEXT NOT NULL) STRICT;`);
  return {
    begin(e, binding, recovery) {
      const id = hash([e.tenant, e.parent, e.task, e.logical]),
        attempt = hash([e.attempt]);
      db.exec("BEGIN IMMEDIATE");
      try {
        const existing = db
          .prepare("SELECT binding,result FROM events WHERE id=?")
          .get(id);
        const prior = db
          .prepare("SELECT binding FROM attempts WHERE id=?")
          .get(attempt);
        const conflict =
          (existing && existing.binding !== binding) ||
          (prior && prior.binding !== binding);
        if (!conflict && !recovery) {
          db.prepare("INSERT OR IGNORE INTO attempts VALUES (?,?)").run(
            attempt,
            binding,
          );
          db.prepare("INSERT OR IGNORE INTO events VALUES (?,?,NULL)").run(
            id,
            binding,
          );
        }
        db.exec("COMMIT");
        if (conflict || (recovery && (!prior || !existing))) return "conflict";
        return !existing
          ? "start"
          : existing.result === null
            ? "pending"
            : "duplicate";
      } catch {
        db.exec("ROLLBACK");
        throw Error();
      }
    },
    finish(e, binding, result) {
      return (
        db
          .prepare(
            "UPDATE events SET result=? WHERE id=? AND binding=? AND result IS NULL",
          )
          .run(result, hash([e.tenant, e.parent, e.task, e.logical]), binding)
          .changes === 1
      );
    },
    close: () => db.close(),
  };
}
export function connectHost(
  host: unknown,
  ports: BrokerPorts,
  directory: string,
) {
  capabilities(host);
  return broker(host, ports, openJournal(directory), hash);
}
const versions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const idSchema = z.union([z.int(), z.string().min(1).max(128)]);
const call = z.strictObject({
  jsonrpc: z.literal("2.0"),
  id: idSchema.optional(),
  method: z.string().max(80),
  params: z.record(z.string(), z.unknown()).optional(),
});
const limit = 65536;
type LocalStatus = { current(): boolean; resume(): unknown; audit?(): unknown };
export function mcpSession(local?: LocalStatus) {
  let phase = "new";
  return function handle(line: string) {
    const error = (code: number, id: string | number | null = null) => ({
      jsonrpc: "2.0",
      id,
      error: { code, message: "Request rejected" },
    });
    if (Buffer.byteLength(line) > limit) return error(-32600);
    let obj: unknown;
    try {
      obj = parseIntegerMessage(line, true);
    } catch {
      return error(-32700);
    }
    const parsed = call.safeParse(obj);
    if (!parsed.success) return error(-32600);
    const { id, method, params = {} } = parsed.data;
    if (id === undefined) {
      if (method === "notifications/initialized" && phase === "sent")
        phase = "ready";
      return null;
    }
    const ok = (result: unknown) => ({ jsonrpc: "2.0", id, result });
    if (method === "ping") return ok({});
    if (method === "initialize" && phase === "new") {
      if (typeof params.protocolVersion !== "string") return error(-32602, id);
      phase = "sent";
      return ok({
        protocolVersion: versions.includes(params.protocolVersion)
          ? params.protocolVersion
          : versions[0],
        serverInfo: { name: "ots-sdlc", version: adapterVersion },
        capabilities: { tools: { listChanged: false } },
      });
    }
    if (phase !== "ready") return error(-32600, id);
    if (method === "tools/list")
      return ok({
        tools: [
          ...(local
            ? [
                {
                  name: "ots_continuity",
                  description:
                    "Read the bound workflow stage and capture status only.",
                  inputSchema: z.toJSONSchema(z.strictObject({})),
                  annotations: {
                    readOnlyHint: true,
                    openWorldHint: false,
                    destructiveHint: false,
                  },
                },
              ]
            : []),
          ...Object.entries(publicTools).map(([name, schema]) => ({
            name,
            description: descriptions[name as Tool],
            inputSchema: z.toJSONSchema(schema),
            annotations: {
              readOnlyHint: true,
              openWorldHint: false,
              destructiveHint: false,
            },
          })),
        ],
      });
    if (method !== "tools/call") return error(-32601, id);
    if (local && params.name === "ots_continuity") {
      try {
        z.strictObject({}).parse(
          params.arguments === undefined ? {} : params.arguments,
        );
        if (local.current() !== true) throw Error();
        const view = z
          .object({
            stage: z.enum(stages),
            next: z.enum(["wait", "reconcile", "claim"]),
            sequence: z.int().positive(),
            authorized: z.literal(false),
          })
          .parse(local.resume());
        const audit = local.audit
          ? z
              .object({
                state: z.enum([
                  "off",
                  "active",
                  "stopped",
                  "expired",
                  "capacity",
                  "gap",
                ]),
                events: z.int().nonnegative(),
                warning: z.boolean(),
              })
              .parse(local.audit())
          : undefined;
        if (local.current() !== true) throw Error();
        return ok({
          content: [{ type: "text", text: JSON.stringify({ ...view, audit }) }],
          isError: false,
        });
      } catch {
        return error(-32602, id);
      }
    }
    if (
      typeof params.name !== "string" ||
      !Object.hasOwn(publicTools, params.name)
    )
      return error(-32602, id);
    try {
      const result = invoke(
        params.name as Tool,
        params.arguments === undefined ? {} : params.arguments,
      );
      return ok({
        content: [{ type: "text", text: JSON.stringify(result) }],
        isError: false,
      });
    } catch {
      return error(-32602, id);
    }
  };
}
const descriptions: Record<Tool, string> = {
  ots_status: "List local read-only capabilities and limitations.",
  ots_check:
    "Compare sanitized expected effects with independent observations.",
  ots_review: "Triage a frozen sanitized change without approving it.",
  ots_route: "Select an engineering workflow from a fixed intent.",
};
export async function serve() {
  const handle = mcpSession();
  // Frame the byte stream before decoding. A malformed frame cannot change
  // the identity or contents of the next request.
  const frame = Buffer.alloc(limit);
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let used = 0;
  for await (const chunk of process.stdin) {
    const bytes = Buffer.from(chunk);
    let start = 0;
    while (start < bytes.length) {
      const newline = bytes.indexOf(10, start);
      const end = newline < 0 ? bytes.length : newline;
      if (used + end - start <= limit) bytes.copy(frame, used, start, end);
      used = Math.min(limit + 1, used + end - start);
      if (newline < 0) break;
      let line = "";
      if (used <= limit) {
        try {
          line = decoder.decode(frame.subarray(0, used));
        } catch {
          /* Reject this frame through the normal parse error. */
        }
      }
      used = 0;
      start = end + 1;
      const response = handle(line);
      if (response && !process.stdout.write(JSON.stringify(response) + "\n"))
        await new Promise((resolve) => process.stdout.once("drain", resolve));
    }
  }
}
