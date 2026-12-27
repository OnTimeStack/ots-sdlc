import { z } from "zod";
import { digest, key } from "./workflow.js";
import { monitoringWindow } from "./monitoring.js";
const finding = z.discriminatedUnion("reason", [
  z.strictObject({
    id: z.string().max(150),
    reason: z.literal("errors"),
    route: z.literal("triage"),
  }),
  z.strictObject({
    id: z.string().max(150),
    reason: z.literal("latency"),
    route: z.literal("specification"),
  }),
]);
export const feedbackInput = z.strictObject({
  version: z.literal(1),
  tenant: key,
  repository: z
    .string()
    .regex(/^[a-zA-Z0-9-]{1,39}\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,99}$/),
  window: monitoringWindow,
  review: z.strictObject({
    binding: digest,
    receipt: digest,
    payload: digest,
    slot: digest,
    profiles: z.array(key).min(1).max(64),
    hold: z.literal(true),
    incomplete: z.literal(false),
    privateReview: z.literal(false),
    replay: z.literal(false),
    read: z.literal(true),
    authorized: z.literal(false),
    findings: z.array(finding).min(1).max(4096),
  }),
  family: digest,
  reason: z.enum(["errors", "latency"]),
  assessment: z.enum(["unconfirmed", "localized", "structural"]),
  owner: key,
  privacy: digest,
  severity: z.int().min(1).max(4),
  affected: z.int().positive().max(1000000000),
  retainUntil: z.int().positive(),
});
export type FeedbackInput = z.infer<typeof feedbackInput>;
export function triage(data: FeedbackInput) {
  const { window: p, review: r } = data;
  const required = [...p.profiles].sort();
  const allowed = new Map(p.families.map((f) => [f.id, f]));
  const ids = new Set<string>();
  for (const f of r.findings) {
    const family = f.id.split(".")[1];
    if (
      !family ||
      !allowed.has(family) ||
      f.id !== [p.release, family, f.reason].join(".") ||
      ids.has(f.id)
    )
      throw Error("Invalid monitored finding");
    ids.add(f.id);
  }
  const target = allowed.get(data.family);
  if (
    required.join("/") !== r.profiles.join("/") ||
    !target ||
    data.affected > target.requests ||
    !ids.has([p.release, data.family, data.reason].join(".")) ||
    data.retainUntil <= p.until
  )
    throw Error("Invalid scope");
  if (data.assessment === "unconfirmed") return "investigate";
  if (
    data.reason === "latency" ||
    data.assessment === "structural" ||
    data.severity >= 3
  )
    return "specification";
  return "fix";
}
