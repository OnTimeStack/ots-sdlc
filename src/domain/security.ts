import { z } from "zod";
import { digest } from "./workflow.js";
import { stacks } from "./project-layout.js";

const profile = z.enum(Object.keys(stacks) as [string, ...string[]]);
const unique = (xs: string[]) => new Set(xs).size === xs.length;
const controls = z
  .array(
    z.string().regex(/^v5\.0\.0-[1-9]\d{0,2}\.[1-9]\d{0,2}\.[1-9]\d{0,2}$/),
  )
  .max(512)
  .refine(unique);
const time = z.int().positive();
const count = z.int().nonnegative().max(100000000);
export const baselineChecks = [
  "secrets",
  "dependencies",
  "static",
  "behavior",
] as const;
const target = z.strictObject({
  profile,
  population: z.strictObject({
    secrets: count.positive(),
    dependencies: count.positive(),
    static: count.positive(),
    behavior: count.positive(),
  }),
  applicability: z.discriminatedUnion("surface", [
    z.strictObject({
      surface: z.literal("web"),
      controls: controls.refine((xs) => xs.length > 0),
    }),
    z.strictObject({ surface: z.literal("non-web"), rationale: digest }),
  ]),
  external: z
    .strictObject({
      provider: z.enum(["independent", "strix"]),
      scope: digest,
      units: count.positive(),
      approval: digest,
    })
    .nullable(),
});
export const securityPolicy = z
  .strictObject({
    version: z.literal(1),
    tree: digest,
    revision: z.string().regex(/^[0-9a-f]{40}$/),
    run: digest,
    profiles: z
      .array(target)
      .min(1)
      .max(Object.keys(stacks).length)
      .refine((rows) => unique(rows.map((r) => r.profile))),
    approvedAt: time,
    expiresAt: time,
  })
  .refine((p) => p.expiresAt > p.approvedAt);
export const securityObservation = z.strictObject({
  binding: digest,
  profile,
  check: z.enum([...baselineChecks, "independent", "strix"]),
  receipt: digest,
  observedAt: time,
  status: z.enum(["pass", "fail", "skipped", "interrupted"]),
  controls,
  required: count.positive(),
  executed: count,
  critical: count,
  high: count,
  unresolved: count,
  supervision: digest.optional(),
});
export const securityBatch = z.strictObject({
  policy: securityPolicy,
  evidence: z.array(securityObservation).max(Object.keys(stacks).length * 5),
});
export type SecurityPolicy = z.infer<typeof securityPolicy>;
export type SecurityObservation = z.infer<typeof securityObservation>;
export function requiredChecks(policy: SecurityPolicy) {
  return policy.profiles.flatMap(({ profile, population, external }) => {
    const tasks: {
      profile: string;
      check: SecurityObservation["check"];
      units: number;
    }[] = baselineChecks.map((check) => ({
      profile,
      check,
      units: population[check],
    }));
    if (external)
      tasks.push({ profile, check: external.provider, units: external.units });
    return tasks;
  });
}
export function securityFindings(
  policy: SecurityPolicy,
  row: SecurityObservation,
  now: number,
) {
  const blockers: string[] = [];
  if (
    row.observedAt < policy.approvedAt ||
    row.observedAt > now ||
    now >= policy.expiresAt
  )
    blockers.push("stale");
  if (row.status !== "pass" || row.required !== row.executed)
    blockers.push("incomplete");
  if (row.critical || row.high || row.unresolved) blockers.push("remediation");
  if (
    (row.profile === "mql5" && row.check === "behavior") !== !!row.supervision
  )
    blockers.push("supervision");
  const { applicability } = policy.profiles.find(
    (t) => t.profile === row.profile,
  )!;
  const required =
    applicability.surface === "web" && row.check === "behavior"
      ? applicability.controls
      : [];
  if (
    row.controls.length !== required.length ||
    required.some((id) => !row.controls.includes(id))
  )
    blockers.push("control-drift");
  return blockers;
}
