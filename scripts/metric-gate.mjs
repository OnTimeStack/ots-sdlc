// MIT, OTS SDLC contributors. See LICENSE.
import { createHash } from "node:crypto";
export function metricPin(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
function requireValid(value) {
  if (!value) throw Error("Invalid measurement contract");
}
function fields(obj, keys) {
  requireValid(
    obj &&
      Object.getPrototypeOf(obj) === Object.prototype &&
      Object.keys(obj).length === keys.length &&
      keys.every((k) => Object.hasOwn(obj, k)),
  );
}
function name(id) {
  requireValid(typeof id === "string" && /^[a-z][a-z0-9-]{0,63}$/.test(id));
}
function integer(value) {
  requireValid(Number.isSafeInteger(value) && value >= 0);
}
function index(rows, key, max) {
  requireValid(Array.isArray(rows) && rows.length > 0 && rows.length <= max);
  const map = new Map();
  for (const row of rows) {
    name(row[key]);
    requireValid(!map.has(row[key]));
    map.set(row[key], row);
  }
  return map;
}
function validateHeader(data) {
  fields(data, [
    "version",
    "dataset",
    "evaluator",
    "runtime",
    "artifact",
    "cases",
  ]);
  requireValid(data.version === 1);
  for (const value of [
    data.dataset,
    data.evaluator,
    data.runtime,
    data.artifact,
  ])
    requireValid(typeof value === "string" && /^[0-9a-f]{64}$/.test(value));
}
export function compareMetrics(reference, trustedPin, run) {
  try {
    reference = structuredClone(reference);
    run = structuredClone(run);
    validateHeader(reference);
    validateHeader(run);
    requireValid(
      ["dataset", "evaluator", "runtime"].every((k) => reference[k] === run[k]),
    );
    const expected = index(reference.cases, "id", 512);
    const actual = index(run.cases, "id", 512);
    requireValid(expected.size === actual.size);
    const failures = [],
      categories = Object.create(null);
    for (const [id, row] of expected) {
      fields(row, ["id", "category", "rules"]);
      name(row.category);
      const rules = index(row.rules, "name", 64);
      const observation = actual.get(id);
      fields(observation, ["id", "values"]);
      fields(observation.values, [...rules.keys()]);
      const summary = (categories[row.category] ??= { total: 0, failed: 0 });
      summary.total++;
      const prior = failures.length;
      for (const [metric, rule] of rules) {
        fields(rule, ["name", "direction", "limit", "baseline", "tolerance"]);
        const { direction, baseline, limit, tolerance } = rule;
        const value = observation.values[metric];
        for (const n of [value, baseline, limit, tolerance]) integer(n);
        requireValid(direction === "min" || direction === "max");
        const sign = direction === "max" ? 1 : -1;
        const absolute = (value - limit) * sign > 0;
        const regression = (value - baseline) * sign > tolerance;
        if (absolute || regression)
          failures.push({
            id,
            metric,
            value,
            limit,
            baseline,
            absolute,
            regression,
          });
      }
      if (failures.length > prior) summary.failed++;
    }
    requireValid(metricPin(reference) === trustedPin);
    return {
      outcome: failures.length ? "fail" : "pass",
      authorized: false,
      categories,
      failures,
      artifact: run.artifact,
      reference: trustedPin,
    };
  } catch {
    return {
      outcome: "unknown",
      authorized: false,
      reason: "invalid-or-incomparable",
    };
  }
}
