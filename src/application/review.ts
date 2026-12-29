import { confirmExperience } from "../domain/experience.js";
import {
  reviewSchema,
  specialistEvidence,
  specialistPlan,
  type SpecialistEvidence,
  findings,
  type ReviewInput,
  type Probe,
} from "../domain/review.js";
export type ReviewAuthority = (snapshot: ReviewInput) => boolean;
function signature(p: Probe) {
  const f = findings(p);
  return JSON.stringify([
    p.requirement,
    p.location,
    p.scenario,
    f.area,
    f.expected,
    f.actual,
    f.severity,
    f.consumer,
  ]);
}
// Only a trusted broker can bind the reviewed corpus, reference controls and reviewer.
export function review(input: unknown, attest?: ReviewAuthority) {
  const s = reviewSchema.parse(input);
  const paired = ["pr", "diff"].includes(s.scope);
  if (
    (paired && !s.base) ||
    s.base === s.revision ||
    (!s.base && s.baseline.length) ||
    s.visited + s.excluded > s.total
  )
    throw Error("Invalid scope");
  let trusted = false;
  try {
    trusted = attest?.(structuredClone(s)) === true;
  } catch {}
  const role = !s.reviewer
    ? "unavailable"
    : !trusted ||
        s.author.toLowerCase() === s.reviewer.id.toLowerCase() ||
        s.context === s.reviewer.context ||
        s.reviewer.exposed
      ? "self"
      : "independent";
  const old = new Map<string, number>();
  const baselineOccurrences = new Set<string>();
  for (const p of s.baseline) {
    const id = signature(p),
      occurrence = JSON.stringify([id, p.line]);
    if (
      findings(p).failed &&
      findings(p).confirmed &&
      !baselineOccurrences.has(occurrence)
    ) {
      baselineOccurrences.add(occurrence);
      old.set(id, (old.get(id) ?? 0) + 1);
    }
  }
  const observed = new Set<string>(),
    seen = new Set<string>();
  let duplicates = 0;
  const defects = [],
    hypotheses = [];
  for (const p of s.probes.sort(
    (x, y) => Number(findings(y).confirmed) - Number(findings(x).confirmed),
  )) {
    const f = findings(p);
    const id = signature(p);
    if (f.confirmed || !f.failed) observed.add(f.area);
    if (!f.failed) continue;
    const occurrence = JSON.stringify([id, p.line]);
    if (seen.has(occurrence)) {
      duplicates++;
      continue;
    }
    seen.add(occurrence);
    const remaining = old.get(id) ?? 0;
    if (remaining) old.set(id, remaining - 1);
    const row = {
      ...f,
      requirement: p.requirement,
      revision: s.revision,
      location: p.location,
      line: p.line,
      reproduce: p.scenario,
      evidence: p.evidence,
      regression: p.scenario,
      confidence: trusted && f.confirmed ? "observed" : "provisional",
      origin: remaining ? "inherited" : s.base ? "introduced" : "present",
    };
    if (f.confirmed) defects.push(row);
    else hypotheses.push(row);
  }
  const gaps = [...new Set(s.required)].filter((d) => !observed.has(d)).sort();
  const complete =
    s.total > 0 &&
    s.total === s.visited &&
    !s.excluded &&
    !s.unresolved &&
    !gaps.length;
  const mustBlock = defects.some(
    (d) =>
      d.severity === "critical" ||
      (d.severity === "high" && d.origin !== "inherited"),
  );
  const technical =
    mustBlock && trusted
      ? "block"
      : !trusted || mustBlock || !complete || hypotheses.length
        ? "hold"
        : "pass";
  return {
    scope: s.scope,
    revision: s.revision,
    role,
    technical,
    defects,
    hypotheses,
    duplicates,
    opportunities: s.suggestions,
    coverage: {
      total: s.total,
      visited: s.visited,
      excluded: s.excluded,
      unresolved: s.unresolved,
      gaps,
      complete,
    },
    challenges: gaps.map((area) => ({
      area,
      action: "seek-minimal-counterexample",
    })),
    authorized: false,
    externalAction: false,
  };
}
export type ReviewBinding = {
  task: string;
  revision: string;
  pin: string;
  author: string;
};
export type ReviewPort = {
  // Only enqueue opaque work after the transaction. Acknowledgment never replaces evidence.
  enqueue?: (job: {
    role: string;
    context: string;
    task: string;
    revision: string;
    pin: string;
    inputs?: string;
    access: "read-only";
  }) => boolean;
  snapshot: (binding: ReviewBinding) => unknown;
  attest: ReviewAuthority;
  specialists: (
    binding: ReviewBinding,
    stage: "verification" | "review",
  ) => unknown;
  attestSpecialist: (row: SpecialistEvidence) => boolean;
};
export function beforeDelivery(
  binding: ReviewBinding,
  port: ReviewPort | undefined,
  skip: boolean,
  signer: string,
) {
  if (!port) throw Error("Missing review");
  const s = reviewSchema.parse(port.snapshot({ ...binding }));
  if (
    s.scope !== "task" ||
    s.task !== binding.task ||
    s.revision !== binding.revision ||
    s.author !== binding.author ||
    s.pin !== binding.pin
  )
    throw Error("Stale review");
  const result = review(s, port.attest.bind(port));
  if (
    result.technical !== "pass" ||
    signer.toLowerCase() === binding.author.toLowerCase() ||
    (!skip && (result.role !== "independent" || signer !== s.reviewer?.id))
  )
    throw Error("Review held");
  const specialists = attestedSpecialists(binding, port, s);
  if (
    specialists.some(
      (row) => row.reviewer.toLowerCase() === signer.toLowerCase(),
    )
  )
    throw Error("Specialist signer conflict");
  return { ...s, specialists };
}

