import { z } from "zod";
import { checks, releaseSchema } from "./release.js";
import { key, digest } from "./workflow.js";

const tick = z.int().nonnegative();
export const preparation = [
  "inventory",
  "offline",
  "upgrade",
  "rollback",
  "remove",
] as const;
export const required = [
  ...checks,
  "history",
  "independent",
  "security",
  "support",
  "live",
] as const;
export const channels = [
  "published",
  "submitted",
  "approved",
  "rejected",
  "listed",
  "installed",
  "adopted",
  "observed",
  "withdrawn",
] as const;
const target = z.strictObject({
  scope: releaseSchema.shape.target,
  core: digest,
  evaluator: digest,
  policy: digest,
  context: digest,
  contextVersion: z.literal(1),
  mode: z.enum(["shadow", "production"]),
  owner: key,
  supportUntil: tick,
  claim: digest,
});
export const cutoverSchema = z.strictObject({
  version: z.literal(1),
  target,
  review: z.enum(["reviewed", "skipped", "pending"]),
  evidence: z
    .array(
      z.strictObject({
        pin: digest,
        id: z.enum([...preparation, ...required, ...channels]),
        proof: digest,
        reviewer: key,
        issued: tick,
        expires: tick,
        status: z.enum(["observed", "failed", "simulated", "disabled"]),
      }),
    )
    .max(128),
});
export type Submission = z.infer<typeof cutoverSchema>;
const snapshot = z.strictObject({
  engine: digest.nullable(),
  config: digest.nullable(),
  policy: digest.nullable(),
  context: digest.nullable(),
  hooks: digest.nullable(),
  pipeline: digest.nullable(),
  trust: digest.nullable(),
  ledger: digest.nullable(),
  verdict: digest.nullable(),
  review: digest.nullable(),
  resolution: digest.nullable(),
  capabilities: z.array(key).max(256),
});
export const cohortSchema = z.strictObject({
  version: z.literal(1),
  tenant: digest,
  id: digest,
  release: digest,
  expires: tick,
  members: z
    .array(
      z.strictObject({
        consumer: digest,
        prior: snapshot,
        next: snapshot,
        optIn: z.boolean(),
        falseBlocks: z.int().nonnegative(),
        leaked: z.boolean(),
        writers: z.int().nonnegative(),
        reservations: z.int().nonnegative(),
        signedWork: z.enum(["none", "pending", "replanned"]),
      }),
    )
    .min(1)
    .max(32),
});
export type Cohort = z.infer<typeof cohortSchema>;
export function compareMember(
  m: Cohort["members"][number],
  t: Submission["target"],
) {
  const a = m.prior,
    b = m.next;
  const reasons: string[] = [];
  if (!m.optIn) reasons.push("opt-in");
  if (m.falseBlocks || m.leaked || m.writers !== 1 || m.reservations)
    reasons.push("shadow-effects");
  if (m.signedWork === "pending") reasons.push("replan");
  if (
    !a.engine ||
    !a.config ||
    !b.config ||
    a.engine === b.engine ||
    b.engine !== t.core ||
    b.context !== t.context ||
    b.policy !== t.policy
  )
    reasons.push("binding");
  for (const field of [
    "policy",
    "context",
    "hooks",
    "pipeline",
    "trust",
    "ledger",
    "verdict",
    "review",
    "resolution",
  ] as const) {
    if (!a[field] || a[field] !== b[field]) reasons.push(field);
  }
  if (
    !a.capabilities.length ||
    a.capabilities.some((k) => !b.capabilities.includes(k))
  )
    reasons.push("capability");
  return reasons;
}
