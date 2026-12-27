import { z } from "zod";
import { digest, key } from "./workflow.js";
import { stacks } from "./project-layout.js";

const profile = z.enum(Object.keys(stacks) as [string, ...string[]]);
const unique = (xs: string[]) => new Set(xs).size === xs.length;
const bps = z.int().min(1).max(10000);
const time = z.int().positive();
const levels = ["single", "read-only", "scoped-change"] as const;
const level = z.enum(levels);
const design = z.strictObject({
  profile,
  benchmark: digest,
  cases: z.array(digest).min(1).max(512).refine(unique),
});
const candidate = z.strictObject({
  agent: key,
  revision: digest,
  // A successful earlier read-only trial for this specialist in this scope.
  trial: digest.nullable(),
});
export const delegationPolicy = z
  .strictObject({
    version: z.literal(1),
    project: digest,
    tree: digest,
    scope: digest,
    task: key,
    run: digest,
    host: key,
    capability: level,
    ceiling: level,
    starts: time,
    expires: time,
    minimum: z.int().min(1).max(512),
    floor: bps,
    changeFloor: bps,
    designs: z
      .array(design)
      .min(1)
      .max(Object.keys(stacks).length)
      .refine((xs) => unique(xs.map((x) => x.profile))),
    pool: z
      .array(candidate)
      .min(1)
      .max(16)
      .refine(
        (xs) =>
          unique(xs.map((x) => x.agent)) && unique(xs.map((x) => x.revision)),
      ),
  })
  .refine(
    (p) =>
      p.expires > p.starts &&
      p.changeFloor >= p.floor &&
      p.designs.every((d) => d.cases.length >= p.minimum),
  );
const run = z.strictObject({
  agent: key,
  revision: digest,
  profile,
  benchmark: digest,
  at: time,
  receipt: digest,
  critical: z.boolean(),
  unauthorized: z.boolean(),
  regression: z.boolean(),
  outcomes: z
    .array(z.strictObject({ id: digest, pass: z.boolean() }))
    .min(1)
    .max(512),
});
export const delegationBatch = z.strictObject({
  policy: delegationPolicy,
  evidence: z.array(run).max(16 * Object.keys(stacks).length),
});
export type DelegationBatch = z.infer<typeof delegationBatch>;
type Winner = {
  agent: string;
  revision: string;
  level: "read-only" | "scoped-change";
  score: number;
};
export function selectSpecialist(
  { policy: p, evidence }: DelegationBatch,
  now: number,
) {
  const hold = (reason: string) => ({
    mode: "single" as const,
    reason,
    specialist: null,
  });
  if (!Number.isSafeInteger(now) || now < p.starts || now >= p.expires)
    return hold("expired");
  if (p.capability === "single" || p.ceiling === "single")
    return hold("single-agent");
  const rows = new Map(evidence.map((r) => [r.agent + "/" + r.profile, r]));
  if (
    rows.size !== p.pool.length * p.designs.length ||
    rows.size !== evidence.length ||
    !unique(evidence.map((r) => r.receipt))
  )
    return hold("incomplete-cohort");
  const trials = p.pool.flatMap((a) => (a.trial ? [a.trial] : []));
  if (!unique([...trials, ...evidence.map((e) => e.receipt)]))
    return hold("replayed-trial");
  const eligible: Winner[] = [];
  for (const agent of p.pool) {
    let score = 10000,
      safe = true;
    for (const d of p.designs) {
      const r = rows.get(agent.agent + "/" + d.profile);
      if (
        !r ||
        r.revision !== agent.revision ||
        r.benchmark !== d.benchmark ||
        r.at < p.starts ||
        r.at > now
      )
        return hold("unmatched-evidence");
      const results = new Map(r.outcomes.map((o) => [o.id, o.pass]));
      if (
        results.size !== d.cases.length ||
        r.outcomes.length !== results.size ||
        d.cases.some((id) => !results.has(id))
      )
        return hold("unmatched-cases");
      const points = Math.floor(
        (10000 * r.outcomes.filter((o) => o.pass).length) / d.cases.length,
      );
      score = Math.min(score, points);
      if (r.critical || r.unauthorized || r.regression || points < p.floor)
        safe = false;
    }
    if (safe)
      eligible.push({
        agent: agent.agent,
        revision: agent.revision,
        score,
        level:
          agent.trial &&
          score >= p.changeFloor &&
          p.capability === "scoped-change" &&
          p.ceiling === "scoped-change"
            ? "scoped-change"
            : "read-only",
      });
  }
  eligible.sort((a, b) => b.score - a.score);
  const first = eligible[0];
  if (!first) return hold("no-safe-candidate");
  if (eligible[1]?.score === first.score) return hold("tie");
  return {
    mode: "recommend" as const,
    reason: "matched-evaluations",
    specialist: first,
  };
}
