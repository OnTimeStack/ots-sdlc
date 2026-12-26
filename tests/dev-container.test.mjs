import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  readFileSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  existsSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const read = (name) => readFileSync(name, "utf8");
const config = JSON.parse(read(".devcontainer/devcontainer.json"));

describe("Dev Container", () => {
  it("P27-01 Given the repository runtime pin, when resolving the Linux image, then its exact tag and digest are required", () => {
    // Given
    const version = read(".nvmrc").trim();
    // When
    const match = /^node:([0-9.]+)-bookworm@sha256:[a-f0-9]{64}$/.exec(
      config.image,
    );
    // Then
    assert.equal(match?.[1], version);
  });
  it("P27-02 Given a writable checkout, when starting the profile, then both build directories are isolated before non-root setup", () => {
    // Given
    const root = config.workspaceFolder;
    // When
    const mounts = config.runArgs;
    // Then
    assert.equal(
      config.workspaceMount,
      "type=bind,source=${localWorkspaceFolder},target=" + root,
    );
    assert.deepEqual(mounts, [
      "--tmpfs",
      root + "/node_modules:rw,exec,nosuid,nodev,mode=1777,size=512m",
      "--tmpfs",
      root + "/dist:rw,noexec,nosuid,nodev,mode=1777,size=128m",
    ]);
    assert.equal(config.containerUser, "node");
    assert.equal(config.remoteUser, "node");
    assert.deepEqual(config.postStartCommand, [
      "node",
      ".devcontainer/setup.mjs",
    ]);
    assert.equal(config.waitFor, "postStartCommand");
  });
  it("P27-03 Given missing mounts, when setup runs, then it refuses before touching dependencies", () => {
    // Given
    const script = resolve(config.postStartCommand[1]);
    // When
    const result = spawnSync(process.execPath, [script], {
      cwd: tmpdir(),
      encoding: "utf8",
      env: {},
    });
    // Then
    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /Expected an isolated tmpfs mount at node_modules/,
    );
    assert.equal(result.stdout, "");
  });
});

