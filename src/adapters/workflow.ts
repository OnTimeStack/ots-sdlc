import { comparisonSchema } from "../domain/refinement.js";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { lstatSync, realpathSync, openSync, closeSync } from "node:fs";
import { join, dirname, resolve, sep } from "node:path";
import { execFileSync } from "node:child_process";
import { identify } from "./local.js";
import {
  workflow,
  type Authority,
  type Journal,
} from "../application/workflow.js";
import { workflowSchema, type Effect } from "../domain/workflow.js";
function hash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
export function comparisonPin(input: unknown) {
  return hash(comparisonSchema.parse(input));
}
export function planPin(value: unknown) {
  return hash(workflowSchema.parse(value));
}
type Observer = {
  record(input: unknown, terminal?: boolean): boolean;
  matches(checkout: string): boolean;
};
function journal(root: string, binding: string, audit?: Observer): Journal {
  let pending: { event: unknown; last: boolean } | undefined;
  const file = join(root, "workflow.sqlite");
  for (let dir = root; ; dir = dirname(dir)) {
    if (lstatSync(join(dir, ".git"), { throwIfNoEntry: false }))
      throw Error("Repository state");
    if (dirname(dir) === dir) break;
  }
  for (const path of [
    root,
    file,
    file + "-wal",
    file + "-shm",
    file + "-journal",
  ]) {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) continue;
    if (
      stat.uid !== process.getuid?.() ||
      stat.mode & 0o077 ||
      realpathSync(path) !== path ||
      (path !== root && (!stat.isFile() || stat.nlink !== 1))
    )
      throw Error("Unsafe state");
  }
  if (!lstatSync(file, { throwIfNoEntry: false }))
    closeSync(openSync(file, "wx", 0o600));
  const db = new DatabaseSync(file, { allowExtension: false });
  db.exec(`PRAGMA trusted_schema=OFF;PRAGMA busy_timeout=1000;
 CREATE TABLE IF NOT EXISTS roots (id INTEGER PRIMARY KEY CHECK(id=1), binding TEXT NOT NULL) STRICT;
 CREATE TABLE IF NOT EXISTS events (
 id INTEGER PRIMARY KEY,task TEXT NOT NULL,seq INTEGER NOT NULL,root TEXT NOT NULL,
 state TEXT NOT NULL,pool TEXT NOT NULL,event TEXT NOT NULL,UNIQUE(task,seq)) STRICT;
 CREATE INDEX IF NOT EXISTS by_root ON events(root,id);
 CREATE TRIGGER IF NOT EXISTS immutable_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT,'Immutable'); END;
 CREATE TRIGGER IF NOT EXISTS immutable_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT,'Immutable'); END;`);
  db.prepare("INSERT OR IGNORE INTO roots VALUES(1,?)").run(binding);
  if (db.prepare("SELECT binding FROM roots").get()?.binding !== binding) {
    db.close();
    throw Error("Unrecognized checkout");
  }
  function last(column: "state" | "pool", name: string) {
    const row = db
      .prepare(
        "SELECT " +
          column +
          " FROM events WHERE " +
          (column === "pool" ? "root" : "task") +
          "=? ORDER BY id DESC LIMIT 1",
      )
      .get(name);
    return row ? JSON.parse(String(row[column])) : undefined;
  }
  function observe() {
    if (!pending || !audit) return;
    // Diagnostics cannot roll back or veto a committed workflow transition.
    const { event, last } = pending;
    pending = undefined;
    try {
      audit.record(event, last);
    } catch {
      /* Independent optional storage. */
    }
  }
  return {
    state: (name) => last("state", name),
    pool: (name) => last("pool", name),
    transaction(fn) {
      pending = undefined;
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = fn();
        db.exec("COMMIT");
        observe();
        return result;
      } catch {
        db.exec("ROLLBACK");
        throw Error();
      }
    },
    append(s, root, pool, event, blind) {
      db.prepare(
        "INSERT INTO events(task,seq,root,state,pool,event) VALUES(?,?,?,?,?,?)",
      ).run(
        s.plan.task,
        s.sequence,
        root,
        JSON.stringify(s),
        JSON.stringify(pool),
        JSON.stringify(event),
      );
      if (audit && s.host && !blind && !s.plan.evaluation)
        pending = {
          event: {
            task: s.plan.task,
            pin: s.pin,
            run: s.host.run,
            sequence: s.sequence,
            stage: s.stage,
            type: (event as { type: string }).type,
            ...(s.host.model ? { modelDigest: hash(s.host.model) } : {}),
          },
          last:
            s.stage === "complete" ||
            ["cancelled", "expired", "rejected"].includes(s.status),
        };
    },
    history(name) {
      return db
        .prepare("SELECT event,state FROM events WHERE task=? ORDER BY id")
        .all(name)
        .map((row) => ({
          event: JSON.parse(String(row.event)),
          state: JSON.parse(String(row.state)),
        }));
    },
    close() {
      db.close();
    },
  };
}
const protectedName =
  /^(?:\.|auth|billing|iam|migrations?|infra|deploy|contracts?|dependencies|hooks?|polic(?:y|ies)|ci|package(?:-lock)?\.json|.*\.lock|.*\.pem|.*\.key|.*\.env|.*\.sqlite|tests?|evals?)/i;
