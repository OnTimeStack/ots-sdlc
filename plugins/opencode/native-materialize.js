// Local diagnostic projects only. The host, never the proposal, supplies the
// complete previous file map and revision. No generated code is executed here.
import fs from "node:fs";
import { dirname, join } from "node:path";
import { revision } from "./native-checks.js";
import { safeText } from "./native-workflow.js";

const entry =
  /^(?:README\.md|AGENTS\.md|index\.html|(?:app|index|main|script)\.[cm]?[jt]s|styles?\.css)$/;
const nested =
  /^(?:src|tests|public|docs)\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.(?:[cm]?[jt]s|html|css|md|json)$/;
const reserved =
  /(?:^|\/)(?:node_modules|hooks|credentials|secrets?|package(?:-lock)?|npm-shrinkwrap|[jt]sconfig|setup|(?:pre|post)?install|[\w.-]*config|(?:eslint|babel|prettier|npm|yarn)rc|deno|vercel|firebase|netlify|wrangler|opencode|con|prn|aux|nul|com\d|lpt\d)(?:[./]|$)/i;
const contract = /(?:^|\/)(?:tests?|__tests__)(?:\/|\.)|\.(?:test|spec)\./i;
const lock = ".ots-materialize";

function check(ok) {
  if (!ok) throw Error("Invalid local project");
}

