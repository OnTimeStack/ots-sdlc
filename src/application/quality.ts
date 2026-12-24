import { qualitySchema, qualityEvidence } from "../domain/quality.js";
import { mutation } from "../domain/harness.js";
export type QualityAuthority = {
  now: number;
  current: () => string;
  verify: (binding: string, proof: string) => boolean;
};
export function assess(
  plan: unknown,
  evidence: unknown,
  authority: QualityAuthority,
  hash: (v: unknown) => string,
) {
  const p = qualitySchema.parse(plan),
    e = qualityEvidence.parse(evidence);
  const pin = hash(p);
  const ids = new Set(p.cases.map((c) => c.id)),
    gates = new Set(p.risks);
  if (
    ids.size !== p.cases.length ||
    gates.size !== p.risks.length ||
    p.cases.some((c) => !gates.has(c.gate)) ||
    p.risks.some((g) => !p.cases.some((c) => c.gate === g))
  )
    throw Error("Invalid coverage");
  const started = authority.now;
  let valid =
    pin === e.pin &&
    pin === authority.current() &&
    Number.isSafeInteger(started) &&
    started >= 0 &&
    started < p.expires;
  const invalid = p.risks.filter((g) => {
    const matches = e.controls.filter((c) => c.gate === g),
      c = matches[0];
    return (
      matches.length !== 1 ||
      !c ||
      c.positive !== "pass" ||
      c.negative !== "fail" ||
      c.mutant !== "fail" ||
      mutation(c.mutation) !== "killed"
    );
  });
  if (
    invalid.length ||
    e.controls.length !== gates.size ||
    e.results.some((r) => !ids.has(r.id))
  )
    valid = false;
  const unstable: string[] = [],
    missing: string[] = [],
    incomplete: string[] = [];
  let block = false,
    passed = 0;
  const bySlice = new Map<string, { n: number; passed: number }>();
  for (const c of p.cases) {
    const slice = bySlice.get(c.slice) ?? { n: 0, passed: 0 };
    slice.n++;
    bySlice.set(c.slice, slice);
    const rows = e.results.filter((r) => r.id === c.id);
    if (!rows.length) {
      missing.push(c.id);
      continue;
    }
    const trusted = rows.filter(({ proof, ...r }) => {
      try {
        return (
          authority.verify(
            hash([pin, e.origin, e.split, e.controls, r]),
            proof,
          ) === true
        );
      } catch {
        return false;
      }
    });
    if (c.critical && trusted.some((r) => r.verdict === "fail")) block = true;
    if (trusted.length !== rows.length) {
      incomplete.push(c.id);
      continue;
    }
    if (new Set(rows.map((r) => r.observation + "-" + r.verdict)).size > 1) {
      unstable.push(c.id);
      continue;
    }
    if (rows[0]!.verdict === "pass") {
      passed++;
      slice.passed++;
    } else if (rows[0]!.verdict === "fail") {
      if (c.critical) block = true;
    } else incomplete.push(c.id);
  }
  const slices = Array.from(bySlice, ([slice, x]) => ({
    slice,
    ...x,
    rate: x.passed / x.n,
  }));
  const rate = passed / ids.size;
  const variance =
    slices.reduce((n, x) => n + (x.rate - rate) ** 2, 0) / slices.length;
  const current = authority.current(),
    end = authority.now;
  valid =
    valid &&
    current === pin &&
    Number.isSafeInteger(end) &&
    end >= started &&
    end < p.expires;
  const hold =
    missing.length ||
    unstable.length ||
    incomplete.length ||
    slices.some((x) => x.n < p.minimum);
  const status = !valid
    ? "hold"
    : block
      ? "block"
      : hold
        ? "hold"
        : rate < p.passRate || variance > p.maxVariance
          ? "block"
          : "pass";
  return {
    status,
    rate,
    variance,
    slices,
    invalid,
    missing,
    incomplete,
    unstable,
    origin: e.origin,
    providerQualified: false,
    authorized: false,
  };
}
export function qualityControls<T>(
  positive: T,
  negative: T,
  grade: (v: T) => boolean,
  fault: (v: T) => boolean,
) {
  const passes = (f: (v: T) => boolean) =>
    f(structuredClone(positive)) === true &&
    f(structuredClone(negative)) === false;
  try {
    return passes(grade) && !passes(fault) && passes(grade)
      ? "detected"
      : "held";
  } catch {
    return "held";
  }
}
