import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { boundaryDefect, fixtureProfiles, withFixture } from "./fixtures.mjs";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const tsc = fileURLToPath(import.meta.resolve("typescript/bin/tsc"));
export const scratch = (cwd) => join(cwd, ".probe-tmp");
function invoke(cwd, [tool, ...args], input = "") {
  const child = spawnSync(tool, args, {
    cwd,
    encoding: "utf8",
    input,
    timeout: 30000,
    killSignal: "SIGKILL",
    maxBuffer: 524288,
    env: {
      PATH: [
        ...(process.env.SDLC_SDK_PATH ?? "")
          .split(":")
          .filter((p) => p.startsWith("/")),
        "/usr/bin",
        "/bin",
        "/usr/local/bin",
        "/opt/homebrew/bin",
      ].join(":"),
      HOME: cwd,
      TMPDIR: scratch(cwd),
      LANG: "C",
      GOPATH: join(cwd, "cache"),
      GOCACHE: join(cwd, "build"),
      GOPROXY: "off",
      GOTOOLCHAIN: "local",
      GOSUMDB: "off",
      DOTNET_CLI_TELEMETRY_OPTOUT: "1",
      DOTNET_SKIP_FIRST_TIME_EXPERIENCE: "1",
      DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE: "1",
      DART_SUPPRESS_ANALYTICS: "true",
      CHECKPOINT_DISABLE: "1",
      TF_IN_AUTOMATION: "1",
      CARGO_NET_OFFLINE: "true",
    },
  });
  if (child.error || child.signal || child.status === null)
    return {
      state: "UNKNOWN",
      reason: child.error?.code === "ENOENT" ? "missing-tool" : "interrupted",
    };
  return {
    state: child.status === 0 ? "PASS" : "FAIL",
    stdout: child.stdout,
    diagnostics: child.stdout + "\n" + child.stderr,
  };
}
export async function inspectFixture(profile) {
  return withFixture(profile, (cwd, { tree }) => {
    const r = invoke(cwd, [process.execPath, cli, "architecture"]);
    const graph = r.state === "PASS" ? JSON.parse(r.stdout) : null;
    const pass =
      graph &&
      graph.families.length === 1 &&
      graph.families[0] === profile &&
      !graph.gaps.length &&
      !graph.missingTests.length &&
      graph.signals.tests > 0;
    return {
      profile,
      tree,
      structure: pass ? "PASS" : r.state === "UNKNOWN" ? "UNKNOWN" : "FAIL",
      authorized: false,
    };
  });
}

