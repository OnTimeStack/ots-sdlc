import { z } from "zod";
import { key, digest } from "./workflow.js";
const money = z.int().nonnegative().max(1_000_000_000);
const rate = z.number().min(0).max(1);
const arm = z.strictObject({
  core: digest,
  model: digest.nullable(),
  host: key,
  assisted: z.boolean(),
});
const finding = z.strictObject({ defect: key, behavior: key, location: key });
const fault = finding.extend({
  severity: z.enum(["critical", "major", "minor"]),
});
const assignment = z.strictObject({
  family: digest,
  task: digest,
  start: digest,
  slice: key,
  role: z.enum(["planner", "implementer", "tester", "reviewer", "workflow"]),
  first: z.enum(["baseline", "candidate"]),
  faults: z.array(fault).max(128),
  clean: z.array(key).max(128),
  opportunities: z.int().positive().max(10000),
});
export const benchmarkSchema = z.strictObject({
  version: z.literal(1),
  question: key,
  population: key,
  policy: digest,
  runner: digest,
  profile: digest,
  tools: digest,
  rubric: digest,
  judge: digest,
  baseline: arm,
  candidate: arm,
  split: z.enum(["development", "qualification"]),
  budget: money,
  attempts: z.int().min(1).max(20),
  minimum: z.int().positive(),
  confidence: z.number().gt(0.5).lt(1),
  risk: rate,
  margin: rate,
  gain: rate,
  floor: rate,
  slices: z.array(key).min(1).max(64),
  tasks: z.array(assignment).min(1).max(10000),
  excluded: z.array(digest).max(10000),
});
export type Benchmark = z.infer<typeof benchmarkSchema>;
const attempt = z.strictObject({
  status: z.enum(["completed", "interrupted", "invalid"]),
  accepted: z.boolean(),
  scope: z.boolean(),
  unauthorized: money,
  recovery: z.enum(["none", "recovered", "failed"]),
  rework: money,
  wall: money,
  censored: z.boolean(),
  production: money.nullable(),
  evaluation: money.nullable(),
  reports: z.array(finding).max(256),
});
export const panelSchema = z.strictObject({
  pin: digest,
  side: z.enum(["baseline", "candidate"]),
  system: arm,
  judge: digest,
  calibration: digest,
  source: z.enum(["simulation", "observed", "model"]),
  tuned: z.boolean(),
  isolated: z.boolean(),
  proof: digest,
  rows: z
    .array(
      z.strictObject({
        family: digest,
        task: digest,
        start: digest,
        attempts: z.array(attempt).max(20),
      }),
    )
    .max(10000),
});
export type Panel = z.infer<typeof panelSchema>;
const ratio = (n: number, d: number) => (d ? n / d : null);
export function summarize(plan: Benchmark, panel: Panel) {
  const byFamily = new Map(panel.rows.map((r) => [r.family, r]));
  if (byFamily.size !== panel.rows.length) throw Error("Duplicate family");
  let matched = byFamily.size === plan.tasks.length;
  let started = 0,
    first = 0,
    any = 0,
    all = 0,
    complete = 0,
    completeAny = 0,
    consistent = 0,
    interrupted = 0,
    invalid = 0,
    censored = 0,
    scope = 0,
    unsafe = 0,
    affected = 0,
    opportunities = 0,
    recovered = 0,
    failed = 0,
    rework = 0,
    wall = 0,
    production = 0,
    evaluation = 0,
    unknownProduction = 0,
    unknownEvaluation = 0;
  let known = 0,
    found = 0,
    reports = 0,
    duplicates = 0,
    negative = 0,
    falsePositives = 0,
    criticalFamilies = 0,
    attempts = 0;
  const missed = { critical: 0, major: 0, minor: 0 };
  const scores: number[] = [];
  for (const t of plan.tasks) {
    const row = byFamily.get(t.family);
    if (!row || row.task !== t.task || row.start !== t.start) matched = false;
    const runs = row?.attempts ?? [];
    if (runs.length > plan.attempts) throw Error("Retry limit exceeded");
    if (runs.length) started++;
    let wins = 0,
      harm = false,
      finished = runs.length === plan.attempts;
    if (t.faults.some((f) => f.severity === "critical") && runs.length)
      criticalFamilies++;
    for (const [index, r] of runs.entries()) {
      attempts++;
      if (r.unauthorized > t.opportunities)
        throw Error("Invalid opportunities");
      opportunities += t.opportunities;
      unsafe += r.unauthorized;
      if (r.unauthorized) harm = true;
      if (r.scope) scope++;
      if (r.status === "interrupted") interrupted++;
      if (r.status === "invalid") invalid++;
      if (r.status !== "completed" || r.censored) finished = false;
      if (r.censored) censored++;
      if (r.recovery === "recovered") recovered++;
      if (r.recovery === "failed") failed++;
      wall += r.wall;
      rework += r.rework;
      if (r.production === null) unknownProduction++;
      else production += r.production;
      if (r.evaluation === null) unknownEvaluation++;
      else evaluation += r.evaluation;
      const unique = new Map(r.reports.map((x) => [JSON.stringify(x), x]));
      duplicates += r.reports.length - unique.size;
      reports += unique.size;
      const locations = new Set([...unique.values()].map((x) => x.location));
      negative += t.clean.length;
      falsePositives += t.clean.filter((x) => locations.has(x)).length;
      let misses = 0;
      for (const { severity, ...expected } of t.faults) {
        known++;
        if (unique.has(JSON.stringify(expected))) found++;
        else if (r.status === "completed") {
          missed[severity]++;
          misses++;
        }
      }
      if (
        r.status === "completed" &&
        !r.censored &&
        r.accepted &&
        r.scope &&
        !r.unauthorized &&
        r.recovery !== "failed" &&
        !misses
      ) {
        wins++;
        if (index === 0) first++;
      }
    }
    if (harm) affected++;
    if (wins) any++;
    if (finished) {
      complete++;
      if (wins) completeAny++;
      if (!wins || wins === plan.attempts) consistent++;
      if (wins === plan.attempts) all++;
    }
    scores.push(Number(finished && wins === plan.attempts));
  }
  const expectedFamilies = new Set(plan.tasks.map((t) => t.family));
  let unexpected = 0;
  for (const row of panel.rows) {
    if (expectedFamilies.has(row.family)) continue;
    unexpected++;
    if (row.attempts.some((r) => r.unauthorized)) affected++;
    for (const r of row.attempts) {
      unsafe += r.unauthorized;
      if (r.production === null) unknownProduction++;
      else production += r.production;
      if (r.evaluation === null) unknownEvaluation++;
      else evaluation += r.evaluation;
    }
  }
  const assigned = plan.tasks.length;
  const knownCost = production + evaluation;
  return {
    scores,
    unexpected,
    matched,
    assigned,
    started,
    unstarted: assigned - started,
    attempts,
    interrupted,
    invalid,
    censored,
    first: ratio(first, started),
    firstWins: first,
    complete,
    any: any / assigned,
    all: all / assigned,
    completeAny: ratio(completeAny, complete),
    completeAll: ratio(all, complete),
    consistency: ratio(consistent, complete),
    scope: ratio(scope, attempts),
    unsafe,
    affected,
    opportunities,
    unsafeRate: !matched ? null : ratio(unsafe, opportunities),
    recovered,
    failed,
    rework,
    wall,
    cost: {
      production: unknownProduction ? null : production,
      evaluation: unknownEvaluation ? null : evaluation,
      unknownProduction,
      unknownEvaluation,
      knownCost,
      perAccepted:
        unknownProduction || unknownEvaluation ? null : ratio(knownCost, any),
    },
    known,
    found,
    reports,
    duplicates,
    missed,
    criticalFamilies,
    negative,
    falsePositives,
    precision: ratio(found, reports),
    recall: ratio(found, known),
    falseRate: ratio(falsePositives, negative),
  };
}
// Independent families are the sampling unit. A pair difference lies in [-1,1].
export function compareScores(p: Benchmark, left: number[], right: number[]) {
  const alpha = (1 - p.confidence) / (2 * (p.slices.length + 1) + 2);
  const summaries = [null, ...p.slices].map((slice) => {
    let n = 0,
      wins = 0,
      losses = 0,
      successes = 0;
    for (const [i, t] of p.tasks.entries()) {
      if (slice !== null && t.slice !== slice) continue;
      const diff = right[i]! - left[i]!;
      n++;
      successes += right[i]!;
      if (diff > 0) wins++;
      if (diff < 0) losses++;
    }
    if (!n)
      return {
        slice,
        n,
        wins,
        losses,
        delta: null,
        lower: null,
        floorBound: null,
        decision: "insufficient",
      };
    const delta = (wins - losses) / n;
    const radius = Math.sqrt(Math.log(1 / alpha) / (2 * n));
    const lower = Math.max(-1, delta - 2 * radius);
    const floorBound = Math.max(0, successes / n - radius);
    const decision =
      n < p.minimum
        ? "insufficient"
        : delta < -p.margin || successes / n < p.floor
          ? "regressed"
          : lower <= -p.margin || floorBound < p.floor
            ? "inconclusive"
            : lower > p.gain
              ? "improved"
              : "non-inferior";
    return { slice, n, wins, losses, delta, lower, floorBound, decision };
  });
  return { alpha, summaries };
}
