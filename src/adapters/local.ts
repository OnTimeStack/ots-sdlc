import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import {
  contextSchema,
  registrySchema,
  type Document,
} from "../domain/context.js";
import {
  session,
  type Freshness,
  type Store,
  type Stamp,
} from "../application/context.js";
export function identify(root: string) {
  if (realpathSync(root) !== root || !lstatSync(root).isDirectory())
    throw Error("Invalid root");
  const s = statSync(root, { bigint: true });
  return { path: root, device: s.dev.toString(), inode: s.ino.toString() };
}
export function restricted(path: string, directory = false) {
  const stat = lstatSync(path);
  if (
    stat.uid !== process.getuid?.() ||
    stat.mode & 0o077 ||
    realpathSync(path) !== path ||
    (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)
  )
    throw Error("Unsafe local storage");
}
function input(root: string, file: string, expected: string) {
  restricted(root, true);
  const path = join(root, file);
  restricted(path);
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const meta = fstatSync(fd);
    if (
      meta.size > 524288 ||
      !meta.isFile() ||
      meta.nlink !== 1 ||
      meta.mode & 0o077 ||
      meta.uid !== process.getuid?.()
    )
      throw Error();
    const raw = readFileSync(fd);
    if (
      raw.length !== meta.size ||
      createHash("sha256").update(raw).digest("hex") !== expected
    )
      throw Error();
    return JSON.parse(
      new TextDecoder("utf8", { fatal: true }).decode(raw),
    ) as unknown;
  } finally {
    closeSync(fd);
  }
}
function localStore(root: string): Store {
  const file = join(root, "memory.sqlite");
  for (const suffix of ["", "-journal", "-wal", "-shm"]) {
    const name = file + suffix;
    if (lstatSync(name, { throwIfNoEntry: false })) restricted(name);
  }
  if (!existsSync(file)) closeSync(openSync(file, "wx", 0o600));
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec(
      "PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=1000; PRAGMA secure_delete=ON;",
    );
    const version = db.prepare("PRAGMA user_version").get()?.user_version;
    if (version === 0) {
      db.exec(`BEGIN IMMEDIATE;
 CREATE TABLE control (id INTEGER PRIMARY KEY CHECK (id=1),tenant TEXT,epoch INTEGER,hash TEXT,seen INTEGER) STRICT;
 CREATE TABLE snapshot (id INTEGER PRIMARY KEY CHECK (id=1),generation INTEGER,revision INTEGER,digest TEXT) STRICT;
 CREATE TABLE entries (id TEXT PRIMARY KEY) STRICT;
 INSERT INTO snapshot VALUES(1,0,-1,'');
 PRAGMA user_version=1;
 COMMIT;`);
    }
    if (version === 0 || version === 1)
      db.exec(`BEGIN IMMEDIATE;
 CREATE TABLE tombstones (kind TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY(kind,id)) STRICT;
 PRAGMA user_version=2;
 COMMIT;`);
    else if (version !== 2) throw Error();
  } catch {
    db.close();
    throw Error("Unsupported or unavailable local index");
  }
  return {
    transaction<T>(work: () => T) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const value = work();
        db.exec("COMMIT");
        return value;
      } catch {
        db.exec("ROLLBACK");
        throw Error();
      }
    },
    remember(kind, ids) {
      const insert = db.prepare(
        "INSERT OR IGNORE INTO tombstones VALUES (?,?)",
      );
      for (const id of ids) insert.run(kind, id);
      return db
        .prepare("SELECT id FROM tombstones WHERE kind=?")
        .all(kind)
        .map((row) => String(row.id));
    },
    observe(tenant, epoch, hash, now) {
      const prev = db.prepare("SELECT * FROM control").get();
      if (
        prev &&
        (prev.tenant !== tenant ||
          Number(prev.epoch) > epoch ||
          Number(prev.seen) > now ||
          (prev.epoch === epoch && prev.hash !== hash))
      )
        throw Error();
      db.prepare("INSERT OR REPLACE INTO control VALUES (1,?,?,?,?)").run(
        tenant,
        epoch,
        hash,
        now,
      );
    },
    stamp() {
      return db
        .prepare("SELECT generation, revision, digest FROM snapshot")
        .get() as Stamp;
    },
    list() {
      return db
        .prepare("SELECT id FROM entries ORDER BY id")
        .all()
        .map((r) => String(r.id));
    },
    purge(ids) {
      const remove = db.prepare("DELETE FROM entries WHERE id=?");
      for (const id of ids) remove.run(id);
    },
    replace(stamp, ids) {
      const inserted = db.prepare("INSERT INTO entries VALUES (?)");
      db.exec("DELETE FROM entries");
      for (const id of ids) inserted.run(id);
      db.prepare(
        "UPDATE snapshot SET generation=?,revision=?,digest=? WHERE id=1",
      ).run(stamp.generation, stamp.revision, stamp.digest);
    },
    close() {
      db.close();
    },
  };
}
export function outsideGit(path: string) {
  for (let d = path; ; d = dirname(d)) {
    if (lstatSync(join(d, ".git"), { throwIfNoEntry: false }))
      throw Error("Local control state must be outside repositories");
    if (dirname(d) === d) break;
  }
}
export type Options = {
  actor: string;
  checkout: string;
  context: string;
  state: string;
  authority: string;
  current: () => Freshness;
  now?: () => number;
};
export function connect(options: Options) {
  const { checkout, context, state, authority, current, actor } = options;
  if (current().isolated !== true) throw Error("Isolation required");
  const roots = [checkout, context, state, authority].map(
    (r) => identify(r).path,
  );
  const engine = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  for (const [index, root] of roots.entries()) {
    if (
      roots.some(
        (other, j) =>
          j !== index && (root === other || root.startsWith(other + sep)),
      )
    )
      throw Error("Overlapping roots");
    if (index > 0 && (root === engine || root.startsWith(engine + sep)))
      throw Error("Private data inside core");
  }
  for (const path of [authority, state]) {
    restricted(path, true);
    outsideGit(path);
  }
  restricted(context, true);
  return session({
    actor,
    live: current,
    clock: options.now ?? (() => Math.floor(Date.now() / 1000)),
    checkout: () => identify(checkout),
    origin: () => identify(context),
    policy: (hash) =>
      registrySchema.parse(input(authority, "policy.json", hash)),
    document: (hash) =>
      contextSchema.parse(input(context, "context.json", hash)) as Document,
    store: localStore(state),
  });
}
