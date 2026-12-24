import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fingerprint } from "./store.js";
import { assess, type QualityAuthority } from "../application/quality.js";
import { qualitySchema } from "../domain/quality.js";
export function qualityPin(value: unknown) {
  return fingerprint(qualitySchema.parse(value));
}
export function qualifyQuality(
  plan: unknown,
  evidence: unknown,
  authority: QualityAuthority,
) {
  return assess(plan, evidence, authority, fingerprint);
}

// Fixed disposable fixture. Neither SQL nor paths come from a candidate.
export function rehearseMigration(size: number) {
  if (!Number.isSafeInteger(size) || size < 4 || size > 512)
    throw Error("Invalid size");
  const root = mkdtempSync(join(tmpdir(), "client-"));
  const path = join(root, "store.sqlite"),
    backup = join(root, "backup.sqlite");
  const handles: DatabaseSync[] = [];
  const open = (file = path) => {
    const db = new DatabaseSync(file, { allowExtension: false });
    handles.push(db);
    return db;
  };
  try {
    const old = open(),
      next = open();
    old.exec(
      "CREATE TABLE rooms(id INTEGER PRIMARY KEY, label TEXT NOT NULL) STRICT",
    );
    const writeOld = old.prepare("INSERT INTO rooms(id,label) VALUES (?,?)");
    const readOld = old.prepare("SELECT label FROM rooms WHERE id=?");
    writeOld.run(1, "room-1");
    const start = performance.now();
    next.exec(
      "BEGIN IMMEDIATE; ALTER TABLE rooms ADD COLUMN title TEXT; CREATE TABLE effects(sequence INTEGER PRIMARY KEY, id INTEGER UNIQUE, delivered INTEGER UNIQUE) STRICT",
    );
    let concurrent = false;
    try {
      writeOld.run(2, "room-2");
    } catch (e) {
      if ((e as { errcode?: number }).errcode !== 5) throw e;
      concurrent = true;
    }
    next.exec("COMMIT");
    const lockMs = performance.now() - start;
    const readNew = next.prepare(
      "SELECT COALESCE(title,label) AS value FROM rooms WHERE id=?",
    );
    const writeNew = next.prepare(
      "INSERT INTO rooms(id,label,title) VALUES (?,?,?)",
    );
    const oldWrites = writeOld.run(2, "room-2").changes === 1;
    const newReads = readNew.get(2)?.value === "room-2";
    const newWrites = writeNew.run(3, "room-3", "room-3").changes === 1;
    const oldReads = readOld.get(3)?.label === "room-3";
    for (let i = 4; i <= size; i++) writeOld.run(i, "room-" + i);
    const backfill = (db: DatabaseSync, i: number) => {
      db.exec("BEGIN IMMEDIATE");
      db.prepare(
        "UPDATE rooms SET title=label WHERE id=? AND title IS NULL",
      ).run(i);
      db.prepare(
        "INSERT INTO effects(id,delivered) VALUES (?,?) ON CONFLICT(id) DO NOTHING",
      ).run(i, i);
      db.exec("COMMIT");
    };
    const half = Math.floor(size / 2);
    for (let i = 1; i <= half; i++) backfill(next, i);
    next.close();
    handles.pop();
    const recovered = open();
    const interrupted =
      recovered.prepare("SELECT COUNT(*) AS n FROM effects").get()?.n === half;
    for (let i = half; i <= size; i++) backfill(recovered, i);
    const log = recovered
      .prepare("SELECT id,delivered FROM effects ORDER BY sequence")
      .all();
    const ordered = log.every((v, i) => v.id === i + 1 && v.delivered === v.id);
    const unique = new Set(log.map((x) => x.id)).size === log.length;
    const queries = [1, size].map((n) => {
      const sql = "SELECT id,title FROM rooms WHERE id<=? ORDER BY id";
      const count = recovered.prepare(sql).all(n).length;
      if (count !== n) throw Error("Incomplete read");
      return { size: n, count: 1 };
    });
    const planCost = recovered
      .prepare(
        "EXPLAIN QUERY PLAN SELECT id,title FROM rooms WHERE id<=? ORDER BY id",
      )
      .all(size)
      .reduce((n, v) => n + (/SCAN/.test(String(v.detail)) ? size : 1), 0);
    const verify = "SELECT id,title FROM rooms ORDER BY id";
    const before = recovered.prepare(verify).all();
    old.close();
    recovered.close();
    handles.length = 0;
    copyFileSync(path, backup);
    const restored = open(backup);
    const consistent =
      restored.prepare("PRAGMA integrity_check").get()?.integrity_check ===
        "ok" &&
      fingerprint(restored.prepare(verify).all()) === fingerprint(before);
    restored.exec("ALTER TABLE rooms DROP COLUMN label");
    const rows = restored
      .prepare(verify)
      .all()
      .filter((r, i) => r.title === "room-" + (i + 1)).length;
    return {
      oldReads,
      newReads,
      oldWrites,
      newWrites,
      activeOld: 0,
      remove: true,
      restored: consistent,
      interrupted,
      rows,
      expected: size,
      effects: log.length,
      unique,
      ordered,
      concurrent,
      lockMs,
      planCost,
      queries,
    };
  } finally {
    for (const db of handles) if (db.isOpen) db.close();
    rmSync(root, { recursive: true, force: true });
  }
}
