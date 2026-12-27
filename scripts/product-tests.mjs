// Run only on a disposable, unprivileged worker. Never in the policy verifier.
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync, existsSync, realpathSync, lstatSync } from "node:fs";
import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
// This small runner is copied into CI without the core or its dependencies.
export const supported = new Set([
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
const standaloneEntry = {
  c: "model_test.c",
  cpp: "model_test.cpp",
  python: "test_model.py",
  dart: "model_test.dart",
  java: "ModelTest.java",
  csharp: "ModelTest.cs",
  sql: "model_test.sql",
};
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
function goCount(output) {
  const events = output
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line));
  if (events.some((e) => ["skip", "fail"].includes(e.Action)))
    throw Error("Incomplete Go test suite");
  return new Set(
    events
      .filter(
        (e) =>
          e.Action === "pass" && typeof e.Test === "string" && e.Test.length,
      )
      .map((e) => JSON.stringify([e.Package, e.Test])),
  ).size;
}

const counts = {
  "js-ts": /^# pass (\d+)$/gm,
  python: /\b(\d+) passed\b/g,
  rust: /test result: ok\. (\d+) passed/g,
  java: /Tests run: (\d+), Failures: 0, Errors: 0, Skipped: 0/g,
  csharp: /Passed:\s+(\d+)\b/g,
  dart: /^\d+:\d+(?::\d+)? \+(\d+): All tests passed!\s*$/gm,
  c: /100% tests passed, 0 tests failed out of (\d+)\b/g,
  sql: /Tests=(\d+)\b/g,
  terraform: /Success! (\d+) passed, 0 failed\b/g,
};
counts.cpp = counts.c;
function observed(profile, output) {
  if (profile === "go") return goCount(output);
  if (incomplete[profile]?.test(output)) throw Error("Incomplete test run");
  const values = Array.from(output.matchAll(counts[profile]), (m) =>
    Number(m[1]),
  );
  if (profile === "rust" || profile === "csharp")
    return values.reduce((n, value) => n + value, 0);
  // Maven prints per-class counts and then a total. Never add them together.
  if (profile === "java") return values.at(-1);
  return values.length === 1 ? values[0] : 0;
}
function positive(n) {
  return Number.isSafeInteger(n) && n > 0 && n <= 999999999;
}
function parseSummary(text) {
  const found =
    typeof text === "string" &&
    /^OTS tests passed: ([1-9]\d{0,8})\r?\n?$/.exec(text);
  if (!found) throw Error("Positive test count required");
  return Number(found[1]);
}
function nativeSuites(profiles, run, drivers, entries = []) {
  const results = [];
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
      results.push(parseSummary(last));
      continue;
    }
    let output;
    switch (p) {
      case "js-ts":
        if (existsSync("package-lock.json"))
          steps("npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund");
        output = steps(
          "node",
          "--test",
          "--test-reporter=tap",
          ...entries.map((name) => "./" + name),
        );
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
        break;
      case "go":
        output = steps("go", "test", "-count=1", "-json", "./...");
        break;
      case "rust":
        output = steps("cargo", "test", "--locked");
        break;
      case "java":
        output = steps("mvn", "-B", "--no-transfer-progress", "test");
        break;
      case "csharp":
        output = steps("dotnet", "test", "--nologo");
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
        break;
      case "sql":
        output = steps("pg_prove", "--recurse", "tests");
        if (!/Result: PASS/.test(output)) throw Error("Incomplete SQL suite");
        break;
      case "terraform":
        steps("terraform", "init", "-backend=false", "-input=false");
        output = steps("terraform", "test", "-no-color");
        break;
      case "mql5":
        throw Error("Independent supervised Strategy Tester evidence required");
      default:
        throw Error("Unrecognized profile");
    }
    const passed = observed(p, output);
    if (!positive(passed)) throw Error("No passing native test observed");
    results.push(passed);
  }
  return results;
}
export function productTests(profiles, run = execute, drivers = []) {
  return nativeSuites(profiles, run, drivers).length;
}

function safeEntries(files) {
  return (
    Array.isArray(files) &&
    files.length > 0 &&
    files.length <= 512 &&
    new Set(files).size === files.length &&
    files.every(
      (f) =>
        typeof f === "string" &&
        f.length <= 200 &&
        /^[\w@][\w@.+-]*(?:\/[\w@][\w@.+-]*)*$/.test(f),
    )
  );
}

