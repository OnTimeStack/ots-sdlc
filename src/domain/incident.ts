import { z } from "zod";
import { key, digest } from "./workflow.js";
const count = z.int().nonnegative().max(1_000_000_000);
const time = z.int().nonnegative();
export const incidentSchema = z.strictObject({
  version: z.literal(1),
  id: key,
  release: digest,
  impact: key,
  owner: key,
  source: z.enum(["alert", "incident", "support", "revert", "postmortem"]),
  family: digest,
  session: digest,
  evidence: digest,
  harm: key,
  gap: key,
  stage: key,
  severity: z.int().min(1).max(4),
  affected: count.positive(),
  at: time,
  retainUntil: time,
  privacy: digest,
});
export type Signal = z.infer<typeof incidentSchema>;
const measurement = z.strictObject({
  failures: count,
  exposure: count.positive(),
});
export const lessonSchema = z.strictObject({
  version: z.literal(1),
  snapshot: digest,
  definition: digest,
  scope: key,
  kind: z.enum(["regression", "invariant", "guardrail", "static-check"]),
  rule: digest,
  example: digest,
  privacy: digest,
  reviewer: key,
  expires: time,
  recheck: time,
  labels: z
    .array(z.strictObject({ session: digest, modes: z.array(key).max(32) }))
    .max(2048),
  mode: key,
  cause: digest,
  alternative: key,
  intervention: key,
  resourceLimit: count,
  disqualifier: key,
  before: measurement,
  after: measurement,
  control: measurement.nullable(),
  baseline: digest,
  correction: digest,
  neighbor: digest,
  reproduced: z.boolean(),
  fixed: z.boolean(),
  healthy: z.boolean(),
  maxFalseRate: z.number().min(0).max(1),
});
export type Lesson = z.infer<typeof lessonSchema>;
export function classify(records: Signal[], l: Lesson) {
  const sessions = new Set(records.map((r) => r.session));
  const counts = new Map<string, number>();
  for (const row of l.labels) {
    if (!sessions.delete(row.session)) throw Error("Unexpected label");
    for (const mode of new Set(row.modes))
      counts.set(mode, (counts.get(mode) ?? 0) + 1);
  }
  for (const m of [l.before, l.after, l.control])
    if (m && m.failures > m.exposure) throw Error("Invalid denominator");
  const complete = sessions.size === 0 && (counts.get(l.mode) ?? 0) > 0;
  const rate = (m: Lesson["before"]) => m.failures / m.exposure;
  const supported =
    complete &&
    l.control !== null &&
    rate(l.before) > rate(l.control) &&
    rate(l.before) > rate(l.after) &&
    l.reproduced &&
    l.fixed &&
    l.healthy &&
    new Set([l.baseline, l.correction, l.neighbor]).size === 3;
  return {
    counts: Object.fromEntries(counts),
    missing: sessions.size,
    supported,
  };
}
export const feedbackSchema = z.strictObject({
  id: key,
  exposure: count.positive(),
  recurrence: count,
  safe: count,
  falseBlocks: count,
});
export const sharingSchema = z.strictObject({
  recipient: key,
  sanitized: digest,
  privacy: digest,
  expires: time,
});
export function metrics(rows: z.infer<typeof feedbackSchema>[]) {
  const sum = (k: Exclude<keyof (typeof rows)[number], "id">) =>
    rows.reduce((n, r) => n + r[k], 0);
  const safe = sum("safe"),
    exposure = sum("exposure");
  return {
    exposure,
    recurrence: exposure ? sum("recurrence") / exposure : null,
    falseRate: safe ? sum("falseBlocks") / safe : null,
  };
}
