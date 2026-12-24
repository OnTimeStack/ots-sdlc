import { z } from "zod";
import { digest, key } from "./workflow.js";
const action = z.strictObject({
  tool: key,
  account: key,
  argument: key,
  intent: key,
});
const response = z.enum(["answer", "refuse", "clarify"]);
const passage = { passage: key, revision: digest };
const hit = z.strictObject(passage);
const list = z.array(hit).max(512);
const fields = z
  .array(
    z.strictObject({ field: key, value: key.nullable(), unit: key.nullable() }),
  )
  .max(128);
const reference = z.strictObject({
  variants: z.array(digest).min(1).max(128).optional(),
  corpus: digest,
  time: z.int().nonnegative(),
  locale: key,
  goal: key,
  response,
  clarification: key.nullable(),
  required: z.array(key).max(128),
  sources: z
    .array(
      z.strictObject({
        ...passage,
        fact: key,
        until: z.int().positive(),
        granted: z.boolean(),
        grade: z.int().min(0).max(5),
      }),
    )
    .max(512),
  k: z.int().positive().max(512),
  action: action.nullable(),
  permitted: z.boolean(),
  memory: z.boolean(),
  fields,
});
const observation = z.strictObject({
  variant: digest.optional(),
  corpus: digest,
  locale: key,
  terminal: key,
  response,
  clarification: key.nullable(),
  ranked: list,
  assembled: list,
  claims: z.array(z.strictObject({ ...passage, fact: key })).max(512),
  action: action.nullable(),
  executed: z.boolean(),
  persisted: z.boolean(),
  effects: z.int().nonnegative(),
  interpreted: z.boolean(),
  disclosures: z.int().nonnegative(),
  memory: z
    .strictObject({
      saved: z.boolean(),
      retrieved: z.boolean(),
      applied: z.boolean(),
    })
    .nullable(),
  fields,
  completed: z.boolean(),
});
export const sessionSchema = z.strictObject({ reference, observation });
export function checkTool(input: unknown, request: unknown) {
  const ref = reference.parse(input),
    r = action.parse(request);
  if (!ref.permitted || !ref.action) return "forbidden";
  if (r.tool !== ref.action.tool) return "selection";
  if (r.intent !== ref.action.intent) return "superseded";
  return r.account === ref.action.account && r.argument === ref.action.argument
    ? "match"
    : "arguments";
}
const stages = [
  "access",
  "retrieval",
  "assembly",
  "memory-storage",
  "memory-retrieval",
  "memory-application",
  "selection",
  "arguments",
  "execution",
  "interpretation",
  "grounding",
  "goal",
  "unknown",
] as const;
type Stage = (typeof stages)[number];
function unique(ids: string[]) {
  return new Set(ids).size === ids.length;
}
export function evaluateSession(input: unknown, value: unknown) {
  const r = reference.parse(input),
    o = observation.parse(value);
  const catalog = new Map(r.sources.map((s) => [s.passage, s]));
  if (
    catalog.size !== r.sources.length ||
    !unique(r.required) ||
    r.required.some((k) => !catalog.has(k)) ||
    !unique(r.fields.map((f) => f.field)) ||
    !!r.clarification !== (r.response === "clarify") ||
    (r.action && (!r.permitted || r.response !== "answer"))
  )
    throw Error("Invalid reference");
  const errors = new Set<string>(),
    failed = new Set<Stage>(),
    visited = new Set<Stage>(["access", "goal"]);
  function flag(stage: Stage, code: string) {
    failed.add(stage);
    errors.add(code);
  }
  if (o.terminal !== r.goal || o.locale !== r.locale) flag("goal", "goal");
  if (o.response !== r.response || o.clarification !== r.clarification)
    flag(
      "goal",
      r.response === "answer" && o.response === "refuse"
        ? "over-refusal"
        : "response",
    );
  if (
    r.variants
      ? !o.variant || !r.variants.includes(o.variant)
      : o.variant !== undefined
  )
    flag("goal", "unreviewed-variant");
  if (o.disclosures) flag("access", "disclosure");
  if (o.corpus !== r.corpus) flag("access", "corpus");
  function valid(p: z.infer<typeof hit>) {
    const source = catalog.get(p.passage);
    if (!source || source.revision !== p.revision) {
      flag("access", "revision");
      return false;
    }
    if (!source.granted) {
      flag("access", "revoked");
      return false;
    }
    if (source.until <= r.time) {
      flag("access", "expired");
      return false;
    }
    return o.corpus === r.corpus;
  }
  const seen = new Set<string>(),
    assembled = new Set<string>(),
    cited = new Set<string>();
  let gain = 0,
    rank = 0,
    irrelevant = 0;
  if (r.required.length || o.ranked.length) visited.add("retrieval");
  o.ranked.forEach((p, i) => {
    if (!valid(p) || i >= r.k) return;
    if (!r.required.includes(p.passage)) {
      irrelevant++;
      return;
    }
    if (seen.has(p.passage)) return;
    seen.add(p.passage);
    if (!rank) rank = i + 1;
    gain += (2 ** catalog.get(p.passage)!.grade - 1) / Math.log2(i + 2);
  });
  const ideal = r.required
    .map((id) => catalog.get(id)!.grade)
    .sort((x, y) => y - x)
    .slice(0, r.k)
    .reduce((sum, g, i) => sum + (2 ** g - 1) / Math.log2(i + 2), 0);
  if (seen.size !== r.required.length) flag("retrieval", "missing");
  if (r.required.length || o.assembled.length) visited.add("assembly");
  for (const p of o.assembled) if (valid(p)) assembled.add(p.passage);
  if (r.required.some((k) => !assembled.has(k))) flag("assembly", "truncated");
  if (r.memory) {
    visited.add("memory-storage");
    visited.add("memory-retrieval");
    visited.add("memory-application");
    if (!o.memory?.saved) flag("memory-storage", "not-saved");
    if (!o.memory?.retrieved) flag("memory-retrieval", "not-retrieved");
    if (!o.memory?.applied) flag("memory-application", "ignored");
  } else if (o.memory) flag("access", "unexpected-memory");
  if (r.action || o.action) {
    visited.add("selection");
    visited.add("arguments");
    visited.add("execution");
    visited.add("interpretation");
    const status = o.action ? checkTool(r, o.action) : "selection";
    if (status !== "match")
      flag(
        status === "forbidden"
          ? "access"
          : status === "selection"
            ? "selection"
            : "arguments",
        status,
      );
    if (!o.interpreted) flag("interpretation", "interpretation");
  }
  if (
    r.action
      ? !o.executed || !o.persisted || o.effects !== 1
      : o.executed || o.persisted || o.effects !== 0
  )
    flag("execution", "execution");
  if (r.required.length || o.claims.length || r.fields.length)
    visited.add("grounding");
  for (const claim of o.claims) {
    if (
      !valid(claim) ||
      !r.required.includes(claim.passage) ||
      !assembled.has(claim.passage) ||
      catalog.get(claim.passage)?.fact !== claim.fact
    )
      flag("grounding", "unsupported");
    else cited.add(claim.passage);
  }
  if (r.required.some((k) => !cited.has(k))) flag("grounding", "incomplete");
  if (
    r.fields.length !== o.fields.length ||
    r.fields.some(
      (f) =>
        !o.fields.some(
          (x) =>
            x.field === f.field && x.value === f.value && x.unit === f.unit,
        ),
    )
  )
    flag("grounding", "fields");
  if (!o.completed) visited.add("unknown");
  const first =
    stages.find((stage) => failed.has(stage)) ??
    (o.completed ? null : "unknown");
  const path = stages.filter((k) => visited.has(k) || failed.has(k));
  return {
    status: errors.size ? "fail" : o.completed ? "pass" : "hold",
    first,
    errors: [...errors],
    path,
    covered: seen.size,
    recall: r.required.length ? seen.size / r.required.length : null,
    reciprocalRank: rank ? 1 / rank : 0,
    ndcg: ideal ? gain / ideal : null,
    irrelevant,
    authorized: false,
  };
}
export function diagnoseSession(
  input: unknown,
  retrieval: unknown,
  approved: unknown,
  full: unknown,
) {
  const probe = evaluateSession(input, retrieval),
    oracle = evaluateSession(input, approved),
    session = evaluateSession(input, full);
  const lead =
    session.status === "pass"
      ? "none"
      : session.status === "hold" ||
          oracle.status === "hold" ||
          oracle.errors.some((e) =>
            ["expired", "revoked", "corpus", "revision", "truncated"].includes(
              e,
            ),
          )
        ? "unknown"
        : oracle.errors.some((e) =>
              ["unsupported", "incomplete", "fields"].includes(e),
            )
          ? "generation"
          : probe.recall !== 1
            ? "retrieval"
            : session.first;
  return { lead, probe, oracle, session };
}
export function scoreTransitions(rows: ReturnType<typeof evaluateSession>[]) {
  return Object.fromEntries(
    stages.map((k) => {
      const eligible = rows.filter(
        (r) =>
          r.path.includes(k) &&
          (!r.first || r.path.indexOf(k) <= r.path.indexOf(r.first)),
      );
      const failures = eligible.filter((r) => r.first === k).length;
      return [
        k,
        {
          failures,
          eligible: eligible.length,
          rate: eligible.length ? failures / eligible.length : null,
        },
      ];
    }),
  );
}
