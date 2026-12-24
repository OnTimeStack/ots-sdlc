import { z } from "zod";
import {
  controls,
  workflowSchema,
  validateGraph,
  key,
  digest,
  type Plan,
} from "./workflow.js";
import { contamination } from "./harness.js";
const score = z.number().min(0).max(100);
const cents = z.int().nonnegative().max(5000);
const member = z.strictObject({
  id: key,
  family: key,
  prompt: key,
  fixture: digest,
  related: z.array(key).max(64),
});
const dataset = z.array(member).min(1).max(512);
export const experimentSchema = z.strictObject({
  version: z.literal(1),
  mode: z.enum(["spike", "prototype"]),
  plan: workflowSchema,
  hypothesis: key,
  owner: key,
  comparator: key,
  baseline: digest,
  metric: key,
  success: score,
  failure: score,
  sample: dataset,
  maxAttempts: z.int().positive().max(128),
  maxSeconds: z.int().positive().max(3600),
  maxCents: cents,
  expires: z.int().positive(),
  disposal: z.literal("owned-only"),
  synthetic: z.literal(true),
  credentials: z.literal(false),
  egress: z.literal("deny"),
  killSwitch: key,
  protections: z.array(key).max(256),
});
export type Experiment = z.infer<typeof experimentSchema>;
export function parseTrial(value: unknown) {
  const s = experimentSchema.parse(value),
    p = s.plan;
  validateGraph(p.artifacts);
  contamination(
    s.sample.map(({ prompt, fixture, ...x }) => ({ ...x, split: "train" })),
  );
  if (
    s.sample.length > s.maxAttempts ||
    p.environment !== "experiment" ||
    p.parent ||
    p.grants.length ||
    s.failure >= s.success ||
    s.expires > p.expires ||
    s.maxAttempts > Math.min(p.limits.attempts, p.phaseLimits.attempts) ||
    s.maxSeconds > Math.min(p.limits.seconds, p.phaseLimits.seconds) ||
    controls(p).some((id) => !s.protections.includes(id))
  )
    throw Error("Unsupported experiment");
  return s;
}
export const observation = z.strictObject({
  score,
  baseline: score,
  cents,
  confounders: z.array(key).max(32),
});
export type Observation = z.infer<typeof observation>;
const values = z.array(z.int()).min(1).max(256);
export const fixture = z
  .strictObject({ expected: values, candidate: values, baseline: values })
  .refine(
    (v) =>
      v.expected.length === v.candidate.length &&
      v.baseline.length === v.expected.length,
  );
export const proposal = z.strictObject({
  plan: workflowSchema,
  reviewer: key,
  holdout: dataset,
  checks: z
    .array(
      z.strictObject({ id: key, result: z.literal("pass"), receipt: digest }),
    )
    .max(256),
});
export type Promotion = z.infer<typeof proposal>;
export function productionChecks(p: Plan) {
  return [
    ...new Set([
      "boundaries",
      "dependencies",
      "licenses",
      "privacy",
      "compatibility",
      "migration",
      "rollback",
      "observability",
      "behavior",
      "review",
      ...controls(p),
    ]),
  ].sort();
}
export function productionCandidate(
  s: Experiment,
  input: unknown,
  now: number,
) {
  const q = proposal.parse(input),
    p = q.plan;
  validateGraph(p.artifacts);
  if (
    p.tenant !== s.plan.tenant ||
    p.task === s.plan.task ||
    p.parent ||
    p.revision !== 1 ||
    p.environment !== "production" ||
    p.profile !== "strict" ||
    p.mode !== s.plan.mode ||
    p.spec === s.plan.spec ||
    p.tree === s.plan.tree ||
    p.policy === s.plan.policy ||
    p.expires <= now ||
    (p.evaluation && p.evaluation.expires <= now) ||
    q.reviewer === p.actor ||
    q.reviewer === s.plan.actor ||
    q.reviewer === s.owner
  )
    throw Error("Fresh production review required");
  const original = new Set(
    s.plan.artifacts
      .filter((x) => x.kind === "code" || x.kind === "scenario")
      .map((x) => x.digest),
  );
  if (
    p.artifacts.some(
      (x) =>
        (x.kind === "code" || x.kind === "scenario") && original.has(x.digest),
    )
  )
    throw Error("Rebuild evidence on production candidate");
  if (
    JSON.stringify(productionChecks(p)) !==
    JSON.stringify(q.checks.map((x) => x.id).sort())
  )
    throw Error("Missing checks");
  const rows = [
    ...s.sample.map(({ prompt, fixture, ...x }) => ({ ...x, split: "train" })),
    ...q.holdout.map(({ prompt, fixture, ...x }) => ({
      ...x,
      split: "holdout",
    })),
  ];
  if (
    contamination(rows).length ||
    q.holdout.some((x) =>
      s.sample.some((t) => t.prompt === x.prompt || t.fixture === x.fixture),
    )
  )
    throw Error("Overlapping evidence");
  return q;
}
