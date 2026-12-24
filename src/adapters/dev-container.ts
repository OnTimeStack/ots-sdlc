import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  opendirSync,
  readSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import {
  planContainer,
  ProfileIssue,
  type ModuleHints,
} from "../domain/dev-container.js";

const output = ".devcontainer.json";
const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false });
function reject(reason = "invalid-project-metadata"): never {
  throw new ProfileIssue(reason);
}
function available() {
  if (stat(output) || stat(".devcontainer")) reject("existing-configuration");
}
function entries(dir: string) {
  const result: string[] = [];
  const stream = opendirSync(dir);
  try {
    for (let entry; (entry = stream.readSync()); ) {
      if (result.length >= 1024) reject("scan-limit");
      result.push(entry.name);
    }
  } finally {
    stream.closeSync();
  }
  return result.sort();
}
function directory(path: string) {
  const s = stat(path);
  if (s?.isSymbolicLink()) reject("linked-metadata");
  return s?.isDirectory();
}
function optional(value: unknown) {
  if (value === undefined) return {};
  if (typeof value !== "string" || !value.trim()) reject();
  return { range: value.trim() };
}
function moduleAt(dir: string): ModuleHints {
  const names = entries(dir);
  const has = (...files: string[]) =>
    files.some((f) => {
      if (!names.includes(f)) return false;
      if (!stat(join(dir, f))?.isFile()) reject("unsafe-metadata");
      return true;
    });
  function read(file: string) {
    if (!has(file)) return "";
    const path = join(dir, file);
    const info = stat(path);
    if (
      !info?.isFile() ||
      info.nlink !== 1 ||
      realpathSync(path) !== resolve(path)
    )
      reject("unsafe-metadata");
    const fd = openSync(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const opened = fstatSync(fd);
      if (
        !opened.isFile() ||
        opened.dev !== info.dev ||
        opened.ino !== info.ino ||
        opened.nlink !== 1
      )
        reject();
      const bytes = Buffer.alloc(131073);
      let length = 0;
      while (length < bytes.length) {
        const count = readSync(fd, bytes, length, bytes.length - length, null);
        if (!count) break;
        length += count;
      }
      if (length === bytes.length) reject("metadata-too-large");
      const text = new TextDecoder("utf8", { fatal: true })
        .decode(bytes.subarray(0, length))
        .trim();
      return text || reject();
    } finally {
      closeSync(fd);
    }
  }
  const pins = (...files: string[]) => files.filter((f) => has(f)).map(read);
  const locks = (pairs: Record<string, string>) =>
    Object.keys(pairs)
      .filter((f) => has(f))
      .map((f) => pairs[f]!);
  const result: ModuleHints = {
    compose: has(
      "compose.yaml",
      "compose.yml",
      "docker-compose.yml",
      "docker-compose.yaml",
    ),
  };
  if (
    has(
      "pubspec.yaml",
      "bun.lock",
      "bun.lockb",
      "deno.json",
      "deno.jsonc",
      "composer.json",
      "Gemfile",
      "mix.exs",
      "Package.swift",
    )
  )
    reject("unsupported-toolchain");
  if (
    has(
      "package.json",
      ".nvmrc",
      ".node-version",
      "pnpm-lock.yaml",
      "yarn.lock",
      "package-lock.json",
      "npm-shrinkwrap.json",
    )
  ) {
    const pkg = JSON.parse(read("package.json") || "{}");
    if (!pkg || typeof pkg !== "object" || Array.isArray(pkg)) reject();
    if (
      pkg.engines !== undefined &&
      (!pkg.engines ||
        typeof pkg.engines !== "object" ||
        Array.isArray(pkg.engines))
    )
      reject();
    if (
      pkg.packageManager !== undefined &&
      typeof pkg.packageManager !== "string"
    )
      reject();
    const versions = pins(".nvmrc", ".node-version");
    if (pkg.volta?.node !== undefined) {
      if (typeof pkg.volta.node !== "string") reject();
      versions.push(pkg.volta.node);
    }
    result.node = {
      pins: versions.map((v) => v.replace(/^v/, "")),
      ...optional(pkg.engines?.node),
      ...(pkg.packageManager === undefined
        ? {}
        : { manager: pkg.packageManager }),
      locks: locks({
        "package-lock.json": "npm",
        "npm-shrinkwrap.json": "npm",
        "pnpm-lock.yaml": "pnpm",
        "yarn.lock": "yarn",
      }),
    };
  }
  if (
    has(
      "pyproject.toml",
      "requirements.txt",
      "setup.py",
      "Pipfile",
      "uv.lock",
      ".python-version",
    )
  ) {
    const toml = read("pyproject.toml");
    const ranges = toml
      .split("\n")
      .filter((line) => /^\s*requires-python\s*=/.test(line));
    if (ranges.length > 1) reject();
    const range = ranges[0]?.match(
      /^\s*requires-python\s*=\s*["']([^"']+)["']\s*(?:#.*)?$/,
    )?.[1];
    if (ranges.length && !range) reject();
    result.python = {
      pins: pins(".python-version"),
      ...optional(range),
      locks: locks({
        "uv.lock": "uv",
        "poetry.lock": "poetry",
        "Pipfile.lock": "pipenv",
      }),
    };
  }
  if (has("go.mod"))
    result.go = read("go.mod").match(/^go\s+([^\s]+)/m)?.[1] ?? "";
  if (has("Cargo.toml")) {
    if (has("rust-toolchain.toml") && has("rust-toolchain")) reject();
    const channel = has("rust-toolchain.toml")
      ? read("rust-toolchain.toml").match(
          /^\s*channel\s*=\s*["']([^"']+)["']/m,
        )?.[1]
      : read("rust-toolchain");
    if (channel === undefined) reject();
    result.rust = channel === "stable" ? "" : channel;
  }
  const maven = has("pom.xml"),
    gradle = has("build.gradle", "build.gradle.kts");
  if (maven || gradle || has(".java-version"))
    result.java = { version: read(".java-version"), maven, gradle };
  if (
    has("global.json") ||
    names.some((n) => /\.(?:csproj|fsproj|vbproj|sln|slnx)$/.test(n))
  ) {
    const version = has("global.json")
      ? JSON.parse(read("global.json")).sdk?.version
      : "";
    if (typeof version !== "string" || (has("global.json") && !version))
      reject();
    result.dotnet = version;
  }
  return result;
}

export function generateContainer(write: boolean) {
  available();
  const dirs = ["."];
  for (const dir of [
    "frontend",
    "backend",
    "client",
    "server",
    "web",
    "api",
    "apps",
    "packages",
    "services",
    "mobile",
  ]) {
    if (!directory(dir)) continue;
    dirs.push(dir);
    if (["apps", "packages", "services"].includes(dir)) {
      for (const name of entries(dir)) {
        if (
          name.startsWith(".") ||
          ["node_modules", "dist", "build", "target"].includes(name)
        )
          continue;
        const child = join(dir, name);
        if (directory(child)) dirs.push(child);
        if (dirs.length > 32) reject("scan-limit");
      }
    }
  }
  if (dirs.length > 32) reject("scan-limit");
  const plan = planContainer(dirs.map(moduleAt));
  if (write) {
    available();
    writeFileSync(output, JSON.stringify(plan.config, null, 2) + "\n", {
      flag: "wx",
      mode: 0o644,
    });
  }
  return { status: write ? "created" : "preview", file: output, ...plan };
}
