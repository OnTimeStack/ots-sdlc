import { z } from "zod";
export const key = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/);
export const digest = z.string().regex(/^[a-f0-9]{64}$/);
const positive = z.int().positive();
const ids = z.array(key).min(1).max(128);
const kind = z.enum([
  "problem",
  "hypothesis",
  "alternative",
  "metric",
  "guardrail",
  "requirement",
  "decision",
  "contract",
  "scenario",
  "code",
  "release",
  "observation",
  "incident",
]);
const artifact = z.strictObject({
  id: key,
  kind,
  digest,
  depends: z.array(z.strictObject({ id: key, digest })).max(128),
  supersedes: key.optional(),
});
export const design = z.strictObject({
  version: positive,
  owner: key,
  job: key,
  user: key,
  failure: key,
  explanations: ids,
  observations: ids,
  harms: ids,
  population: key,
  period: key,
  languages: ids,
  excluded: ids,
  criticalSlices: ids,
  baseline: digest,
  candidate: digest,
  failures: ids,
  metric: key,
  direction: z.enum(["higher", "lower"]),
  threshold: z.number(),
  tolerance: z.number().nonnegative(),
  minimumPerSlice: positive,
  repetitions: positive,
  budget: positive,
  uncertainty: key,
  stop: key,
  missing: z.literal("hold"),
  adjudicator: key,
  expires: positive,
});
const limits = z.strictObject({
  attempts: positive,
  stall: positive,
  deletions: z.int().nonnegative(),
  bytes: positive,
  seconds: positive,
  output: positive,
});
export const stages = [
  "discovery",
  "specification",
  "baseline",
  "preparation",
  "implementation",
  "verification",
  "review",
  "delivery",
  "observation",
  "learning",
  "complete",
] as const;
const action = z.enum(["read", "create", "edit", "move", "delete", "test"]);
export const workflowSchema = z.strictObject({
  version: z.literal(1),
  tenant: key,
  task: key,
  parent: key.nullable(),
  revision: positive,
  spec: digest,
  tree: digest,
  environment: key,
  policy: digest,
  tools: digest,
  skill: digest,
  evaluator: digest,
  actor: key,
  mode: z.enum(["fix", "characterization", "migration", "feature"]),
  architecture: key,
  profile: z.enum(["advisory", "incremental", "standard", "strict", "custom"]),
  obligations: z.array(key).max(128),
  invariants: ids,
  expires: positive,
  artifacts: z.array(artifact).min(1).max(512),
  evaluation: design.nullable(),
  grants: z
    .array(
      z.strictObject({
        stage: z.enum(stages),
        action,
        path: z.string().max(256),
        criterion: key,
      }),
    )
    .max(256),
  limits,
  phaseLimits: limits,
});
export type Plan = z.infer<typeof workflowSchema>;
export type Artifact = Plan["artifacts"][number];
export type Stage = (typeof stages)[number];
export function controls(plan: Plan) {
  return [
    ...new Set([
      "G01",
      "G02",
      "G03",
      "G04",
      "G05",
      "G06",
      "G07",
      "G08",
      "registration",
      "architecture",
      "design-patterns",
      "documentation",
      ...plan.obligations,
    ]),
  ].sort();
}
export function trace(
  nodes: Artifact[],
  id: string,
  direction: "inputs" | "impact",
) {
  const map = new Map(nodes.map((n) => [n.id, n]));
  if (map.size !== nodes.length || !map.has(id)) throw Error("Invalid graph");
  const done = new Set<string>(),
    pending = new Set<string>(),
    edges = new Map<string, string[]>();
  function visit(n: Artifact) {
    if (pending.has(n.id)) throw Error("Cycle");
    if (done.has(n.id)) return;
    pending.add(n.id);
    const links = n.depends.map((d) => {
      if (map.get(d.id)?.digest !== d.digest) throw Error("Stale link");
      return d.id;
    });
    if (n.supersedes) {
      if (map.get(n.supersedes)?.kind !== n.kind)
        throw Error("Invalid replacement");
      links.push(n.supersedes);
    }
    edges.set(n.id, links);
    for (const target of links) visit(map.get(target)!);
    pending.delete(n.id);
    done.add(n.id);
  }
  for (const n of nodes) visit(n);
  const found = new Set([id]);
  for (const current of found) {
    if (direction === "inputs")
      for (const item of edges.get(current)!) found.add(item);
    else
      for (const [item, links] of edges)
        if (links.includes(current)) found.add(item);
  }
  return [...found].sort();
}
export function validateGraph(nodes: Artifact[]) {
  trace(nodes, nodes[0]!.id, "inputs");
  const retired = new Set(nodes.map((n) => n.supersedes));
  const active = nodes.filter((n) => !retired.has(n.id));
  for (const n of active)
    if (n.depends.some((d) => retired.has(d.id))) throw Error("Retired input");
  for (const k of [
    "problem",
    "hypothesis",
    "alternative",
    "metric",
    "guardrail",
    "requirement",
    "decision",
    "contract",
    "scenario",
    "code",
  ]) {
    if (!active.some((n) => n.kind === k)) throw Error("Incomplete graph");
  }
  for (const n of active.filter((n) => n.kind === "code")) {
    const refs = trace(nodes, n.id, "inputs");
    for (const k of ["requirement", "metric", "scenario", "contract"]) {
      if (!active.some((a) => a.kind === k && refs.includes(a.id)))
        throw Error("Missing coverage");
    }
  }
}
const sample = z.strictObject({
  assertion: digest,
  scenario: key,
  outcome: z.enum(["assertion", "pass", "compile", "timeout", "skipped"]),
  tree: digest,
});
export const cycle = z.tuple([sample, sample, sample]);
export function behavioralRed(value: unknown) {
  const parsed = cycle.safeParse(value);
  if (!parsed.success) return false;
  const [red, green, again] = parsed.data;
  return (
    red.outcome === "assertion" &&
    green.outcome === "pass" &&
    again.outcome === "pass" &&
    red.tree !== green.tree &&
    green.tree === again.tree &&
    parsed.data.every(
      (row) => row.assertion === red.assertion && row.scenario === red.scenario,
    )
  );
}
export const range = z.strictObject({
  path: z.string().max(256),
  first: positive,
  last: positive,
  criterion: key,
  scenario: key,
  run: key,
  origin: z.enum(["human", "tool", "mixed", "unknown"]),
  witness: digest.nullable(),
});
export function lineage(input: unknown) {
  const r = range.parse(input);
  return { ...r, origin: r.witness ? r.origin : ("unknown" as const) };
}
export function covered(plan: Plan, items: unknown[]) {
  if (!items.length) return false;
  return items.every((input) => {
    const r = lineage(input);
    const nodes = plan.artifacts;
    const ids = trace(nodes, r.scenario, "inputs");
    return (
      r.first <= r.last &&
      nodes.some((n) => n.kind === "scenario" && n.id === r.scenario) &&
      nodes.some(
        (n) =>
          n.kind === "requirement" &&
          n.id === r.criterion &&
          ids.includes(n.id),
      ) &&
      plan.grants.some(
        (g) =>
          g.stage === "implementation" &&
          ["create", "edit", "move", "delete"].includes(g.action) &&
          g.criterion === r.criterion &&
          g.path === r.path,
      )
    );
  });
}
export const effect = z.strictObject({
  attempt: key,
  operation: key,
  action,
  path: z.string().max(256),
  destination: z.string().max(256).optional(),
  criterion: key,
  bytes: z.int().nonnegative(),
  output: z.int().nonnegative(),
});
export type Effect = z.infer<typeof effect>;
export function permitsEffect(p: Plan, stage: Stage, e: Effect) {
  const allows = (path: string) =>
    p.grants.some(
      (g) =>
        g.stage === stage &&
        g.path === path &&
        g.action === e.action &&
        g.criterion === e.criterion,
    );
  return (
    (p.mode !== "feature" ||
      (stage !== "discovery" && stage !== "specification") ||
      e.action === "read") &&
    (p.profile !== "advisory" || e.action === "read") &&
    allows(e.path) &&
    (e.action === "move"
      ? !!e.destination && allows(e.destination)
      : !e.destination)
  );
}
export function incrementalDebt(inherited: string[], staged: string[]) {
  const remaining = [...inherited],
    retained = [],
    introduced = [];
  for (const finding of staged) {
    const index = remaining.indexOf(finding);
    if (index < 0) introduced.push(finding);
    else retained.push(...remaining.splice(index, 1));
  }
  return { retained, introduced, resolved: remaining };
}
