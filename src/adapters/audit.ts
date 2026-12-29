import { DatabaseSync } from "node:sqlite";
import { closeSync, lstatSync, openSync } from "node:fs";
import { join, sep } from "node:path";
import { z } from "zod";
import { digest, key, stages } from "../domain/workflow.js";
import { identify, restricted, outsideGit } from "./local.js";
import { fingerprint } from "./store.js";

const day = 86400;
const binding = z.strictObject({ task: key, run: key, pin: digest });
const entry = z.strictObject({
  sequence: z.int().positive(),
  stage: z.enum([...stages, "planning", "prototype"]),
  type: z.enum([
    "start",
    "advance",
    "claim",
    "expiry",
    "interrupt",
    "cancel",
    "reject",
    "ambiguous",
    "observe",
    "reserve",
    "settle",
    "reconcile",
    "recover",
    "activated",
    "assigned",
    "submitted",
    "observed",
    "verification",
    "phase-complete",
    "repair-start",
    "repair-applied",
    "checked",
    "reviewed",
    "held",
    "response",
    "blocked",
    "transport",
    "synthesis",
    "correction-required",
    "continuation-refused",
    "contract-audit",
    "contracts-frozen",
    "draft-check",
    "draft-paused",
    "evidence",
    "independent-observation",
    "local-preparation",
    "local-stop",
    "materialized",
    "proposal-rejected",
    "truncated",
  ]),
  role: z
    .enum([
      "product",
      "technology",
      "engineering",
      "ux",
      "design-system",
      "accessibility",
      "i18n",
      "architecture",
      "documentation",
      "agent-guidance",
      "security",
      "qa",
      "platform",
      "integration",
    ])
    .optional(),
  modelDigest: digest.optional(),
  inputTokens: z.int().nonnegative().optional(),
  outputTokens: z.int().nonnegative().optional(),
  measuredMicroUsd: z.int().nonnegative().optional(),
  reservedMicroUsd: z.int().nonnegative().optional(),
  elapsedMs: z.int().nonnegative().optional(),
});
const observation = binding.extend(entry.shape);
const saved = entry.extend({ at: z.int().nonnegative() });
type Settings = z.infer<typeof binding> & {
  directory: string;
  checkout: string;
  now(): number;
  current(): boolean;
};
type Window = {
  state: string;
  until: number;
  days: number;
  last: number;
  started: number;
};