// Fixed smoke probes run only on fresh templates. No caller-supplied path or command.
const commands = {
  "js-ts": [
    [
      process.execPath,
      tsc,
      "--noEmit",
      "--strict",
      "--target",
      "es2024",
      "model.ts",
    ],
    [process.execPath, "--test", "model.test.ts"],
  ],
  python: [
    ["python3", "-I", "-m", "py_compile", "model.py"],
    ["python3", "-S", "test_model.py"],
  ],
  java: [
    ["javac", "Model.java", "ModelTest.java"],
    ["java", "-cp", ".", "ModelTest"],
  ],
  dart: [
    ["dart", "analyze", "."],
    ["dart", "model_test.dart"],
  ],
  c: [
    ["clang", "-Wall", "-Werror", "model.c", "model_test.c", "-o", "check"],
    ["./check"],
  ],
  cpp: [
    [
      "clang++",
      "-Wall",
      "-Werror",
      "model.cpp",
      "model_test.cpp",
      "-o",
      "check",
    ],
    ["./check"],
  ],
  go: [
    ["go", "build", "./..."],
    ["go", "test", "-count=1", "./..."],
  ],
  rust: [
    ["cargo", "check", "--offline"],
    ["cargo", "test", "--offline", "--test", "model"],
  ],
  csharp: [
    ["dotnet", "build", "Fixture.csproj", "--configfile", "NuGet.Config"],
    ["dotnet", "run", "--no-build", "--project", "Fixture.csproj"],
  ],
  sql: [
    ["sqlite3", "-batch", "-bail", ":memory:"],
    ["sqlite3", "-batch", "-bail", ":memory:"],
  ],
  terraform: [
    ["terraform", "validate"],
    ["terraform", "test", "-no-color"],
  ],
};
export function expectedFailure(profile, output) {
  const markers = {
    "js-ts": /ERR_ASSERTION/,
    python: /AssertionError/,
    c: /Boundary mismatch/,
    cpp: /Boundary mismatch/,
    csharp: /Boundary mismatch/,
    java: /java\.lang\.AssertionError/,
    dart: /Bad state: boundary/,
    go: /model_test\.go:\d+: boundary/,
    rust: /assertion .* failed/,
    sql: /CHECK constraint failed: boundary_matches\b/i,
    terraform: /Unexpected decision/,
  };
  return Object.hasOwn(markers, profile) && markers[profile].test(output);
}
export { boundaryDefect };
export async function probeFixture(profile, samples = 0) {
  if (![0, 20].includes(samples)) throw Error("Unsupported sample count");
  const inspection = await inspectFixture(profile);
  if (inspection.structure !== "PASS")
    return { ...inspection, runtime: "UNKNOWN", reason: "structure" };
  const steps = commands[profile];
  if (profile === "mql5") {
    const { driver, strategyCases, portableReport } =
      await import("./strategy-probe.mjs");
    return withFixture(profile, (cwd) => {
      mkdirSync(scratch(cwd), { mode: 0o700 });
      const portable = portableReport(
        invoke(
          cwd,
          ["python3", "-I", "-B", driver],
          JSON.stringify(strategyCases()),
        ),
      );
      return {
        ...inspection,
        portable,
        runtime: "UNKNOWN",
        reason: "isolated-platform-required",
      };
    });
  }
  if (!steps)
    return {
      ...inspection,
      runtime: "UNKNOWN",
      reason: "isolated-platform-required",
    };
  return withFixture(profile, (cwd, spec) => {
    if (spec.tree !== inspection.tree) throw Error("Fixture drift");
    mkdirSync(scratch(cwd), { mode: 0o700 });
    const result = exercise(
      inspection,
      spec,
      (cmd, input) => invoke(cwd, cmd, input),
      (name, data) => writeFileSync(join(cwd, name), data),
      steps,
    );
    if (!samples || result.runtime !== "PASS") return result;
    const input =
      profile === "sql"
        ? spec.files["model.sql"] + "\n" + spec.files["model_test.sql"]
        : "";
    const durationsUs = [];
    for (let i = 0; i < samples; i++) {
      const start = process.hrtime.bigint();
      const sample = invoke(cwd, steps[1], input);
      const elapsed = Number((process.hrtime.bigint() - start + 999n) / 1000n);
      if (
        sample.state !== "PASS" ||
        (profile === "sql" && sample.stdout.trim() !== "OTS tests passed: 4") ||
        (profile === "terraform" &&
          !/^Success! 4 passed, 0 failed\./m.test(sample.stdout))
      )
        return {
          ...inspection,
          runtime: "UNKNOWN",
          reason: "incomplete-performance-run",
        };
      durationsUs.push(elapsed);
    }
    return { ...result, durationsUs };
  });
}
export function exercise(
  inspection,
  spec,
  run,
  write,
  steps = commands[spec.profile],
) {
  const profile = spec.profile;
  if (
    !steps ||
    inspection.tree !== spec.tree ||
    inspection.profile !== profile ||
    inspection.structure !== "PASS"
  )
    throw Error("Invalid exercise");
  const files = { ...spec.files };
  const sql = profile === "sql";
  const test = steps[1];
  function execute(phase) {
    const build = run(steps[0], sql ? files["model.sql"] : "");
    if (build.state !== "PASS")
      return { runtime: build.state, reason: build.reason ?? "build" };
    const result = run(
      test,
      sql ? files["model.sql"] + "\n" + spec.files["model_test.sql"] : "",
    );
    if (
      sql &&
      result.state === "PASS" &&
      result.stdout?.trim() !== "OTS tests passed: " + spec.cases.length
    )
      return { runtime: "UNKNOWN", reason: "incomplete-sql-summary" };
    if (result.state === "UNKNOWN")
      return { runtime: "UNKNOWN", reason: result.reason };
    if (
      phase === "FAIL" &&
      result.state === "FAIL" &&
      !expectedFailure(profile, result.diagnostics)
    )
      return { runtime: "UNKNOWN", reason: "unrelated-error" };
    return result.state === phase
      ? { runtime: "PASS" }
      : {
          runtime: "FAIL",
          reason: phase === "PASS" ? "behavior" : "missed-defect",
        };
  }
  const normal = execute("PASS");
  if (normal.runtime !== "PASS") return { ...inspection, ...normal };
  const { name, original, broken } = boundaryDefect(spec.files);
  files[name] = broken;
  write(name, broken);
  const mutant = execute("FAIL");
  if (mutant.runtime !== "PASS") return { ...inspection, ...mutant };
  files[name] = original;
  write(name, original);
  const restored = execute("PASS");
  return {
    ...inspection,
    ...restored,
    ...(restored.runtime === "PASS"
      ? { observed: ["pass", "assertion", "pass"] }
      : {}),
  };
}
if (import.meta.main) {
  const [mode, ...selected] = process.argv.slice(2);
  if (
    !["--static", "--native"].includes(mode) ||
    selected.some((p) => !fixtureProfiles().includes(p)) ||
    new Set(selected).size !== selected.length
  )
    process.exitCode = 2;
  else
    for (const profile of selected.length ? selected : fixtureProfiles()) {
      const row = await (mode === "--native" ? probeFixture : inspectFixture)(
        profile,
      );
      console.log(JSON.stringify(row));
      if (row.structure !== "PASS" || (row.runtime && row.runtime !== "PASS"))
        process.exitCode = 1;
    }
}
