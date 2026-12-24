import { z } from "zod";
import { key, digest } from "./workflow.js";
const time = z.int().nonnegative(),
  count = time.max(1000000000),
  rate = z.number().min(0).max(1);
const safe = z.number().nonnegative().max(1000000000);
const stage = count.max(100);
export const rolloutSchema = z.strictObject({
  version: z.literal(1),
  release: key,
  tenant: key,
  artifact: digest,
  revision: digest,
  environment: key,
  cohort: key,
  flag: key,
  owner: key,
  monitor: key,
  hypothesis: key,
  hypothesisPin: digest,
  attribution: z.enum(["observational", "controlled", "unknown"]),
  next: key,
  objective: z.enum(["product", "operational"]),
  rationale: key,
  metric: z.enum([
    "adoption",
    "funnel",
    "completion",
    "quality",
    "availability",
    "success",
  ]),
  direction: z.enum(["higher", "lower"]),
  baseline: rate,
  comparator: key,
  denominator: key,
  target: rate,
  minimum: count.positive(),
  variance: safe,
  acquisition: z.enum(["census", "random"]),
  missing: z.literal("hold"),
  start: time,
  deadline: time,
  lag: count,
  extension: count,
  ttl: count.positive(),
  dwell: count.positive(),
  stages: z.array(stage).min(3).max(32),
  safety: z.strictObject({
    maxError: rate,
    maxLatency: safe,
    maxReverts: count,
    maxUnitCost: safe,
  }),
  recovery: z.strictObject({
    kind: z.enum(["rollback", "forward"]),
    procedure: digest,
    tested: z.boolean(),
    irreversible: z.boolean(),
    prior: digest,
  }),
  containment: z.strictObject({
    tested: z.boolean(),
    signalLoss: z.boolean(),
    independent: z.boolean(),
    critical: z.boolean(),
  }),
  funnel: z
    .array(
      z.strictObject({
        event: key,
        retained: z.boolean(),
        replacement: digest.nullable(),
      }),
    )
    .max(64),
  shadow: z.strictObject({
    consent: z.boolean(),
    suppressEffects: z.boolean(),
  }),
});
export type Rollout = z.infer<typeof rolloutSchema>;
export const healthSchema = z.strictObject({
  pin: digest,
  artifact: digest,
  cohort: key,
  stage,
  at: time,
  through: time,
  health: z.enum(["healthy", "breach", "missing", "conflict"]),
  error: rate.nullable(),
  latency: safe.nullable(),
  reverts: count.nullable(),
  unitCost: safe.nullable(),
  sample: count,
  successes: count,
  variance: safe.nullable(),
  quality: z.enum(["stable", "drift", "delayed", "unknown"]),
  complete: z.boolean(),
  shadowEffects: count,
});
export type Reading = z.infer<typeof healthSchema>;
export const eventSchema = z.strictObject({
  id: key,
  type: z.enum(["advance", "observe", "pause", "resume"]),
  proof: digest,
  reading: healthSchema,
});
export const grantSchema = z.strictObject({
  kind: z.enum(["advance", "rollback", "isolate", "resume"]),
  pin: digest,
  environment: key,
  cohort: key,
  from: stage,
  maxExposure: stage,
  fromTime: time,
  expires: time,
  proof: digest,
});
export function definition(input: unknown) {
  const p = rolloutSchema.parse(input);
  if (
    p.owner === p.monitor ||
    p.deadline <= p.start ||
    !Number.isSafeInteger(p.deadline + p.extension) ||
    p.lag > p.ttl ||
    p.stages[0] !== 0 ||
    p.stages.at(-1) !== 100 ||
    p.stages.some((s, i) => i > 0 && p.stages[i - 1]! >= s) ||
    new Set(p.funnel.map((x) => x.event)).size !== p.funnel.length ||
    (p.objective === "product" && !p.funnel.length)
  )
    throw Error("Invalid release contract");
  return p;
}
export function eligible(p: Rollout) {
  const r = p.recovery;
  return (
    p.shadow.consent &&
    p.shadow.suppressEffects &&
    p.containment.tested &&
    p.containment.independent &&
    p.containment.signalLoss &&
    p.funnel.every((f) => f.retained || f.replacement !== null) &&
    r.tested &&
    (!r.irreversible || r.kind === "forward") &&
    r.prior !== p.artifact
  );
}
type Decision =
  | "pending"
  | "inconclusive"
  | "recommend-rollback"
  | "extend-observation"
  | "keep"
  | "improve";
