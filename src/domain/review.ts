import { experiencePlan, experienceReport } from "./experience.js";
import { z } from "zod";
import { key, digest } from "./workflow.js";

export const dimensions = [
  "requirements",
  "errors",
  "recovery",
  "concurrency",
  "delivery",
  "permissions",
  "tenancy",
  "reservations",
  "compatibility",
  "performance",
  "journey",
  "accessibility",
  "locale",
  "drift",
  "impact",
  "operations",
  "tests",
  "srp",
  "lsp",
  "dependency",
  "consumers",
] as const;
const severity = z.enum(["critical", "high", "medium", "low"]);
const area = z.enum(dimensions);
const count = z.int().nonnegative();
const identity = z.strictObject({
  id: key,
  context: digest,
  exposed: z.boolean(),
  receipt: digest,
});
const base = {
  requirement: key,
  location: key,
  line: z.int().positive(),
  scenario: key,
  evidence: digest,
};
const probe = z.discriminatedUnion("kind", [
  z.strictObject({
    ...base,
    kind: z.enum(["reservations", "delivery"]),
    limit: count,
    observed: count,
  }),
  z.strictObject({
    ...base,
    kind: z.literal("compatibility"),
    consumer: key,
    unit: key,
    actualUnit: key,
  }),
  z.strictObject({
    ...base,
    kind: z.literal("dependency"),
    origin: key,
    approved: z.boolean(),
    installEffect: z.boolean(),
  }),
  z.strictObject({
    ...base,
    kind: z.literal("invariant"),
    area: area.exclude([
      "reservations",
      "delivery",
      "compatibility",
      "dependency",
    ]),
    severity,
    expected: key,
    actual: key,
    alternative: key,
    correction: key,
  }),
]);
export const reviewSchema = z.strictObject({
  version: z.literal(1),
  scope: z.enum([
    "task",
    "diff",
    "pr",
    "repository",
    "architecture",
    "journey",
    "release",
  ]),
  task: key,
  revision: digest,
  base: digest.nullable(),
  pin: digest,
  author: key,
  context: digest,
  reviewer: identity.nullable(),
  total: count,
  visited: count,
  excluded: count,
  unresolved: count,
  required: z.array(area).min(1),
  probes: z.array(probe).max(2048),
  baseline: z.array(probe).max(2048),
  suggestions: z
    .array(z.strictObject({ location: key, alternative: key, tradeoff: key }))
    .max(256),
});
export type ReviewInput = z.infer<typeof reviewSchema>;
export type Level = z.infer<typeof severity>;
export type Probe = z.infer<typeof probe>;
export function findings(p: Probe) {
  switch (p.kind) {
    case "delivery":
    case "reservations":
      return {
        area: p.kind,
        severity: "critical",
        expected: p.limit,
        actual: p.observed,
        failed: p.observed > p.limit,
        confirmed: true,
        correction:
          p.kind === "delivery"
            ? "deduplicate-before-delivery"
            : "enforce-before-reservation",
      };
    case "compatibility":
      return {
        area: p.kind,
        severity: "high",
        expected: p.unit,
        actual: p.actualUnit,
        failed: p.unit !== p.actualUnit,
        confirmed: true,
        correction: "preserve-consumer-unit",
        consumer: p.consumer,
      };
    case "dependency":
      return {
        area: p.kind,
        severity: "high",
        expected: "reviewed-install",
        actual: p.origin,
        failed: !p.approved,
        confirmed: p.approved,
        installEffect: p.installEffect,
        correction: "review-origin-and-install-effects",
      };
    case "invariant":
      return {
        area: p.area,
        severity: p.severity,
        expected: p.expected,
        actual: p.actual,
        failed: p.expected !== p.actual,
        confirmed: p.alternative === p.expected,
        correction: p.correction,
      };
  }
}
const observation = z.strictObject({
  case: key,
  defect: key,
  severity,
  minutes: count,
});
export function scorePairs(inputs: unknown, reports: unknown) {
  const seeds = z.array(observation.omit({ minutes: true })).parse(inputs);
  const rows = z.array(observation).parse(reports);
  const id = (x: { case: string; defect: string }) =>
    JSON.stringify([x.case, x.defect]);
  if (new Set(seeds.map(id)).size !== seeds.length)
    throw Error("Duplicate seed");
  return severity.options.map((level) => {
    const expected = new Set(seeds.filter((s) => s.severity === level).map(id));
    const seen = new Set<string>(),
      hits = new Set<string>();
    const samples = rows.filter((r) => r.severity === level);
    let duplicates = 0,
      falseBlocks = 0;
    for (const r of samples) {
      const name = id(r);
      if (seen.has(name)) duplicates++;
      else if (expected.has(name)) hits.add(name);
      else if (level === "critical" || level === "high") falseBlocks++;
      seen.add(name);
    }
    return {
      level,
      hits: hits.size,
      missed: expected.size - hits.size,
      duplicates,
      falseBlocks,
      precision: samples.length ? hits.size / samples.length : null,
      recall: expected.size ? hits.size / expected.size : null,
      minutes: samples.reduce((n, r) => n + r.minutes, 0),
    };
  });
}
const label = z.strictObject({
  case: key,
  reviewer: key,
  rubric: digest,
  decision: z.enum(["pass", "fail", "defer"]),
  receipt: digest,
});
export type Label = z.infer<typeof label>;
export function agreement(first: Label[], second: Label[]) {
  const [a, b] = [first, second].map((rows) =>
    z.array(label).min(1).parse(rows),
  ) as [Label[], Label[]];
  const right = new Map(b.map((r) => [r.case, r]));
  if (
    right.size !== b.length ||
    a.length !== b.length ||
    new Set(a.map((r) => r.case)).size !== a.length ||
    new Set([...a, ...b].map((r) => r.rubric)).size !== 1 ||
    [a, b].some((rows) => new Set(rows.map((r) => r.reviewer)).size !== 1) ||
    a[0]!.reviewer === b[0]!.reviewer
  )
    throw Error("Unpaired labels");
  let pp = 0,
    pf = 0,
    fp = 0,
    ff = 0;
  for (const x of a) {
    const y = right.get(x.case);
    if (!y) throw Error("Unpaired labels");
    if (x.decision === "defer" || y.decision === "defer") continue;
    if (x.decision === "pass") {
      if (y.decision === "pass") pp++;
      else pf++;
    } else if (y.decision === "fail") ff++;
    else fp++;
  }
  const n = pp + pf + fp + ff;
  const chance = (pp + pf) * (pp + fp) + (fp + ff) * (pf + ff);
  return {
    pp,
    pf,
    fp,
    ff,
    paired: n,
    deferred: a.length - n,
    observed: n ? (pp + ff) / n : null,
    kappa:
      n * n === chance ? null : ((pp + ff) * n - chance) / (n * n - chance),
    adjudicate: pf + fp > 0 || n < a.length,
  };
}
export function recordLabel(previous: Label[], next: Label) {
  const rows = z.array(label).parse([...previous, next]);
  if (new Set(rows.map((r) => r.receipt)).size !== rows.length)
    throw Error("Duplicate label");
  return rows;
}