function project(t, files) {
  const cwd = mkdtempSync(join(tmpdir(), "consumer space "));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(files)) {
    const path = join(cwd, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body);
  }
  const output = join(cwd, ".devcontainer.json");
  const run = (...args) =>
    spawnSync(
      process.execPath,
      [resolve("dist/cli.js"), "devcontainer", ...args],
      { cwd, encoding: "utf8", timeout: 5000 },
    );
  return { cwd, output, run };
}
describe("Consumer Dev Containers", () => {
  it("P27-04 Given a pinned Node consumer, when previewing, then describe its pnpm runtime without writing", (t) => {
    // Given
    const { run, output } = project(t, {
      "package.json": JSON.stringify({
        engines: { node: ">=22 <25" },
        packageManager: "pnpm@10.4.1",
      }),
      ".nvmrc": "v22.14.0",
      "pnpm-lock.yaml": "",
    });
    // When
    const result = run();
    // Then
    assert.equal(result.status, 0);
    const data = JSON.parse(result.stdout);
    assert.equal(data.status, "preview");
    const node =
      data.config.features["ghcr.io/devcontainers/features/node:2.1.2"];
    assert.equal(node.version, "22.14.0");
    assert.equal(node.pnpmVersion, "10.4.1");
    assert(!existsSync(output));
  });
  it("P27-05 Given mixed services and existing Compose, when creating a profile, then write only the reviewed runtime configuration", (t) => {
    // Given
    const { run, output } = project(t, {
      "apps/ui/package.json": "{}",
      "services/api/pyproject.toml":
        '[project]\nrequires-python = ">=3.11, <3.13"',
      "services/api/.python-version": "3.12.4",
      "services/api/uv.lock": "",
      "compose.yml": "private-placeholder",
    });
    const preview = JSON.parse(run().stdout);
    // When
    const result = run("--write");
    // Then
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(read(output)), preview.config);
    assert.deepEqual(preview.runtimes, ["node", "python"]);
    assert.equal(
      preview.config.features["ghcr.io/devcontainers/features/python:1.8.2"]
        .version,
      "3.12.4",
    );
    assert.ok(preview.warnings.includes("review-compose-services"));
    assert.deepEqual(preview.tools, ["uv"]);
    assert.doesNotMatch(
      result.stdout,
      /private-placeholder|postCreateCommand|dockerComposeFile/,
    );
  });
  it("P27-06 Given several compiled languages, when discovering the checkout, then combine the compatible runtimes in fixed order", (t) => {
    // Given
    const { run } = project(t, {
      "go.mod": "module example\ngo 1.24.1",
      "Cargo.toml": "",
      "rust-toolchain.toml": '[toolchain]\nchannel = "1.84.1"',
      "pom.xml": "",
      ".java-version": "21",
      "global.json": '{"sdk":{"version":"8.0.404"}}',
    });
    // When
    const data = JSON.parse(run().stdout);
    // Then
    assert.deepEqual(data.runtimes, ["go", "rust", "java", "dotnet"]);
    assert.match(data.dockerfile, /gopls@v0\.25\.0/);
    assert.doesNotMatch(data.dockerfile, /go_legacy/);
    assert.deepEqual(
      Object.values(data.config.features).map((f) => f.version),
      ["1.24.1", "1.84.1", "21", "8.0.404"],
    );
    assert.equal(
      data.config.features["ghcr.io/devcontainers/features/java:1.8.3"]
        .installMaven,
      true,
    );
  });
  it("P27-19 Given a legacy Go project, when generating its environment, then isolate pinned tools and preserve its compiler", (t) => {
    // Given
    const { cwd, run, output } = project(t, {
      "go.mod": "module example\ngo 1.20\n",
    });
    // When
    const result = run("--write");
    // Then
    assert.equal(result.status, 0);
    const config = JSON.parse(read(output));
    assert.deepEqual(config.features["ghcr.io/devcontainers/features/go:1.4.1"], {
      version: "1.20",
      installGoTools: false,
    });
    const recipe = read(join(cwd, config.build.dockerfile));
    assert.match(recipe, /^FROM golang:[0-9.]+-bookworm@sha256:[a-f0-9]{64} AS go_tools/m);
    assert.match(recipe, /COPY --from=go_tools \/opt\/go-tools\/ \/usr\/local\/bin\//);
    assert.doesNotMatch(recipe, /@latest|\|\| true/);
    assert.match(recipe, /GOTOOLCHAIN=local/);
    assert.deepEqual(recipe.match(/gopls@v[0-9.]+/g), ["gopls@v0.15.3"]);
    assert.deepEqual(recipe.match(/dlv@v[0-9.]+/g), ["dlv@v1.22.1"]);
    assert(!read(join(cwd, "go.mod")).includes("toolchain"));
  });
  it("P27-07 Given an existing root configuration, when writing, then preserve its exact bytes", (t) => {
    // Given
    const { run, output } = project(t, {
      "package.json": "{}",
      ".devcontainer.json": "original",
    });
    // When
    const result = run("--write");
    // Then
    assert.equal(result.status, 2);
    assert.equal(read(output), "original");
  });
  it("P27-08 Given an existing named profile, when writing, then refuse a shadowing configuration", (t) => {
    // Given
    const { run, output } = project(t, {
      "package.json": "{}",
      ".devcontainer/custom/devcontainer.json": "{}",
    });
    // When
    const result = run("--write");
    // Then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /existing-configuration/);
    assert(!existsSync(output));
  });
  it("P27-09 Given incompatible project versions, when generating, then refuse a partial environment", (t) => {
    // Given
    const { run, output } = project(t, {
      "frontend/package.json": "{}",
      "frontend/.nvmrc": "22",
      "backend/package.json": '{"engines":{"node":"^24.0.0"}}',
    });
    // When
    const result = run("--write");
    // Then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /conflicting-or-unsupported-version/);
    assert(!existsSync(output));
  });
  it("P27-10 Given competing lockfiles in one module, when generating, then require a manager decision", (t) => {
    // Given
    const { run, output } = project(t, {
      "package.json": "{}",
      "yarn.lock": "",
      "package-lock.json": "",
    });
    // When
    const result = run("--write");
    // Then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /conflicting-package-managers/);
    assert(!existsSync(output));
  });
  it("P27-11 Given injected version text, when generating, then reject without reflecting input", (t) => {
    // Given
    const { run, output } = project(t, {
      "package.json": "{}",
      ".nvmrc": "24; echo PRIVATE_MARKER",
    });
    // When
    const result = run("--write");
    // Then
    assert.equal(result.status, 2);
    assert.doesNotMatch(result.stdout + result.stderr, /PRIVATE_MARKER/);
    assert(!existsSync(output));
  });
  it("P27-12 Given a linked module, when discovering, then refuse to traverse it", (t) => {
    // Given
    const { run, output, cwd } = project(t, { "hidden/package.json": "{}" });
    symlinkSync(join(cwd, "hidden"), join(cwd, "api"), "junction");
    // When
    const result = run("--write");
    // Then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /linked-metadata/);
    assert(!existsSync(output));
  });
  it("P27-13 Given only unrecognized files, when creating, then leave the project unchanged", (t) => {
    // Given
    const { run, output } = project(t, {
      "README.md": "example",
      ".env": "PRIVATE_MARKER",
    });
    // When
    const result = run("--write");
    // Then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /unknown-stack/);
    assert(!existsSync(output));
  });
  it("P27-14 Given a root runtime pin and nested requirements, when selecting a toolchain, then keep the compatible exact version", (t) => {
    // Given
    const { run } = project(t, {
      ".nvmrc": "22.14.0",
      "packages/app/package.json": '{"engines":{"node":"^22.0.0"}}',
    });
    // When
    const data = JSON.parse(run().stdout);
    // Then
    assert.equal(
      data.config.features["ghcr.io/devcontainers/features/node:2.1.2"].version,
      "22.14.0",
    );
  });
  it("P27-15 Given a Flutter client alongside Node, when generating, then include both runtimes", (t) => {
    // Given
    const { run, output } = project(t, {
      "package.json": "{}",
      "mobile/pubspec.yaml":
        "name: sample\ndependencies:\n  flutter:\n    sdk: flutter",
    });
    // When
    const result = run("--write");
    // Then
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout).runtimes, [
      "node",
      "dart",
      "flutter",
    ]);
    assert(existsSync(output));
  });
  it("P27-16 Given a large manifest, when scanning, then enforce the read limit", (t) => {
    // Given
    const { run, output } = project(t, {
      "package.json": " ".repeat(131072) + "{}",
    });
    // When
    const result = run("--write");
    // Then
    assert.match(result.stderr, /metadata-too-large/);
    assert(!existsSync(output));
  });
  it("P27-17 Given a linked lockfile, when selecting the package manager, then reject the indirect input", (t) => {
    // Given
    const { run, cwd, output } = project(t, {
      "package.json": "{}",
      "hidden/lock": "{}",
    });
    symlinkSync(join(cwd, "hidden"), join(cwd, "yarn.lock"), "junction");
    // When
    const result = run("--write");
    // Then
    assert.match(result.stderr, /unsafe-metadata/);
    assert(!existsSync(output));
  });
  it("P27-18 Given a package with lifecycle commands, when generating a consumer file, then never run or embed those commands", (t) => {
    // Given
    const { run, cwd, output } = project(t, {
      "package.json": JSON.stringify({
        scripts: { postinstall: "touch PRIVATE_MARKER" },
      }),
    });
    // When
    const result = run("--write");
    // Then
    assert.equal(result.status, 0);
    assert(!existsSync(join(cwd, "PRIVATE_MARKER")));
    assert.deepEqual(Object.keys(JSON.parse(read(output))).sort(), [
      "features",
      "image",
      "name",
      "remoteUser",
    ]);
    assert.doesNotMatch(read(output), /PRIVATE_MARKER/);
  });
});
