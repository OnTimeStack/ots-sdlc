import { it } from "node:test";
import assert from "node:assert/strict";
import { fixtureProfiles } from "../scripts/fixtures.mjs";
import {
  nativeQuality,
  qualityBinding,
  qualityReceipt,
  collectQuality,
  complexity,
} from "../scripts/native-quality.mjs";
import { rehearsalPlan } from "../scripts/quality-rehearsal.mjs";
import { metricPin } from "../scripts/metric-gate.mjs";

function sample(profile) {
  const { policy, files } = rehearsalPlan(profile);
  const row = {
    binding: qualityBinding(policy),
    baseline: "pass",
    restored: "pass",
    coverage: { hit: policy.units, total: policy.units },
    mutations: [{ id: policy.mutants[0], result: "assertion" }],
    durationsUs: Array(20).fill(5),
    ...(profile === "mql5" ? { supervision: "f".repeat(64) } : {}),
  };
  return { policy, files, row };
}
it("P56-01 Given each official source, when comparing a complete synthetic observation, then compute all four metrics and preserve the trust boundary", async () => {
  // Given
  for (const p of fixtureProfiles()) {
    const { policy, files, row } = sample(p);
    const pin = qualityReceipt(row);
    // When
    const report = await nativeQuality(
      policy,
      files,
      row,
      (b, r, s) => b === row.binding && r === pin && s === row.supervision,
    );
    // Then
    assert(report.pass, p);
    assert.equal(report.authorized, false);
    assert.deepEqual(report.measured, {
      coverageBps: 10000,
      mutationBps: 10000,
      p95Us: 5,
      complexity: {
        c: 2,
        cpp: 3,
        csharp: 3,
        dart: 3,
        go: 3,
        java: 5,
        "js-ts": 3,
        mql5: 2,
        python: 2,
        rust: 4,
        sql: 2,
        terraform: 2,
      }[p],
    });
    assert.equal(
      qualityReceipt({
        ...row,
        coverage: { total: policy.units, hit: policy.units },
      }),
      pin,
    );
  }
});
it("P56-02 Given each profile, when a sample or authorization is missing or stale, then block even when other measurements pass", async () => {
  // Given
  for (const p of fixtureProfiles()) {
    const { policy, files, row } = sample(p);
    // When
    const check = (patch, auth = () => true) =>
      nativeQuality(policy, files, { ...row, ...patch }, auth);
    // Then
    for (const patch of [
      { binding: "1".repeat(64) },
      { baseline: "skip" },
      { restored: "fail" },
      { mutations: [] },
      { mutations: [{ id: policy.mutants[0], result: "build-error" }] },
      { durationsUs: Array(19).fill(1) },
      { coverage: { total: policy.units + 1, hit: policy.units + 1 } },
      { supervision: p === "mql5" ? undefined : "a".repeat(64) },
    ])
      assert(!(await check(patch)).pass, p);
    assert(!(await check({}, async () => false)).pass);
    assert(!(await nativeQuality(policy, [], row, () => true)).pass);
    assert(
      !(
        await nativeQuality(
          { ...policy, tree: "2".repeat(64) },
          files,
          row,
          () => true,
        )
      ).pass,
    );
  }
});
it("P56-03 Given regressions on every profile, when computing nearest rank latency and ratios, then retain every failure including a surviving mutant", async () => {
  // Given
  for (const p of fixtureProfiles()) {
    const { policy, files, row } = sample(p);
    policy.limits.complexity = 1;
    row.binding = qualityBinding(policy);
    row.durationsUs.splice(0, 2, 5000001, 9999999);
    row.coverage.hit--;
    row.mutations[0].result = "survived";
    // When
    const r = await nativeQuality(policy, files, row, () => true);
    // Then
    assert.equal(r.measured.p95Us, 5000001);
    assert.deepEqual(r.blockers, [
      "coverageBps",
      "mutationBps",
      "complexity",
      "p95Us",
    ]);
    assert(!r.pass);
  }
});
it("P56-04 Given a native worker, when a mutant crashes, then restore the baseline and reject incomplete evidence before timing", async () => {
  // Given
  for (const p of fixtureProfiles()) {
    const { policy, files, row } = sample(p);
    const seen = [];
    const worker = async (request) => {
      seen.push(request.stage);
      return {
        ...request,
        value: {
          baseline: "pass",
          coverage: row.coverage,
          mutant: "crash",
          restored: "pass",
          sample: 5,
        }[request.stage],
      };
    };
    // When
    await assert.rejects(collectQuality(policy, files, worker));
    // Then
    assert.deepEqual(
      seen,
      p === "mql5" ? [] : ["baseline", "coverage", "mutant", "restored"],
    );
    if (p !== "mql5") {
      const actual = await collectQuality(policy, files, async (request) =>
        request.stage === "mutant"
          ? { ...request, value: "assertion" }
          : worker(request),
      );
      assert.equal(qualityReceipt(actual), qualityReceipt(row));
      await assert.rejects(
        collectQuality(policy, files, async (request) => {
          if (request.stage === "mutant")
            return { ...request, value: "assertion" };
          if (request.stage === "restored")
            return { ...request, id: "other", value: "pass" };
          return worker(request);
        }),
        /Unbound/,
      );
    }
  }
});
it("P56-05 Given misleading comments or broken syntax, when measuring complexity, then count decisions only and withhold unsupported input", async () => {
  // Given
  const { policy, row } = sample("python");
  const files = [{ path: "model.py", text: "if (" }];
  policy.sources = metricPin(files);
  row.binding = qualityBinding(policy);
  // When
  const invalid = await nativeQuality(policy, files, row, () => true);
  // Then
  assert(!invalid.pass);
  assert.equal(
    await complexity("model.ts", '// if &&\nconst s="if ||"; if (s) run();'),
    2,
  );
  assert.equal(await complexity("model.py", '# if and\ns="if or"'), 1);
  assert.throws(() => qualityBinding({ ...policy, unit: "scenarios" }));
});