export function physical(root: string, name: string, create = false) {
  const parts = name.split("/");
  if (
    !parts.length ||
    parts.some(
      (p) => !/^[-a-z0-9_][a-z0-9_.-]*$/i.test(p) || protectedName.test(p),
    )
  )
    return false;
  let current = root;
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    const s = lstatSync(current, { throwIfNoEntry: false });
    if (!s) return create && index === parts.length - 1;
    if (s.isSymbolicLink() || realpathSync(current) !== current) return false;
    if (index === parts.length - 1)
      return !create && s.isFile() && s.nlink === 1;
    if (!s.isDirectory()) return false;
  }
  return false;
}
export function openWorkflow(
  options: Authority & {
    checkout: string;
    directory: string;
    audit?: Observer;
  },
) {
  const { checkout, directory } = options;
  const identity = identify(checkout);
  identify(directory);
  if (options.continuity && options.continuity.matches(checkout) !== true)
    throw Error("Context scope mismatch");
  if (options.audit && !options.audit.matches(checkout))
    throw Error("Audit scope mismatch");
  if (
    checkout === directory ||
    checkout.startsWith(directory + sep) ||
    directory.startsWith(checkout + sep)
  )
    throw Error("Overlapping roots");
  function safe(e: Effect) {
    return (
      hash(identify(checkout)) === hash(identity) &&
      physical(checkout, e.path, e.action === "create") &&
      (e.action !== "move" || physical(checkout, e.destination!, true))
    );
  }
  return workflow({
    continuity: options.continuity,
    review: options.review,
    refinement: options.refinement,
    safe,
    hash,
    journal: journal(directory, hash(identity), options.audit),
    now: () => options.now(),
    verify: (binding, proof) => options.verify(binding, proof),
    current: (task) =>
      hash(identify(checkout)) === hash(identity)
        ? options.current(task)
        : null,
  });
}
// The Git index is the only source of staged content. No checkout, filters or hook changes.
export function staged(root: string) {
  identify(root);
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", root, ...args], {
      timeout: 5000,
      maxBuffer: 4_000_000,
      env: {
        PATH: "/usr/bin:/bin",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_NO_LAZY_FETCH: "1",
        GIT_OPTIONAL_LOCKS: "0",
        GIT_NO_REPLACE_OBJECTS: "1",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
  if (resolve(git("rev-parse", "--show-toplevel").toString().trim()) !== root)
    throw Error();
  const snapshot = () =>
    git(
      "diff",
      "--no-ext-diff",
      "--no-textconv",
      "--cached",
      "--raw",
      "--no-renames",
      "--no-abbrev",
      "-z",
    );
  const bytes = snapshot();
  const parts = new TextDecoder("utf8", { fatal: true })
    .decode(bytes)
    .split("\0");
  const files = [];
  let total = 0;
  for (let i = 0; i < parts.length - 1; i += 2) {
    const match = /^:(\d+) (\d+) ([0-9a-f]+) ([0-9a-f]+) ([AMD])$/.exec(
      parts[i]!,
    );
    const path = parts[i + 1]!;
    if (
      !match ||
      !path ||
      ![match[1], match[2]].every((m) =>
        ["100644", "100755", "000000"].includes(m!),
      ) ||
      files.length >= 512
    )
      throw Error("Unsupported index");
    const blob = match[5] === "D" ? null : git("cat-file", "blob", match[4]!);
    total += blob?.length ?? 0;
    if (total > 4000000) throw Error("Large index");
    files.push({ path, blob });
  }
  if (!snapshot().equals(bytes)) throw Error("Index changed");
  return files;
}
