// Run in the trusted evaluator. Only the host may supply observations or dispatch work.
import { z } from "zod";
import ts from "typescript";
import { familyOf, stacks } from "../dist/domain/project-layout.js";
import { withSyntax } from "../dist/adapters/native-parser.js";
import { metricPin } from "./metric-gate.mjs";
const pin = z.string().regex(/^[a-f0-9]{64}$/);
const count = z.int().positive().max(1000000000);
const rate = z.int().min(1).max(10000);
const profile = z.enum(Object.keys(stacks));
const names = z
  .array(z.string().regex(/^[a-zA-Z0-9_.-]{1,96}$/))
  .min(1)
  .max(4096)
  .refine((xs) => new Set(xs).size === xs.length);
const plan = z.strictObject({
  profile,
  tree: pin,
  workload: pin,
  sources: pin,
  unit: z.enum(["lines", "statements", "scenarios"]),
  units: count,
  mutants: names,
  samples: z.int().min(20).max(4096),
  limits: z.strictObject({
    coverageBps: rate,
    mutationBps: rate,
    complexity: count,
    p95Us: count,
  }),
});
const observation = z.strictObject({
  binding: pin,
  baseline: z.literal("pass"),
  restored: z.literal("pass"),
  coverage: z.strictObject({
    total: count,
    hit: z.int().min(0).max(1000000000),
  }),
  mutations: z
    .array(
      z.strictObject({
        id: z.string(),
        result: z.enum(["assertion", "survived"]),
      }),
    )
    .max(4096),
  durationsUs: z.array(count).min(20).max(4096),
  supervision: pin.optional(),
});
const code = z
  .array(
    z.strictObject({
      path: z.string().min(1).max(512),
      text: z
        .string()
        .min(1)
        .max(1048576)
        .refine((s) => !!s.trim()),
    }),
  )
  .min(1)
  .max(512);

