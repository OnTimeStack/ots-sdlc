// Trusted Standard runner. No status lookup and no commands from the proposed tree.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";

const controls = ["secrets", "dependencies", "static", "behavior"];
const count = (n) => Number.isSafeInteger(n) && n > 0 && n <= 1e9;
const rate = (n) => count(n) && n <= 10000;
const pin = (s) => typeof s === "string" && /^[a-f0-9]{40}$/.test(s);
const unit = (p) =>
  ["mql5", "sql", "terraform"].includes(p)
    ? "scenarios"
    : p === "go"
      ? "statements"
      : "lines";
const profiles = new Set([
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
function check(ok) {
  if (!ok) throw Error("Missing, failed or inconsistent Standard evidence");
}
export function assess(scope, limits, result) {
  const { profile, sha, repository, run, receipt } = scope;
  check(
    profiles.has(profile) &&
      pin(sha) &&
      typeof run === "string" &&
      run.length > 0 &&
      typeof repository === "string" &&
      /^[\w.-]+\/[\w.-]+$/.test(repository) &&
      isDeepStrictEqual(scope, result.scope),
  );
  check(
    profile === "mql5"
      ? typeof receipt === "string" && /^[a-f0-9]{64}$/.test(receipt)
      : receipt === undefined,
  );
  const { quality: q, security: s } = result;
  check(
    limits.unit === unit(profile) &&
      q.unit === limits.unit &&
      q.baseline === "pass" &&
      q.restored === "pass" &&
      q.cycles === 0,
  );
  check(
    count(q.complexity) &&
      count(limits.complexity) &&
      q.complexity <= limits.complexity,
  );
  for (const key of ["coverage", "mutation"]) {
    const { total, hit } = q[key],
      { minimum, bps } = limits[key];
    check(
      count(total) &&
        count(hit) &&
        count(minimum) &&
        rate(bps) &&
        total >= minimum &&
        hit <= total &&
        hit * 10000 >= total * bps,
    );
  }
  check(
    count(limits.p95Us) &&
      count(limits.samples) &&
      limits.samples >= 20 &&
      limits.samples <= 4096 &&
      Array.isArray(q.durationsUs) &&
      q.durationsUs.length === limits.samples &&
      q.durationsUs.every(count),
  );
  const p95Us = q.durationsUs.toSorted((a, b) => a - b)[
    Math.ceil(limits.samples * 0.95) - 1
  ];
  check(p95Us <= limits.p95Us);
  for (const key of controls) {
    check(
      count(limits.security[key]) &&
        count(s[key].checked) &&
        s[key].checked >= limits.security[key] &&
        s[key].findings === 0 &&
        s[key].status === "pass",
    );
  }
  check(
    Array.isArray(limits.asvs) &&
      new Set(limits.asvs).size === limits.asvs.length &&
      limits.asvs.every(
        (id) => typeof id === "string" && /^v5\.0\.0-\d+\.\d+\.\d+$/.test(id),
      ) &&
      isDeepStrictEqual(s.asvs, limits.asvs) &&
      (limits.asvs.length > 0 ||
        (typeof limits.nonWeb === "string" &&
          /^[0-9a-f]{64}$/.test(limits.nonWeb) &&
          s.nonWeb === limits.nonWeb)),
  );
  return {
    profile,
    sha,
    mode: "standard",
    quality: "pass",
    security: "pass",
    p95Us,
  };
}

function git(dir, ...args) {
  return execFileSync("git", ["-C", dir, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 15000,
  });
}
export function measure(base, site, job, env = process.env) {
  const {
    GITHUB_SHA: sha,
    GITHUB_REPOSITORY: repository,
    OTS_BASE_SHA: prior,
  } = env;
  const { profile, receipt } = job;
  check(
    job.standard === true &&
      profiles.has(profile) &&
      pin(prior) &&
      pin(sha) &&
      sha === job.sha &&
      sha !== prior &&
      realpathSync(base) !== realpathSync(site),
  );
  for (const [dir, id] of [
    [base, prior],
    [site, sha],
  ]) {
    check(git(dir, "rev-parse", "HEAD").trim() === id);
    check(
      git(
        dir,
        "status",
        "--porcelain",
        "--untracked-files=all",
        "--ignored",
      ) === "",
    );
  }
  // The workflow supplies a separate, read-only checkout of the event base.
  const file = (ext) => {
    const path = ".github/ots-standard/" + profile + "." + ext;
    const src = resolve(base, path);
    check(
      realpathSync(src) === src &&
        lstatSync(src).isFile() &&
        lstatSync(src).size <= 524288,
    );
    check(
      git(base, "rev-parse", prior + ":" + path).trim() ===
        git(site, "rev-parse", sha + ":" + path).trim(),
    );
    return src;
  };
  const limits = JSON.parse(readFileSync(file("json"), "utf8"));
  const scope = {
    profile,
    sha,
    repository,
    run: randomUUID(),
    ...(receipt === undefined ? {} : { receipt }),
  };
  const result = JSON.parse(
    execFileSync(process.execPath, [file("mjs")], {
      cwd: site,
      input: JSON.stringify(scope),
      encoding: "utf8",
      timeout: 480000,
      maxBuffer: 131072,
      stdio: ["pipe", "pipe", "pipe"],
      env: { PATH: env.PATH, HOME: env.HOME, CI: "true" },
    }),
  );
  return assess(scope, limits, result);
}
if (import.meta.main) {
  try {
    const job = JSON.parse(process.env.OTS_PRODUCT_JOB);
    console.log(
      JSON.stringify(
        measure(realpathSync("policy"), realpathSync("candidate"), job),
      ),
    );
  } catch {
    console.error(
      "Standard quality or security verification failed. Check the trusted base, revision, supervision and profile measurements.",
    );
    process.exitCode = 1;
  }
}