// Public routing metadata only. The host selects and isolates actual inputs.
export const specialistPlan = Object.freeze(
  [
    {
      role: "architecture",
      context:
        "Module graph, approved boundaries, layout, SRP and substitution contracts",
    },
    {
      role: "documentation",
      context:
        "Guide, commands, links, decisions and observed product changes. For website GEO, verify visible public claims against current sources and check attribution, entity consistency and structured data.",
    },
    {
      role: "agent-guidance",
      context:
        "Instruction inventory, applicable rules, conflicts and activation",
    },
    {
      role: "security",
      context:
        "Data flows, trust boundaries, dependencies and private defensive checks. Check website exposure across HTML, metadata, structured data, caches and sitemaps. Require access control for private pages. Respect exclusions and local boundaries.",
    },
    {
      role: "qa",
      context:
        "Acceptance cases, native executions, coverage and regression evidence. Verify Lighthouse reports for the same website candidate with three mobile and three desktop runs per representative page against pre-agreed budgets. Gate the SEO score only for indexable pages.",
    },
    {
      role: "platform",
      context:
        "Runtime profile, build, environment and applicable delivery controls. Check density, degraded connectivity and interaction latency against the experience plan. Review website SEO by page group and locale, including HTTP status, crawl and index directives, canonical links, rendered metadata, internal links, language alternates and sitemaps.",
    },
    {
      role: "ux",
      context:
        "Check applicability and explain exclusions. Test the critical journey against Nielsen heuristics, feedback, recovery, spacing, reflow, overlap, overflow and intentional carousel peeking. Check container fit, safe areas, software keyboard, focus and state after switching inputs or resizing. Check task performance and recovery as connectivity changes. Review website AEO for clear, visible answers matching user intent and locale, with necessary qualifications and useful next steps.",
    },
    {
      role: "design-system",
      context:
        "Check applicability and explain exclusions. Compare rendered components with approved platform or Material Design patterns, tokens, typography, display density, light and dark themes, and Storybook states or native previews.",
    },
    {
      role: "accessibility",
      context:
        "Check applicability and explain exclusions. Verify WCAG 2.2 AA evidence for keyboard and focus, screen reader operation, contrast, zoom, touch target dimensions, alternatives to dragging and reduced motion.",
    },
    {
      role: "i18n",
      context:
        "Check applicability and explain exclusions. Verify locales, message fallback, plurals, formatting, long strings and RTL behavior without truncation or displaced controls.",
    },
    {
      role: "integration",
      context:
        "Cross-module effects, user journey and unresolved specialist findings",
    },
  ].map((item) => Object.freeze(item)),
);

export const specialistEvidence = z.array(
  z.strictObject({
    role: key,
    task: key,
    revision: digest,
    pin: digest,
    author: key,
    reviewer: key,
    context: digest,
    receipt: digest,
    output: digest,
    start: z.int().positive(),
    end: z.int().positive(),
    result: z.literal("pass"),
    experience: z
      .strictObject({ plan: experiencePlan, report: experienceReport })
      .optional(),
  }),
);
export type SpecialistEvidence = z.infer<typeof specialistEvidence>[number];
