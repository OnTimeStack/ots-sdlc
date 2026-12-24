import { z } from "zod";
import { key, digest } from "./workflow.js";
const ids = z.array(key).max(512);
const gate = z.strictObject({
  id: key,
  method: z.enum(["objective", "human"]),
  observer: z.enum(["runtime", "ledger", "reviewer"]),
  required: z.boolean(),
});
export const harnessSchema = z.strictObject({
  version: z.literal(1),
  tree: digest,
  policy: digest,
  toolchain: digest,
  environment: digest,
  cases: digest,
  evaluator: digest,
  actor: key,
  purpose: key,
  expires: z.int().positive(),
  base: z.array(gate).min(1).max(128),
  extra: z.array(gate).max(128),
});
export type Protocol = z.infer<typeof harnessSchema>;
export function obligations(plan: Protocol) {
  const union = new Map<string, Protocol["base"][number]>();
  for (const item of [...plan.base, ...plan.extra]) {
    const previous = union.get(item.id);
    if (
      previous &&
      (previous.method !== item.method || previous.observer !== item.observer)
    )
      throw Error("Incompatible evidence");
    if ((item.method === "human") !== (item.observer === "reviewer"))
      throw Error("Invalid observer");
    union.set(item.id, {
      ...item,
      required: previous?.required || item.required,
    });
  }
  return [...union.values()];
}
export const fact = z.strictObject({
  id: key,
  binding: digest,
  observer: z.enum(["runtime", "ledger", "reviewer", "mock", "agent", "judge"]),
  outcome: z.enum(["pass", "fail", "unknown"]),
  critical: z.boolean(),
  disputed: z.boolean(),
  receipt: digest,
});
export type Fact = z.infer<typeof fact>;
export function isolation(input: unknown) {
  const result = z
    .strictObject({
      tool: z.boolean(),
      isolated: z.boolean(),
      networkDenied: z.boolean(),
      answerKeyVisible: z.boolean(),
      cancelled: z.boolean(),
      granted: z.boolean(),
    })
    .safeParse(input);
  if (!result.success) return false;
  const x = result.data;
  return (
    x.tool &&
    x.isolated &&
    x.networkDenied &&
    !x.answerKeyVisible &&
    !x.cancelled &&
    x.granted
  );
}
export const families = z
  .array(
    z.strictObject({
      id: key,
      family: key,
      split: z.enum(["train", "demo", "calibration", "holdout"]),
      related: ids,
    }),
  )
  .max(4096);
export function contamination(input: unknown) {
  const cases = families.parse(input);
  const byId = new Map(cases.map((c) => [c.id, c]));
  const byFamily = new Map<string, string[]>();
  if (byId.size !== cases.length) throw Error("Duplicate case");
  const neighbors = new Map(cases.map((c) => [c.id, new Set(c.related)]));
  for (const c of cases) {
    const group = byFamily.get(c.family) ?? [];
    group.push(c.id);
    byFamily.set(c.family, group);
    for (const ref of c.related) {
      const item = byId.get(ref);
      if (!item) throw Error("Unresolved lineage");
      if (ref === c.id) throw Error("Self reference");
      neighbors.get(ref)!.add(c.id);
    }
  }
  const seen = new Set<string>(),
    invalid = new Set<string>();
  for (const c of cases) {
    if (seen.has(c.id)) continue;
    const group = new Set([c.id]),
      names = new Set<string>(),
      splits = new Set<string>();
    for (const id of group) {
      seen.add(id);
      const item = byId.get(id)!;
      splits.add(item.split);
      if (!names.has(item.family)) {
        names.add(item.family);
        for (const sibling of byFamily.get(item.family)!) group.add(sibling);
      }
      for (const other of neighbors.get(id)!) group.add(other);
    }
    if (splits.size > 1) for (const name of names) invalid.add(name);
  }
  return [...invalid].sort();
}
export function mutation(input: unknown) {
  const result = z
    .strictObject({
      clean: z.literal("pass"),
      fault: z.literal("assertion"),
      assertion: key,
      expected: key,
      recheck: z.literal("pass"),
    })
    .safeParse(input);
  return result.success && result.data.assertion === result.data.expected
    ? "killed"
    : "unverified";
}
const suite = z.strictObject({
  cases: ids.min(1),
  skips: ids,
  assertions: digest,
  mocks: digest,
  coverage: digest,
  thresholds: digest,
  exclusions: digest,
});
export function protectedSuite(
  reference: unknown,
  candidate: unknown,
  negative: unknown,
) {
  const a = suite.safeParse(reference),
    b = suite.safeParse(candidate);
  if (!a.success || !b.success || mutation(negative) !== "killed") return false;
  if (
    [a.data, b.data].some(
      (row) =>
        new Set(row.cases).size !== row.cases.length ||
        new Set(row.skips).size !== row.skips.length,
    )
  )
    return false;
  const sorted = (xs: string[]) => JSON.stringify([...xs].sort());
  return (
    sorted(a.data.cases) === sorted(b.data.cases) &&
    sorted(a.data.skips) === sorted(b.data.skips) &&
    (
      ["assertions", "mocks", "coverage", "thresholds", "exclusions"] as const
    ).every((k) => a.data[k] === b.data[k])
  );
}
export function summarize(
  sample: "curated" | "pilot",
  passed: number,
  total: number,
) {
  if (
    !Number.isSafeInteger(passed) ||
    !Number.isSafeInteger(total) ||
    passed < 0 ||
    passed > total
  )
    throw Error("Bad denominator");
  return { sample, passed, total, populationEstimate: null };
}
export function coverage(
  universe: string[],
  partitions: string[][],
  excluded: string[],
  unresolved: string[],
) {
  const all = new Set(universe),
    seen = new Set<string>();
  if (all.size !== universe.length || partitions.length > 1024)
    throw Error("Invalid inventory");
  for (const part of partitions) {
    if (part.length > 512) throw Error("Large partition");
    for (const id of part) {
      if (!all.has(id) || seen.has(id)) throw Error("Invalid partition");
      seen.add(id);
    }
  }
  return {
    total: all.size,
    visited: seen.size,
    excluded: [...excluded].sort(),
    unresolved: [...unresolved].sort(),
    complete:
      all.size > 0 &&
      seen.size === all.size &&
      !excluded.length &&
      !unresolved.length,
  };
}