function proposal(files) {
  check(
    files && [Object.prototype, null].includes(Object.getPrototypeOf(files)),
  );
  const entries = new Map();
  for (const path of Reflect.ownKeys(files)) {
    check(
      typeof path === "string" &&
        path.length <= 240 &&
        path.split("/").length <= 41 &&
        (entry.test(path) || nested.test(path)) &&
        !reserved.test(path),
    );
    const field = Object.getOwnPropertyDescriptor(files, path);
    check(field.enumerable && Object.hasOwn(field, "value"));
    const text = safeText(field.value, 128 * 1024);
    check(text.isWellFormed() && !/^\s*#!/.test(text));
    if (path.endsWith(".json")) JSON.parse(text);
    check(entries.size < 128);
    entries.set(path, text);
  }
  return entries;
}

function directories(files) {
  const paths = new Set();
  const canonical = new Map();
  for (const name of files.keys()) {
    for (let path = name; path !== "."; path = dirname(path)) {
      const key = path.toLowerCase();
      check(!canonical.has(key) || canonical.get(key) === path);
      canonical.set(key, path);
      if (path !== name) paths.add(path);
    }
  }
  return paths;
}

function ordinary(path, text) {
  const stat = fs.lstatSync(path);
  check(
    stat.isFile() &&
      stat.nlink === 1 &&
      !(stat.mode & 0o111) &&
      stat.size === Buffer.byteLength(text) &&
      fs.realpathSync(path) === path,
  );
  const fd = fs.openSync(
    path,
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK,
  );
  try {
    const current = fs.fstatSync(fd);
    check(
      current.dev === stat.dev &&
        current.ino === stat.ino &&
        current.nlink === 1 &&
        fs.readFileSync(fd).equals(Buffer.from(text)),
    );
  } finally {
    fs.closeSync(fd);
  }
}

// revision() deliberately omits private files. Check the entire inventory as
// well so that an ignored file, alias or empty foreign directory also blocks.
function inspect(directory, files, locked = false) {
  check(directory !== "/");
  const paths = directories(files);
  const missing = new Set(files.keys());
  function visit(relative) {
    const root = join(directory, relative);
    check(fs.realpathSync(root) === root && fs.lstatSync(root).isDirectory());
    for (const item of fs.readdirSync(root, { withFileTypes: true })) {
      const path = join(relative, item.name);
      if (path === ".git" || (locked && path === lock))
        check(item.isDirectory());
      else if (paths.has(path)) {
        check(item.isDirectory());
        visit(path);
      } else {
        check(missing.delete(path));
        ordinary(join(directory, path), files.get(path));
      }
    }
  }
  visit("");
  check(!missing.size);
  return revision(directory);
}

function parents(directory, path, undo) {
  let root = directory;
  for (const segment of path.split("/").slice(0, -1)) {
    const next = join(root, segment);
    if (!fs.lstatSync(next, { throwIfNoEntry: false })) {
      fs.mkdirSync(next, { mode: 0o700 });
      undo.push(() => {
        check(fs.realpathSync(next) === next);
        fs.rmdirSync(next);
      });
    }
    check(fs.lstatSync(next).isDirectory() && fs.realpathSync(next) === next);
    root = next;
  }
}

function apply(directory, combined, previous, expected, written) {
  const transaction = join(directory, lock);
  const backups = [],
    undo = [];
  function cleanup() {
    while (backups.length) {
      fs.unlinkSync(backups.at(-1));
      backups.pop();
    }
    fs.rmdirSync(transaction);
  }
  fs.mkdirSync(transaction, { mode: 0o700 });
  try {
    check(inspect(directory, previous, true) === expected);
    for (const path of written) {
      parents(directory, path, undo);
      const target = join(directory, path);
      if (previous.has(path)) {
        const backup = join(transaction, String(backups.length));
        ordinary(target, previous.get(path));
        fs.renameSync(target, backup);
        backups.push(backup);
        undo.push(() => {
          check(fs.realpathSync(dirname(target)) === dirname(target));
          if (backups.includes(backup)) {
            ordinary(backup, previous.get(path));
            fs.copyFileSync(backup, target, fs.constants.COPYFILE_EXCL);
          } else {
            fs.writeFileSync(target, previous.get(path), {
              flag: "wx",
              mode: 0o600,
            });
          }
        });
        ordinary(backup, previous.get(path));
      }
      const fd = fs.openSync(target, "wx", 0o600);
      try {
        const created = fs.fstatSync(fd);
        undo.push(() => {
          const stat = fs.lstatSync(target);
          check(
            fs.realpathSync(target) === target &&
              stat.dev === created.dev &&
              stat.ino === created.ino,
          );
          fs.unlinkSync(target);
        });
        fs.writeFileSync(fd, combined.get(path));
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    }
    const candidate = inspect(directory, combined, true);
    cleanup();
    return candidate;
  } catch (error) {
    // Preserve the lock and backups on interference during rollback.
    let restored = true;
    for (const revert of undo.reverse()) {
      try {
        revert();
      } catch {
        restored = false;
      }
    }
    if (restored) cleanup();
    throw error;
  }
}

export function materialize(
  directory,
  files,
  expectedRevision,
  previousFiles = {},
) {
  return writeCandidate(
    directory,
    files,
    expectedRevision,
    previousFiles,
    false,
  );
}
export function addRegression(
  directory,
  files,
  expectedRevision,
  previousFiles,
) {
  const name = Object.keys(files)[0];
  check(
    Object.keys(files).length === 1 &&
      /^tests\/regression-[12]\.mjs$/.test(name) &&
      !Object.hasOwn(previousFiles, name) &&
      Object.hasOwn(previousFiles, "tests/check.mjs"),
  );
  return writeCandidate(
    directory,
    files,
    expectedRevision,
    previousFiles,
    true,
  );
}
function writeCandidate(
  directory,
  files,
  expectedRevision,
  previousFiles,
  additive,
) {
  try {
    const changes = proposal(files),
      previous = proposal(previousFiles);
    const written = [...changes.keys()]
      .filter((path) => changes.get(path) !== previous.get(path))
      .sort();
    check(
      written.length &&
        (additive ||
          !previous.size ||
          written.every((path) => !contract.test(path))),
    );
    const combined = new Map([...previous, ...changes]);
    directories(combined);
    let bytes = 0;
    for (const text of combined.values()) bytes += Buffer.byteLength(text);
    check(
      combined.size <= 128 &&
        bytes <= 1024 * 1024 &&
        inspect(directory, previous) === expectedRevision,
    );
    const candidate = apply(
      directory,
      combined,
      previous,
      expectedRevision,
      written,
    );
    return { written, revision: candidate, authorized: false };
  } catch {
    throw Error("OTS: local materialization rejected");
  }
}