// Verify every specialist output before integration and the complete set before delivery.
export function attestedSpecialists(
  binding: ReviewBinding,
  port: ReviewPort | undefined,
  snapshot?: ReviewInput,
) {
  if (!port) throw Error("Missing review");
  const specialists = specialistEvidence
    .length(specialistPlan.length - (snapshot ? 0 : 1))
    .parse(
      port.specialists({ ...binding }, snapshot ? "review" : "verification"),
    );
  const reviewers = new Set([binding.author.toLowerCase()]);
  const seen = new Set<string>();
  if (snapshot) seen.add(snapshot.context);
  if (snapshot?.reviewer) {
    reviewers.add(snapshot.reviewer.id.toLowerCase());
    seen.add(snapshot.reviewer.context);
    seen.add(snapshot.reviewer.receipt);
  }
  let lastCompletion = 0;
  for (const [index, row] of specialists.entries()) {
    if (row.role === "ux") {
      if (!row.experience) throw Error("Missing experience evidence");
      confirmExperience(
        row.experience.plan,
        binding.revision,
        row.experience.report,
      );
    } else if (row.experience) throw Error("Unexpected experience evidence");
    const reviewer = row.reviewer.toLowerCase();
    if (
      row.role !== specialistPlan[index]?.role ||
      row.revision !== binding.revision ||
      row.pin !== binding.pin ||
      row.task !== binding.task ||
      row.author !== binding.author ||
      reviewers.has(reviewer) ||
      row.end <= row.start ||
      (row.role === "integration" && row.start <= lastCompletion) ||
      port.attestSpecialist(structuredClone(row)) !== true
    )
      throw Error("Specialist review held");
    reviewers.add(reviewer);
    lastCompletion = Math.max(lastCompletion, row.end);
    for (const digest of [row.context, row.receipt, row.output]) {
      if (seen.has(digest)) throw Error("Duplicate specialist evidence");
      seen.add(digest);
    }
  }
  return specialists;
}
