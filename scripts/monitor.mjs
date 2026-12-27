// Daily, read-only host integration. No timers, credentials or network clients.
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  eligibleWindow,
  monitoringPlan,
  monitoringWindow,
  fromElastic,
  learn,
} from "../dist/index.js";
import { parseIntegerMessage } from "../dist/adapters/strict-json.js";
import { analyze } from "./telemetry.mjs";
const hash = (x) =>
  createHash("sha256").update(JSON.stringify(x)).digest("hex");
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const grant = z.strictObject({
  binding: digest,
  consent: digest,
  budget: digest,
  expires: z.int().positive(),
});
const profiles = (p) => [...p.profiles].sort();
export function monitoringPreview(input) {
  const p = monitoringWindow.parse(input);
  const plan = monitoringPlan(p.monitoring, profiles(p));
  return {
    ...plan,
    binding: hash(["monitoring-v1", p]),
    fromExclusive: p.until - 86400,
    until: p.until,
    eligible: eligibleWindow(p),
    intervalSeconds: 86400,
  };
}
function evaluate(p, data) {
  const { release, until: now, maxErrorBps, p95, minRequests } = p;
  const families = p.families.map((f) => f.id);
  const policy = { release, now, maxErrorBps, p95, minRequests, families };
  const rows =
    p.source === "elastic"
      ? fromElastic(data)
      : analyze({ policy, families, signals: data }).aggregate;
  const expected = new Map(p.families.map((f) => [f.id, f]));
  const seen = new Set();
  for (const row of rows) {
    const item = expected.get(row.family);
    if (
      !item ||
      seen.has(row.family) ||
      row.at !== now ||
      row.release !== release ||
      row.requests !== item.requests ||
      row.security > row.requests
    )
      throw Error("Window mismatch");
    seen.add(row.family);
  }
  if (seen.size !== expected.size) throw Error("Missing family");
  const verdict = learn(policy, rows);
  const privateReview = rows.some((r) => r.security > 0);
  const incomplete = verdict.incomplete;
  const result = {
    profiles: profiles(p),
    hold: verdict.hold,
    privateReview,
    incomplete,
    findings:
      privateReview || incomplete
        ? []
        : verdict.drafts.map(({ id, reason, route }) => ({
            id,
            reason,
            route,
          })),
    authorized: false,
    externalAction: false,
  };
  return { result, rows };
}
const sample = z.strictObject({ window: monitoringWindow, data: z.unknown() });
export function replayWindow(input) {
  const { window: p, data } = sample.parse(input);
  return { ...evaluate(p, data).result, replay: true };
}
// Build separate, unsent OTLP JSON bodies from minimized and correlated data.
export function prepareOtlp(input) {
  const { window: p, data } = sample.parse(structuredClone(input));
  if (p.source !== "signals") throw Error("Expected signals");
  const { result, rows } = evaluate(p, data);
  if (result.privateReview || result.incomplete)
    throw Error("Restricted window");
  const nano = (at) => BigInt(at) * 1000000000n;
  const resourceLogs = [],
    resourceSpans = [],
    resourceMetrics = [];
  const bucket = new Map();
  for (const row of rows) {
    const profile = p.families.find((f) => f.id === row.family).profile;
    const attributes = [
      ["service.name", "sdlc-" + profile],
      ["sdlc.release", p.release],
      ["sdlc.family", row.family],
    ].map(([key, stringValue]) => ({ key, value: { stringValue } }));
    const resource = { attributes };
    const logRecords = [],
      spans = [];
    bucket.set(row.family, { logRecords, spans });
    resourceLogs.push({ resource, scopeLogs: [{ logRecords }] });
    resourceSpans.push({ resource, scopeSpans: [{ spans }] });
    const metrics = ["requests", "errors", "p95"].map((k) => ({
      name: "sdlc.window." + k,
      unit: k === "p95" ? "ms" : "1",
      gauge: {
        dataPoints: [
          { timeUnixNano: String(nano(p.until)), asInt: String(row[k]) },
        ],
      },
    }));
    resourceMetrics.push({ resource, scopeMetrics: [{ metrics }] });
  }
  const seen = new Set();
  for (const r of data) {
    if (r.kind !== "trace" || seen.has(r.event)) continue;
    seen.add(r.event);
    const id = hash([p.project, p.release, r.family, r.event]);
    const context = { traceId: id.slice(0, 32), spanId: id.slice(32, 48) };
    const end = nano(r.at),
      start = end - BigInt(r.ms) * 1000000n;
    if (start <= 0n) throw Error("Invalid duration");
    const { logRecords, spans } = bucket.get(r.family);
    logRecords.push({
      ...context,
      timeUnixNano: String(end),
      body: { stringValue: "Request completed" },
    });
    spans.push({
      ...context,
      name: "request",
      kind: 1,
      startTimeUnixNano: String(start),
      endTimeUnixNano: String(end),
    });
  }
  return {
    logs: { resourceLogs },
    traces: { resourceSpans },
    metrics: { resourceMetrics },
    externalAction: false,
  };
}
// Bind a full projection to the exact project, release, inventory and daily cutoff.
export function windowReceipt(binding, data) {
  return hash(["window-v1", digest.parse(binding), data]);
}
export async function monitorTick(input, authorization, now, host) {
  const hold = (reason) => ({
    hold: true,
    reason,
    findings: [],
    authorized: false,
  });
  try {
    const p = monitoringWindow.parse(input);
    const { eligible, binding, fromExclusive } = monitoringPreview(p);
    if (!eligible) return hold("preferences");
    if (!Number.isSafeInteger(now) || now < p.until || now >= p.until + 900)
      return hold("outside-window");
    const g = grant.parse(authorization);
    if (g.binding !== binding || g.expires <= now || g.budget === g.consent)
      return hold("grant");
    const slot = hash(["daily", p.project, p.release, p.until]);
    const intent = Object.freeze({
      ...g,
      slot,
      source: p.source,
      project: p.project,
      release: p.release,
      fromExclusive,
      until: p.until,
    });
    if (host.verify(intent) !== true) return hold("unverified");
    if ((await host.reserveOnce(intent)) !== true) return hold("reconcile");
    const page = z
      .strictObject({
        binding: digest,
        slot: digest,
        receipt: digest,
        data: z.unknown(),
      })
      .parse(structuredClone(await host.read(intent)));
    if (page.binding !== binding || page.slot !== slot) return hold("scope");
    const payload = windowReceipt(binding, page.data);
    if (
      host.authenticate(
        Object.freeze({ binding, slot, receipt: page.receipt, payload }),
      ) !== true
    )
      return hold("receipt");
    const { externalAction, ...result } = evaluate(p, page.data).result;
    return {
      ...result,
      slot,
      binding,
      receipt: page.receipt,
      payload,
      replay: false,
      read: true,
    };
  } catch {
    return hold("reconcile");
  }
}
if (import.meta.main) {
  try {
    if (
      process.argv.length !== 3 ||
      !["plan", "replay", "otlp"].includes(process.argv[2])
    )
      throw Error();
    const chunks = [];
    let size = 0;
    for await (const b of process.stdin) {
      if ((size += b.length) > 16777216) throw Error();
      chunks.push(b);
    }
    const input = parseIntegerMessage(
      new TextDecoder("utf8", { fatal: true }).decode(Buffer.concat(chunks)),
    );
    const out =
      process.argv[2] === "plan"
        ? monitoringPreview(input)
        : process.argv[2] === "otlp"
          ? prepareOtlp(input)
          : replayWindow(input);
    console.log(JSON.stringify(out));
    if (out.hold) process.exitCode = 2;
  } catch {
    console.error("Review the minimized monitoring window and scope.");
    process.exitCode = 2;
  }
}
