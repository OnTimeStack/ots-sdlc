import { z } from "zod";
import { digest, key } from "./workflow.js";
const rate = z.number().min(0).max(1);
const label = z.enum(["defect", "clean"]);
const rules = z.strictObject({
  minimum: z.int().positive(),
  sensitivity: rate,
  specificity: rate,
  falsePositive: rate,
  coverage: rate,
  version: digest,
  slices: z.array(key).min(1),
});
const row = z.strictObject({
  id: key,
  family: key,
  slice: key,
  severity: key,
  human: label,
  judge: label.nullable(),
  blind: z.boolean(),
  swapStable: z.boolean(),
  split: z.literal("validation"),
});
const divide = (n: number, d: number) => (d ? n / d : null);
function interval(n: number, d: number) {
  if (!d) return null;
  const p = n / d,
    z = 1.95996398454,
    w = (z * z) / d,
    center = p + w / 2,
    half = z * Math.sqrt((p * (1 - p) + w / 4) / d);
  return {
    low: Math.max(0, (center - half) / (1 + w)),
    high: Math.min(1, (center + half) / (1 + w)),
  };
}
export function calibrate(policy: unknown, version: string, labels: unknown) {
  const p = rules.parse(policy),
    data = z.array(row).min(1).max(10000).parse(labels);
  const adjudicate = data.filter(
    (r) => !r.swapStable || !r.blind || r.judge === null,
  ).length;
  function measure(rows: typeof data) {
    let tp = 0,
      tn = 0,
      fp = 0,
      fn = 0;
    for (const r of rows) {
      if (!r.blind || !r.swapStable || r.judge === null) continue;
      if (r.human === "defect") r.judge === "defect" ? tp++ : fn++;
      else r.judge === "clean" ? tn++ : fp++;
    }
    const sensitivityCI = interval(tp, tp + fn),
      specificityCI = interval(tn, tn + fp),
      coverage = divide(tp + tn + fp + fn, rows.length);
    const qualified =
      !!sensitivityCI &&
      !!specificityCI &&
      tp + fn >= p.minimum &&
      tn + fp >= p.minimum &&
      sensitivityCI.low >= p.sensitivity &&
      specificityCI.low >= p.specificity &&
      1 - specificityCI.low <= p.falsePositive &&
      (coverage ?? 0) >= p.coverage;
    return {
      tp,
      tn,
      fp,
      fn,
      sensitivity: divide(tp, tp + fn),
      specificity: divide(tn, tn + fp),
      precision: divide(tp, tp + fp),
      falseOmission: divide(fn, tn + fn),
      coverage,
      sensitivityCI,
      specificityCI,
      qualified,
    };
  }
  const overall = measure(data);
  const groups = [...new Set([...p.slices, ...data.map((x) => x.slice)])].map(
    (slice) => ({ slice, ...measure(data.filter((x) => x.slice === slice)) }),
  );
  const severity = [...new Set(data.map((x) => x.severity))].map((level) => ({
    level,
    ...measure(data.filter((x) => x.severity === level)),
  }));
  const independent =
    new Set(data.map((x) => x.id)).size === data.length &&
    new Set(data.map((x) => x.family)).size === data.length;
  return {
    overall,
    groups,
    severity,
    adjudicate,
    qualified:
      version === p.version &&
      independent &&
      adjudicate === 0 &&
      overall.qualified &&
      [...groups, ...severity].every((x) => x.qualified),
    authorized: false,
  };
}