// One entry plus control decisions and short circuits, per source file.
// Use syntax tokens rather than scanning comments and string literals.
export async function complexity(path, text) {
  let result = 1;
  if (!familyOf(path)) throw Error("Unsupported decision source");
  if (familyOf(path) === "js-ts") {
    if (/\.vue$/i.test(path))
      throw Error("Extract and pin script blocks separately");
    const root = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    if (root.parseDiagnostics.length) throw Error("Invalid syntax");
    const visit = (node) => {
      if (
        ts.isIfStatement(node) ||
        ts.isConditionalExpression(node) ||
        ts.isIterationStatement(node, false) ||
        ts.isCaseClause(node) ||
        ts.isCatchClause(node) ||
        (ts.isBinaryExpression(node) &&
          [
            ts.SyntaxKind.AmpersandAmpersandToken,
            ts.SyntaxKind.BarBarToken,
            ts.SyntaxKind.QuestionQuestionToken,
          ].includes(node.operatorToken.kind))
      )
        result++;
      ts.forEachChild(node, visit);
    };
    visit(root);
  } else {
    const problem = await withSyntax(path, text, (root) => {
      const queue = [root];
      while (queue.length) {
        const n = queue.pop();
        if (/comment|string|character_literal/.test(n.type)) continue;
        if (n.type === "comparison_operator" && n.namedChildCount > 2)
          result += n.namedChildCount - 2;
        if (
          !n.childCount &&
          (/^(?:if|elif|for|while|catch|except|case|&&|\|\||and|or|keyword_and|keyword_or|keyword_when|\?\?)$/.test(
            n.type,
          ) ||
            (n.type === "?" && /conditional/.test(n.parent?.type)))
        )
          result++;
        for (const child of n.children) queue.push(child);
      }
    });
    if (problem) throw Error("Incomplete syntax");
  }
  return result;
}
export function qualityReceipt(evidence) {
  return metricPin(observation.parse(evidence));
}
export function qualityBinding(policy) {
  const p = plan.parse(policy);
  if (
    p.unit !==
    (["mql5", "sql", "terraform"].includes(p.profile)
      ? "scenarios"
      : p.profile === "go"
        ? "statements"
        : "lines")
  )
    throw Error("Incompatible coverage unit");
  return metricPin(p);
}
function validateSources(p, files) {
  const fileset = code.safeParse(files);
  if (
    !fileset.success ||
    metricPin(fileset.data) !== p.sources ||
    new Set(files.map((f) => f.path)).size !== files.length ||
    files.some(
      (f) =>
        familyOf(f.path) !== p.profile ||
        /(^|\/)\.{0,2}(\/|$)|[\\:\x00]/.test(f.path),
    )
  )
    return;
  return fileset.data;
}
export async function nativeQuality(policy, files, evidence, authenticate) {
  const p = plan.parse(policy),
    binding = qualityBinding(p);
  const unavailable = {
    profile: p.profile,
    binding,
    pass: false,
    blockers: ["unverified"],
    authorized: false,
  };
  const valid = observation.safeParse(evidence);
  if (!valid.success || valid.data.binding !== binding) return unavailable;
  const row = valid.data;
  const fileset = validateSources(p, files);
  if (
    !fileset ||
    (p.profile === "mql5") !== !!row.supervision ||
    row.coverage.total !== p.units ||
    row.coverage.hit > p.units ||
    row.durationsUs.length !== p.samples ||
    row.mutations.length !== p.mutants.length ||
    row.mutations.some((m, i) => m.id !== p.mutants[i]) ||
    typeof authenticate !== "function" ||
    (await authenticate(binding, qualityReceipt(row), row.supervision)) !== true
  )
    return unavailable;
  let worst = 0;
  try {
    for (const f of fileset)
      worst = Math.max(worst, await complexity(f.path, f.text));
  } catch {
    return unavailable;
  }
  const measured = {
    coverageBps: Math.floor((row.coverage.hit * 10000) / p.units),
    mutationBps: Math.floor(
      (row.mutations.filter((m) => m.result === "assertion").length * 10000) /
        p.mutants.length,
    ),
    complexity: worst,
    p95Us: row.durationsUs.toSorted((a, b) => a - b)[
      Math.ceil((p.samples * 95) / 100) - 1
    ],
  };
  const blockers = Object.keys(measured).filter((k) =>
    k.endsWith("Bps") ? measured[k] < p.limits[k] : measured[k] > p.limits[k],
  );
  return {
    profile: p.profile,
    binding,
    pass: !blockers.length,
    measured,
    blockers,
    authorized: false,
  };
}

// Host-owned methods are bound to a disposable, authorized worker. Never load
// callbacks or command names from the product. A collected result is not an attestation.
export async function collectQuality(policy, files, worker) {
  const p = plan.parse(policy),
    binding = qualityBinding(p);
  if (!validateSources(p, files) || p.profile === "mql5")
    throw Error("Check sources or use supervised import");
  const run = async (stage, id) => {
    const r = await worker({ binding, stage, id });
    if (!r || r.binding !== binding || r.stage !== stage || r.id !== id)
      throw Error("Unbound worker result");
    return r.value;
  };
  const pass = async (stage, id) => {
    if ((await run(stage, id)) !== "pass") throw Error("Native suite failed");
  };
  await pass("baseline");
  const coverage = observation.shape.coverage.parse(await run("coverage"));
  if (coverage.total !== p.units || coverage.hit > p.units)
    throw Error("Coverage population drift");
  const mutations = [];
  for (const id of p.mutants) {
    try {
      const result = await run("mutant", id);
      if (result !== "assertion" && result !== "survived")
        throw Error("Invalid mutant outcome");
      mutations.push({ id, result });
    } finally {
      await pass("restored", id);
    }
  }
  const durationsUs = [];
  for (let i = 0; i < p.samples; i++)
    durationsUs.push(count.parse(await run("sample", i)));
  return observation.parse({
    binding,
    baseline: "pass",
    restored: "pass",
    coverage,
    mutations,
    durationsUs,
  });
}
