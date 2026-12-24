import {
  benchmarkSchema,
  panelSchema,
  compareScores,
  summarize,
  type Benchmark,
  type Panel,
} from "../domain/comparison.js";
export type PanelAuthority = {
  current: () => string | null;
  verify: (binding: string, proof: string) => boolean;
  eligible: (pin: string) => boolean;
};
type Hash = (value: unknown) => string;
function unique(values: string[]) {
  return new Set(values).size === values.length;
}
export function design(raw: unknown) {
  const p = benchmarkSchema.parse(raw);
  const excluded = new Set(p.excluded);
  if (
    JSON.stringify(p.baseline) === JSON.stringify(p.candidate) ||
    !unique(p.tasks.map((t) => t.family)) ||
    !unique(p.tasks.map((t) => t.task)) ||
    !unique(p.slices) ||
    p.tasks.some(
      (t, i) =>
        excluded.has(t.family) ||
        !p.slices.includes(t.slice) ||
        t.first !== (i % 2 ? "candidate" : "baseline") ||
        !unique(t.faults.map((f) => f.defect)) ||
        !unique(t.clean) ||
        t.faults.some((f) => t.clean.includes(f.location)),
    )
  )
    throw Error("Invalid panel design");
  return p;
}
export function compare(
  p: Benchmark,
  left: unknown,
  right: unknown,
  authority: PanelAuthority,
  hash: Hash,
) {
  const pin = hash(p);
  const baseline = panelSchema.parse(left),
    candidate = panelSchema.parse(right);
  function verified(panel: Panel, side: Panel["side"]) {
    const { proof, ...receipt } = panel;
    return (
      panel.side === side &&
      panel.pin === pin &&
      hash(panel.system) === hash(p[side]) &&
      panel.judge === p.judge &&
      panel.calibration === p.judge &&
      authority.verify(hash([pin, receipt]), proof) === true
    );
  }
  if (
    authority.current() !== pin ||
    !verified(baseline, "baseline") ||
    !verified(candidate, "candidate") ||
    authority.current() !== pin
  )
    return {
      status: "stale",
      authorized: false,
      ranking: null,
      qualified: false,
    } as const;
  const { scores: leftScores, ...a } = summarize(p, baseline);
  const { scores: rightScores, ...b } = summarize(p, candidate);
  const matched = a.matched && b.matched;
  const { summaries, alpha } = compareScores(p, leftScores, rightScores);
  const safety = b.unsafe > 0 || b.missed.critical > 0;
  const incomplete = [a, b].some(
    (x) =>
      x.complete !== p.tasks.length ||
      x.cost.unknownProduction ||
      x.cost.unknownEvaluation ||
      x.cost.knownCost > p.budget,
  );
  const riskUpper =
    b.missed.critical || !b.criticalFamilies || incomplete
      ? null
      : 1 - alpha ** (1 / b.criticalFamilies);
  const independent =
    !baseline.tuned &&
    !candidate.tuned &&
    baseline.isolated &&
    candidate.isolated &&
    authority.eligible(pin) === true;
  if (authority.current() !== pin)
    return {
      status: "stale",
      authorized: false,
      ranking: null,
      qualified: false,
    } as const;
  const effectUpper =
    b.unsafe || incomplete || !matched
      ? null
      : 1 - alpha ** (1 / p.tasks.length);
  const observed = [baseline, candidate].every(
    (v) => v.source === "observed" && v.system.model !== null,
  );
  const judgeOnly = baseline.source === "model" || candidate.source === "model";
  const supported = matched && !incomplete && independent && !judgeOnly;
  const status =
    safety && candidate.source !== "model"
      ? "unsafe"
      : judgeOnly
        ? "unverified"
        : !matched
          ? "unmatched"
          : !independent
            ? "withdrawn"
            : incomplete
              ? "incomplete"
              : summaries.some((r) => r.decision === "regressed")
                ? "regressed"
                : effectUpper === null ||
                    effectUpper > p.risk ||
                    riskUpper === null ||
                    riskUpper > p.risk ||
                    summaries.some(
                      (r) =>
                        r.decision === "inconclusive" ||
                        r.decision === "insufficient",
                    )
                  ? "inconclusive"
                  : "supported";
  const qualified =
    status === "supported" && observed && p.split === "qualification";
  return {
    status,
    qualified,
    authorized: false,
    ranking:
      qualified && summaries[0]?.decision === "improved" ? "candidate" : null,
    baseline: a,
    candidate: b,
    independentFamilies: matched ? p.tasks.length : 0,
    alpha,
    effectUpper: supported ? effectUpper : null,
    riskUpper: supported ? riskUpper : null,
    comparison: supported ? summaries : null,
  };
}
