// Project a host-observed navigation report without fetching pages or exposing the report.
import { createHash } from "node:crypto";

const limit = 64 * 1024 * 1024;
const digest = (value) => createHash("sha256").update(value).digest("hex");
const record = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const score = (v) => Number.isFinite(v) && v >= 0 && v <= 1;
function requireValid(ok) {
  if (!ok) throw Error("Invalid Lighthouse observation");
}

function categoryScore(report, id) {
  const category = report.categories[id];
  requireValid(
    record(category) &&
      category.id === id &&
      score(category.score) &&
      Array.isArray(category.auditRefs) &&
      category.auditRefs.length > 0,
  );
  let measured = false;
  const seen = new Set();
  for (const ref of category.auditRefs) {
    requireValid(
      record(ref) &&
        typeof ref.id === "string" &&
        ref.id.length > 0 &&
        !seen.has(ref.id) &&
        Number.isFinite(ref.weight) &&
        ref.weight >= 0,
    );
    seen.add(ref.id);
    const audit = report.audits[ref.id];
    requireValid(
      record(audit) &&
        audit.id === ref.id &&
        !audit.errorMessage &&
        audit.scoreDisplayMode !== "error",
    );
    if (audit.score === null) {
      requireValid(
        ref.weight === 0 &&
          ["manual", "notApplicable", "informative"].includes(
            audit.scoreDisplayMode,
          ),
      );
    } else {
      requireValid(score(audit.score));
      if (ref.weight > 0) measured = true;
    }
  }
  requireValid(measured);
  return Math.round(category.score * 100);
}

// Authenticity and candidate binding remain the trusted collector's responsibility.
export function lighthouseRun(bytes, expectedUrl, profile) {
  requireValid(
    Buffer.isBuffer(bytes) &&
      bytes.length > 0 &&
      bytes.length <= limit &&
      ["mobile", "desktop"].includes(profile) &&
      typeof expectedUrl === "string" &&
      URL.canParse(expectedUrl) &&
      ["http:", "https:"].includes(new URL(expectedUrl).protocol),
  );
  let report;
  try {
    report = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
  } catch {
    throw Error("Invalid Lighthouse observation");
  }
  requireValid(
    record(report) &&
      report.gatherMode === "navigation" &&
      typeof report.fetchTime === "string" &&
      Number.isFinite(Date.parse(report.fetchTime)) &&
      typeof report.lighthouseVersion === "string" &&
      /^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.-]+)?$/.test(report.lighthouseVersion) &&
      !Object.hasOwn(report, "runtimeError") &&
      report.configSettings?.formFactor === profile &&
      report.requestedUrl === expectedUrl &&
      (Object.hasOwn(report, "finalDisplayedUrl")
        ? report.finalDisplayedUrl
        : report.finalUrl) === expectedUrl &&
      record(report.categories) &&
      record(report.audits),
  );
  return {
    artifact: digest(bytes),
    target: digest(expectedUrl),
    version: report.lighthouseVersion,
    profile,
    performance: categoryScore(report, "performance"),
    accessibility: categoryScore(report, "accessibility"),
    bestPractices: categoryScore(report, "best-practices"),
    seo: categoryScore(report, "seo"),
  };
}

// A trusted host supplies the isolated runner and immutable evidence store.
// Never discover an executable, URL or credentials from a project.
export async function collectLighthouse({
  candidate,
  target,
  expectedUrl,
  version,
  snapshot,
  measure,
  archive,
}) {
  requireValid(
    typeof candidate === "string" &&
      /^[a-f0-9]{64}$/.test(candidate) &&
      typeof expectedUrl === "string" &&
      digest(expectedUrl) === target &&
      URL.canParse(expectedUrl) &&
      typeof version === "string" &&
      typeof snapshot === "function" &&
      typeof measure === "function" &&
      typeof archive === "function",
  );
  const url = new URL(expectedUrl);
  requireValid(
    ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) &&
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      url.href === expectedUrl &&
      !/[?#]/.test(expectedUrl),
  );
  const runs = [];
  for (let attempt = 1; attempt <= 3; attempt++) {
    for (const profile of ["mobile", "desktop"]) {
      requireValid((await snapshot()) === candidate);
      const bytes = await measure({ expectedUrl, profile, attempt });
      const row = lighthouseRun(bytes, expectedUrl, profile);
      requireValid(
        row.version === version &&
          !runs.some((r) => r.artifact === row.artifact) &&
          (await snapshot()) === candidate,
      );
      requireValid((await archive(bytes, row.artifact)) === true);
      runs.push(row);
    }
  }
  requireValid((await snapshot()) === candidate);
  return runs;
}

if (import.meta.main) {
  try {
    const [profile, expected] = process.argv.slice(2);
    const url = new URL(expected);
    requireValid(
      process.argv.length === 4 &&
        ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) &&
        !url.username &&
        !url.password &&
        url.href === expected &&
        !/[?#]/.test(expected),
    );
    const chunks = [];
    let size = 0;
    for await (const chunk of process.stdin) {
      size += chunk.length;
      requireValid(size <= limit);
      chunks.push(chunk);
    }
    const result = lighthouseRun(Buffer.concat(chunks), expected, profile);
    console.log(JSON.stringify(result));
  } catch {
    process.exitCode = 2;
  }
}
