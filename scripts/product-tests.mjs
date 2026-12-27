// Run only on a disposable, unprivileged worker. Never in the policy verifier.
import { readFileSync, existsSync } from "node:fs";
import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
// This small runner is copied into CI without the core or its dependencies.
const supported = new Set([
  "js-ts",
  "python",
  "go",
  "rust",
  "java",
  "csharp",
  "dart",
  "c",
  "cpp",
  "sql",
  "terraform",
  "mql5",
]);
const standalone = {
  c: [
    ["clang", "-Wall", "-Werror", "model.c", "model_test.c", "-o", "ots-check"],
    ["./ots-check"],
  ],
  cpp: [
    [
      "clang++",
      "-Wall",
      "-Werror",
      "model.cpp",
      "model_test.cpp",
      "-o",
      "ots-check",
    ],
    ["./ots-check"],
  ],
  csharp: [
    [
      "dotnet",
      "build",
      "Fixture.csproj",
      "--configfile",
      "NuGet.Config",
      "-p:UseSharedCompilation=false",
      "--disable-build-servers",
    ],
    ["dotnet", "run", "--no-build", "--project", "Fixture.csproj"],
  ],
  java: [
    ["javac", "Model.java", "ModelTest.java"],
    ["java", "-ea", "-cp", ".", "ModelTest"],
  ],
  python: [["python3", "-B", "-S", "test_model.py"]],
  dart: [["dart", "model_test.dart"]],
  sql: [
    [
      "sqlite3",
      "-batch",
      "-bail",
      ":memory:",
      ".read model.sql",
      ".read model_test.sql",
    ],
  ],
};
function validProfiles(profiles) {
  return (
    Array.isArray(profiles) &&
    profiles.length > 0 &&
    profiles.every((p) => supported.has(p)) &&
    new Set(profiles).size === profiles.length
  );
}
const incomplete = {
  "js-ts": /^# (?:skipped|todo|fail|cancelled) [1-9]/m,
  python: /\b[1-9]\d* (?:skipped|xfailed|xpassed|failed|errors?|deselected)\b/i,
  rust: /\b[1-9]\d* (?:ignored|failed|filtered out)\b/,
  java: /(?:Failures|Errors|Skipped):\s*[1-9]/,
  csharp: /(?:Failed|Skipped):\s*[1-9]/,
  dart: /~[1-9]| -[1-9]/,
  sql: /unexpectedly succeeded|#\s*(?:skip|todo)\b|Result: (?:FAIL|NOTESTS)/i,
  terraform: /\.\.\.\s*(?:skip|fail)|[1-9]\d* (?:failed|skipped)/i,
  c: /Not Run|Skipped|Disabled|No tests were found/i,
};
incomplete.cpp = incomplete.c;
function goPassed(output) {
  const events = output
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line));
  return (
    !events.some((e) => ["skip", "fail"].includes(e.Action)) &&
    events.some(
      (e) => e.Action === "pass" && typeof e.Test === "string" && e.Test.length,
    )
  );
}
export function productTests(profiles, run = execute, drivers = []) {
  if (
    !validProfiles(profiles) ||
    !Array.isArray(drivers) ||
    new Set(drivers).size !== drivers.length ||
    drivers.some((p) => !profiles.includes(p) || !Object.hasOwn(standalone, p))
  )
    throw Error("Missing test profiles");
  if (
    profiles.includes("c") &&
    profiles.includes("cpp") &&
    !drivers.includes("c") &&
    !drivers.includes("cpp")
  )
    throw Error("Use separate native suites for C and C++");
  const steps = (...args) => {
    const result = run(...args);
    if (result.status !== 0 || result.signal || result.error)
      throw Error("Product check failed");
    return String(result.stdout);
  };
  for (const p of profiles) {
    if (drivers.includes(p)) {
      let last;
      for (const [tool, ...args] of standalone[p]) last = steps(tool, ...args);
      if (!/^OTS tests passed: [1-9]\d{0,8}\r?\n?$/.test(last))
        throw Error("Standalone assertion summary required");
      continue;
    }
    let output, pattern;
    switch (p) {
      case "js-ts":
        if (existsSync("package-lock.json"))
          steps("npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund");
        output = steps("node", "--test", "--test-reporter=tap");
        pattern = /^# pass [1-9]\d*$/m;
        const counts = [
          ...output.matchAll(
            /^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$/gm,
          ),
        ];
        if (
          counts.length !== 6 ||
          new Set(counts.map((m) => m[1])).size !== 6 ||
          counts.find((m) => m[1] === "tests")[2] !==
            counts.find((m) => m[1] === "pass")[2]
        )
          throw Error("Incomplete TAP report");
        break;
      case "python":
        output = steps("python3", "-m", "pytest", "-q");
        pattern = /\b[1-9]\d* passed\b/;
        break;
      case "go":
        output = steps("go", "test", "-count=1", "-json", "./...");
        if (!goPassed(output)) throw Error("Incomplete Go test suite");
        pattern = /./;
        break;
      case "rust":
        output = steps("cargo", "test", "--locked");
        pattern = /test result: ok\. [1-9]\d* passed/;
        break;
      case "java":
        output = steps("mvn", "-B", "--no-transfer-progress", "test");
        pattern = /Tests run: [1-9]\d*, Failures: 0, Errors: 0, Skipped: 0/;
        break;
      case "csharp":
        output = steps("dotnet", "test", "--nologo");
        pattern = /Passed:\s+[1-9]\d*/;
        break;
      case "dart":
        output = steps(
          existsSync("pubspec.yaml") &&
            /sdk:\s*flutter\b/.test(readFileSync("pubspec.yaml", "utf8"))
            ? "flutter"
            : "dart",
          "test",
          "-r",
          "expanded",
        );
        output = output.replace(/\x1b\[[0-9;]*m/g, "");
        pattern = /^\d+:\d+(?::\d+)? \+[1-9]\d*: All tests passed!\s*$/m;
        break;
      case "c":
      case "cpp":
        {
          // A reused build can miss edits within the filesystem timestamp resolution.
          const build = mkdtempSync(join(tmpdir(), "ots-cmake-"));
          try {
            steps("cmake", "-S", ".", "-B", build);
            steps("cmake", "--build", build);
            output = steps("ctest", "--test-dir", build, "--no-tests=error");
          } finally {
            rmSync(build, { recursive: true, force: true });
          }
        }
        pattern = /100% tests passed, 0 tests failed out of [1-9]\d*/;
        break;
      case "sql":
        output = steps("pg_prove", "--recurse", "tests");
        pattern = /Tests=[1-9]\d*\b/;
        if (!/Result: PASS/.test(output)) throw Error("Incomplete SQL suite");
        break;
      case "terraform":
        steps("terraform", "init", "-backend=false", "-input=false");
        output = steps("terraform", "test", "-no-color");
        pattern = /Success! [1-9]\d* passed, 0 failed/;
        break;
      case "mql5":
        throw Error("Independent supervised Strategy Tester evidence required");
      default:
        throw Error("Unrecognized profile");
    }
    if (!pattern.test(output) || incomplete[p]?.test(output))
      throw Error("No passing native test observed");
  }
  return profiles.length;
}
export function execute(tool, ...args) {
  const { PATH, HOME, RUNNER_TEMP } = process.env;
  return spawnSync(tool, args, {
    encoding: "utf8",
    timeout: 120000,
    maxBuffer: 8388608,
    env: {
      PATH,
      HOME,
      TMPDIR: RUNNER_TEMP,
      CI: "true",
      LANG: "C.UTF-8",
      DOTNET_CLI_TELEMETRY_OPTOUT: "1",
      CHECKPOINT_DISABLE: "1",
      DART_SUPPRESS_ANALYTICS: "true",
    },
  });
}
// Only independent check publishers configured outside the pull request may supply results.
export function externalChecks(profiles, apps, sha, lookup) {
  return publishedChecks(profiles, apps, sha, lookup, "native");
}
export function qualityChecks(profiles, app, sha, lookup) {
  return profileChecks(profiles, app, sha, lookup, "quality");
}
export function securityChecks(profiles, app, sha, lookup) {
  return profileChecks(profiles, app, sha, lookup, "security");
}
function profileChecks(profiles, app, sha, lookup, kind) {
  if (!validProfiles(profiles)) throw Error("Invalid check scope");
  return publishedChecks(
    profiles,
    Object.fromEntries(profiles.map((p) => [p, app])),
    sha,
    lookup,
    kind,
  );
}
function publishedChecks(profiles, apps, sha, lookup, kind) {
  if (
    !validProfiles(profiles) ||
    !apps ||
    typeof apps !== "object" ||
    Array.isArray(apps) ||
    !/^[0-9a-f]{40}$/.test(sha)
  )
    throw Error();
  const selected = Object.keys(apps);
  if (profiles.includes("mql5") && !selected.includes("mql5"))
    throw Error("Missing supervised check");
  for (const p of selected) {
    const id = apps[p];
    if (
      !profiles.includes(p) ||
      !Number.isSafeInteger(id) ||
      id <= 0 ||
      id === 15368
    )
      throw Error();
    const name = "OTS " + kind + " " + p;
    const page = lookup(name, id);
    if (
      page.total_count !== 1 ||
      !Array.isArray(page.check_runs) ||
      page.check_runs.length !== 1
    )
      throw Error();
    const [r] = page.check_runs;
    if (
      r.app?.id !== id ||
      r.name !== name ||
      r.head_sha !== sha ||
      r.status !== "completed" ||
      r.conclusion !== "success"
    )
      throw Error();
  }
  return selected;
}
if (import.meta.main) {
  try {
    const plan = JSON.parse(
      readFileSync(
        new URL("../../docs/engineering.json", import.meta.url),
        "utf8",
      ),
    );
    const profiles = plan.profiles.map((p) => p.profile);
    if (
      !profiles.length ||
      new Set(profiles).size !== profiles.length ||
      !validProfiles(profiles)
    )
      throw Error();
    if (
      process.argv.length !== 2 &&
      !(process.argv.length === 3 && process.argv[2] === "--inspect")
    )
      throw Error();
    if (process.argv[2] === "--inspect") {
      const {
        GITHUB_SHA: sha,
        GITHUB_REPOSITORY: repo,
        OTS_NATIVE_APPS: apps,
        GITHUB_OUTPUT: output,
      } = process.env;
      if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw Error();
      const lookup = (name, id) =>
        JSON.parse(
          execFileSync(
            "gh",
            [
              "api",
              "--hostname",
              "github.com",
              "repos/" +
                repo +
                "/commits/" +
                sha +
                "/check-runs?" +
                new URLSearchParams({
                  check_name: name,
                  app_id: String(id),
                  filter: "all",
                }),
            ],
            {
              encoding: "utf8",
              timeout: 30000,
              stdio: ["ignore", "pipe", "pipe"],
            },
          ),
        );
      const external = externalChecks(
        profiles,
        JSON.parse(apps || "{}"),
        sha,
        lookup,
      );
      const quality = process.env.OTS_QUALITY_APP;
      if (!quality || !/^[1-9][0-9]*$/.test(quality))
        throw Error("Missing protected quality publisher");
      qualityChecks(profiles, Number(quality), sha, lookup);
      securityChecks(profiles, Number(quality), sha, lookup);
      appendFileSync(output, "external=" + JSON.stringify(external) + "\n");
    } else {
      const external = JSON.parse(process.env.OTS_OBSERVED_PROFILES);
      if (
        !Array.isArray(external) ||
        external.length !== new Set(external).size ||
        external.some((p) => !profiles.includes(p))
      )
        throw Error();
      const local = profiles.filter((p) => !external.includes(p));
      const drivers = JSON.parse(process.env.OTS_STANDALONE_PROFILES || "[]");
      if (!Array.isArray(drivers) || drivers.some((p) => !local.includes(p)))
        throw Error();
      if (local.length) productTests(local, execute, drivers);
      console.log(
        "Local profiles",
        local.length,
        "independent checks",
        external.length,
      );
    }
  } catch {
    console.error(
      "Native suite or protected security or quality results missing or failed. Check OTS_QUALITY_APP and the isolated worker.",
    );
    process.exitCode = 1;
  }
}
