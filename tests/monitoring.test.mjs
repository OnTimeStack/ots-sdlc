import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fixtureProfiles } from "../scripts/fixtures.mjs";
import { metricPin } from "../scripts/metric-gate.mjs";
import {
  monitorTick,
  monitoringPreview,
  prepareOtlp,
  replayWindow,
  windowReceipt,
} from "../scripts/monitor.mjs";
const profiles = fixtureProfiles();
function fixture(names = profiles) {
  const { window: p, data } = JSON.parse(
    readFileSync("examples/monitoring-replay.json"),
  );
  p.profiles = [...names];
  p.families = names.map((profile) => ({
    id: metricPin(profile),
    profile,
    requests: 1,
  }));
  p.monitoring.monitoringAgent = "reuse";
  p.monitoring.openTelemetry = "reuse";
  return {
    window: p,
    data: p.families.flatMap(({ id }) =>
      data.map((row) => ({
        ...row,
        event: metricPin([id]),
        family: id,
        ...(row.kind === "trace" ? { ms: 123 } : {}),
      })),
    ),
  };
}
function elastic() {
  const { window: p } = fixture();
  p.source = "elastic";
  p.monitoring.elasticsearch = "reuse";
  const hits = p.families.map(({ id }) => ({
    _source: {
      release: p.release,
      at: p.until,
      family: id,
      requests: 1,
      errors: 0,
      p95: 123,
      security: 0,
      logs: true,
      traces: true,
      metrics: true,
    },
  }));
  return {
    window: p,
    data: {
      timed_out: false,
      _shards: { failed: 0 },
      hits: { total: { relation: "eq", value: hits.length }, hits },
    },
  };
}
function broker({ window: p, data }) {
  const { binding } = monitoringPreview(p);
  const g = {
    binding,
    budget: metricPin("budget"),
    consent: metricPin("consent"),
    expires: p.until + 500,
  };
  const slots = new Set(),
    reads = [];
  const payload = windowReceipt(binding, data);
  const host = {
    verify: (i) =>
      Object.isFrozen(i) && i.consent === g.consent && i.budget === g.budget,
    reserveOnce: (i) => {
      if (slots.has(i.slot)) return false;
      slots.add(i.slot);
      return true;
    },
    read: async (i) => {
      reads.push(i);
      return { binding, slot: i.slot, data, receipt: metricPin("receipt") };
    },
    authenticate: (proof) =>
      proof.payload === payload && proof.receipt === metricPin("receipt"),
  };
  const tick = (time = p.until, grant = g) => monitorTick(p, grant, time, host);
  return { host, tick, reads, g };
}
it("P60-01 Given optional services, when recording choices across the stack, then keep preparation inert and unanswered choices visible", async () => {
  // Given
  for (const profile of profiles) {
    const f = fixture([profile]),
      p = f.window;
    // When
    for (const choice of ["reuse", "provision", "prepare-only"]) {
      p.monitoring.monitoringAgent = choice;
      const plan = monitoringPreview(p);
      // Then
      assert.equal(plan.components.length, 7);
      assert(!plan.authorized && !plan.externalAction);
      assert.deepEqual(plan.profiles, [
        { profile, signals: ["log", "trace", "metric"], enabled: false },
      ]);
      assert.equal(plan.eligible, choice !== "prepare-only");
    }
    delete p.monitoring.beats;
    const { tick, reads } = broker(f);
    assert.deepEqual(monitoringPreview(p).questions, ["beats"]);
    assert((await tick()).hold);
    assert.equal(reads.length, 0);
  }
});
it("P60-02 Given correlated observations for every profile, when preparing OTLP JSON locally, then preserve correlation and exclude private fields", () => {
  // Given
  const sample = fixture();
  sample.data.push({ ...sample.data[0] });
  // When
  const result = prepareOtlp(sample);
  // Then
  assert.equal(result.metrics.resourceMetrics.length, profiles.length);
  for (const i of profiles.keys()) {
    const logs = result.logs.resourceLogs[i].scopeLogs[0].logRecords;
    const spans = result.traces.resourceSpans[i].scopeSpans[0].spans;
    assert.equal(logs.length, 1);
    assert.equal(spans.length, 1);
    assert.match(spans[0].traceId, /^[0-9a-f]{32}$/);
    assert.equal(spans[0].traceId, logs[0].traceId);
    assert.equal(
      BigInt(spans[0].endTimeUnixNano) - BigInt(spans[0].startTimeUnixNano),
      123000000n,
    );
    assert.deepEqual(
      result.metrics.resourceMetrics[i].scopeMetrics[0].metrics.map(
        (m) => m.gauge.dataPoints[0].asInt,
      ),
      ["1", "0", "123"],
    );
  }
  assert(!JSON.stringify(result).includes(sample.data[0].event));
  sample.data[0].message = "private";
  assert.throws(() => prepareOtlp(sample));
});
it("P60-03 Given matching projections, when evaluating a daily window, then detect the same performance failures via signals and Elastic", () => {
  // Given
  for (const [i, profile] of profiles.entries()) {
    const a = fixture(),
      b = elastic();
    a.data.find(
      (r) => r.family === metricPin(profile) && r.kind === "trace",
    ).ms = 201;
    b.data.hits.hits[i]._source.p95 = 201;
    // When
    const r = replayWindow(a);
    // Then
    assert.deepEqual(r, replayWindow(b));
    assert(r.hold && r.replay);
    assert.equal(r.findings[0].route, "specification");
  }
});
it("P60-04 Given a regression and a sensitive or incomplete stream, when preparing findings, then suppress disclosure across profiles", () => {
  // Given
  const x = fixture();
  x.data.find((r) => r.kind === "metric").error = true;
  const log = x.data.findLast((r) => r.kind === "log");
  log.security = true;
  // When
  const result = replayWindow(x);
  // Then
  assert(result.hold && result.privateReview);
  assert.deepEqual(result.findings, []);
  assert.throws(() => prepareOtlp(x));
  x.data.splice(x.data.indexOf(log), 1);
  assert(replayWindow(x).incomplete);
  assert.deepEqual(replayWindow(x).findings, []);
});
it("P60-05 Given a frozen population, when losing a complete event or receiving a truncated search, then reject apparent success", () => {
  // Given
  const x = fixture();
  // When
  const missing = fixture();
  missing.window.families.pop();
  assert.throws(() => monitoringPreview(missing.window));
  x.window.families[0].requests++;
  // Then
  assert.throws(() => replayWindow(x));
  for (const edit of [
    (d) => (d.timed_out = true),
    (d) => d._shards.failed++,
    (d) => d.hits.total.value++,
    (d) => d.hits.hits[0]._source.at--,
    (d) => (d.hits.hits[0] = d.hits.hits[1]),
    (d) => (d.hits.hits[0]._source.raw = "private"),
  ]) {
    const sample = elastic();
    edit(sample.data);
    assert.throws(() => replayWindow(sample));
  }
});
it("P60-06 Given an approved window, when ticks overlap, then read once and hold repeated or uncertain reservations", async () => {
  // Given
  for (const sample of [fixture(), elastic()]) {
    const { reads, tick } = broker(sample);
    // When
    const results = await Promise.all([tick(), tick()]);
    // Then
    assert.equal(reads.length, 1);
    assert.equal(results.filter((r) => !r.hold && r.read).length, 1);
    assert.equal(results.filter((r) => r.reason === "reconcile").length, 1);
    assert.equal(reads[0].until - reads[0].fromExclusive, 86400);
  }
});
it("P60-07 Given a daily grant, when timing, scope or receipts drift, then withhold actionable findings", async () => {
  // Given
  const sample = fixture(),
    { host, tick, g, reads } = broker(sample);
  const now = sample.window.until;
  // When
  const attempts = [
    tick(now - 1),
    tick(now + 900),
    tick(now + 500),
    tick(now, { ...g, budget: g.consent }),
    tick(now, { ...g, binding: metricPin("stale") }),
  ];
  // Then
  assert((await Promise.all(attempts)).every((r) => r.hold));
  assert.equal(reads.length, 0);
  const shifted = fixture();
  shifted.window.until++;
  const later = broker(shifted);
  assert((await later.tick()).hold);
  assert.equal(later.reads.length, 0);
  const stable = fixture(),
    trusted = broker(stable);
  const original = trusted.host.authenticate;
  trusted.host.authenticate = (proof) => {
    stable.data[0].ms = 9999;
    return original(proof);
  };
  assert.equal((await trusted.tick()).hold, false);
  sample.data[0].ms = 9999;
  assert.equal((await tick()).reason, "receipt");
  const other = broker(fixture());
  other.host.authenticate = () => false;
  assert.deepEqual((await other.tick()).findings, []);
  host.verify = () => false;
  assert.equal((await tick()).reason, "unverified");
});
it("P60-08 Given a replay command, when the stream contains arbitrary text, then withhold the original input", () => {
  // Given
  const sample = fixture();
  sample.data[0].token = "private input";
  // When
  const proc = spawnSync(process.execPath, ["scripts/monitor.mjs", "replay"], {
    input: JSON.stringify(sample),
    encoding: "utf8",
  });
  // Then
  assert.equal(proc.status, 2);
  assert(!proc.stdout && !proc.stderr.includes("private input"));
});
