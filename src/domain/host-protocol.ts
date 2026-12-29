import { z } from "zod";
import { digest, key } from "./workflow.js";
import { request } from "./evaluation.js";
import { reviewSchema } from "./review.js";

export const hosts = ["claude", "codex", "antigravity", "grok"] as const;
export const executionClients = [...hosts, "opencode"] as const;
export const edition = z.enum(["manual", "directory"]);
import { adapterVersion } from "./version.js";
export { adapterVersion };
export const hostSchema = z.strictObject({
  protocol: z.literal(1),
  host: z.enum(executionClients),
  edition,
  version: key,
  adapter: z.literal(adapterVersion),
  core: z.literal(adapterVersion),
  surface: z.enum(["editor", "cli"]),
  signals: z.array(z.enum(["command", "editor", "git", "hook"])).max(4),
  hooks: z.boolean(),
  interception: z.boolean(),
  telemetry: z.boolean(),
  simulated: z.boolean(),
});
export type Host = z.infer<typeof hostSchema>;
export function capabilities(value: unknown) {
  const h = hostSchema.parse(value);
  return {
    ...h,
    automatic:
      h.host !== "grok" &&
      h.edition === "manual" &&
      h.hooks &&
      h.interception &&
      h.telemetry &&
      h.signals.includes("hook"),
    liveQualified: false,
    model: null,
  };
}
const operation = z.enum(["check", "review", "pause", "resume"]);
export const hostEvent = z.strictObject({
  protocol: z.literal(1),
  signal: z.enum(["command", "editor", "git", "hook"]),
  task: key,
  parent: key,
  tenant: key,
  revision: digest,
  policy: digest,
  operation,
  attempt: key,
  logical: key,
  actor: key,
  arguments: digest,
  deadline: z.int().positive(),
  destination: key,
  restricted: z.boolean(),
});
export type HostEvent = z.infer<typeof hostEvent>;
export const hooks = z
  .array(z.enum(["allow", "abstain", "deny", "unknown", "timeout"]))
  .max(64);
export function combine(input: unknown) {
  const parsed = hooks.safeParse(input);
  if (!parsed.success) return "hold";
  if (parsed.data.includes("deny")) return "deny";
  return parsed.data.some((x) => x === "unknown" || x === "timeout")
    ? "hold"
    : "continue";
}
export const outcome = z.strictObject({
  status: z.enum(["pass", "fail", "held", "paused", "resumed"]),
  destination: key,
  receipt: digest,
});
export const publicTools = {
  ots_status: z.strictObject({}),
  ots_check: request,
  ots_review: reviewSchema,
  ots_route: z.strictObject({
    intent: z.enum([
      "discover",
      "plan",
      "implement",
      "review",
      "fix",
      "deliver",
      "pause",
      "resume",
    ]),
  }),
};
export type Tool = keyof typeof publicTools;
export function route(value: unknown) {
  const { intent } = publicTools.ots_route.parse(value);
  const map = {
    discover: "discovery",
    plan: "specification",
    implement: "implementation",
    review: "adversarial-review",
    fix: "regression",
    deliver: "verification",
    pause: "handoff",
    resume: "handoff",
  };
  return {
    workflow: map[intent],
    needsTrustedHost: true,
    specialistEvidence: "required-for-progression",
    authorized: false,
  };
}
