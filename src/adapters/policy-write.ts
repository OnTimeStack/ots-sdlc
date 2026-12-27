import {
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  realpathSync,
  renameSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { managedText } from "./policy-inventory.js";

export type Change = {
  path: string;
  before: string | undefined;
  after: string;
};

// Only fixed template paths enter here. Preserve the original file until the
// entire stage has been checked. Never overwrite a concurrent edit on recovery.
export async function writeStage(
  changes: Change[],
  verify: () => Promise<boolean>,
) {
  const undo: (() => void)[] = [];
  const backups: string[] = [];
  try {
    for (const { path, before, after } of changes) {
      if (managedText(path) !== before) throw Error();
      const dirs: string[] = [];
      for (
        let dir = dirname(path);
        dir !== "." && !lstatSync(dir, { throwIfNoEntry: false });
        dir = dirname(dir)
      )
        dirs.unshift(dir);
      for (const dir of dirs) {
        mkdirSync(dir);
        undo.push(() => rmdirSync(dir));
      }
      if (realpathSync(dirname(path)) !== resolve(dirname(path))) throw Error();
      let mode = 0o644;
      if (before !== undefined) {
        // Keep temporary originals outside the exact verifier tree.
        const backup = ".ots-original-" + randomUUID();
        mode = lstatSync(path).mode & 0o777;
        if (lstatSync(backup, { throwIfNoEntry: false })) throw Error();
        renameSync(path, backup);
        backups.push(backup);
        undo.push(() => {
          if (lstatSync(path, { throwIfNoEntry: false })) throw Error();
          renameSync(backup, path);
        });
        if (managedText(backup) !== before) throw Error();
      }
      const fd = openSync(path, "wx", mode);
      try {
        const file = fstatSync(fd);
        let written = false;
        undo.push(() => {
          const found = lstatSync(path);
          if (
            found.ino !== file.ino ||
            found.dev !== file.dev ||
            found.nlink !== 1 ||
            (written && managedText(path) !== after)
          )
            throw Error();
          unlinkSync(path);
        });
        writeFileSync(fd, after);
        written = true;
      } finally {
        closeSync(fd);
      }
    }
    if (
      changes.some((c) => managedText(c.path) !== c.after) ||
      !(await verify()) ||
      changes.some((c) => managedText(c.path) !== c.after)
    )
      throw Error();
  } catch {
    let complete = true;
    for (const reverse of undo.reverse()) {
      try {
        reverse();
      } catch {
        complete = false;
      }
    }
    return complete ? "rolled-back" : "recovery-required";
  }
  try {
    for (const path of backups) unlinkSync(path);
  } catch {
    return "recovery-required";
  }
  return "applied";
}
