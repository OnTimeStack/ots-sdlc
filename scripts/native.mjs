import { z } from "zod";
import {
  engineeringContract,
  planConformance,
  evaluateConformance,
} from "../dist/index.js";
import { compareMetrics, metricPin } from "./metric-gate.mjs";

const key = z.string().regex(/^[a-zA-Z0-9_.-]{1,96}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const count = z.int().nonnegative();
const minimum = z.int().min(1).max(10000);
const planned = z.strictObject({
  profile: key,
  tests: z.array(key).min(1).max(4096),
  coverage: minimum,
  mutation: minimum,
  coverageUnits: count.positive(),
  mutationUnits: count.positive(),
  reference: digest,
});
const status = z.enum(["pass", "fail", "skip"]);
const ratio = z.strictObject({ hit: count, total: count.positive() });
const ids = {
  build: "BUILD-01",
  test: "QA-01",
  coverage: "COVER-01",
  mutation: "MUT-01",
  metrics: "EVAL-02",
};
const results = {
  build: z.strictObject({ exit: count, artifact: digest }),
  test: z.strictObject({
    exit: count,
    cases: z.array(z.strictObject({ id: key, status })).max(4096),
  }),
  coverage: ratio,
  mutation: ratio,
  metrics: z.strictObject({ reference: z.unknown(), run: z.unknown() }),
};
function normalize(kind, data, policy, scope) {
  if (kind === "build") return data.exit === 0 ? "pass" : "fail";
  if (kind === "test") {
    if (data.exit || data.cases.some((c) => c.status === "fail")) return "fail";
    const observed = new Set(data.cases.map((c) => c.id));
    return observed.size === data.cases.length &&
      observed.size === policy.tests.length &&
      policy.tests.every((t) => observed.has(t)) &&
      data.cases.every((c) => c.status === "pass")
      ? "pass"
      : "unknown";
  }
  if (kind === "metrics") {
    if (
      data.run?.artifact !== scope.tree ||
      data.run?.runtime !== scope.toolchain ||
      data.run?.evaluator !== scope.evaluator
    )
      return "unknown";
    return compareMetrics(data.reference, policy.reference, data.run).outcome;
  }
  if (data.hit > data.total || data.total !== policy[kind + "Units"])
    return "unknown";
  return BigInt(data.hit) * 10000n >= BigInt(data.total) * BigInt(policy[kind])
    ? "pass"
    : "fail";
}
export function nativePlan(input, manifest) {
  const { scope, sessions } = planConformance(input);
  const policies = z.array(planned).length(sessions.length).parse(manifest);
  if (metricPin(policies) !== scope.cases) throw Error("Unpinned native cases");
  const matrix = engineeringContract().matrix;
  return sessions.flatMap(({ profile, binding, protocol }, i) => {
    const policy = policies[i];
    if (
      policy.profile !== profile ||
      new Set(policy.tests).size !== policy.tests.length
    )
      throw Error("Ambiguous native cases");
    const tools = matrix.find((r) => r.profile === profile).native;
    return Object.entries(ids).flatMap(([kind, rule]) => {
      const id = rule + "." + profile;
      return protocol.base.some((g) => g.id === id)
        ? [
            {
              id,
              kind,
              profile,
              binding,
              tool: kind === "metrics" ? "metric-gate" : tools[kind],
            },
          ]
        : [];
    });
  });
}

// Hosts authenticate complete reports. A self-declared exit code alone proves nothing.
export function nativeFacts(input, manifest, observations, authenticate) {
  const expected = nativePlan(input, manifest);
  const { scope } = planConformance(input);
  const policies = z.array(planned).parse(manifest);
  if (!Array.isArray(observations) || observations.length > 4096)
    throw Error("Invalid report count");
  const reports = observations.map((raw) => {
    try {
      const target = expected.find((r) => r.id === raw?.id);
      if (!target) throw Error("Unexpected native gate");
      const { id, tool, binding, kind, profile } = target;
      const report = z
        .strictObject({
          id: z.literal(id),
          binding: z.literal(binding),
          tool: z.literal(tool),
          data: results[kind],
        })
        .parse(structuredClone(raw));
      const policy = policies.find((p) => p.profile === profile);
      return {
        report,
        receipt: metricPin(report),
        outcome: normalize(kind, report.data, policy, scope),
      };
    } catch {
      return null;
    }
  });
  return reports.map((entry) => {
    if (!entry) return null;
    const { report, outcome, receipt } = entry;
    let trusted = false;
    try {
      trusted = authenticate(structuredClone(report)) === true;
    } catch {}
    return {
      id: report.id,
      binding: report.binding,
      receipt,
      observer: "runtime",
      critical: true,
      disputed: false,
      outcome: trusted ? outcome : "unknown",
    };
  });
}

// Native gates must come through their collectors, never the shared evidence channel.
export function evaluateNative(
  input,
  manifest,
  observations,
  shared,
  now,
  trust,
) {
  const { scope } = planConformance(input);
  const native = new Set(nativePlan(scope, manifest).map((r) => r.id));
  const common = structuredClone(shared).map((row) =>
    native.has(row?.id) ? null : row,
  );
  const facts = nativeFacts(scope, manifest, observations, (report) =>
    trust.report(report),
  );
  return evaluateConformance(scope, [...common, ...facts], now, {
    scope: (pin) => trust.scope(pin),
    fact: (row) => native.has(row.id) || trust.fact(row) === true,
  });
}
