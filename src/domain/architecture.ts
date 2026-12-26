import { z } from "zod";

// Choices describe intent. Evidence alone never selects an architecture.
export const alternatives = {
  modular:
    "Keep existing modules and pin their dependencies. Low migration cost, fewer isolation guarantees.",
  "functional-core":
    "Keep calculations free of I/O. Easy isolated tests, more orchestration at the edges.",
  hexagonal:
    "Separate ports and adapters for interchangeable integrations. Additional contracts to maintain.",
  clean:
    "Direct dependencies toward use cases and domain policy. More mapping and layers.",
  "presentation-domain-data":
    "Separate screens, rules and storage. Cross-layer features need coordination.",
};
const effect = z.enum(["dom", "canvas", "storage", "network", "node", "media"]);
const key = z
  .string()
  .min(1)
  .max(240)
  .regex(/^[a-zA-Z0-9_@][a-zA-Z0-9_@./:+-]*$/);
const moduleSchema = z.strictObject({
  path: key.regex(/^[\w@][\w@.+-]*(?:\/[\w@][\w@.+-]*)*$/),
  imports: z.array(key).max(256),
  effects: z.array(effect).max(6),
});
export type ModuleEvidence = z.infer<typeof moduleSchema>;
export type Effect = z.infer<typeof effect>;
const record = z.string().trim().max(500);
export const architectureSchema = z.strictObject({
  version: z.literal(1),
  status: z.enum(["proposed", "accepted"]),
  decision: z.enum([
    "undecided",
    ...(Object.keys(alternatives) as (keyof typeof alternatives)[]),
  ]),
  owner: record,
  rationale: record,
  consequences: record,
  modules: z
    .array(
      moduleSchema.extend({
        role: z.enum([
          "module",
          "domain",
          "application",
          "adapter",
          "presentation",
        ]),
      }),
    )
    .min(1)
    .max(512),
});
export type Architecture = z.infer<typeof architectureSchema>;
export function proposeArchitecture(modules: ModuleEvidence[]): Architecture {
  return architectureSchema.parse({
    version: 1,
    status: "proposed",
    decision: "undecided",
    owner: "",
    rationale: "",
    consequences: "",
    modules: modules.map((m) => ({ ...m, role: "module" })),
  });
}
// Report strongly connected groups once, without enumerating every cycle.
export function cycles(modules: ModuleEvidence[]) {
  const graph = new Map(modules.map((m) => [m.path, m.imports]));
  const reverse = new Map(modules.map((m) => [m.path, [] as string[]]));
  const visited = new Set<string>();
  const order: string[] = [];
  function visit(path: string) {
    if (visited.has(path)) return;
    visited.add(path);
    for (const dep of graph.get(path)!) {
      if (!graph.has(dep)) continue;
      reverse.get(dep)!.push(path);
      visit(dep);
    }
    order.push(path);
  }
  for (const path of graph.keys()) visit(path);
  const result: string[][] = [];
  function collect(path: string, group: string[]) {
    if (!visited.delete(path)) return;
    group.push(path);
    for (const dep of reverse.get(path)!) collect(dep, group);
  }
  for (const path of order.reverse()) {
    if (!visited.has(path)) continue;
    const group: string[] = [];
    collect(path, group);
    if (group.length > 1 || graph.get(path)!.includes(path))
      result.push(group.sort());
  }
  return result;
}
export function reviewSignals(modules: ModuleEvidence[]) {
  const prompts = new Set<string>();
  for (const m of modules) {
    if (m.effects.includes("dom") && m.effects.some((e) => e !== "dom"))
      prompts.add(
        "SRP: separate user interaction from rendering and I/O if they change independently.",
      );
    if (
      m.effects.includes("media") ||
      m.imports.some((i) => i.startsWith("package:"))
    )
      prompts.add(
        "DIP / Adapter: would a boundary make the external dependency replaceable?",
      );
  }
  if (modules.filter((m) => m.effects.includes("canvas")).length > 1)
    prompts.add(
      "Strategy: compare rendering rules for duplication before extracting a shared policy.",
    );
  prompts.add(
    "LSP: test the same success, failure and privacy invariants for every interchangeable implementation.",
  );
  return [...prompts];
}

