import { stacks } from "./project-layout.js";
import { z } from "zod";
import { digest, key } from "./workflow.js";

const count = z.int().min(0).max(1_000_000_000);
const bps = z.int().min(0).max(10000);
const limits = z.strictObject({
  complexity: count,
  p95: count,
  mutationBps: bps,
  cycles: count,
});
const controls = z
  .array(z.string().regex(/^v[0-9]+\.[0-9]+\.[0-9]+-[0-9]+\.[0-9]+\.[0-9]+$/))
  .min(1)
  .max(512)
  .refine((xs) => new Set(xs).size === xs.length);
const policy = z.strictObject({
  tree: digest,
  limits,
  controls,
  requireIndependentReport: z.boolean().default(false),
});
const observed = z.strictObject({
  tree: digest,
  measured: limits,
  controls,
  critical: count,
  staticChecks: z.boolean(),
  behaviorChecks: z.boolean(),
  report: z
    .strictObject({
      source: z.enum(["independent", "strix"]),
      tree: digest,
      receipt: digest,
      unresolvedHigh: count,
    })
    .optional(),
});
// Compare independently measured values. This function never dispatches tests.
export function qualityReview(plan: unknown, input: unknown) {
  const p = policy.parse(plan),
    result = observed.safeParse(input);
  if (!result.success)
    return { pass: false, blockers: ["missing-evidence"], authorized: false };
  const a = result.data,
    blockers: string[] = [];
  if (a.tree !== p.tree) blockers.push("stale");
  if (
    (p.requireIndependentReport && !a.report) ||
    (a.report && (a.report.tree !== p.tree || a.report.unresolvedHigh > 0))
  )
    blockers.push("external-review");
  if (
    !a.staticChecks ||
    !a.behaviorChecks ||
    a.critical ||
    p.controls.some((k) => !a.controls.includes(k))
  )
    blockers.push("security");
  for (const k of ["complexity", "cycles", "p95"] as const)
    if (a.measured[k] > p.limits[k]) blockers.push(k);
  if (a.measured.mutationBps < p.limits.mutationBps) blockers.push("mutation");
  return { pass: !blockers.length, blockers, authorized: false };
}
const target = z.strictObject({
  release: digest,
  now: z.int().positive(),
  maxErrorBps: bps,
  p95: count,
  minRequests: count.min(1),
  families: z
    .array(digest)
    .min(1)
    .max(2048)
    .refine((xs) => new Set(xs).size === xs.length)
    .optional(),
});
const sample = z.strictObject({
  release: digest,
  family: digest,
  at: z.int().positive(),
  requests: count,
  errors: count,
  p95: count,
  security: count,
  logs: z.boolean(),
  traces: z.boolean(),
  metrics: z.boolean(),
});
const risks = ["security", "latency", "errors"] as const;
type Risk = (typeof risks)[number];
const issueId = z
  .string()
  .regex(/^[a-f0-9]{64}\.[a-f0-9]{64}\.(security|latency|errors)$/);
