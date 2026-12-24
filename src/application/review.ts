import {
  reviewSchema,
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
        s.author === s.reviewer.id ||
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
  snapshot: (binding: ReviewBinding) => unknown;
  attest: ReviewAuthority;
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
  const result = review(s, port.attest);
  if (
    result.technical !== "pass" ||
    (!skip && (result.role !== "independent" || signer !== s.reviewer?.id))
  )
    throw Error("Review held");
  return s;
}
