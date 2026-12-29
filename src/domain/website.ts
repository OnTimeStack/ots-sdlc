import { z } from "zod";
import { digest, key } from "./workflow.js";

// Keys identify reviewed artifacts in the host. Keep URLs and page text out of the journal.
export const websiteControls = Object.freeze({
  indexable: [
    "crawlAndRender",
    "metadata",
    "canonicalAndLocales",
    "linksAndSitemap",
    "structuredData",
    "directAnswer",
    "supportedClaims",
    "sourcesAndFreshness",
  ],
  excluded: ["readableNoindex", "sitemapExclusion"],
  private: ["accessDenied", "noPublicDisclosure"],
  local: ["localBoundary", "noDisclosure"],
} as const);
const visibility = z.enum(["indexable", "excluded", "private", "local"]);
const page = { group: key, locale: key, visibility, target: digest };
const scope = { kind: z.literal("website"), inventory: digest, policy: digest };
const nonWeb = z.strictObject({
  kind: z.literal("non-web"),
  inventory: digest,
  reason: z
    .string()
    .trim()
    .min(12)
    .max(400)
    .regex(/^[ -~]+$/),
});
const version = z.string().regex(/^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.-]+)?$/);
const floor = z.int().min(1).max(100);
const score = z.int().min(0).max(100);
const run = z.strictObject({
  artifact: digest,
  target: digest,
  version,
  profile: z.enum(["mobile", "desktop"]),
  performance: score,
  accessibility: score,
  bestPractices: score,
  seo: score,
});
const budgets = z.strictObject({
  performance: floor,
  accessibility: floor,
  bestPractices: floor,
  seo: floor,
});
const identity = (p: { group: string; locale: string }) =>
  p.group.toLowerCase() + ":" + p.locale.toLowerCase();
export const websitePlan = z.discriminatedUnion("kind", [
  nonWeb,
  z.strictObject({
    ...scope,
    version,
    budgets,
    pages: z
      .array(z.strictObject(page))
      .min(1)
      .max(100)
      .refine(
        (pages) => new Set(pages.map(identity)).size === pages.length,
        "Duplicate page and locale",
      ),
  }),
]);
const evidence = z.strictObject({
  result: z.literal("pass"),
  artifact: digest,
});
const pageReport = z.strictObject({
  ...page,
  checks: z.record(key, evidence),
  runs: z.array(run).length(6),
});
export const websiteReport = z.discriminatedUnion("kind", [
  nonWeb,
  z.strictObject({ ...scope, pages: z.array(pageReport).min(1).max(100) }),
]);

// A passing category never substitutes for content, exposure or assistive checks.
export function confirmWebsite(
  plan: z.infer<typeof websitePlan>,
  report: z.infer<typeof websiteReport>,
) {
  if (plan.inventory !== report.inventory)
    throw Error("Changed website inventory");
  if (plan.kind === "non-web") {
    if (report.kind !== "non-web" || plan.reason !== report.reason)
      throw Error("Changed website exclusion");
    return;
  }
  if (
    report.kind !== "website" ||
    plan.policy !== report.policy ||
    plan.pages.length !== report.pages.length
  )
    throw Error("Changed website policy or coverage");
  const seen = new Set<string>();
  for (const [index, expected] of plan.pages.entries()) {
    const actual = report.pages[index]!;
    if (
      actual.group !== expected.group ||
      actual.locale !== expected.locale ||
      actual.visibility !== expected.visibility ||
      actual.target !== expected.target
    )
      throw Error("Changed website page");
    const checks = websiteControls[expected.visibility];
    if (
      Object.keys(actual.checks).length !== checks.length ||
      !checks.every((name) => Object.hasOwn(actual.checks, name))
    )
      throw Error("Missing website checks");
    for (const r of actual.runs) {
      if (
        seen.has(r.artifact) ||
        r.target !== expected.target ||
        r.version !== plan.version
      )
        throw Error("Unmatched Lighthouse report");
      seen.add(r.artifact);
    }
    for (const profile of ["mobile", "desktop"]) {
      const group = actual.runs.filter((r) => r.profile === profile);
      const limits = plan.budgets;
      if (
        group.length !== 3 ||
        group.filter((r) => r.performance >= limits.performance).length < 2 ||
        group.some(
          (r) =>
            r.accessibility < limits.accessibility ||
            r.bestPractices < limits.bestPractices ||
            (expected.visibility === "indexable" && r.seo < limits.seo),
        )
      )
        throw Error("Lighthouse budget or coverage failure");
    }
  }
}
