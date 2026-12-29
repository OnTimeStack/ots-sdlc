// The operator supplies both pins. No project command or package script is discovered here.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";

const sandbox = `(version 1)
(deny default)
(allow process-exec (literal (param "NODE")))
(allow sysctl-read)
(allow file-read* file-map-executable (literal (param "NODE")) (subpath "/usr/lib") (subpath "/System/Library"))
(allow file-read* (subpath (param "ROOT")) (literal "/dev/null") (literal "/dev/urandom") (literal "/dev/random"))
(import "dyld-support.sb")
(allow file-read-metadata (path-ancestors (param "ROOT")))
(deny network* file-write* process-fork)`;

function ensure(valid) {
  if (!valid) throw Error("Unsafe local verification input");
}

// Only ordinary source files enter the private copy. Hidden state, credentials
// and installed dependencies are outside this local check's revision.
function snapshot(directory, target) {
  ensure(
    directory !== "/" &&
      realpathSync(directory) === directory &&
      lstatSync(directory).isDirectory(),
  );
  const entries = [];
  let bytes = 0;
  function visit(relative, depth) {
    ensure(depth <= 40);
    for (const name of readdirSync(join(directory, relative)).sort()) {
      if (
        name.startsWith(".") ||
        name === "node_modules" ||
        /^(?:credentials|secrets?)(?:\.|$)|\.(?:pem|key|p12|pfx)$/i.test(name)
      )
        continue;
      const path = join(relative, name),
        source = join(directory, path);
      ensure(entries.length < 10000 && realpathSync(source) === source);
      const stat = lstatSync(source);
      if (stat.isDirectory()) {
        entries.push([path, null]);
        if (target) mkdirSync(join(target, path), { mode: 0o700 });
        visit(path, depth + 1);
        continue;
      }
      ensure(
        stat.isFile() &&
          stat.nlink === 1 &&
          (bytes += stat.size) <= 64 * 1024 * 1024,
      );
      const fd = openSync(
        source,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const current = fstatSync(fd);
        ensure(
          current.dev === stat.dev &&
            current.ino === stat.ino &&
            current.size === stat.size &&
            current.nlink === 1,
        );
        const data = readFileSync(fd);
        ensure(data.length === stat.size);
        entries.push([path, createHash("sha256").update(data).digest("hex")]);
        if (target)
          writeFileSync(join(target, path), data, { flag: "wx", mode: 0o400 });
      } finally {
        closeSync(fd);
      }
    }
  }
  visit("", 0);
  return {
    candidate: createHash("sha256")
      .update(JSON.stringify(entries))
      .digest("hex"),
    entries,
  };
}

export function revision(directory) {
  return snapshot(directory).candidate;
}

function execute(node, root, path, lines) {
  return new Promise((resolve) => {
    const child = spawn(
      "/usr/bin/sandbox-exec",
      [
        "-D",
        "NODE=" + node,
        "-D",
        "ROOT=" + root,
        "-p",
        sandbox,
        node,
        "--permission",
        "--allow-fs-read=" + root,
        "--no-addons",
        "--max-old-space-size=256",
        "--",
        join(root, path),
      ],
      {
        cwd: root,
        env: { LANG: "C" },
        stdio: ["ignore", "ignore", "pipe"],
        shell: false,
      },
    );
    // Keep only a few numeric line references to the checked module. Output
    // is untrusted, may contain private data and never determines a verdict.
    let diagnostic = "";
    child.stderr.on("data", (chunk) => {
      if (diagnostic.length < 8192)
        diagnostic += chunk.toString("utf8").slice(0, 8192 - diagnostic.length);
    });
    child.stderr.once("end", () => {
      const parts = diagnostic.split("file://" + join(root, path) + ":");
      for (const part of parts.slice(1, 9)) {
        const line = /^(\d{1,6}):\d+/.exec(part);
        if (line && Number(line[1]) > 0 && !lines.includes(Number(line[1])))
          lines.push(Number(line[1]));
      }
      diagnostic = "";
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), 30000);
    child.once("error", () => {
      clearTimeout(timer);
      resolve(null);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
}

function result(reason, exitCode = null) {
  return { passed: reason === "passed", reason, exitCode, authorized: false };
}

export async function verifyLocal(directory, options) {
  if (process.platform !== "darwin") return result("sandbox-unavailable");
  let root;
  try {
    const { node, verifier, candidate } = options;
    const { path, sha256 } = verifier;
    const runtime = lstatSync(node);
    ensure(
      realpathSync(node) === node &&
        basename(node) === "node" &&
        !node.startsWith(directory + "/") &&
        runtime.isFile() &&
        runtime.nlink === 1 &&
        [0, process.getuid()].includes(runtime.uid) &&
        (runtime.mode & 0o022) === 0 &&
        (runtime.mode & 0o111) !== 0,
    );
    ensure(
      typeof path === "string" &&
        /\.[cm]?js$/.test(path) &&
        typeof sha256 === "string" &&
        /^[a-f0-9]{64}$/.test(sha256),
    );
    root = mkdtempSync("/private/tmp/ots-check-");
    const copy = snapshot(directory, root);
    if (copy.candidate !== candidate) return result("stale");
    if (!copy.entries.some(([file, hash]) => file === path && hash === sha256))
      return result("unreviewed");
    const lines = [];
    const code = await execute(node, root, path, lines);
    if (code === null) return result("interrupted");
    if (revision(directory) !== candidate || revision(root) !== candidate)
      return result("stale");
    const outcome = result(code === 0 ? "passed" : "failed", code);
    if (code !== 0 && lines.length) outcome.testLines = lines;
    return outcome;
  } catch {
    return result("invalid");
  } finally {
    if (root) {
      try {
        rmSync(root, { recursive: true, force: true });
      } catch {
        return result("cleanup-failed");
      }
    }
  }
}
