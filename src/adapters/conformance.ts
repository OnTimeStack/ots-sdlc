import { createHash } from "node:crypto";
import {
  engineeringScope,
  engineeringContract,
  applicable,
} from "../domain/conformance.js";
import { fact, type Fact, type Protocol } from "../domain/harness.js";
import { binding, evaluate } from "./harness.js";

export function planConformance(input: unknown) {
  const scope = engineeringScope.parse(input);
  scope.profiles.sort();
  if (new Set(scope.profiles).size !== scope.profiles.length)
    throw Error("Duplicate profile");
  const checks = applicable(scope);
  const pin = createHash("sha256")
    .update(JSON.stringify([engineeringContract(), scope]))
    .digest("hex");
  const { tenant, task, through, work, features, profiles, ...pins } = scope;
  // Keep the existing harness budget per profile. Each binding still covers the whole project.
  const sessions = profiles.map((profile) => {
    const protocol: Protocol = {
      ...pins,
      policy: pin,
      base: checks
        .filter((c) => c.profile === profile && c.active !== false)
        .map((c) => ({
          id: c.id,
          method: "objective",
          observer: c.observer,
          required: true,
        })),
      extra: [],
    };
    return { profile, protocol, binding: binding(protocol) };
  });
  return { scope, checks, sessions, pin, authorized: false as const };
}

// Trust belongs to the host, not the checkout. Authenticate scope completeness
// against independently observed work and each receipt against its actual issuer.
export function evaluateConformance(
  input: unknown,
  observations: unknown[],
  now: number,
  trust: { scope: (pin: string) => boolean; fact: (row: Fact) => boolean },
) {
  const { checks, sessions, pin, scope } = planConformance(input);
  const expected = new Map(
    sessions.flatMap((s) =>
      s.protocol.base.map(
        (g) => [g.id, { binding: s.binding, observer: g.observer }] as const,
      ),
    ),
  );
  const rows: Fact[] = [];
  const receipts = new Map<string, string>();
  let invalid = observations.length > 4096;
  if (!invalid)
    for (const raw of observations) {
      const row = fact.safeParse(raw).data;
      const gate = row && expected.get(row.id);
      if (
        !row ||
        !gate ||
        row.binding !== gate.binding ||
        row.observer !== gate.observer
      ) {
        invalid = true;
        continue;
      }
      const previous = receipts.get(row.receipt);
      if (previous && previous !== row.id) invalid = true;
      receipts.set(row.receipt, row.id);
      rows.push(row);
    }
  let trusted = false;
  try {
    trusted = trust.scope(pin) === true;
  } catch {
    /* Unverified scope cannot establish exclusions. */
  }
  const fresh = Number.isSafeInteger(now) && now >= 0 && now < scope.expires;
  const blocked = new Set<string>(),
    missing = new Set<string>();
  for (const session of sessions) {
    const result = evaluate({
      protocol: session.protocol,
      now,
      facts: rows.filter((r) => r.binding === session.binding),
      attest: (r) => trust.fact(r),
    });
    for (const id of result.blocked) blocked.add(id);
    for (const id of result.missing) missing.add(id);
  }
  const results = checks.map((c) => {
    const row = { id: c.id, profile: c.profile, rule: c.rule };
    if (blocked.has(c.id)) return { ...row, status: "FAIL" as const };
    if (!trusted || !fresh || invalid || c.active === null || missing.has(c.id))
      return { ...row, status: "UNKNOWN" as const };
    if (!c.active)
      return {
        ...row,
        status: "NOT_APPLICABLE" as const,
        reason: c.trigger + "=false",
      };
    return { ...row, status: "PASS" as const };
  });
  const status = blocked.size
    ? "FAIL"
    : invalid ||
        !trusted ||
        !fresh ||
        missing.size ||
        results.some((r) => r.status === "UNKNOWN")
      ? "UNKNOWN"
      : "PASS";
  return {
    pin,
    through: scope.through,
    status,
    results,
    authorized: false as const,
  };
}
