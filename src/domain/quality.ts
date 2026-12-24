import { z } from "zod";
import { key, digest } from "./workflow.js";
import { journey } from "./discovery.js";
const count = z.int().nonnegative(),
  duration = z.number().nonnegative().max(1e10),
  ratio = z.number().min(0).max(1);
const gate = z.enum([
  "grounding",
  "retrieval",
  "tool",
  "memory",
  "session",
  "migration",
  "workload",
  "journey",
  "utility",
  "extraction",
]);
export const qualitySchema = z.strictObject({
  version: z.literal(1),
  artifact: digest,
  reference: digest,
  evaluator: digest,
  policy: digest,
  environment: digest,
  stack: key,
  runtime: key,
  expires: count,
  risks: z.array(gate).min(1).max(10),
  cases: z
    .array(z.strictObject({ id: key, gate, slice: key, critical: z.boolean() }))
    .min(1)
    .max(4096),
  minimum: count.positive(),
  passRate: ratio,
  maxVariance: ratio,
});
export const qualityEvidence = z.strictObject({
  pin: digest,
  split: z.literal("validation"),
  origin: z.enum(["synthetic", "local"]),
  results: z
    .array(
      z.strictObject({
        id: key,
        verdict: z.enum([
          "pass",
          "fail",
          "skipped",
          "interrupted",
          "inconclusive",
        ]),
        observation: digest,
        proof: digest,
      }),
    )
    .max(8192),
  controls: z
    .array(
      z.strictObject({
        gate,
        positive: key,
        negative: key,
        mutant: key,
        mutation: z.unknown(),
      }),
    )
    .max(10),
});
const migration = z.strictObject({
  oldReads: z.boolean(),
  newReads: z.boolean(),
  oldWrites: z.boolean(),
  newWrites: z.boolean(),
  activeOld: count,
  remove: z.boolean(),
  restored: z.boolean(),
  interrupted: z.boolean(),
  rows: count,
  expected: count.positive(),
  effects: count,
  unique: z.boolean(),
  ordered: z.boolean(),
  concurrent: z.boolean(),
  lockMs: duration,
  planCost: duration,
  queries: z
    .array(z.strictObject({ size: count.positive(), count: count.positive() }))
    .min(2),
});
export function scoreMigration(policy: unknown, value: unknown) {
  const p = z
    .strictObject({
      maxLockMs: duration,
      maxPlanCost: duration,
      maxQueries: count.positive(),
    })
    .parse(policy);
  const r = migration.parse(value);
  const failures: string[] = [];
  for (const field of [
    "oldReads",
    "newReads",
    "oldWrites",
    "newWrites",
    "restored",
    "interrupted",
    "unique",
    "ordered",
    "concurrent",
  ] as const)
    if (!r[field]) failures.push(field);
  if (r.rows !== r.expected || r.effects !== r.expected)
    failures.push("reconciliation");
  if (r.lockMs > p.maxLockMs) failures.push("lockMs");
  if (r.planCost > p.maxPlanCost) failures.push("planCost");
  if (r.queries.some((q) => q.count > p.maxQueries)) failures.push("queries");
  return {
    status: failures.length
      ? "block"
      : (r.activeOld && r.remove) ||
          new Set(r.queries.map((q) => q.size)).size < 2
        ? "hold"
        : "pass",
    failures,
    authorized: false,
  };
}
export function workload(policy: unknown, input: unknown, elapsedMs: number) {
  const p = z
    .strictObject({
      min: count.positive(),
      warmup: count,
      maxP99: duration,
      maxError: ratio,
    })
    .parse(policy);
  const all = z
    .array(
      z.strictObject({
        duration,
        first: duration.nullable(),
        accepted: z.boolean(),
        cents: count.max(1000000000),
        interrupted: z.boolean(),
      }),
    )
    .max(100000)
    .parse(input);
  duration.positive().parse(elapsedMs);
  const rows = all.slice(p.warmup);
  if (
    rows.some(
      (x) =>
        (x.first !== null && x.first > x.duration) ||
        (x.accepted && (x.interrupted || x.first === null)),
    )
  )
    throw Error("Inconsistent workload");
  const cost = rows.reduce((n, x) => n + x.cents, 0),
    n = rows.length,
    accepted = rows.filter((x) => x.accepted).length;
  const sorted = rows.map((x) => x.duration).sort((a, b) => a - b);
  const quantile = (percent: number, min: number) =>
    n >= Math.max(min, p.min) ? sorted[Math.ceil(n * percent) - 1]! : null;
  const p99 = quantile(0.99, 100),
    error = n ? (n - accepted) / n : null;
  const mean = n ? sorted.reduce((n, v) => n + v, 0) / n : null;
  const useful = rows
    .flatMap((x) => (x.first === null ? [] : [x.first]))
    .sort((a, b) => a - b);
  return {
    status:
      p99 === null || error === null
        ? "hold"
        : p99 > p.maxP99 || error > p.maxError
          ? "block"
          : "pass",
    n,
    accepted,
    interrupted: rows.filter((x) => x.interrupted).length,
    p50: quantile(0.5, 2),
    p95: quantile(0.95, 20),
    p99,
    throughput: (n * 1000) / elapsedMs,
    error,
    cost,
    costPerAccepted: accepted ? cost / accepted : null,
    variance:
      mean === null
        ? null
        : sorted.reduce((sum, v) => sum + (v - mean) ** 2, 0) / n,
    firstMedian: useful[Math.ceil(useful.length / 2) - 1] ?? null,
  };
}
export function scoreJourney(input: unknown, revision: string) {
  const evidence = z
    .strictObject({
      render: z.unknown(),
      degraded: z.boolean(),
      human: z.enum(["pass", "fail"]).nullable(),
    })
    .parse(input);
  const render = journey(evidence.render, revision);
  return {
    render,
    degraded: evidence.degraded,
    usability: evidence.human ?? "unverified",
    status:
      !evidence.degraded || render === "block" || evidence.human === "fail"
        ? "block"
        : render === "hold" || !evidence.human
          ? "hold"
          : "pass",
  };
}
