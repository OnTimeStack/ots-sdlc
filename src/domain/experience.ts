import { websitePlan, websiteReport, confirmWebsite } from "./website.js";
import { z } from "zod";
import { digest } from "./workflow.js";

// Every control has an owner. The operator supplies the measured observations.
export const experienceControls = Object.freeze({
  ux: [
    "journey",
    "nielsen",
    "loading",
    "empty",
    "error",
    "success",
    "recovery",
    "touch",
    "responsive",
    "overlap",
    "overflow",
    "peeking",
    "containerFit",
    "safeAreas",
    "virtualKeyboard",
    "inputSwitch",
    "stateContinuity",
    "connectivity",
    "performance",
  ],
  "design-system": [
    "visual",
    "tokens",
    "typography",
    "spacing",
    "components",
    "lightMode",
    "darkMode",
    "displayDensity",
  ],
  accessibility: [
    "keyboard",
    "focus",
    "semantics",
    "screenReader",
    "contrast",
    "zoomReflow",
    "reducedMotion",
    "gestureAlternative",
  ],
  i18n: ["locale", "fallback", "formats", "textExpansion", "direction"],
} as const);
export const experienceChecks = Object.freeze(
  Object.values(experienceControls).flat(),
);
const description = z
  .string()
  .trim()
  .min(12)
  .max(400)
  .regex(/^[ -~]+$/);
const exception = z.strictObject({
  surface: z.literal("non-ui"),
  reason: description,
  inventory: digest,
});

// The chosen system may be an existing one. No dependency is selected by the engine.
export const experiencePlan = z.discriminatedUnion("surface", [
  exception,
  z.strictObject({
    surface: z.literal("ui"),
    website: websitePlan,
    journey: description,
    system: description,
    adaptation: description,
    accessibility: description,
    locales: description,
    acceptance: digest,
  }),
]);
const observation = z.strictObject({
  result: z.literal("pass"),
  artifact: digest,
});
const screenReader = observation.extend({
  method: z.literal("screen-reader-session"),
  reader: z.string().trim().min(2).max(100),
  platform: z.string().trim().min(2).max(100),
});
export const experienceReport = z.discriminatedUnion("surface", [
  exception.extend({ candidate: digest }),
  z.strictObject({
    surface: z.literal("ui"),
    candidate: digest,
    website: websiteReport,
    acceptance: digest,
    checks: z.strictObject({
      ...Object.fromEntries(
        experienceChecks.map((name) => [name, observation]),
      ),
      screenReader,
    }),
  }),
]);

export function confirmExperience(
  plan: z.infer<typeof experiencePlan>,
  candidate: string,
  input: unknown,
) {
  const report = experienceReport.parse(input);
  if (
    candidate !== report.candidate ||
    plan.surface !== report.surface ||
    (plan.surface === "ui" &&
      report.surface === "ui" &&
      plan.acceptance !== report.acceptance) ||
    (plan.surface === "non-ui" &&
      report.surface === "non-ui" &&
      (plan.reason !== report.reason || plan.inventory !== report.inventory))
  )
    throw Error("Changed experience scope");
  if (plan.surface === "ui" && report.surface === "ui")
    confirmWebsite(plan.website, report.website);
  return report;
}
