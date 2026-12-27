// Optional read-only broker. Accept minimized fields only, never arbitrary log messages.
import { learn } from "../dist/domain/operations.js";
import { parseIntegerMessage } from "../dist/adapters/strict-json.js";
import { z } from "zod";
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const shared = {
  release: digest,
  family: digest,
  event: digest,
  at: z.int().positive(),
};
const signal = z.discriminatedUnion("kind", [
  z.strictObject({ ...shared, kind: z.literal("log"), security: z.boolean() }),
  z.strictObject({
    ...shared,
    kind: z.literal("trace"),
    ms: z.int().min(0).max(1000000000),
  }),
  z.strictObject({ ...shared, kind: z.literal("metric"), error: z.boolean() }),
]);
const families = z
  .array(digest)
  .min(1)
  .max(2048)
  .refine((x) => x.length === new Set(x).size);
const input = z.strictObject({
  policy: z.unknown(),
  families,
  signals: z.array(signal).max(60000),
  open: z.array(z.string()).max(8192).default([]),
});
export function analyze(data) {
  const { policy, families, signals, open } = input.parse(data);
  learn(policy, [], open);
  if (
    policy.families &&
    (families.length !== policy.families.length ||
      families.some((k) => !policy.families.includes(k)))
  )
    throw Error("Scope drift");
  const groups = new Map(families.map((f) => [f, new Map()]));
  const events = new Map();
  for (const signal of signals) {
    const { release, family, event, at, kind } = signal;
    if (
      !groups.has(family) ||
      release !== policy.release ||
      at <= policy.now - 86400 ||
      at > policy.now
    )
      throw Error("Invalid scope");
    if (events.has(event) && events.get(event) !== family)
      throw Error("Invalid correlation");
    events.set(event, family);
    const bucket = groups.get(family);
    const row = bucket.get(event) ?? { at };
    if (
      at !== row.at ||
      (row[kind] && JSON.stringify(signal) !== JSON.stringify(row[kind]))
    )
      throw Error("Conflicting signal");
    row[kind] = signal;
    bucket.set(event, row);
  }
  const aggregate = [];
  for (const [family, bucket] of groups) {
    const rows = Array.from(bucket.values());
    const durations = rows
      .filter((x) => x.trace)
      .map((x) => x.trace.ms)
      .sort((a, b) => a - b);
    const complete = (k) => !!rows.length && rows.every((x) => x[k]);
    aggregate.push({
      family,
      release: policy.release,
      at: policy.now,
      requests: rows.filter((x) => x.metric).length,
      errors: rows.filter((x) => x.metric?.error).length,
      p95: durations[Math.ceil(durations.length * 0.95) - 1] ?? 0,
      security: rows.filter((x) => x.log?.security).length,
      logs: complete("log"),
      traces: complete("trace"),
      metrics: complete("metric"),
    });
  }
  return { aggregate, decision: learn(policy, aggregate, open) };
}
// Only the minimized draft crosses the broker boundary. Never post on ingestion.
export function handoff(data) {
  const { decision, aggregate } = analyze(data);
  const release = aggregate[0].release;
  const restricted =
    decision.incomplete || aggregate.some((row) => row.security > 0);
  const issues = restricted
    ? []
    : decision.drafts.map(({ id, route, reason }) => ({
        id,
        route,
        title:
          reason === "latency"
            ? "Investigate a latency regression"
            : "Investigate an error-rate regression",
        body:
          "Review the verified 24-hour aggregate for this release. " +
          (route === "specification"
            ? "Revisit the specification and load budget."
            : "Reproduce the failure before scoping a fix.") +
          " Add a regression case and verify recovery.",
      }));
  return {
    release,
    issues,
    privateReview: aggregate.some((row) => row.security > 0),
    incomplete: decision.incomplete,
    hold: decision.hold,
    authorized: false,
  };
}
if (import.meta.main) {
  try {
    const chunks = [];
    let n = 0;
    for await (const buf of process.stdin) {
      if ((n += buf.length) > 16777216) throw Error();
      chunks.push(buf);
    }
    if (process.argv.length !== 2) throw Error();
    const out = handoff(
      parseIntegerMessage(
        new TextDecoder("utf8", { fatal: true }).decode(Buffer.concat(chunks)),
      ),
    );
    console.log(JSON.stringify(out));
    if (out.hold) process.exitCode = 2;
  } catch {
    console.error("Incomplete or invalid minimized telemetry");
    process.exitCode = 2;
  }
}
