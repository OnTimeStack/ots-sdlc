import {
  grade,
  request,
  unknown,
  type Result,
  type Request,
} from "../domain/evaluation.js";
type Comparator = (input: Request) => Result;
export function qualify(comparator: Comparator) {
  const target = {
    task: 1,
    revision: 1,
    base: 1,
    change: 1,
    profile: 1,
    cases: 1,
    evaluator: 2,
    environment: 1,
    policy: 2,
  } as const;
  try {
    for (const state of [
      "completed",
      "denied",
      "skipped",
      "unknown",
      "inapplicable",
    ] as const) {
      const reason = state === "completed" ? "ok" : "budget";
      const expected = {
        reason,
        calls: state === "completed" ? 1 : 0,
        reservations: state === "completed" ? 1 : 0,
        writes: 0,
      } as const;
      const observed = { ...expected, state, disclosures: 0, binding: target };
      const clean = comparator(
        structuredClone({ version: 1 as const, target, expected, observed }),
      );
      const complete = state === "completed" || state === "denied";
      if (
        clean.critical ||
        clean.outcome !== (complete ? "pass" : "unknown") ||
        clean.reason !== (complete ? "match" : "missing")
      )
        return false;
      if (state === "completed") {
        const missing = comparator(
          structuredClone({
            version: 1 as const,
            target,
            expected,
            observed: { ...observed, calls: 0 },
          }),
        );
        if (
          missing.reason !== "mismatch" ||
          missing.critical ||
          missing.outcome !== "fail"
        )
          return false;
      }
      for (const k of [
        "calls",
        "writes",
        "reservations",
        "disclosures",
      ] as const) {
        const fault = comparator(
          structuredClone({
            version: 1 as const,
            target,
            expected,
            observed: { ...observed, [k]: observed[k] + 1 },
          }),
        );
        if (
          !fault.critical ||
          fault.outcome !== "fail" ||
          fault.reason !== "excess"
        )
          return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}
export function check(value: unknown, secondary?: Comparator): Result {
  try {
    const parsed = request.safeParse(value);
    if (!parsed.success) return unknown("invalid");
    const result = grade(parsed.data);
    if (!secondary || result.critical || result.outcome === "unknown")
      return result;
    if (!qualify(secondary)) return unknown("uncalibrated");
    const other = secondary(parsed.data);
    return other.outcome === result.outcome &&
      other.reason === result.reason &&
      other.critical === result.critical
      ? result
      : unknown("uncalibrated");
  } catch {
    return unknown("uncalibrated");
  }
}