export function outcome(
  p: Rollout,
  r: Reading,
  pin: string,
  now: number,
  extended: boolean,
) {
  const due = p.deadline + (extended ? p.extension : 0);
  const matched =
    r.pin === pin &&
    r.artifact === p.artifact &&
    r.cohort === p.cohort &&
    p.stages.includes(r.stage) &&
    r.at >= p.start &&
    r.at <= now &&
    Number.isSafeInteger(now) &&
    now - r.at <= p.ttl;
  const answer = (
    decision: Decision,
    freeze: boolean,
    breach = false,
    escalate = false,
  ) => ({ decision, freeze, breach, escalate, matched, authorized: false });
  if (!matched) return answer("inconclusive", true);
  const s = p.safety;
  if (
    r.health === "breach" ||
    r.shadowEffects > 0 ||
    (r.error !== null && r.error > s.maxError) ||
    (r.latency !== null && r.latency > s.maxLatency) ||
    (r.reverts !== null && r.reverts > s.maxReverts) ||
    (r.unitCost !== null && r.unitCost > s.maxUnitCost)
  ) {
    const canReturn =
      p.recovery.tested &&
      !p.recovery.irreversible &&
      p.recovery.kind === "rollback" &&
      p.recovery.prior !== p.artifact;
    return canReturn
      ? answer("recommend-rollback", true, true)
      : answer("inconclusive", true, true, true);
  }
  if (
    r.through < p.start ||
    r.through > r.at ||
    r.health !== "healthy" ||
    [r.error, r.latency, r.reverts, r.unitCost].includes(null) ||
    r.at - r.through > p.lag ||
    r.successes > r.sample ||
    !eligible(p)
  )
    return answer("inconclusive", true);
  if (
    r.quality === "drift" ||
    r.quality === "unknown" ||
    (r.variance !== null && r.variance > p.variance)
  )
    return answer("inconclusive", true);
  if (now < due || r.stage !== 100)
    return answer("pending", r.quality !== "stable");
  if (r.sample < p.minimum || r.quality === "delayed" || r.through < due) {
    if (!extended && p.extension > 0 && now < p.deadline + p.extension)
      return answer("extend-observation", false);
    return answer("inconclusive", true);
  }
  if (!r.complete || r.variance === null) return answer("inconclusive", true);
  const value = r.successes / r.sample;
  return answer(
    (p.direction === "higher" ? value >= p.target : value <= p.target)
      ? "keep"
      : "improve",
    false,
  );
}
const feedback = z.strictObject({
  consent: z.boolean(),
  route: z.enum(["random", "census", "disagreement", "incident", "complaint"]),
  eligible: count,
  flagged: count,
  abstained: count,
  missing: count,
  prevented: count,
  falseBlocks: count,
  safeAttempts: count,
  curatedFailures: count,
  shift: z.boolean(),
  qualityLoss: z.boolean(),
  labelDelay: z.boolean(),
  stableErrors: z.boolean(),
  current: z.boolean(),
  independent: z.boolean(),
  calibration: z.strictObject({ tp: count, fn: count, tn: count, fp: count }),
  minimum: count.positive(),
  separation: rate.positive(),
});
// Fixed-seed resampling of independent binary families in each stratum.
// Never use this deterministic stream for allocation or sampling live users.
function uncertainty(
  f: z.infer<typeof feedback>,
  s: number,
  c: number,
  q: number,
) {
  const { tp, fn, tn, fp } = f.calibration;
  const positives = tp + fn,
    negatives = tn + fp;
  const trials = 512;
  if (positives + negatives + (f.route === "census" ? 0 : f.eligible) > 20000)
    return null;
  let state = 627311;
  const resample = (n: number, p: number) => {
    let hits = 0;
    for (let i = 0; i < n; i++) {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      if (state / 4294967296 < p) hits++;
    }
    return hits / n;
  };
  const values: number[] = [];
  for (let i = 0; i < trials; i++) {
    const a = resample(positives, s),
      b = resample(negatives, c);
    const observed = f.route === "census" ? q : resample(f.eligible, q);
    if (a + b - 1 < f.separation) continue;
    const value = 1 - (observed + b - 1) / (a + b - 1);
    if (value >= 0 && value <= 1) values.push(value);
  }
  values.sort((x, y) => x - y);
  const invalid = trials - values.length;
  const stable = invalid / trials <= 0.05;
  return {
    trials,
    invalid,
    stable,
    conditional: f.route === "census",
    low: stable ? values[Math.floor(values.length * 0.025)] : null,
    high: stable ? values[Math.ceil(values.length * 0.975) - 1] : null,
  };
}
export function assessFeedback(value: unknown) {
  const f = feedback.parse(value);
  if (
    !f.consent ||
    f.falseBlocks > f.safeAttempts ||
    f.flagged + f.abstained + f.missing > f.eligible
  )
    throw Error("Unapproved or invalid sample");
  const { tp, fn, tn, fp } = f.calibration;
  const supported =
    f.eligible >= f.minimum &&
    !f.missing &&
    !f.abstained &&
    ["random", "census"].includes(f.route);
  const populationRate = supported ? f.flagged / f.eligible : null;
  const sensitivity = tp + fn ? tp / (tp + fn) : null,
    specificity = tn + fp ? tn / (tn + fp) : null;
  const requalify =
    f.shift ||
    f.qualityLoss ||
    !f.stableErrors ||
    !f.current ||
    f.labelDelay ||
    !f.independent ||
    tp + fn < f.minimum ||
    tn + fp < f.minimum ||
    sensitivity === null ||
    specificity === null ||
    sensitivity + specificity - 1 < f.separation;
  const estimate =
    !requalify && populationRate !== null
      ? 1 - (populationRate + specificity - 1) / (sensitivity + specificity - 1)
      : null;
  const interval =
    estimate === null || estimate < 0 || estimate > 1
      ? null
      : uncertainty(f, sensitivity!, specificity!, populationRate!);
  const unstable = estimate !== null && !interval?.stable;
  return {
    curatedFailures: f.curatedFailures,
    prevention: {
      prevented: f.prevented,
      falseBlockRate: f.safeAttempts ? f.falseBlocks / f.safeAttempts : null,
    },
    route: f.route,
    eligible: f.eligible,
    abstained: f.abstained,
    missing: f.missing,
    populationRate,
    sensitivity,
    specificity,
    calibration: f.calibration,
    adjustedSuccess: unstable ? null : estimate,
    uncertainty: interval,
    requalify: requalify || unstable,
    shift: f.shift,
    qualityLoss: f.qualityLoss,
    labelDelay: f.labelDelay,
    authorized: false,
  };
}
