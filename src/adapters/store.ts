import { DatabaseSync } from "node:sqlite";
import { lstatSync, realpathSync, closeSync, openSync } from "node:fs";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
export function fingerprint(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
export function privateStore(
  root: string,
  name: "orca" | "followups" | "allowance" | "experiments" | "offers" | "rollouts" | "incidents" | "cohorts" | "campaigns",
) {
  const file = join(root, name + ".sqlite");
  for (let d = root; ; d = dirname(d)) {
    if (lstatSync(join(d, ".git"), { throwIfNoEntry: false }))
      throw Error("Use isolated storage");
    if (d === dirname(d)) break;
  }
  for (const f of [
    root,
    file,
    file + "-wal",
    file + "-journal",
    file + "-shm",
  ]) {
    const s = lstatSync(f, { throwIfNoEntry: false });
    if (!s && f !== root) continue;
    if (
      !s ||
      realpathSync(f) !== f ||
      s.mode & 0o077 ||
      s.uid !== process.getuid?.() ||
      (f === root ? !s.isDirectory() : !s.isFile() || s.nlink !== 1)
    )
      throw Error("Unsafe storage");
  }
  if (!lstatSync(file, { throwIfNoEntry: false })) {
    try {
      closeSync(openSync(file, "wx", 0o600));
    } catch {
      throw Error("Storage unavailable");
    }
  }
  const db = new DatabaseSync(file, { allowExtension: false });
  db.exec(
    "PRAGMA trusted_schema=OFF;PRAGMA busy_timeout=4000;PRAGMA synchronous=FULL;CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, data TEXT NOT NULL, checksum TEXT NOT NULL) STRICT",
  );
  function transaction<T>(run: () => T) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = run();
      db.exec("COMMIT");
      return result;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  function read(id: string): unknown {
    const row = db
      .prepare("SELECT data,checksum FROM records WHERE id=?")
      .get(id);
    if (!row) return null;
    if (row.checksum !== fingerprint([id, row.data]))
      throw Error("Damaged state");
    return JSON.parse(String(row.data));
  }
  function save(id: string, value: unknown) {
    const data = JSON.stringify(value);
    db.prepare(
      "INSERT INTO records VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,checksum=excluded.checksum",
    ).run(id, data, fingerprint([id, data]));
  }
  return { transaction, read, save, close: () => db.close() };
}