// Construct the matrix on the inspection worker. The candidate supplies data,
// never a command, threshold, routing choice or check publisher.
export function executionMatrix(
  profiles,
  inventory,
  sha,
  {
    apps = {},
    drivers = [],
    floors = {},
    lookup,
    mode: policy = "hardened",
    supervised,
    repository,
    supervisorKey,
  },
) {
  if (
    !validProfiles(profiles) ||
    !inventory ||
    typeof inventory !== "object" ||
    Array.isArray(inventory) ||
    Object.keys(inventory).length !== profiles.length ||
    !floors ||
    typeof floors !== "object" ||
    Array.isArray(floors) ||
    Object.entries(floors).some(
      ([p, n]) => !profiles.includes(p) || !positive(n),
    ) ||
    !Array.isArray(drivers) ||
    new Set(drivers).size !== drivers.length ||
    drivers.some((p) => !profiles.includes(p) || !Object.hasOwn(standalone, p))
  )
    throw Error("Invalid product scope");
  const observations = new Map();
  if (
    !["standard", "hardened"].includes(policy) ||
    typeof sha !== "string" ||
    !/^[a-f0-9]{40}$/.test(sha)
  )
    throw Error("Invalid governance scope");
  const standard = policy === "standard";
  const requiresSupervisor = standard && profiles.includes("mql5");
  if (
    standard &&
    (!apps ||
      typeof apps !== "object" ||
      Array.isArray(apps) ||
      Object.keys(apps).length)
  )
    throw Error("Conflicting publishers");
  if (
    requiresSupervisor
      ? !supervised ||
        supervised.profile !== "mql5" ||
        supervised.sha !== sha ||
        !positive(supervised.passed) ||
        typeof supervised.receipt !== "string" ||
        !/^[a-f0-9]{64}$/.test(supervised.receipt)
      : supervised !== undefined
  )
    throw Error("Check the protected supervisor observation");
  if (requiresSupervisor) {
    const key = createPublicKey(supervisorKey);
    const message = JSON.stringify([
      "ots-mql5-v1",
      repository,
      sha,
      supervised.passed,
      supervised.receipt,
    ]);
    if (
      !repository ||
      key.asymmetricKeyType !== "ed25519" ||
      !verify(
        null,
        Buffer.from(message),
        key,
        Buffer.from(supervised.signature, "base64"),
      )
    )
      throw Error("Unverified supervision");
  }
  const external = standard
    ? []
    : publishedChecks(profiles, apps, sha, lookup, "native", observations);
  const native = profiles.filter(
    (p) => !external.includes(p) && !drivers.includes(p),
  );
  if (native.includes("c") && native.includes("cpp"))
    throw Error("Separate C and C++ suites required");
  return profiles.map((profile) => {
    const files = inventory[profile];
    if (!safeEntries(files)) throw Error("Missing test inventory");
    const minimum = Math.max(files.length, floors[profile] ?? 1);
    const mode =
      requiresSupervisor && profile === "mql5"
        ? "supervised"
        : external.includes(profile)
          ? "external"
          : drivers.includes(profile)
            ? "standalone"
            : "native";
    const job = {
      profile,
      sha,
      minimum,
      ...(standard ? { standard: true } : {}),
      mode,
      entries: mode === "native" && profile === "js-ts" ? files : [],
    };
    if (mode === "supervised") {
      if (supervised.passed < minimum) throw Error("Partial supervision");
      job.passed = supervised.passed;
      job.receipt = supervised.receipt;
    }
    if (mode === "external") {
      if (drivers.includes(profile)) throw Error("Conflicting product drivers");
      job.passed = observations.get("OTS native " + profile);
      if (job.passed < minimum) throw Error("Partial protected result");
    }
    if (
      mode === "standalone" &&
      (files.length !== 1 || files[0] !== standaloneEntry[profile])
    )
      throw Error("Standalone driver covers one entry");
    return job;
  });
}

