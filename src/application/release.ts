import { checks, releaseSchema, type Receipt } from "../domain/release.js";

type Authority = { now: number; verify: (receipt: Receipt) => boolean };
export function releaseReport(input: unknown, authority: Authority) {
  const { target, receipts } = releaseSchema.parse(input);
  const needed: Receipt["id"][] = [...checks];
  if (target.host !== "local") needed.push("live");
  const possible =
    target.edition !== "directory" ||
    ["skills", "install", "routing"].includes(target.capability);
  const start = authority.now;
  let now = start;
  let valid = Number.isSafeInteger(start) && start >= 0;
  const verified = new Map<Receipt["id"], number>();
  for (const id of needed) {
    if (!valid) break;
    const matches = receipts.filter(
      (r) => r.id === id && JSON.stringify(r.scope) === JSON.stringify(target),
    );
    const row = matches[0];
    if (
      !row ||
      matches.length !== 1 ||
      row.status !== "observed" ||
      row.issued > start ||
      row.expires <= now
    )
      continue;
    try {
      if (authority.verify(structuredClone(row)) === true)
        verified.set(id, row.expires);
    } catch {
      // A verifier failure leaves this receipt unconfirmed.
    }
    const end = authority.now;
    valid = Number.isSafeInteger(end) && end >= now;
    now = end;
  }
  const missing = needed.filter(
    (id) => !valid || (verified.get(id) ?? 0) <= now,
  );
  const betaCandidate = possible && missing.length === 0;
  return {
    target,
    missing,
    betaCandidate,
    capability: betaCandidate ? "qualified" : "unverified",
    production: false,
    authorized: false,
    git: "unconfirmed",
    distribution: "unconfirmed",
    submission: "unconfirmed",
    approval: "unconfirmed",
    listing: "unconfirmed",
  };
}
