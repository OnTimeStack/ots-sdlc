import { z } from "zod";
import { stacks } from "./project-layout.js";
import { digest } from "./workflow.js";

export const services = [
  "openTelemetry",
  "apm",
  "beats",
  "logstash",
  "elasticsearch",
  "kibana",
  "monitoringAgent",
] as const;
export const modes = ["prepare-only", "reuse", "provision"] as const;
export const monitoringChoices = z.partialRecord(
  z.enum(services),
  z.enum(modes),
);
export function monitoringPlan(input: unknown, profiles: string[]) {
  const choices = monitoringChoices.parse(input);
  if (
    profiles.some((p) => !Object.hasOwn(stacks, p)) ||
    new Set(profiles).size !== profiles.length
  )
    throw Error("Invalid monitoring profiles");
  const questions = services.filter((k) => !choices[k]);
  return {
    questions,
    modes,
    choices,
    components: services.map((component) => ({
      component,
      step:
        choices[component] === "reuse"
          ? "verify-access-and-isolation"
          : choices[component] === "provision"
            ? "review-cost-retention-and-rollback"
            : choices[component] === "prepare-only"
              ? "keep-disabled"
              : "ask-owner",
    })),
    profiles: [...profiles].sort().map((profile) => ({
      profile,
      signals: ["log", "trace", "metric"],
      enabled: false,
    })),
    externalAction: false,
    authorized: false,
  };
}
const epoch = z.int().positive().max(18446744073);
const family = z.strictObject({
  id: digest,
  profile: z.enum(Object.keys(stacks) as [string, ...string[]]),
  requests: z.int().positive().max(1000000000),
});
export const monitoringWindow = z
  .strictObject({
    version: z.literal(1),
    project: digest,
    release: digest,
    until: epoch.min(86401),
    source: z.enum(["signals", "elastic"]),
    monitoring: monitoringChoices,
    profiles: z
      .array(family.shape.profile)
      .min(1)
      .max(Object.keys(stacks).length),
    families: z
      .array(family)
      .min(1)
      .max(2048)
      .refine((xs) => new Set(xs.map((f) => f.id)).size === xs.length),
    minRequests: z.int().positive().max(1000000000),
    maxErrorBps: z.int().min(0).max(10000),
    p95: z.int().nonnegative().max(1000000000),
  })
  .refine((p) => {
    const actual = new Set(p.families.map((f) => f.profile));
    return (
      new Set(p.profiles).size === p.profiles.length &&
      p.profiles.length === actual.size &&
      p.profiles.every((profile) => actual.has(profile))
    );
  });

export function eligibleWindow(p: z.infer<typeof monitoringWindow>) {
  const enabled = (k: (typeof services)[number]) =>
    ["reuse", "provision"].includes(p.monitoring[k] ?? "");
  return (
    p.until % 86400 === 0 &&
    services.every((k) => !!p.monitoring[k]) &&
    enabled("monitoringAgent") &&
    (p.source === "elastic"
      ? enabled("elasticsearch")
      : enabled("openTelemetry") || enabled("apm"))
  );
}
