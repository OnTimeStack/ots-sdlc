import { z } from "zod";
import { key, digest } from "./workflow.js";
export const copy = z
  .string()
  .trim()
  .min(1)
  .max(240)
  .regex(/^[A-Za-z0-9À-ÖØ-öø-ÿ .,?!%&'()\-]+$/)
  .refine(
    (s) =>
      !/(?:^[-+]|\b(?:usd|eur|brl|gbp|price|rate|payment|cost|invoice|fees?|dollars?|euros?|reais|priced|quotation|pre[cç]os?|val(?:or|ores)|tarifas?|paga(?:mentos?|r|s?)|pagos?|custos?|password|token|secret|upload|ignore previous|signature)\b|(?:\d[ .()\-]*){7,})/i.test(
        s,
      ),
  )
  .refine((s) => s.split(" ").every((word) => word.length <= 32));
const scope = z.strictObject({
  title: copy.refine((s) => s.split(" ").every((word) => word.length <= 19)),
  recipient: copy,
  user: copy,
  job: copy,
  friction: copy,
  alternative: copy,
  outcome: copy,
  metric: copy,
  guardrail: copy,
  constraints: copy,
  accessibility: copy,
  approach: copy,
  phases: z
    .array(
      z.strictObject({
        id: key,
        name: copy,
        optional: z.boolean(),
        deliverable: copy,
        acceptance: copy,
        owner: copy,
        dependency: copy,
      }),
    )
    .min(1)
    .max(120),
  exclusions: z.array(copy).min(1).max(16),
  open: z.array(copy).max(16),
  next: copy,
});
export const discoverySchema = z.strictObject({
  version: z.literal(1),
  revision: z.int().positive(),
  tenant: key,
  scope,
  brand: z
    .strictObject({
      tenant: key,
      version: z.int().positive(),
      supplier: copy.max(60),
      color: z.string().regex(/^[0-9A-F]{6}$/),
      mark: z
        .string()
        .regex(/^[A-Z]{1,3}$/)
        .nullable(),
    })
    .nullable(),
  internal: z.strictObject({
    note: z.string().max(1000),
    risks: z.array(key).max(32),
  }),
});
export type Draft = z.infer<typeof discoverySchema>;
export function projection(value: unknown) {
  const d = discoverySchema.parse(value);
  if (d.brand && d.brand.tenant !== d.tenant) throw Error("Supplier mismatch");
  if (new Set(d.scope.phases.map((p) => p.id)).size !== d.scope.phases.length)
    throw Error("Duplicate phase");
  const color = d.brand?.color ?? "234455";
  const luminance = [0, 2, 4].reduce((sum, i) => {
    const n = parseInt(color.slice(i, i + 2), 16) / 255;
    return (
      sum +
      (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4) *
        [0.2126, 0.7152, 0.0722][i / 2]!
    );
  }, 0);
  const { phases, ...rest } = d.scope;
  return {
    version: 1,
    revision: d.revision,
    status: "Unpriced draft",
    supplier: d.brand?.supplier ?? null,
    mark: d.brand?.mark ?? null,
    color: luminance > 0.183 ? "234455" : color,
    ...rest,
    phases: phases.map(({ id, ...publicPhase }) => publicPhase),
  };
}
export type Preview = ReturnType<typeof projection>;
export const uncertainties = {
  decision: "adr",
  integration: "sequence",
  data: "erd",
  layout: "wireframe",
  appearance: "mockup",
  interaction: "prototype",
  feasibility: "spike",
  trust: "threat-model",
} as const;
export function discover(
  partial: Partial<Draft["scope"]>,
  uncertainty: keyof typeof uncertainties | null,
) {
  const gaps = Object.entries(scope.shape)
    .filter(
      ([field, rule]) =>
        !rule.safeParse(partial[field as keyof typeof partial]).success,
    )
    .map(([name]) => name);
  return {
    gaps,
    artifact: uncertainty ? uncertainties[uncertainty] : null,
    offerDraft: !!partial.outcome,
    ready: !gaps.length,
    price: null,
    schedule: null,
  };
}
const catalog = {
  "react-vite": "Storybook for React with Vite",
  "react-webpack": "Storybook for React with Webpack",
  "vue-vite": "Storybook for Vue with Vite",
  angular: "Storybook for Angular",
  "svelte-with-vite": "Storybook using the Svelte renderer and Vite builder",
  next: "Storybook for Next.js",
  "web-components-vite": "Storybook for Web Components with Vite",
  "react-native": "Storybook for React Native on device",
  flutter: "Widgetbook",
  compose: "Compose Preview",
  swiftui: "Xcode previews",
};
const rank = z.int().min(0).max(5);
const option = z.strictObject({
  renderer: key,
  name: key,
  version: key,
  compatible: z.boolean(),
  maintained: rank,
  accessibility: rank,
  fidelity: rank,
  familiarity: rank,
  affordability: rank,
  licensed: z.boolean(),
  verified: z.boolean(),
});
const system = z.strictObject({
  granted: z.boolean(),
  renderer: key,
  installed: key.nullable(),
  approved: key,
  exported: z.boolean(),
  tokens: z.boolean(),
  styles: z.boolean(),
  stories: z.boolean(),
  compatible: z.boolean(),
  deprecated: z.boolean(),
  fit: z.enum(["exact", "compose", "gap"]),
});
const request = z.strictObject({
  renderer: key,
  system: system.nullable(),
  candidates: z.array(option).max(32),
  decision: z
    .enum(["reuse", "compose", "improve", "create", "defer"])
    .nullable(),
});
export function recommend(value: unknown) {
  const { renderer, system: s, candidates, decision } = request.parse(value);
  const fixed = { decision, install: false };
  if (renderer === "api")
    return { ...fixed, action: "omit", reason: "This change only affects the backend" };
  if (!Object.hasOwn(catalog, renderer))
    return { ...fixed, action: "hold", reason: "Verify renderer support" };
  if (s) {
    if (
      !s.granted ||
      s.renderer !== renderer ||
      s.approved !== s.installed ||
      !s.compatible
    )
      return {
        ...fixed,
        action: "hold",
        reason:
          "Resolve the grant, package version and renderer before changing dependencies",
      };
    const action =
      s.exported && s.tokens && s.styles && s.stories && !s.deprecated
        ? s.fit === "exact"
          ? "reuse"
          : s.fit === "compose"
            ? "compose"
            : "improve"
        : "improve";
    return {
      ...fixed,
      action,
      reason:
        action === "improve"
          ? "Review a compatible extension before replacing the system"
          : "Use the approved exports, theme and local stories",
    };
  }
  const score = (c: z.infer<typeof option>) =>
    c.maintained +
    c.accessibility +
    c.fidelity +
    c.familiarity +
    c.affordability;
  const ranked = candidates
    .filter(
      (c) =>
        c.renderer === renderer && c.compatible && c.licensed && c.verified,
    )
    .map((c) => ({ name: c.name, version: c.version, score: score(c) }))
    .sort(
      (a, b) =>
        b.score - a.score || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    );
  if (candidates.length && !ranked.length)
    return {
      ...fixed,
      action: "hold",
      reason: "No verified compatible license and version",
    };
  const tool = catalog[renderer as keyof typeof catalog];
  const guide =
    renderer === "flutter"
      ? "Build one widget use case with the app theme and its states"
      : renderer === "react-native"
        ? "Register stories in a development-only device entry point"
        : ["swiftui", "compose"].includes(renderer)
          ? "Preview the native view across device configurations"
          : "Select the matching framework, load the theme and add a story for each interaction state";
  return {
    ...fixed,
    action: "propose",
    tool,
    ranked,
    reason: guide,
    requiresVersionReview: !ranked.length,
  };
}
export const journeyChecks = [
  "loading",
  "empty",
  "error",
  "success",
  "keyboard",
  "focus",
  "screenReader",
  "contrast",
  "touch",
  "locale",
  "responsive",
  "visual",
] as const;
export function journey(input: unknown, expected: string) {
  const parsed = z
    .strictObject({
      revision: digest,
      tokens: key,
      components: key,
      states: key,
      deprecated: z.boolean(),
      compatible: z.boolean(),
      rendered: z.boolean(),
      checks: z.record(z.string(), z.boolean()),
    })
    .safeParse(input);
  if (
    !parsed.success ||
    parsed.data.revision !== expected ||
    !parsed.data.rendered
  )
    return "hold";
  const d = parsed.data;
  if (
    !d.compatible ||
    d.deprecated ||
    journeyChecks.some((k) => d.checks[k] === false)
  )
    return "block";
  return journeyChecks.every((k) => d.checks[k] === true) ? "pass" : "hold";
}
export const sheet = z.strictObject({
  family: key,
  origin: key,
  reason: key,
  language: key,
  intended: copy,
  events: z.array(copy).max(32),
  evidence: digest,
  failedAt: key.nullable(),
  rubric: digest,
});
export function blindSheet(input: unknown) {
  return {
    ...sheet.parse(input),
    label: null,
    confidence: null,
    uncertainty: null,
    choices: ["pass", "fail", "defer"],
    history: [],
  };
}
const response = z.strictObject({
  decision: z.enum(["pass", "fail", "defer", "undo"]),
  confidence: z.enum(["low", "medium", "high"]),
  uncertainty: copy,
  reason: copy,
  rubric: digest,
  evidence: digest,
  receipt: digest,
});
export function annotate(input: unknown, previous: unknown, entry: unknown) {
  const original = blindSheet(input);
  const history = z.array(response).parse(previous);
  history.push(response.parse(entry));
  const active: typeof history = [];
  const seen = new Set();
  for (const item of history) {
    if (
      item.rubric !== original.rubric ||
      item.evidence !== original.evidence ||
      seen.has(item.receipt)
    )
      throw Error("Sheet revision changed");
    seen.add(item.receipt);
    if (item.decision === "undo") {
      if (!active.pop()) throw Error("Nothing to undo");
    } else active.push(item);
  }
  const latest = active.at(-1);
  return {
    ...original,
    history,
    label: latest?.decision ?? null,
    uncertainty: latest?.uncertainty ?? null,
    confidence: latest?.confidence ?? null,
    escalate: !latest || latest.decision === "defer",
  };
}
