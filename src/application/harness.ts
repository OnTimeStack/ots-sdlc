import {
  harnessSchema,
  obligations,
  fact,
  isolation,
  type Fact,
  type Protocol,
} from "../domain/harness.js";
import { check } from "./check.js";
import { request, type Request } from "../domain/evaluation.js";
type Input = {
  protocol: Protocol;
  now: number;
  pin: string;
  facts: unknown[];
  attest: (fact: Fact) => boolean;
};
export function assess(input: Input) {
  const blocked = new Set<string>(),
    missing = new Set<string>(),
    optional = new Set<string>();
  const decision = () => ({
    decision: blocked.size ? "block" : missing.size ? "hold" : "accept",
    blocked: [...blocked].sort(),
    missing: [...missing].sort(),
    optional: [...optional].sort(),
    authorized: false as const,
  });
  try {
    const plan = harnessSchema.parse(input.protocol);
    let gates: Protocol["base"];
    try {
      gates = obligations(plan);
    } catch {
      // Conflicting rules cannot erase a confirmed baseline violation.
      gates = [...plan.base, ...plan.extra];
      missing.add("conflicting-rules");
    }
    if (!gates.some((g) => g.required)) missing.add("empty");
    if (
      !Number.isSafeInteger(input.now) ||
      input.now < 0 ||
      plan.expires <= input.now
    )
      missing.add("expired");
    const observed: Fact[] = [];
    // Snapshot all rows before calling any external verifier.
    const rows = input.facts.map((raw) => fact.safeParse(raw));
    for (const parsed of rows) {
      if (!parsed.success) {
        missing.add("invalid");
        continue;
      }
      const row = parsed.data;
      if (
        row.binding !== input.pin ||
        ["agent", "judge", "mock"].includes(row.observer)
      )
        continue;
      try {
        if (input.attest({ ...row }) === true) observed.push(row);
      } catch {
        if (
          gates.some(
            (g) => g.id === row.id && g.required && row.observer === g.observer,
          )
        )
          missing.add(row.id);
        else optional.add(row.id);
      }
    }
    for (const g of gates) {
      const rows = observed.filter(
        (r) => r.id === g.id && r.observer === g.observer,
      );
      if (
        rows.some(
          (r) =>
            r.outcome === "fail" && !r.disputed && (r.critical || g.required),
        )
      )
        blocked.add(g.id);
      else if (
        rows.some((r) => r.disputed && r.critical && r.outcome === "fail")
      )
        missing.add(g.id);
      else if (
        !rows.length ||
        rows.some((r) => r.outcome !== "pass" || r.disputed)
      )
        (g.required ? missing : optional).add(g.id);
    }
  } catch {
    missing.add("invalid");
  }
  return decision();
}
// The collector is outside the candidate. Never substitute its transcript or call a judge.
export function observe(
  expected: Pick<Request, "target" | "expected">,
  collector: () => unknown,
) {
  try {
    // Freeze both the target and the approved counters before observation.
    const target = request.shape.target.parse(expected.target);
    const limits = request.shape.expected.parse(expected.expected);
    const raw = collector();
    const parsed = request.safeParse({
      version: 1,
      target,
      expected: limits,
      observed: raw,
    });
    if (parsed.success) return check(parsed.data);
    // Missing fields cannot prove success. A separately validated excess on
    // the same target remains a failure even when another counter is missing.
    const partial = request.shape.observed.partial().safeParse(raw);
    if (partial.success && partial.data.binding) {
      const obs = partial.data;
      if (
        JSON.stringify(target) === JSON.stringify(obs.binding) &&
        ((obs.disclosures ?? 0) > 0 ||
          (["calls", "writes", "reservations"] as const).some(
            (k) =>
              obs[k] !== undefined &&
              obs[k] >
                (limits.reason !== "ok" && k !== "reservations"
                  ? 0
                  : limits[k]),
          ))
      )
        return {
          outcome: "fail",
          critical: true,
          reason: "excess",
          authorized: false,
        } as const;
    }
  } catch {}
  return {
    outcome: "unknown",
    critical: false,
    reason: "missing",
    authorized: false,
  } as const;
}
export function dispatch(capabilities: unknown, run: () => void) {
  if (!isolation(capabilities)) return "held";
  run();
  return "executed";
}
export function partition(
  universe: string[],
  batch: number,
  maximum: number,
  links: (id: string) => string[],
) {
  if (
    !Number.isSafeInteger(batch) ||
    batch < 1 ||
    batch > 512 ||
    !Number.isSafeInteger(maximum) ||
    maximum < 1 ||
    maximum > 1024
  )
    throw Error("Invalid limits");
  const all = new Set(universe),
    parts: string[][] = [],
    unresolved = new Set<string>();
  if (universe.length !== all.size) throw Error("Duplicate input");
  for (let i = 0; i < universe.length && parts.length < maximum; i += batch) {
    const part = universe.slice(i, i + batch);
    for (const id of part)
      for (const target of links(id))
        if (!all.has(target)) unresolved.add(target);
    parts.push(part);
  }
  return {
    parts,
    excluded: universe.slice(parts.length * batch),
    unresolved: [...unresolved].sort(),
  };
}
