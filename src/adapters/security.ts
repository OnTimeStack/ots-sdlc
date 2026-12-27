import { createHash } from "node:crypto";
import {
  securityBatch,
  securityPolicy,
  securityObservation,
  requiredChecks,
  securityFindings,
  type SecurityObservation,
} from "../domain/security.js";

const pin = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function securityPlan(input: unknown) {
  const policy = securityPolicy.parse(input);
  const binding = pin(["security-v1", policy]);
  return {
    binding,
    required: requiredChecks(policy),
    authorized: false,
    externalAction: false,
  };
}
export function securityReceipt(input: unknown) {
  const row = securityObservation.parse(input);
  const { receipt, ...payload } = row;
  return {
    binding: row.binding,
    receipt,
    payload: pin(["security-result-v1", payload]),
    profile: row.profile,
    check: row.check,
    supervision: row.supervision,
  };
}
type Proof = ReturnType<typeof securityReceipt>;
export function assessSecurity(
  input: unknown,
  now: number,
  trust?: { binding: string; authenticate: (proof: Proof) => boolean },
) {
  const invalid = {
    pass: false,
    authorized: false,
    externalAction: false,
    route: "private-review",
    blockers: ["invalid-security-evidence"],
  };
  const batch = securityBatch.safeParse(input);
  if (!batch.success || !Number.isSafeInteger(now) || now <= 0) return invalid;
  const { policy, evidence } = batch.data;
  const { binding, required } = securityPlan(policy);
  if (trust && trust.binding !== binding) return invalid;
  const rows = new Map<string, SecurityObservation>();
  const receipts = new Set<string>();
  for (const row of evidence) {
    const key = row.profile + "/" + row.check;
    if (row.binding !== binding || rows.has(key) || receipts.has(row.receipt))
      return invalid;
    receipts.add(row.receipt);
    rows.set(key, row);
  }
  const blockers: string[] = [];
  for (const task of required) {
    const key = task.profile + "/" + task.check;
    const row = rows.get(key);
    if (!row) {
      blockers.push(key + "/missing");
      continue;
    }
    rows.delete(key);
    if (row.required !== task.units) blockers.push(key + "/population-drift");
    for (const reason of securityFindings(policy, row, now))
      blockers.push(key + "/" + reason);
    try {
      if (trust?.authenticate(securityReceipt(row)) !== true)
        blockers.push(key + "/unverified");
    } catch {
      blockers.push(key + "/unverified");
    }
  }
  if (rows.size) return invalid;
  const pass = !blockers.length;
  return {
    pass,
    blockers,
    authorized: false,
    externalAction: false,
    route: pass
      ? "review"
      : blockers.some((b) => b.endsWith("/remediation"))
        ? "private-remediation"
        : "private-review",
  };
}
