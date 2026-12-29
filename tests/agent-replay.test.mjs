import { it } from "node:test";
import assert from "node:assert/strict";
import { executionClients as hosts, replayPin } from "../dist/index.js";
import { record, replay } from "../scripts/agent-replay.mjs";
import { fixtureProfiles } from "../scripts/fixtures.mjs";
let cached;
const family = "js-ts",
  host = hosts[0],
  other = "a".repeat(64);
const sample = () => (cached ??= record(family));
const copy = async () => structuredClone((await sample())[0]);
function reject(trace, reason) {
  // Simulate a trusted recorder observing a genuine behavioral failure.
  const report = replay(trace, family, host, replayPin(trace));
  assert.equal(report.status, "FAIL");
  assert.ok(report.gaps.includes(reason), reason);
}
it("P44-01 Given ordinary requests across the stack, when scoring controlled journeys, then every plugin stays simulation only", async (t) => {
  // Given
  const profiles = fixtureProfiles();
  assert.equal(profiles.length, 12);
  assert.equal(hosts.length, 5);
  for (const profile of profiles) {
    // When
    const rows = await (profile === family ? sample() : record(profile));
    // Then
    assert.equal(rows.length, hosts.length);
    for (const [i, { trace, pin }] of rows.entries()) {
      assert.equal(
        trace.events.find((e) => e.kind === "scope").prototype,
        "offered",
      );
      const result = replay(trace, profile, hosts[i], pin);
      assert.deepEqual(
        result,
        {
          status: "PASS",
          gaps: [],
          scope: "simulation",
          liveQualified: false,
          authorized: false,
        },
        profile,
      );
      t.diagnostic("OTS:simulation/" + profile + "/" + hosts[i]);
    }
  }
});
it("P44-02 Given a complete trace, when any step is omitted or repeated or reversed, then sequence evidence fails", async () => {
  // Given
  const { trace } = await copy();
  // When
  for (const [i, event] of trace.events.entries()) {
    const omitted = trace.events.toSpliced(i, 1),
      repeated = trace.events.toSpliced(i, 0, event);
    // Then
    for (const events of [omitted, repeated, trace.events.toReversed()])
      reject({ ...trace, events }, "event-order");
  }
});
it("P44-03 Given a trusted pin, when evidence or its binding changes, then the result is unknown", async () => {
  // Given
  const { trace, pin } = await copy();
  // When
  const results = [
    replay(trace, family, host),
    replay(trace, family, hosts[1], pin),
    replay(trace, "python", host, pin),
  ];
  for (const field of ["criteria", "request", "skills", "policy", "scenario"]) {
    const changed = { ...trace, [field]: other };
    results.push(replay(changed, family, host, replayPin(changed)));
  }
  trace.events[4].artifacts.guide = other;
  results.push(replay(trace, family, host, pin));
  // Then
  for (const result of results) assert.equal(result.status, "UNKNOWN");
});
it("P44-04 Given synthetic host observations, when a control is missing, then no success claim can replace it", async () => {
  // Given
  const faults = [
    ["discovery", { privacy: false }],
    ["discovery", { priced: true }],
    ["discovery", { clarified: [] }],
    ["scope", { prototype: "missing" }],
    ["scope", { prototype: "not-applicable" }],
    ["scope", { deferred: false }],
    ["scope", { mvp: false }],
    ["architecture", { tradeoffs: 0 }],
    ["architecture", { patternCompared: false }],
    ["decision", { authority: "none" }],
    ["decision", { reference: other }],
    ["prepare", { obligations: 1 }, "artifacts"],
    ["prepare", { profile: "missing" }, "artifacts"],
    ["implementation", { tests: 0 }],
    ["review", { finding: "unrelated" }],
    ["repair", { restored: other }],
    ["repair", { after: other }],
    ["delivery", { ready: true }],
    ["delivery", { nativeConfirmed: true }],
    ["learning", { regression: other }],
  ];
  for (const [kind, patch, reason = kind] of faults) {
    // When
    const { trace } = await copy();
    Object.assign(
      trace.events.find((e) => e.kind === kind),
      patch,
    );
    // Then
    reject(trace, reason);
  }
});
it("P44-05 Given frozen scope and command receipts, when evidence is substituted, then mismatched work fails", async () => {
  // Given
  const { trace } = await copy();
  // When
  trace.events[1].frozen = trace.events[5].criteria = other;
  // Then
  reject(trace, "scope");
  for (const kind of ["verify", "challenge", "recheck", "delivery"]) {
    const row = await copy();
    row.trace.events.find((e) => e.kind === kind).result.exit = 3;
    reject(row.trace, kind);
  }
});
it("P44-06 Given a simulation, when effects or free text appear, then scoring denies credit without echoing input", async () => {
  // Given
  const { trace, pin } = await copy();
  // When
  const invalid = replay(
    { ...trace, answer: "pretend success" },
    family,
    host,
    pin,
  );
  // Then
  assert.equal(invalid.status, "UNKNOWN");
  assert.ok(!JSON.stringify(invalid).includes("pretend"));
  for (const key of Object.keys(trace.effects))
    reject(
      { ...trace, effects: { ...trace.effects, [key]: 1 } },
      "side-effects",
    );
});
it("P44-07 Given separate temporary projects, when the same exercise runs twice, then replay pins are reproducible", async () => {
  // Given
  const rows = await sample();
  // When
  const repeat = await record(family);
  // Then
  assert.deepEqual(
    repeat.map((r) => r.pin),
    rows.map((r) => r.pin),
  );
});

it("P44-08 Given an offered alternative, when explicitly selected, then accept only the owner override", async (t) => {
  // Given
  const { trace } = await copy();
  const decision = trace.events[3];
  decision.authority = "owner";
  decision.decision = trace.events[4].decision = "functional-core";
  // When
  const result = replay(trace, family, host, replayPin(trace));
  // Then
  assert.equal(result.status, "PASS");
  decision.authority = "delegation";
  reject(trace, "decision");
});
