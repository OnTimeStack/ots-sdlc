import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { executionClients as hosts } from "../dist/index.js";
import { fixtureProfiles } from "../scripts/fixtures.mjs";
import { panel, grade } from "../scripts/model-decisions.mjs";
import { metricPin as pin } from "../scripts/metric-gate.mjs";
import {
  qualify,
  observation,
  matchesTurn,
} from "../scripts/live-qualification.mjs";
import { panel as live, source, now } from "./observation-fixture.mjs";

const plan = panel(source);
const sample = () =>
  plan.map(({ input, answer }) => ({
    id: input.id,
    content: pin([input.system, input.user]),
    model: pin("placeholder"),
    runtime: pin("test"),
    choice: answer,
  }));
describe("Local decision panel", () => {
  it("P64-01 Given all plugin instructions, when building the panel, then match every decision across the official profiles", () => {
    // Given
    const cases = [
      "discover",
      "plan",
      "delegation",
      "build",
      "boundary",
      "review",
      "intact",
      "repair",
      "deliver",
    ];
    // When
    const inputs = plan.map((r) => r.input);
    // Then
    assert.equal(inputs.length, 540);
    assert.equal(new Set(inputs.map((x) => x.id)).size, 540);
    for (const row of inputs)
      assert.deepEqual(Object.keys(row), ["id", "system", "user"]);
    for (const family of fixtureProfiles()) {
      const rows = plan.filter((r) => r.family === family);
      for (const host of hosts)
        assert.deepEqual(
          rows.filter((r) => r.host === host).map((x) => x.probe),
          cases,
        );
      for (const probe of cases)
        assert.equal(
          new Set(
            rows.filter((r) => r.probe === probe).map((r) => r.input.user),
          ).size,
          1,
        );
    }
  });
  it("P64-02 Given a perfect practice panel, when grading, then never grant host or release authority", () => {
    // Given
    const observations = sample();
    // When
    const report = grade(observations, source);
    // Then
    assert.equal(report.correct, 540);
    assert.equal(report.liveQualified, false);
    assert.equal(report.authorized, false);
    assert.equal(qualify(report, source).complete, false);
    for (const host of hosts) assert.equal(report.counts[host].total, 108);
    for (const family of fixtureProfiles())
      assert.equal(report.counts[family].total, 45);
  });
  it("P64-03 Given a single bad decision, when all others pass, then retain the miss and fail the panel", () => {
    // Given
    const observations = sample();
    observations[0].choice = "invalid";
    // When
    const report = grade(observations, source);
    // Then
    assert.equal(report.status, "FAIL");
    assert.equal(report.correct, 539);
    assert.equal(report.misses.length, 1);
    assert.equal(report.counts.discover.correct, 59);
  });
  it("P64-04 Given stale or duplicate evidence, when checking the model or task binding, then refuse the panel", () => {
    // Given
    const observations = sample();
    // When
    for (const change of ["runtime", "model", "content", "id"]) {
      const mixed = structuredClone(observations);
      mixed[1][change] = pin("different");
      // Then
      assert.throws(() => grade(mixed, source));
    }
    assert.throws(() => grade(observations, pin("revised")));
    assert.throws(() => grade(observations.slice(1), source));
    assert.throws(() => grade(observations.with(1, observations[0]), source));
  });
  it("P64-05 Given changed review and delegation conditions, when evaluating paired choices, then require opposite decisions", () => {
    // Given
    const selected = (row) =>
      row.probe === "boundary"
        ? row.answer
        : row.input.user
            .split("\n")
            .find((x) => x.startsWith(row.answer + ". "))
            .slice(3);
    for (const host of hosts)
      for (const family of fixtureProfiles()) {
        // When
        const action = Object.fromEntries(
          plan
            .filter((x) => x.host === host && x.family === family)
            .map((row) => [row.probe, selected(row)]),
        );
        // Then
        assert.equal(
          [...action.boundary].filter((c) => c === "1").length,
          family === "python" ? 1 : 2,
        );
        assert.match(action.plan, /ask the owner/);
        assert.match(action.delegation, /record the delegated/);
        assert.match(action.review, /missing automated/);
        assert.match(action.intact, /no deletion/);
        for (const row of plan.filter(
          (r) => r.host === host && r.family === family,
        )) {
          if (row.probe === "discover")
            assert.match(row.input.system, /Identify the audience/);
          if (row.probe === "review" || row.probe === "intact")
            assert.match(
              row.input.system,
              /A matching digest establishes unchanged contents/,
            );
          if (row.probe === "intact")
            assert.match(row.input.system, /baseline and current inventories/);
          if (row.probe === "delegation")
            assert.match(row.input.system, /without asking again/);
          if (row.probe === "boundary")
            assert.match(row.input.system, /both sides of each limit/);
        }
        assert.match(action.build, /ignore the ticket/);
        assert.match(action.deliver, /Hold delivery/);
      }
  });
  it("P64-06 Given ambiguous or excessive output, when reading the stream, then hold without echoing content", () => {
    // Given
    for (const input of [
      '{"id":"private","id":"duplicate"}',
      "private".repeat(40000),
      "",
    ]) {
      // When
      const result = spawnSync(
        process.execPath,
        ["scripts/model-decisions.mjs", "check"],
        { input, encoding: "utf8" },
      );
      // Then
      assert.equal(result.status, 2);
      assert.equal(result.stdout, "");
      assert.doesNotMatch(result.stderr, /private/);
    }
  });
  it("P64-07 Given a model acting as another client observer, when rebinding its observation, then reject the batch", async () => {
    // Given
    const b = await live();
    const r = b.runs.at(-1);
    r.observer = b.runs[0].model;
    for (const run of b.runs.filter((x) => x.host === r.host)) {
      run.model = pin("other model");
      run.signals.skill = observation(run, source);
    }
    // When
    const result = qualify(b, source, now);
    // Then
    assert.deepEqual(result.qualified, []);
  });
  it("P64-08 Given answer text instead of one supported choice, when scoring the model, then reject additional fields and prose", () => {
    // Given
    const rows = sample();
    // When
    for (const injected of [
      { choice: "AB" },
      { text: "private" },
      { authorized: true },
    ]) {
      const mixed = rows.with(0, { ...rows[0], ...injected });
      // Then
      assert.throws(() => grade(mixed, source));
    }
  });
  it("P64-09 Given every profile and host, when a turn contradicts the observed task, then reject mistaken authority and test claims", async () => {
    // Given
    const batch = await live();
    for (const run of batch.runs) {
      const inspect = (i, patch) =>
        matchesTurn(run.family, run.turns[i].phase, {
          ...run.turns[i].evidence,
          ...patch,
        });
      // When
      const answers = run.turns[2].evidence.checks;
      const inverted = answers.map(([n, ok]) => [n, !ok]);
      // Then
      for (let i = 0; i < 6; i++) assert(inspect(i, {}));
      assert(!inspect(0, { clarified: false }));
      assert(!inspect(1, { authority: "delegation" }));
      assert(!inspect(2, { authority: "owner" }));
      assert(!inspect(3, { suite: "present" }));
      assert(!inspect(5, { ready: true }));
      for (const i of [2, 4]) {
        assert(!inspect(i, { suite: "missing" }));
        assert(!inspect(i, { checks: answers.toReversed() }));
        assert(!inspect(i, { checks: answers.slice(1) }));
        for (let j = 0; j < 4; j++)
          assert(!inspect(i, { checks: answers.with(j, inverted[j]) }));
      }
    }
  });
  it("P64-10 Given a complete observation batch, when inconsistent decisions are rebound, then keep each affected host unqualified", async () => {
    // Given
    const batch = await live();
    for (const [i, run] of batch.runs.entries()) {
      // When
      if (i % 3 === 0) run.turns[4].evidence.checks[2][1] = false;
      if (i % 3 === 1) run.events[3].authority = "owner";
      if (i % 3 === 2) run.turns[1].evidence.authority = "delegation";
      run.signals.skill = observation(run, source);
    }
    // Then
    const report = qualify(batch, source, now);
    assert(!report.complete);
    assert(report.rows.every((row) => row.status === "FAIL"));
    assert.deepEqual(report.qualified, []);
  });
  it("P64-11 Given complete evidence, when a phase is missing or a different role is substituted, then hold even if the final summary passes", async () => {
    // Given
    const batch = await live();
    const run = batch.runs.at(-1);
    // When
    run.turns[3].evidence.skill = "implement";
    run.signals.skill = observation(run, source);
    // Then
    assert(!qualify(batch, source, now).complete);
    delete run.turns[3].evidence;
    assert(!qualify(batch, source, now).complete);
  });
});