// A single protected operator root accounts for all projects. Use rollback
// journals and reserve room for the journal, page headers and the filesystem.
export function openAudit(options: Settings) {
  const { directory, checkout, task, run, pin } = options;
  const session = binding.parse({ task, run, pin });
  const project = fingerprint(identify(checkout));
  const owner = fingerprint(identify(directory));
  const id = fingerprint([project, session]);
  const path = join(directory, "diagnostics.sqlite");
  function check() {
    if (
      options.current() !== true ||
      checkout === directory ||
      directory.startsWith(checkout + sep) ||
      checkout.startsWith(directory + sep) ||
      owner !== fingerprint(identify(directory)) ||
      project !== fingerprint(identify(checkout))
    )
      throw Error("Audit held");
    restricted(directory, true);
    outsideGit(directory);
    for (const suffix of ["", "-journal", "-wal", "-shm"]) {
      if (lstatSync(path + suffix, { throwIfNoEntry: false }))
        restricted(path + suffix);
    }
  }
  check();
  if (!lstatSync(path, { throwIfNoEntry: false }))
    closeSync(openSync(path, "wx", 0o600));
  const db = new DatabaseSync(path, { allowExtension: false });
  db.exec(`PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=2000; PRAGMA synchronous=FULL;
  PRAGMA secure_delete=ON; PRAGMA temp_store=MEMORY; PRAGMA journal_mode=DELETE;
  PRAGMA page_size=4096; PRAGMA max_page_count=24576;
  CREATE TABLE IF NOT EXISTS clock (id INTEGER PRIMARY KEY, seen INTEGER NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS capture (id TEXT PRIMARY KEY, project TEXT NOT NULL,
   started INTEGER NOT NULL, until INTEGER NOT NULL, days INTEGER NOT NULL,
   state TEXT NOT NULL, last INTEGER NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS trace (id TEXT NOT NULL, seq INTEGER NOT NULL,
   expires INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(id,seq)) STRICT;
  CREATE INDEX IF NOT EXISTS by_expiry ON trace(expires);`);
  if (
    db.prepare("PRAGMA page_size").get()?.page_size !== 4096 ||
    db.prepare("PRAGMA max_page_count").get()?.max_page_count !== 24576
  ) {
    db.close();
    throw Error("Unexpected diagnostic capacity");
  }
  function lock<T>(fn: (now: number) => T) {
    check();
    db.exec("BEGIN IMMEDIATE");
    try {
      const now = z.int().nonnegative().parse(options.now());
      const result = fn(now);
      check();
      db.exec("COMMIT");
      return result;
    } catch {
      if (db.isTransaction) db.exec("ROLLBACK");
      throw Error("Diagnostic operation held");
    }
  }
  function expire(now: number) {
    if (
      Number(db.prepare("SELECT seen FROM clock WHERE id=1").get()?.seen ?? 0) >
      now
    )
      throw Error("Stale clock");
    db.prepare("INSERT OR REPLACE INTO clock VALUES(1,?)").run(now);
    db.prepare("DELETE FROM trace WHERE expires<=?").run(now);
    db.prepare(
      "UPDATE capture SET state='expired' WHERE state='active' AND until<=?",
    ).run(now);
    db.prepare(
      "DELETE FROM capture WHERE state!='active' AND started+days*86400<=? AND NOT EXISTS(SELECT 1 FROM trace WHERE trace.id=capture.id)",
    ).run(now);
    return now;
  }
  function maintain() {
    return lock(expire);
  }
  function transaction<T>(fn: (now: number, row: Window | undefined) => T) {
    const prior = maintain();
    return lock((now) => {
      if (now !== prior) expire(now);
      else if (
        Number(db.prepare("SELECT seen FROM clock WHERE id=1").get()?.seen) >
        now
      )
        throw Error();
      const row = db.prepare("SELECT * FROM capture WHERE id=?").get(id) as
        | Window
        | undefined;
      return fn(now, row);
    });
  }
  const read = () =>
    db
      .prepare("SELECT body FROM trace WHERE id=? ORDER BY seq")
      .all(id)
      .map((r) => saved.parse(JSON.parse(String(r.body))));
  function mark(state: string) {
    db.prepare("UPDATE capture SET state=? WHERE id=? AND state='active'").run(
      state,
      id,
    );
  }
  function usage() {
    return db
      .prepare(
        `SELECT count(*) AS total,
            count(*) FILTER (WHERE capture.project=?) AS local,
            count(*) FILTER (WHERE trace.id=?) AS current
            FROM trace JOIN capture ON trace.id=capture.id`,
      )
      .get(project, id)!;
  }
  function view(row?: Window) {
    const totals = usage();
    const warnings = [
      ...(Number(totals.current) >= 8192 ? ["run"] : []),
      ...(Number(totals.local) >= 40960 ? ["project"] : []),
      ...(Number(totals.total) >= 204800 ? ["operator"] : []),
      ...(Number(db.prepare("PRAGMA page_count").get()?.page_count) -
        Number(db.prepare("PRAGMA freelist_count").get()?.freelist_count) >=
      19660
        ? ["storage"]
        : []),
    ];
    const events = Number(
      db.prepare("SELECT COUNT(*) AS n FROM trace WHERE id=?").get(id)?.n,
    );
    return {
      state: row?.state ?? "off",
      events,
      started: row?.started ?? null,
      until: row?.until ?? null,
      days: row?.days ?? null,
      estimatedBytes: events * 1024,
      warning: warnings.length > 0,
      warnings,
      authorized: false,
    };
  }
  return {
    maintain,
    matches: (root: string) => fingerprint(identify(root)) === project,
    start(days: 1 | 7 | 30 = 7) {
      return transaction((now, row) => {
        if (row || ![1, 7, 30].includes(days)) throw Error();
        db.prepare("INSERT INTO capture VALUES(?,?,?,?,?,'active',0)").run(
          id,
          project,
          now,
          now + day,
          days,
        );
      });
    },
    stop: () => transaction(() => mark("stopped")),
    status: () => transaction((_, row) => view(row)),
    timeline: () => transaction(() => read()),
    preview: () =>
      transaction((_, row) => ({
        ...view(row),
        pin: fingerprint([id, row, read()]),
      })),
    purge: (approved: string) =>
      transaction((_, row) => {
        if (
          !row ||
          row.state === "active" ||
          approved !== fingerprint([id, row, read()])
        )
          throw Error();
        db.prepare("DELETE FROM trace WHERE id=?").run(id);
        db.prepare("DELETE FROM capture WHERE id=?").run(id);
      }),
    exportSelection: (approved: string) =>
      transaction((_, row) => {
        const events = read();
        if (!row || approved !== fingerprint([id, row, events])) throw Error();
        return (
          [
            { version: 1, run: id, ...view(row), digest: fingerprint(events) },
            ...events,
          ]
            .map((e) => JSON.stringify(e))
            .join("\n") + "\n"
        );
      }),
    record(input: unknown, terminal = false) {
      const parsed = observation.safeParse(input);
      if (!parsed.success) return false;
      const { task: t, run: r, pin: p, ...event } = parsed.data;
      if (t !== task || r !== run || p !== pin) return false;
      try {
        return transaction((now, row) => {
          if (!row || row.state !== "active") return false;
          const body = JSON.stringify({ ...event, at: now });
          if (row.last !== 0 && event.sequence !== row.last + 1) {
            mark("gap");
            return false;
          }
          const counts = usage();
          if (
            Number(counts.current) >= 10240 ||
            Number(counts.local) >= 51200 ||
            Number(counts.total) >= 256000 ||
            Buffer.byteLength(body) > 768
          ) {
            mark("capacity");
            return false;
          }
          db.prepare("INSERT INTO trace VALUES(?,?,?,?)").run(
            id,
            event.sequence,
            now + row.days * day,
            body,
          );
          db.prepare("UPDATE capture SET last=? WHERE id=?").run(
            event.sequence,
            id,
          );
          if (terminal === true) mark("stopped");
          return true;
        });
      } catch {
        try {
          transaction(() => mark("gap"));
        } catch {
          /* The caller must surface unavailable storage. */
        }
        return false;
      }
    },
    close: () => db.close(),
  };
}