export function runJob(job, sha, run = execute) {
  const { profile, minimum, mode, entries } = job;
  if (
    !supported.has(profile) ||
    !positive(minimum) ||
    typeof sha !== "string" ||
    !/^[a-f0-9]{40}$/.test(sha) ||
    job.sha !== sha ||
    !["external", "native", "standalone", "supervised"].includes(mode) ||
    (mode === "supervised" &&
      (job.standard !== true ||
        profile !== "mql5" ||
        typeof job.receipt !== "string" ||
        !/^[a-f0-9]{64}$/.test(job.receipt))) ||
    (mode === "external" && job.standard !== undefined) ||
    !Array.isArray(entries) ||
    (mode === "native" && profile === "js-ts"
      ? !safeEntries(entries) ||
        entries.some((f) => !/\.[cm]?[jt]sx?$/.test(f)) ||
        entries.length > minimum
      : entries.length !== 0)
  )
    throw Error("Invalid product job");
  const passed =
    mode === "external" || mode === "supervised"
      ? job.passed
      : nativeSuites(
          [profile],
          run,
          mode === "standalone" ? [profile] : [],
          entries,
        )[0];
  if (!positive(passed) || passed < minimum)
    throw Error("Product suite below minimum");
  return { profile, sha, mode, minimum, passed };
}
// A browser or integration suite may need a harness instead of the native
// file runner. Only a protected setting can select a reviewed base adapter.
export function reviewedSuite(job, sha, pin, file, body, run = execute) {
  const { profile, mode, entries, minimum } = job;
  if (
    !supported.has(profile) ||
    profile === "mql5" ||
    mode !== "native" ||
    job.standard !== true ||
    !/^[a-f0-9]{40}$/.test(sha) ||
    job.sha !== sha ||
    !positive(minimum) ||
    !Array.isArray(entries) ||
    (profile === "js-ts"
      ? !safeEntries(entries) || entries.length > minimum
      : entries.length !== 0) ||
    typeof pin !== "string" ||
    createHash("sha256").update(body).digest("hex") !== pin
  )
    throw Error("Untrusted suite configuration");
  const result = run(process.execPath, file, JSON.stringify(job));
  if (result.status !== 0 || result.signal || result.error)
    throw Error("Product suite failed");
  const passed = parseSummary(String(result.stdout));
  if (passed < minimum) throw Error("Product suite below minimum");
  return { profile, sha, mode, minimum, passed };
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
function publishedChecks(
  profiles,
  apps,
  sha,
  lookup,
  kind,
  observations = new Map(),
) {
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
    if (kind === "native")
      observations.set(name, parseSummary(r.output?.summary));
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
// A deployment can only use its own installation, even if it knows another App ID.
export function ownerPublisher(page, owner, id) {
  if (
    !/^[1-9]\d*$/.test(id) ||
    !Number.isSafeInteger(Number(id)) ||
    page?.check_runs?.length !== 1 ||
    page.check_runs[0].app?.owner?.id !== Number(id) ||
    page.check_runs[0].app.owner.login?.toLowerCase() !== owner.toLowerCase()
  )
    throw Error("Untrusted publisher owner");
  return page;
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
      const policy = process.env.OTS_GOVERNANCE_MODE || "hardened";
      const lookup = (name, id) =>
        ownerPublisher(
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
          ),
          repo.split("/")[0],
          process.env.GITHUB_REPOSITORY_OWNER_ID,
        );
      const quality = process.env.OTS_QUALITY_APP;
      if (policy === "standard" && quality)
        throw Error("Conflicting quality publisher");
      const jobs = executionMatrix(
        profiles,
        JSON.parse(process.env.OTS_TEST_INVENTORY),
        sha,
        {
          mode: policy,
          repository: repo,
          supervisorKey: process.env.OTS_MQL5_SUPERVISOR_KEY,
          supervised: process.env.OTS_MQL5_OBSERVATION
            ? JSON.parse(process.env.OTS_MQL5_OBSERVATION)
            : undefined,
          apps: JSON.parse(apps || "{}"),
          drivers: JSON.parse(process.env.OTS_STANDALONE_PROFILES || "[]"),
          floors: JSON.parse(process.env.OTS_TEST_FLOORS || "{}"),
          lookup,
        },
      );
      if (policy === "hardened") {
        if (!quality || !/^[1-9][0-9]*$/.test(quality))
          throw Error("Missing protected quality publisher");
        qualityChecks(profiles, Number(quality), sha, lookup);
        securityChecks(profiles, Number(quality), sha, lookup);
      }
      appendFileSync(output, "mode=" + policy + "\n");
      appendFileSync(output, "jobs=" + JSON.stringify(jobs) + "\n");
    } else {
      const job = JSON.parse(process.env.OTS_PRODUCT_JOB);
      if (!profiles.includes(job.profile)) throw Error();
      const pins = JSON.parse(process.env.OTS_SUITE_PINS || "{}");
      if (
        !pins ||
        Array.isArray(pins) ||
        typeof pins !== "object" ||
        Object.keys(pins).some((p) => !profiles.includes(p))
      )
        throw Error();
      const sha = process.env.GITHUB_SHA;
      if (Object.hasOwn(pins, job.profile)) {
        const file = join(
          import.meta.dirname,
          "../ots-standard",
          job.profile + ".suite.mjs",
        );
        const other = resolve(
          ".github/ots-standard",
          job.profile + ".suite.mjs",
        );
        for (const path of [file, other]) {
          if (
            realpathSync(path) !== path ||
            !lstatSync(path).isFile() ||
            lstatSync(path).size > 524288
          )
            throw Error();
        }
        if (
          execFileSync("git", ["rev-parse", "HEAD"], {
            encoding: "utf8",
          }).trim() !== sha
        )
          throw Error();
        const body = readFileSync(file);
        if (!body.equals(readFileSync(other))) throw Error();
        console.log(
          JSON.stringify(
            reviewedSuite(job, sha, pins[job.profile], file, body),
          ),
        );
      } else console.log(JSON.stringify(runJob(job, sha)));
    }
  } catch {
    console.error(
      "Check governance mode, protected observations, publisher ownership and native test results.",
    );
    process.exitCode = 1;
  }
}
