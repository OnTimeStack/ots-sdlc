import { it } from "node:test";
import assert from "node:assert/strict";
import {
  checkpoint,
  planConformance,
  engineeringContract,
} from "../dist/index.js";
import { workflowScope } from "../scripts/lifecycle.mjs";
import { fixtureProfiles, fixture } from "../scripts/fixtures.mjs";
import { metricPin as pin } from "../scripts/metric-gate.mjs";
import { qualify, observation } from "../scripts/live-qualification.mjs";
import { panel, source, now } from "./observation-fixture.mjs";
const trust = { fact: () => true, scope: () => true, activation: () => true };
const operations = {
  plan: "discovery",
  prepare: "baseline",
  edit: "preparation",
  verify: "implementation",
  review: "verification",
  deliver: "delivery",
  close: "complete",
};
function context(profile, op) {
  const scope = workflowScope(fixture(profile), "new", operations[op]);
  for (const f of Object.keys(scope.features)) scope.features[f] = true;
  const [s] = planConformance(scope).sessions;
  const facts = s.protocol.base.map((g) => ({
    id: g.id,
    binding: s.binding,
    observer: g.observer,
    receipt: pin(g.id),
    critical: true,
    disputed: false,
    outcome: "pass",
  }));
  return {
    facts,
    judge: (rows, witness = trust) => checkpoint(op, scope, rows, 1, witness),
  };
}
it("P52-01 Given all profiles, when a checked transition loses activation, then require discovery without granting authority", (t) => {
  for (const p of fixtureProfiles())
    for (const op of Object.keys(operations)) {
      // Given
      const { facts, judge } = context(p, op);
      // When
      const ok = judge(facts),
        missing = judge(facts, { ...trust, activation: () => false });
      // Then
      assert(!ok.hold && !ok.authorized);
      assert(missing.hold && missing.skill === "ots-discover");
      t.diagnostic("OTS:transition/" + p + "/" + op);
    }
});
it("P52-02 Given the complete policy, when a control fails or disappears, then hold every profile and identify the same remedy", (t) => {
  for (const p of fixtureProfiles()) {
    // Given
    const { facts, judge } = context(p, "close");
    assert.equal(facts.length, engineeringContract().rules.length);
    for (const f of facts) {
      // When
      const absent = judge(facts.filter((x) => x !== f));
      const failed = judge(
        facts.map((x) => (x === f ? { ...f, outcome: "fail" } : x)),
      );
      // Then
      assert(
        absent.hold &&
          absent.status === "UNKNOWN" &&
          failed.hold &&
          failed.status === "FAIL",
      );
      assert(failed.skill && absent.skill === failed.skill);
      for (const state of ["failed", "absent"])
        t.diagnostic(
          "OTS:challenge/" + p + "/" + f.id.split(".")[0] + "/" + state,
        );
    }
  }
});
it("P52-03 Given separately valid sessions, when splicing a second campaign, then reject the combined panel", async () => {
  // Given
  const b = await panel(),
    r = b.runs[0];
  r.campaign = pin("another");
  for (const turn of r.turns)
    turn.reservation = pin({
      campaign: r.campaign,
      source,
      host: r.host,
      family: r.family,
      phase: turn.phase,
    });
  r.reservation = pin(r.turns.map((t) => t.reservation));
  r.signals.skill = observation(r, source);
  // When
  const result = qualify(b, source, now);
  // Then
  assert.equal(result.qualified.length, 0);
});
it("P52-04 Given a foreign turn reservation, when rebinding its aggregate, then reject the unreserved step", async () => {
  // Given
  const b = await panel(),
    r = b.runs[0];
  r.turns[2].reservation = pin("outside");
  r.reservation = pin(r.turns.map((t) => t.reservation));
  r.signals.skill = observation(r, source);
  // When
  const result = qualify(b, source, now);
  // Then
  assert(!result.complete);
  assert.equal(result.rows[0].status, "UNKNOWN");
});
it("P52-05 Given one host on another edition, when aggregating the matrix, then refuse mixed distribution evidence", async () => {
  // Given
  const b = await panel();
  for (const r of b.runs.filter((run) => run.host === "codex")) {
    r.edition = "directory";
    r.signals.skill = observation(r, source);
  }
  // When
  const result = qualify(b, source, now);
  // Then
  assert.equal(result.qualified.length, 0);
});