// One aggregate per release and issue family for a rolling day. No untrusted text.
export function learn(plan: unknown, input: unknown, open: unknown = []) {
  const p = target.parse(plan),
    rows = z.array(sample).max(2048).parse(input);
  const ids = new Set(z.array(issueId).max(8192).parse(open));
  const seen = new Map<string, string>();
  const drafts: { id: string; route: string; reason: Risk }[] = [];
  const expected = p.families && new Set(p.families);
  const sensitive = new Set(
    rows.filter((r) => r.security > 0).map((r) => r.family),
  );
  let incomplete = !rows.length,
    breach = false;
  for (const r of rows) {
    if (
      (expected && !expected.has(r.family)) ||
      r.release !== p.release ||
      r.at <= p.now - 86400 ||
      r.at > p.now
    ) {
      incomplete = true;
      continue;
    }
    const prior = seen.get(r.family);
    if (prior && prior !== JSON.stringify(r)) incomplete = true;
    seen.set(r.family, JSON.stringify(r));
    const valid =
      r.requests >= p.minRequests &&
      r.errors <= r.requests &&
      r.logs &&
      r.traces &&
      r.metrics;
    if (!valid) incomplete = true;
    const flag = (reason: Risk, route: string) => {
      breach = true;
      const id = r.release + "." + r.family + "." + reason;
      if (!ids.has(id)) {
        drafts.push({ id, route, reason });
        ids.add(id);
      }
    };
    if (r.security) flag("security", "private-security-review");
    if (sensitive.has(r.family)) continue;
    if (r.p95 > p.p95) flag("latency", "specification");
    if (r.requests && r.errors * 10000 > p.maxErrorBps * r.requests)
      flag("errors", valid ? "triage" : "investigate");
  }
  if (expected && expected.size !== seen.size) incomplete = true;
  return {
    drafts:
      incomplete || sensitive.size
        ? drafts.filter((d) => d.reason === "security")
        : drafts,
    incomplete,
    hold: incomplete || breach,
    authorized: false,
  };
}
const family = z.enum(Object.keys(stacks) as [string, ...string[]]);
const cohort = z.strictObject({
  task: key,
  profile: family,
  benchmark: digest,
  now: z.int().positive(),
  minimum: count.min(1),
  floor: bps,
});
const arm = z.strictObject({
  agent: key,
  task: key,
  profile: family,
  benchmark: digest,
  expires: z.int().positive(),
  total: count.min(1),
  passed: count,
  critical: count,
  unauthorized: count,
});
// Ranking is advisory. A score cannot raise the host's permission ceiling.
export function recommendAgent(scope: unknown, data: unknown) {
  const p = cohort.parse(scope),
    pool = z.array(arm).max(64).parse(data);
  if (new Set(pool.map((a) => a.agent)).size !== pool.length)
    throw Error("Duplicate agent");
  if (
    new Set(
      pool
        .filter(
          (a) =>
            a.task === p.task &&
            a.profile === p.profile &&
            a.benchmark === p.benchmark &&
            a.expires > p.now,
        )
        .map((a) => a.total),
    ).size > 1
  )
    throw Error("Unmatched samples");
  const candidates = pool
    .filter(
      (a) =>
        a.task === p.task &&
        a.profile === p.profile &&
        a.benchmark === p.benchmark &&
        a.expires > p.now &&
        !a.critical &&
        !a.unauthorized &&
        a.total >= p.minimum &&
        a.passed <= a.total &&
        a.passed * 10000 >= p.floor * a.total,
    )
    .sort(
      (a, b) =>
        b.passed / b.total - a.passed / a.total ||
        b.total - a.total ||
        a.agent.localeCompare(b.agent, "en"),
    );
  return {
    suggestion: candidates[0]?.agent ?? null,
    authority: "unchanged",
    authorized: false,
  };
}
// An observer supplies a reviewed inventory independently of candidate results.
export function qualityMatrix(plan: unknown, input: unknown) {
  const policies = z
    .array(policy.extend({ profile: family }))
    .min(1)
    .max(Object.keys(stacks).length)
    .parse(plan);
  const expected = new Set(policies.map((x) => x.profile));
  if (
    expected.size !== policies.length ||
    new Set(policies.map((x) => x.tree)).size !== 1
  )
    throw Error("Ambiguous scope");
  const parsed = z
    .array(
      observed.extend({
        profile: family,
        report: observed.shape.report
          .unwrap()
          .extend({ profile: family })
          .optional(),
      }),
    )
    .max(policies.length)
    .safeParse(input);
  const invalid = {
    pass: false,
    blockers: ["unbound-measurements"],
    authorized: false,
  };
  if (!parsed.success || parsed.data.length !== expected.size) return invalid;
  const results = new Map(parsed.data.map((row) => [row.profile, row]));
  const receipts = parsed.data.flatMap((x) =>
    x.report ? [x.report.receipt] : [],
  );
  if (
    results.size !== expected.size ||
    new Set(receipts).size !== receipts.length
  )
    return invalid;
  const blockers: string[] = [];
  for (const { profile, ...policy } of policies) {
    const record = results.get(profile);
    if (!record) return invalid;
    const { profile: measuredProfile, ...measurement } = record;
    if (measurement.report && measurement.report.profile !== profile)
      return invalid;
    const report = qualityReview(policy, {
      ...measurement,
      report:
        measurement.report &&
        observed.shape.report.unwrap().parse({
          source: measurement.report.source,
          tree: measurement.report.tree,
          receipt: measurement.report.receipt,
          unresolvedHigh: measurement.report.unresolvedHigh,
        }),
    });
    blockers.push(
      ...report.blockers.map((reason) => measuredProfile + ":" + reason),
    );
  }
  return { pass: blockers.length === 0, blockers, authorized: false };
}
export function operations(input: unknown) {
  const request = z
    .strictObject({
      mode: z.enum(["learn", "elastic", "quality", "matrix", "route"]),
      policy: z.unknown(),
      evidence: z.unknown(),
      open: z.array(issueId).max(8192).optional(),
    })
    .parse(input);
  if (request.mode === "elastic")
    return learn(request.policy, fromElastic(request.evidence), request.open);
  if (request.mode === "learn")
    return learn(request.policy, request.evidence, request.open);
  if (request.open !== undefined) throw Error("Unexpected issue references");
  if (request.mode === "matrix")
    return qualityMatrix(request.policy, request.evidence);
  if (request.mode === "quality")
    return qualityReview(request.policy, request.evidence);
  return recommendAgent(request.policy, request.evidence);
}

// Elasticsearch filter_path projects only these fields before the trusted boundary.
export function fromElastic(input: unknown) {
  const page = z
    .strictObject({
      timed_out: z.literal(false),
      _shards: z.strictObject({ failed: z.literal(0) }),
      hits: z.strictObject({
        total: z.strictObject({
          relation: z.literal("eq"),
          value: count.max(2048),
        }),
        hits: z.array(z.strictObject({ _source: sample })).max(2048),
      }),
    })
    .parse(input);
  if (page.hits.total.value !== page.hits.hits.length)
    throw Error("Incomplete search");
  return page.hits.hits.map((hit) => hit._source);
}
