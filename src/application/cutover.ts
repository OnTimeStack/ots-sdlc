import {
  preparation,
  required,
  channels,
  compareMember,
  type Submission,
  type Cohort,
} from "../domain/cutover.js";
import { guardrails } from "../domain/release.js";
import { digest } from "../domain/workflow.js";

export type CutoverAuthority = {
  now: () => number;
  current: (pin: string) => boolean;
  verify: (binding: string, proof: string) => boolean;
};
type Hash = (value: unknown) => string;
function verified(a: CutoverAuthority, binding: string, proof: string) {
  try {
    return a.verify(binding, proof) === true;
  } catch {
    return false;
  }
}
export function assess(input: Submission, a: CutoverAuthority, hash: Hash) {
  const { target: t, evidence } = input;
  const pin = hash(t);
  const start = a.now();
  let last = start;
  let clockValid = true;
  const accepted = new Map<string, Submission["evidence"][number]>();
  const conflicts = new Set<string>();
  for (const row of evidence) {
    if (row.pin !== pin) continue;
    if (accepted.has(row.id) || conflicts.has(row.id)) {
      accepted.delete(row.id);
      conflicts.add(row.id);
      continue;
    }
    const { proof, ...claim } = row;
    const disabled =
      row.status === "disabled" && guardrails.some((id) => id === row.id);
    if (
      (row.status !== "observed" && !disabled) ||
      row.issued > start ||
      row.issued >= row.expires ||
      ((disabled ||
        ["independent", "privacy", "history", "security", "rights"].includes(
          row.id,
        )) &&
        row.reviewer.toLowerCase() === t.owner.toLowerCase()) ||
      row.expires <= last
    ) {
      conflicts.add(row.id);
      continue;
    }
    const authentic = verified(a, hash(["cutover", claim]), proof);
    const checked = a.now();
    if (!Number.isSafeInteger(checked) || checked < last) {
      clockValid = false;
      conflicts.add(row.id);
      break;
    }
    last = checked;
    if (authentic) accepted.set(row.id, row);
    else conflicts.add(row.id);
  }
  const current = clockValid && a.current(pin) === true;
  const now = clockValid ? a.now() : last;
  if (
    !Number.isSafeInteger(start) ||
    start < 0 ||
    !Number.isSafeInteger(now) ||
    now < last
  )
    throw Error("Invalid review clock");
  for (const [id, row] of accepted)
    if (row.expires <= now) {
      accepted.delete(id);
      conflicts.add(id);
    }
  const missing = [...new Set([...preparation, ...required])].filter(
    (id) => !accepted.has(id),
  );
  const prepared = preparation.every((id) => accepted.has(id));
  const scope = t.scope;
  const possible =
    scope.host === "local"
      ? scope.artifact === t.core
      : scope.edition !== "directory" ||
        ["install", "skills", "routing"].includes(scope.capability);
  const distribution = Object.fromEntries(
    channels.map((id) => [id, accepted.has(id)]),
  );
  const contradictory = distribution.approved && distribution.rejected;
  const qualified =
    prepared &&
    possible &&
    current &&
    now < t.supportUntil &&
    !missing.length &&
    !contradictory &&
    !distribution.withdrawn &&
    !distribution.rejected &&
    !conflicts.size;
  const disabled = [...accepted.values()]
    .filter((row) => row.status === "disabled")
    .map((r) => r.id);
  const installed =
    distribution.installed &&
    (scope.edition !== "directory" ||
      (distribution.approved && distribution.listed));
  return {
    pin,
    prepared,
    disabled,
    checkedFrom: start,
    checkedUntil: now,
    qualified,
    missing,
    conflicts: [...conflicts],
    distribution,
    contradictory,
    stage: distribution.withdrawn
      ? "withdrawn"
      : distribution.published
        ? "published"
        : prepared
          ? "private-candidate"
          : "incomplete",
    adoptionEligible:
      input.review !== "pending" &&
      qualified &&
      !!installed &&
      t.mode === "production",
    authorized: false,
  };
}

type Snapshot = Cohort["members"][number]["prior"];
type Entry = {
  pin: string;
  stage: "switched" | "restored";
  members: { consumer: string; prior: Snapshot; active: Snapshot }[];
};
export type RegistryPorts = CutoverAuthority & {
  hash: Hash;
  transaction: <T>(fn: () => T) => T;
  read: (id: string) => Entry | null;
  save: (id: string, value: Entry) => void;
  owner: (id: string) => string | null;
  assign: (id: string, pin: string | null) => void;
};
export function rehearse(c: Cohort, p: RegistryPorts) {
  const pin = p.hash(c);
  const id = p.hash(["cohort", c.tenant, c.id]);
  const memberKey = (consumer: string) => p.hash(["member", consumer]);
  if (new Set(c.members.map((m) => m.consumer)).size !== c.members.length)
    throw Error("Repeated consumer");
  function read() {
    const entry = p.read(id);
    if (entry && entry.pin !== pin) throw Error("Changed cohort");
    return entry;
  }
  function report(entry: Entry | null) {
    return {
      stage: entry?.stage ?? "previous",
      members:
        entry?.members.map(({ consumer, active }) => ({ consumer, active })) ??
        c.members.map((m) => ({ consumer: m.consumer, active: m.prior })),
      simulated: true,
      authorized: false,
    };
  }
  function permission(operation: string, proof: string) {
    return verified(p, p.hash([operation, pin]), digest.parse(proof));
  }
  function shadow(input: Submission) {
    const binding = c.release === p.hash(input.target);
    return c.members.map((m) => ({
      consumer: m.consumer,
      reasons: binding ? compareMember(m, input.target) : ["release"],
    }));
  }
  function switchVersion(input: Submission, proof: string) {
    return p.transaction(() => {
      const saved = read();
      if (saved) return report(saved);
      const start = p.now();
      const checks = shadow(input);
      const result = assess(input, p, p.hash);
      const blocked =
        checks.some((m) => m.reasons.length) ||
        !result.adoptionEligible ||
        c.members.some((m) =>
          result.disabled.some((id) => m.prior.capabilities.includes(id)),
        ) ||
        c.members.some((m) => p.owner(memberKey(m.consumer)) !== null) ||
        !permission("adopt", proof) ||
        p.current(c.release) !== true;
      const now = p.now();
      if (
        blocked ||
        !Number.isSafeInteger(start) ||
        start < 0 ||
        !Number.isSafeInteger(now) ||
        result.checkedFrom < start ||
        now < result.checkedUntil ||
        now >= c.expires ||
        now >= input.target.supportUntil ||
        input.evidence.some((e) => e.pin === c.release && e.expires <= now)
      )
        return report(null);
      const entry: Entry = {
        pin,
        stage: "switched",
        members: c.members.map((m) => ({
          consumer: m.consumer,
          prior: m.prior,
          active: m.next,
        })),
      };
      for (const m of c.members) p.assign(memberKey(m.consumer), pin);
      p.save(id, entry);
      return report(entry);
    });
  }
  function rollback(proof: string) {
    return p.transaction(() => {
      const entry = read();
      if (!entry || entry.stage === "restored") return report(entry);
      if (
        !permission("rollback", proof) ||
        entry.members.some((m) => p.owner(memberKey(m.consumer)) !== pin)
      )
        throw Error("Recovery denied");
      for (const m of entry.members) {
        m.active = m.prior;
        p.assign(memberKey(m.consumer), null);
      }
      entry.stage = "restored";
      p.save(id, entry);
      return report(entry);
    });
  }
  return {
    status: () => p.transaction(() => report(read())),
    shadow,
    switchVersion,
    rollback,
  };
}
