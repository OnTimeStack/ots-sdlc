import { resolve } from "node:path";
import {
  lstatSync,
  realpathSync,
  openSync,
  closeSync,
  readSync,
  fstatSync,
  constants,
  opendirSync,
} from "node:fs";
const outputs = new Set(["dist", "build", "coverage"]);
function blocked(): never {
  throw Error("incomplete-scan");
}
function bytes(path: string, limit: number) {
  const s = lstatSync(path);
  if (
    !s.isFile() ||
    s.nlink !== 1 ||
    realpathSync(path) !== resolve(path) ||
    s.size > limit
  )
    blocked();
  const fd = openSync(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const current = fstatSync(fd);
    if (
      !current.isFile() ||
      current.nlink !== 1 ||
      current.ino !== s.ino ||
      current.dev !== s.dev
    )
      blocked();
    const data = Buffer.alloc(s.size + 1);
    let length = 0;
    while (length < data.length) {
      const count = readSync(fd, data, length, data.length - length, null);
      if (!count) break;
      length += count;
    }
    if (length !== s.size) blocked();
    return data.subarray(0, s.size);
  } finally {
    closeSync(fd);
  }
}
export function projectFiles(
  select: (path: string) => boolean,
  members?: Set<string>,
  directories?: Set<string>,
) {
  const paths: string[] = [];
  let total = 0;
  function walk(dir: string, depth: number) {
    if (depth > 12 || realpathSync(dir || ".") !== resolve(dir || "."))
      blocked();
    const stream = opendirSync(dir || ".");
    try {
      for (let e; (e = stream.readSync()); ) {
        if (++total > 8192) blocked();
        if (
          e.name.startsWith(".") ||
          e.name === "node_modules" ||
          (!dir && outputs.has(e.name))
        )
          continue;
        const path = dir ? dir + "/" + e.name : e.name;
        if (e.isSymbolicLink()) blocked();
        if (e.isDirectory() || e.isFile()) members?.add(path);
        if (e.isDirectory()) directories?.add(path);
        if (e.isDirectory()) walk(path, depth + 1);
        else if (select(path)) {
          if (
            !e.isFile() ||
            paths.length >= 512 ||
            path.length > 200 ||
            !/^[\w@][\w@./+-]*$/.test(path)
          )
            blocked();
          paths.push(path);
        }
      }
    } finally {
      stream.closeSync();
    }
  }
  walk("", 0);
  return paths.sort();
}

export function readProjectFile(path: string) {
  return new TextDecoder("utf8", { fatal: true }).decode(bytes(path, 524288));
}
export function bundleReader() {
  let total = 0;
  return (path: string) => {
    const data = bytes(path, 16 * 1024 * 1024);
    if ((total += data.length) > 64 * 1024 * 1024) blocked();
    return data;
  };
}
