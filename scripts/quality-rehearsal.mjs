import { fixtureProfiles, boundaryDefect, fixture } from "./fixtures.mjs";
import { probeFixture } from "./probe-fixtures.mjs";
import {
  nativeQuality,
  qualityBinding,
  qualityReceipt,
  complexity,
} from "./native-quality.mjs";
import { coverage, coverageScope } from "./fixture-coverage.mjs";
import { metricPin } from "./metric-gate.mjs";

export function rehearsalPlan(profile) {
  const spec = fixture(profile);
  const { name, original } = boundaryDefect(spec.files);
  const files = [{ path: name, text: original }];
  const policy = {
    profile,
    tree: spec.tree,
    sources: metricPin(files),
    workload: metricPin(["warm-suite-v1", spec.cases]),
    ...coverageScope(profile),
    mutants: ["exclusive-boundary"],
    samples: 20,
    limits: {
      coverageBps: 10000,
      mutationBps: 10000,
      complexity: 5,
      p95Us: 5000000,
    },
  };
  return { policy, files };
}
export async function rehearse(profile) {
  const { policy, files } = rehearsalPlan(profile);
  const binding = qualityBinding(policy);
  const run = await probeFixture(profile, policy.samples);
  if (profile === "mql5") {
    return {
      profile,
      binding,
      pass: false,
      portable: run.portable?.status,
      complexity: await complexity(files[0].path, files[0].text),
      blockers: [
        ...(run.portable?.status === "PASS"
          ? []
          : ["portable-check-incomplete"]),
        "supervised-native-run-required",
      ],
      authorized: false,
    };
  }
  if (
    run.tree !== policy.tree ||
    run.runtime !== "PASS" ||
    run.observed?.join() !== "pass,assertion,pass"
  )
    return {
      profile,
      binding,
      pass: false,
      blockers: [run.reason ?? "missing-native-run"],
      authorized: false,
    };
  const row = {
    binding,
    baseline: "pass",
    restored: "pass",
    coverage: await coverage(profile),
    mutations: [{ id: "exclusive-boundary", result: "assertion" }],
    durationsUs: run.durationsUs,
  };
  // Observer and evaluator share this disposable fixture process. No release credit.
  const digest = qualityReceipt(row);
  const result = await nativeQuality(
    policy,
    files,
    row,
    (id, receipt) => id === binding && receipt === digest,
  );
  return { ...result, unit: policy.unit, observation: row };
}
if (import.meta.main) {
  const [flag, ...names] = process.argv.slice(2);
  const profiles = names.length ? names : fixtureProfiles();
  if (
    flag !== "--offline" ||
    profiles.some((p) => !fixtureProfiles().includes(p)) ||
    new Set(profiles).size !== profiles.length
  )
    throw Error("Expected --offline and optional unique profile names");
  for (const profile of profiles) {
    let report;
    try {
      report = await rehearse(profile);
    } catch {
      report = {
        profile,
        pass: false,
        blockers: ["collector-unavailable"],
        authorized: false,
      };
    }
    console.log(JSON.stringify({ scope: "synthetic", ...report }));
    if (!report.pass) process.exitCode = 2;
  }
}
