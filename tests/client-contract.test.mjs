import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { challengers, planners } from "../dist/domain/refinement.js";
import { specialistPlan } from "../dist/domain/review.js";
import { phaseGate, integrationGate } from "../plugins/opencode/client-contract.js";
import { digest } from "../plugins/opencode/lifecycle.js";

const clients = ["opencode", "codex", "claude", "antigravity", "grok"];
const revision = digest("synthetic candidate");
const assignments = {
  discovery: challengers,
  planning: planners,
  review: specialistPlan,
};

function records(phase) {
  return assignments[phase].map(({ role }, i) => ({
    agent: "ots-" + phase + "-" + role,
    sessionID: "session-" + phase + "-" + i,
    model: "lab/synthetic",
    revision,
    started: role === "integration" ? 20 : 1,
    completed: role === "integration" ? 25 : 10 + i,
    digest: digest([phase, role]),
    observed: true,
  }));
}

describe("Local client evidence", () => {
  it("P62-190 Given the ten review prerequisites, when validating integration readiness, then reject missing or reused observations without granting delivery", () => {
    // Given
    const rows = records("review").slice(0, -1);
    const variants = [
      rows.slice(1),
      [...rows.slice(1), rows[1]],
      ...[{ observed: false }, { revision: digest("old") },
        { digest: rows[1].digest }, { sessionID: rows[1].sessionID }]
        .map((change) => [{ ...rows[0], ...change }, ...rows.slice(1)]),
    ];
    // When
    const outcomes = clients.map((client) => ({
      ready: integrationGate(client, revision, rows),
      complete: phaseGate(client, "review", revision, rows),
      invalid: variants.map((v) => integrationGate(client, revision, v)),
    }));
    // Then
    for (const result of outcomes) {
      assert.deepEqual(result.ready, { pass: true, authorized: false });
      assert.equal(result.complete.pass, false);
      assert(result.invalid.every((v) => !v.pass));
    }
  });
  it("P62-107 Given the complete specialist roster, when checking each client and phase, then report diagnostic coverage without authorization", () => {
    // Given
    const phases = Object.keys(assignments);
    // When
    const results = clients.flatMap((client) =>
      phases.map((phase) =>
        phaseGate(client, phase, revision, records(phase).reverse()),
      ),
    );
    // Then
    for (const result of results) {
      assert.equal(result.pass, true);
      assert.equal(result.authorized, false);
    }
  });

  it("P62-108 Given an incomplete or mismatched roster, when checking phase membership, then block the batch", () => {
    // Given
    const group = records("discovery");
    const reviews = records("review");
    // When
    const results = [
      phaseGate("other", "discovery", revision, group),
      phaseGate("codex", "other", revision, group),
      phaseGate("codex", "planning", revision, group),
      phaseGate("codex", "discovery", revision, group.slice(1)),
      phaseGate("codex", "discovery", revision, [...group, group[0]]),
      phaseGate("codex", "review", revision, reviews.slice(0, -1)),
      phaseGate("codex", "review", revision, reviews.slice(1)),
      phaseGate("codex", "review", revision, null),
    ];
    // Then
    for (const result of results) assert.equal(result.pass, false);
  });

  it("P62-109 Given a reused role, session or digest, when the batch has the expected size, then reject the duplicate", () => {
    // Given
    const group = records("planning");
    // When
    const results = ["agent", "sessionID", "digest"].map((field) =>
      phaseGate("claude", "planning", revision, [
        { ...group[0], [field]: group[1][field] },
        ...group.slice(1),
      ]),
    );
    // Then
    for (const result of results) assert.equal(result.pass, false);
  });

  it("P62-110 Given an incomplete or stale observation, when checking local evidence, then withhold coverage and authority", () => {
    // Given
    const [first, ...rest] = records("discovery");
    const invalid = [
      { revision: digest("previous candidate") },
      { observed: false },
      { observed: "true" },
      { digest: "invalid" },
      { model: " " },
      { sessionID: null },
      { started: -1 },
      { completed: first.started },
      { completed: Infinity },
      { authorized: true },
      { status: "failed" },
    ];
    // When
    const results = invalid.map((patch) =>
      phaseGate("antigravity", "discovery", revision, [
        { ...first, ...patch },
        ...rest,
      ]),
    );
    results.push(
      phaseGate(
        "antigravity",
        "discovery",
        "bad",
        [first, ...rest].map((record) => ({ ...record, revision: "bad" })),
      ),
    );
    // Then
    for (const result of results) {
      assert.equal(result.pass, false);
      assert.equal(result.authorized, false);
    }
  });

  it("P62-111 Given ten reviews and integration, when their timestamps overlap or tie, then require a later integration start", () => {
    // Given
    const group = records("review");
    const integration = group.pop();
    const latest = Math.max(...group.map((record) => record.completed));
    // When
    const results = [latest - 1, latest, latest + 1].map(
      (started) =>
        phaseGate("grok", "review", revision, [
          ...group,
          { ...integration, started },
        ]).pass,
    );
    // Then
    assert.deepEqual(results, [false, false, true]);
  });
});
