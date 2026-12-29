import { experiencePlan } from "./experience.js";
import { z } from "zod";
import { key, digest } from "./workflow.js";

const roles = [
  "product",
  "technology",
  "engineering",
  "ux",
  "design-system",
  "accessibility",
  "i18n",
] as const;
const role = z.enum(roles);
export const challengers = Object.freeze([
  Object.freeze({
    role: roles[0],
    focus:
      "Challenge demand, friction, accessibility and the smallest useful outcome. For website AEO, identify questions and user intent by locale. Which answers belong on public pages?",
  }),
  Object.freeze({
    role: roles[1],
    focus:
      "Challenge feasibility, data flow, privacy, platform limits and simpler alternatives. For website SEO, classify each affected page group and locale as indexable, excluded, private or local. Identify rendering and exposure risks.",
  }),
  Object.freeze({
    role: roles[2],
    focus:
      "Challenge failure modes, testability, maintenance, compatibility and rollback. For website GEO, identify authoritative sources and stale or unverifiable claims. Identify representative Lighthouse scenarios.",
  }),
  Object.freeze({
    role: roles[3],
    focus:
      "Establish applicability and explain exclusions. Compare user journeys with Nielsen heuristics across platform, input and network constraints. Where might users get stuck, make a mistake or need recovery?",
  }),
  Object.freeze({
    role: roles[4],
    focus:
      "Establish applicability and explain exclusions. Compare existing components and platform conventions with Material Design. Can approved tokens and patterns support each path?",
  }),
  Object.freeze({
    role: roles[5],
    focus:
      "Establish applicability and explain exclusions. Identify barriers to the outcome with a keyboard, screen reader, touch or magnification. What alternative avoids them?",
  }),
  Object.freeze({
    role: roles[6],
    focus:
      "Establish applicability and explain exclusions. Identify supported languages, scripts, reading directions and regional formats. What path reduces translation and layout risks?",
  }),
]);
const summary = z.string().trim().min(4).max(400);
const option = z.strictObject({
  id: key,
  approach: summary,
  cost: summary,
  processing: z.enum(["local", "remote", "none"]),
  data: summary,
  experiment: summary,
  reconsider: summary,
  constraint: summary.nullable(),
});
const critique = z.strictObject({
  role,
  objection: summary,
  response: summary,
  reconsider: summary,
  order: z.array(key).max(5),
});
export const comparisonSchema = z.strictObject({
  audience: summary,
  outcome: summary,
  localOnly: z.boolean(),
  question: summary.nullable(),
  options: z.array(option).min(2).max(5),
  critiques: z.array(critique).length(roles.length),
});
const normalized = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
function distinct(values: string[]) {
  const ids = values.map(normalized);
  if (ids.includes("") || new Set(ids).size !== values.length)
    throw Error("Repeated feature evidence");
}

