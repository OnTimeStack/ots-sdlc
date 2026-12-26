import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { engineeringContract, evaluateConformance } from "../dist/index.js";
import { nativeFacts, nativePlan, evaluateNative } from "../scripts/native.mjs";
import { metricPin } from "../scripts/metric-gate.mjs";

const yes = () => true;
function sample() {
  const ctx = JSON.parse(
    readFileSync(new URL("../examples/conformance.json", import.meta.url)),
  );
  ctx.profiles = engineeringContract().matrix.map((m) => m.profile);
  const base = {
    version: 1,
    runtime: ctx.toolchain,
    evaluator: ctx.evaluator,
    dataset: metricPin("cases"),
  };
  const reference = {
    ...base,
    artifact: metricPin("prior"),
    cases: [
      {
        id: "edge",
        category: "limit",
        rules: [
          {
            name: "errors",
            direction: "max",
            limit: 0,
            baseline: 0,
            tolerance: 0,
          },
        ],
      },
    ],
  };
  const run = {
    ...base,
    artifact: ctx.tree,
    cases: [{ id: "edge", values: { errors: 0 } }],
  };
  const list = ctx.profiles.map((profile) => ({
    profile,
    tests: ["boundary"],
    coverage: 9000,
    mutation: 9000,
    coverageUnits: 10,
    mutationUnits: 10,
    reference: metricPin(reference),
  }));
  ctx.cases = metricPin(list);
  const data = {
    build: { exit: 0, artifact: metricPin("build") },
    test: { exit: 0, cases: [{ id: "boundary", status: "pass" }] },
    coverage: { hit: 9, total: 10 },
    mutation: { hit: 9, total: 10 },
    metrics: { reference, run },
  };
  const reports = nativePlan(ctx, list).map(({ id, binding, tool, kind }) => ({
    id,
    binding,
    tool,
    data: structuredClone(data[kind]),
  }));
  return {
    ctx,
    list,
    reports,
    read: (rows = reports, auth = yes) => nativeFacts(ctx, list, rows, auth),
  };
}
it("P39-01 Given all official profiles, when valid reports arrive, then satisfy exactly five native obligations per family", () => {
  // Given
  const { ctx, read } = sample();
  // When
  const facts = read(),
    result = evaluateConformance(ctx, facts, 1, { scope: yes, fact: yes });
  // Then
  assert.equal(result.status, "UNKNOWN");
  assert.equal(facts.length, 60);
  assert.equal(result.results.filter((r) => r.status === "PASS").length, 60);
});
it("P39-02 Given native violations, when normalizing every family, then preserve all five types of failure", () => {
  // Given
  const { reports, read } = sample();
  // When
  for (const { data } of reports) {
    if (data.cases) data.cases[0].status = "fail";
    else if (data.run) data.run.cases[0].values.errors = 1;
    else if (data.total) data.hit--;
    else data.exit = 1;
  }
  // Then
  assert(read().every((f) => f.outcome === "fail"));
});
it("P39-03 Given incomplete test discovery, when a process exits successfully, then skips and substitutions stay unknown", () => {
  // Given
  const { reports, read } = sample(),
    r = reports.find((r) => r.data.cases);
  const c = r.data.cases[0];
  // When
  for (const cases of [
    [],
    [c, c],
    [{ ...c, status: "skip" }],
    [{ ...c, id: "other" }],
  ]) {
    r.data.cases = cases;
    // Then
    assert.equal(read([r])[0].outcome, "unknown");
  }
});
it("P39-04 Given a changed target or tool, when replaying reports, then reject foreign bindings and altered plans", () => {
  // Given
  const { reports, read, list, ctx } = sample();
  // When
  for (const change of [
    { binding: metricPin("other") },
    { tool: "wrong" },
    { id: "ARCH-01.python" },
    { extra: true },
  ]) {
    // Then
    assert.deepEqual(read([{ ...reports[0], ...change }]), [null]);
  }
  list[0].coverage = 1;
  assert.throws(() => read());
  ctx.cases = metricPin(list);
  assert(read().every((f) => f === null));
});
it("P39-05 Given invalid denominators, when measuring coverage, then reject inflated scores and reduced populations", () => {
  // Given
  const { reports, read } = sample(),
    r = reports.find((r) => r.data.total);
  // When
  for (const data of [
    { hit: 1, total: 1 },
    { hit: 11, total: 10 },
  ]) {
    // Then
    assert.equal(read([{ ...r, data }])[0].outcome, "unknown");
  }
  assert.deepEqual(read([{ ...r, data: { hit: 0, total: 0 } }]), [null]);
});
it("P39-06 Given a forged or stale report, when verifying observations, then require host trust and matching metrics", () => {
  // Given
  const { reports, read } = sample(),
    r = reports.find((r) => r.data.run);
  // When
  for (const auth of [
    () => 1,
    () => false,
    () => {
      throw Error();
    },
  ]) {
    // Then
    assert(read(reports, auth).every((f) => f.outcome === "unknown"));
  }
  r.data.run.artifact = metricPin("different");
  assert.equal(read([r])[0].outcome, "unknown");
});
it("P39-07 Given a failing rerun, when a passing result follows, then retain the failure without granting delivery", () => {
  // Given
  const { ctx, read, reports } = sample(),
    r = structuredClone(reports[0]);
  r.data.exit = 1;
  // When
  const result = evaluateConformance(ctx, read([r, ...reports]), 1, {
    scope: yes,
    fact: yes,
  });
  // Then
  assert.equal(result.status, "FAIL");
  assert.equal(result.authorized, false);
});
it("P39-08 Given mixed evidence channels, when a shared pass replaces native evidence, then block substitution and preserve failures despite malformed reports", () => {
  // Given
  const { ctx, list, reports, read } = sample(),
    trust = { scope: yes, fact: yes, report: yes };
  const fake = read()[0];
  // When
  const wrong = evaluateNative(ctx, list, reports.slice(1), [fake], 1, trust);
  reports[0].data.exit = 1;
  const failed = evaluateNative(ctx, list, [null, ...reports], [], 1, trust);
  // Then
  assert.equal(wrong.results.find((r) => r.id === fake.id).status, "UNKNOWN");
  assert.equal(failed.status, "FAIL");
});