// The supplied ADR is a trusted input from the caller, never auto-loaded from a checkout.
export function evaluateArchitecture(evidence: unknown, input: unknown) {
  const parsed = architectureSchema.safeParse(input);
  const unknown = { verdict: "unknown", authorized: false } as const;
  if (!parsed.success) return { ...unknown, reason: "invalid-record" };
  const adr = parsed.data;
  if (
    adr.status !== "accepted" ||
    adr.decision === "undecided" ||
    !adr.owner ||
    !adr.rationale ||
    !adr.consequences
  )
    return { ...unknown, reason: "owner-decision-required" };
  const checked = z
    .array(moduleSchema.strip())
    .min(1)
    .max(512)
    .safeParse(evidence);
  if (!checked.success)
    return { ...unknown, reason: "invalid-module-evidence" };
  const modules = checked.data;
  const baseline = new Map(adr.modules.map((m) => [m.path, m]));
  const current = new Map(modules.map((m) => [m.path, m]));
  function complete(
    rows: ModuleEvidence[],
    paths: ReadonlyMap<string, ModuleEvidence>,
  ) {
    return (
      paths.size === rows.length &&
      rows.every(
        (m) =>
          new Set(m.imports).size === m.imports.length &&
          new Set(m.effects).size === m.effects.length &&
          m.imports.every(
            (target) =>
              paths.has(target) || /^(?:package|builtin):[^:]+$/.test(target),
          ),
      )
    );
  }
  if (!complete(adr.modules, baseline) || !complete(modules, current))
    return { ...unknown, reason: "incomplete-or-ambiguous-inventory" };
  if (
    adr.decision !== "modular" &&
    (!adr.modules.some((m) => m.role === "domain") ||
      adr.modules.some((m) => m.role === "module"))
  )
    return { ...unknown, reason: "domain-boundary-required" };
  const findings: { rule: string; path: string; target?: string }[] = [];
  const existingCycles = cycles(adr.modules);
  for (const group of cycles(modules)) {
    if (
      !existingCycles.some((previous) =>
        group.every((path) => previous.includes(path)),
      )
    )
      findings.push({ rule: "new-cycle", path: group[0]! });
  }
  for (const path of baseline.keys())
    if (!current.has(path)) findings.push({ rule: "missing-module", path });
  for (const m of modules) {
    const before = baseline.get(m.path);
    if (!before) {
      findings.push({ rule: "new-module", path: m.path });
      continue;
    }
    for (const target of m.imports) {
      if (!before.imports.includes(target))
        findings.push({ rule: "new-dependency", path: m.path, target });
      const next = baseline.get(target);
      if (before.role === "adapter" && next?.role === "presentation")
        findings.push({
          rule: "adapter-to-presentation",
          path: m.path,
          target,
        });
      if (before.role === "domain" && next?.role !== "domain")
        findings.push({ rule: "domain-dependency", path: m.path, target });
      if (
        before.role === "application" &&
        next?.role !== "domain" &&
        next?.role !== "application"
      )
        findings.push({ rule: "application-dependency", path: m.path, target });
    }
    for (const target of before.imports)
      if (!m.imports.includes(target))
        findings.push({ rule: "removed-dependency", path: m.path, target });
    for (const target of before.effects)
      if (!m.effects.includes(target))
        findings.push({ rule: "removed-effect", path: m.path, target });
    for (const target of m.effects) {
      if (!before.effects.includes(target))
        findings.push({ rule: "new-effect", path: m.path, target });
      if (before.role === "domain" || before.role === "application")
        findings.push({ rule: "io-in-core", path: m.path, target });
    }
  }
  return {
    verdict: findings.length ? "fail" : "pass",
    decision: adr.decision,
    authorized: false,
    findings,
    existingCycles,
  };
}
