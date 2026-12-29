// Anonymous downloads only. Neither requests nor filenames depend on user data.
import { createHash, randomUUID } from "node:crypto";
import {
  lstatSync,
  realpathSync,
  readFileSync,
  mkdirSync,
  writeFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseBoards, sources } from "./benchmarks.js";

const limit = 8 * 1024 * 1024;
const directory = (home) =>
  join(home, ".local/share/ots-sdlc/public-benchmarks");
const memo = new Map();
const digest = (text) => createHash("sha256").update(text).digest("hex");
function inspect(path, dir = false) {
  const file = lstatSync(path);
  if (
    (dir
      ? !file.isDirectory()
      : !file.isFile() || file.nlink !== 1 || file.size > limit * 2) ||
    realpathSync(path) !== path ||
    (typeof process.getuid === "function" &&
      (file.uid !== process.getuid() || file.mode & 0o077))
  )
    throw Error("Unsafe benchmark path");
  return file;
}
function cached(dir, source) {
  try {
    inspect(dir, true);
    const path = join(dir, source + ".json");
    const file = inspect(path);
    const key = [path, file.ino, file.size, file.ctimeMs].join("/");
    if (memo.get(source)?.key === key) return memo.get(source).boards;
    const { url, fetchedAt, sha256, text } = JSON.parse(
      readFileSync(path, "utf8"),
    );
    if (
      url !== sources[source] ||
      typeof text !== "string" ||
      digest(text) !== sha256 ||
      new Date(fetchedAt).toISOString() !== fetchedAt
    )
      return [];
    const boards = parseBoards(source, text).map((b) => ({
      ...b,
      url,
      fetchedAt,
      sha256,
    }));
    memo.set(source, { key, boards });
    return boards;
  } catch {
    return [];
  }
}
export function readBoards(home = homedir()) {
  return Object.keys(sources).flatMap((k) => cached(directory(home), k));
}
async function download(url) {
  const response = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(12000),
  });
  if (response.status !== 200) throw Error("Unavailable board");
  const chunks = [];
  let size = 0;
  for await (const part of response.body) {
    size += part.length;
    if (size > limit) throw Error("Oversize board");
    chunks.push(part);
  }
  return Buffer.concat(chunks).toString("utf8");
}
export async function refresh(
  home = homedir(),
  get = download,
  now = Date.now(),
) {
  const dir = directory(home);
  return Promise.all(
    Object.entries(sources).map(async ([source, url]) => {
      const previous = cached(dir, source);
      const age = now - Date.parse(previous[0]?.fetchedAt);
      if (age >= 0 && age < 86400000) return { source, status: "cached" };
      try {
        mkdirSync(dir, { recursive: true, mode: 0o700 });
        inspect(dir, true);
        const text = await get(url);
        const boards = parseBoards(source, text);
        const data = JSON.stringify({
          url,
          fetchedAt: new Date(now).toISOString(),
          sha256: digest(text),
          text,
        });
        if (Buffer.byteLength(data) > limit * 2) throw Error("Oversize cache");
        const path = join(dir, source + ".json");
        const temp = path + "." + randomUUID();
        writeFileSync(temp, data, { flag: "wx", mode: 0o600 });
        try {
          renameSync(temp, path);
        } finally {
          rmSync(temp, { force: true });
        }
        return { source, status: "updated", groups: boards.length };
      } catch {
        return { source, status: "failed" };
      }
    }),
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const report = await refresh();
  console.log(JSON.stringify(report));
  if (report.some((r) => r.status === "failed")) process.exitCode = 1;
}