// Equal ordinal weights. Remove infeasible options before counting ranks.
export function compareFeatures(input: unknown) {
  const comparison = comparisonSchema.parse(input);
  const { options, critiques, localOnly, question } = comparison;
  const ids = options.map((o) => o.id);
  distinct(ids);
  distinct(options.map((o) => o.approach));
  distinct(critiques.map((c) => c.role));
  const excluded = options
    .filter(
      (o) => o.constraint !== null || (localOnly && o.processing === "remote"),
    )
    .map((o) => o.id);
  const eligible = ids.filter((id) => !excluded.includes(id));
  const orders = critiques.map(({ order }) => {
    if (
      new Set(order).size !== order.length ||
      order.some((id) => !ids.includes(id)) ||
      !eligible.every((id) => order.includes(id))
    )
      throw Error("Incomplete comparison");
    return order.filter((id) => eligible.includes(id));
  });
  const ranking = eligible
    .map((id) => ({
      id,
      rankSum: orders.reduce((n, list) => n + list.indexOf(id) + 1, 0),
    }))
    .sort((a, b) => a.rankSum - b.rankSum);
  const recommended =
    question || ranking[0]?.rankSum === ranking[1]?.rankSum
      ? null
      : (ranking[0]?.id ?? null);
  return { comparison, ranking, excluded, recommended };
}
export const planners = Object.freeze([
  Object.freeze({
    role: roles[0],
    focus:
      "Challenge the MVP. What first outcome helps users and what can wait? For website AEO, prototype a visible direct answer with its limits and next step for each public intent.",
  }),
  Object.freeze({
    role: roles[1],
    focus:
      "What can the MVP omit without losing privacy or feasibility? Freeze website SEO expectations per page group and locale, including status, rendering, canonical links, indexing, sitemap and private access.",
  }),
  Object.freeze({
    role: roles[2],
    focus:
      "How can we test the MVP end to end and validate it with a synthetic prototype? For website GEO, specify claim, citation and freshness checks. Freeze Lighthouse budgets and three mobile and three desktop runs per representative page. Gate SEO scores only for indexable pages.",
  }),
  Object.freeze({
    role: roles[3],
    focus:
      "Establish applicability and explain exclusions. Plan a prototype of the critical task, its loading, empty, error and success states, undo and recovery. Define a measurable usability test across pane resizing, input switching, software keyboard and offline recovery. Preserve state and focus.",
  }),
  Object.freeze({
    role: roles[4],
    focus:
      "Establish applicability and explain exclusions. Specify semantic color, typography and spacing tokens, light and dark themes, reusable components and Storybook stories or platform previews.",
  }),
  Object.freeze({
    role: roles[5],
    focus:
      "Establish applicability and explain exclusions. Specify WCAG 2.2 AA tests for keyboard order, visible focus, screen reader output, contrast, touch targets, reflow and reduced motion.",
  }),
  Object.freeze({
    role: roles[6],
    focus:
      "Establish applicability and explain exclusions. Specify message keys, fallback, plurals, locale formats and direction. Prototype long translations and RTL at narrow widths.",
  }),
]);
const report = z.strictObject({
  role,
  reviewer: key,
  context: digest,
  receipt: digest,
});
export const refinementSchema = z.strictObject({
  task: key,
  pin: digest,
  revision: digest,
  comparison: comparisonSchema,
  comparisonPin: digest,
  reports: z.array(report).length(roles.length),
  choice: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("select"), option: key }),
    z.strictObject({ kind: z.literal("delegate") }),
  ]),
  receipt: digest,
});
export type Refinement = z.infer<typeof refinementSchema>;
function independent(
  s: Pick<Refinement, "reports" | "receipt">,
  author: string,
) {
  distinct(s.reports.map((r) => r.role));
  distinct([author, ...s.reports.map((r) => r.reviewer)]);
  distinct(s.reports.map((r) => r.context));
  distinct([s.receipt, ...s.reports.map((r) => r.receipt)]);
}
export function resolveFeature(s: Refinement, author: string) {
  const { ranking, recommended, comparison } = compareFeatures(s.comparison);
  independent(s, author);
  const selected = s.choice.kind === "select" ? s.choice.option : recommended;
  if (
    comparison.question ||
    !selected ||
    !ranking.some((r) => r.id === selected)
  )
    throw Error("Unresolved feature");
  return selected;
}

// Only completed dispositions are admissible. An accepted invitation is still pending.
export const planningSchema = z.strictObject({
  task: key,
  pin: digest,
  revision: digest,
  decision: digest,
  experience: experiencePlan,
  mvp: z.strictObject({
    first: summary,
    safeguards: summary,
    success: summary,
    expansion: z.strictObject({ later: summary, when: summary }).nullable(),
    choice: z.enum(["selected", "delegated"]),
  }),
  reports: z
    .array(report.extend({ challenge: summary, response: summary }))
    .length(roles.length),
  offer: z.strictObject({
    format: z.enum(["interactive", "walkthrough", "simulation", "sample"]),
    scenario: summary,
    question: summary,
    synthetic: z.literal(true),
  }),
  response: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("declined") }),
    z.strictObject({
      kind: z.literal("validated"),
      artifact: digest,
      feedback: digest,
    }),
  ]),
  receipt: digest,
});
export type PlanningDecision = z.infer<typeof planningSchema>;
export function validatePlanning(s: PlanningDecision, author: string) {
  independent(s, author);
  if (s.mvp.expansion) distinct([s.mvp.first, s.mvp.expansion.later]);
}
