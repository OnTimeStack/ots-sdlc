import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inventory, verifyInventory } from "../scripts/coverage.mjs";
const ids = JSON.parse(readFileSync(new URL("./cases.json", import.meta.url)));
it("P37-01 Given the registered suites, when generating inventory, then every case has one classified group and a gap", () => {
  // Given
  const { groups } = inventory();
  // When
  const total = groups.reduce((n, r) => n + r.cases, 0);
  // Then
  assert.equal(total, ids.cases.length);
  assert(groups.every((r) => r.gap && r.limit && r.harness.length));
  verifyInventory();
});
it("P37-02 Given a new suite without classification, when checking scope, then reject incomplete mapping", () => {
  // Given
  const missing = {};
  // When
  const run = () => inventory(ids, missing);
  // Then
  assert.throws(run, /Unclassified/);
});
it("P37-03 Given duplicate or unrelated test IDs, when generating coverage, then reject them", () => {
  // Given
  const invalid = [ids.cases[0], "P99-99", "P37-fake"];
  // When
  for (const id of invalid) {
    const run = () => inventory({ ...ids, cases: [...ids.cases, id] });
    // Then
    assert.throws(run);
  }
});
it("P37-04 Given a substituted mutation test, when inventory references another control, then reject the mapping", () => {
  // Given
  const rows = Object.fromEntries(
    inventory().controls.map((c) => [c.id, [c.risk, c.probe]]),
  );
  // When
  rows.G01[1] = rows.G02[1];
  // Then
  assert.throws(() => inventory(ids, undefined, rows), /probe mismatch/);
});
it("P37-05 Given simulated workflows, when reporting coverage, then distinguish static gates from simulations", () => {
  // Given
  const report = inventory();
  // When
  const gates = report.groups
    .filter((g) => g.surface === "project-static")
    .map((g) => g.id)
    .sort();
  // Then
  assert.deepEqual(gates, [
    "P27",
    "P28",
    "P29",
    "P33",
    "P43",
    "P65",
    "P66",
    "P68",
  ]);
  assert.equal(report.authorized, false);
  assert.equal(report.controls.length, 8);
  assert.equal(report.profiles.length, 12);
});

import {
  engineeringContract,
  planConformance,
  evaluateConformance,
  guardrails,
} from "../dist/index.js";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
const digest = (s) => createHash("sha256").update(s).digest("hex");
function scope() {
  return {
    version: 1,
    tenant: "fixture",
    task: "CODE-01",
    work: "feature",
    through: "complete",
    tree: digest("tree"),
    policy: digest("policy"),
    toolchain: digest("tools"),
    environment: digest("env"),
    cases: digest("cases"),
    evaluator: digest("rubric"),
    actor: "fixture",
    purpose: "test",
    expires: 100,
    profiles: ["python", "js-ts"],
    features: {
      ui: true,
      schemaChange: true,
      ai: true,
      personalData: true,
      deployment: true,
    },
  };
}
const witness = { scope: () => true, fact: () => true };
function receipts(plan) {
  return plan.sessions.flatMap((s) =>
    s.protocol.base.map((g) => ({
      id: g.id,
      binding: s.binding,
      observer: g.observer,
      outcome: "pass",
      critical: true,
      disputed: false,
      receipt: digest(g.id),
    })),
  );
}
function inspect(ctx, rows, trust = witness, now = 1) {
  return evaluateConformance(ctx, rows, now, trust);
}
it("P38-01 Given the entire inventory, when evaluating complete observations, then all applicable gates pass without release authority", () => {
  // Given
  const ctx = scope();
  ctx.profiles = inventory().profiles;
  const policy = engineeringContract(),
    plan = planConformance(ctx);
  // When
  const report = inspect(ctx, receipts(plan));
  // Then
  assert.equal(report.status, "PASS");
  assert.equal(report.authorized, false);
  assert.equal(
    report.results.length,
    policy.rules.length * ctx.profiles.length,
  );
  assert.deepEqual(
    policy.matrix.map((m) => m.profile),
    ctx.profiles,
  );
  for (const row of policy.matrix)
    assert.deepEqual(
      row.checks,
      policy.rules.map((r) => r.id),
    );
  assert.equal(
    new Set(policy.rules.map((r) => r.id)).size,
    policy.rules.length,
  );
  for (const id of guardrails) assert(policy.rules.some((r) => r.id === id));
  for (const r of policy.rules)
    assert(
      inventory().groups.some((g) => g.id === r.runner) &&
        r.artifact &&
        r.criterion &&
        r.remedy,
    );
});
it("P38-02 Given mixed work, when one profile supplies all the receipts, then withhold approval for the other profile", () => {
  // Given
  const ctx = scope(),
    rows = receipts(planConformance(ctx)).filter((r) =>
      r.id.endsWith(".js-ts"),
    );
  // When
  const result = inspect(ctx, rows);
  // Then
  assert.equal(result.status, "UNKNOWN");
  assert(
    result.results.every(
      (r) => r.status === (r.profile === "python" ? "UNKNOWN" : "PASS"),
    ),
  );
});
it("P38-03 Given a trusted explicit exclusion, when scope authority or the feature flag is unavailable, then never infer an exemption", () => {
  // Given
  const ctx = scope();
  ctx.features.ui = false;
  const rows = receipts(planConformance(ctx));
  // When
  const valid = inspect(ctx, rows);
  const untrusted = inspect(ctx, rows, { ...witness, scope: () => false });
  ctx.features.ui = null;
  const missing = inspect(ctx, receipts(planConformance(ctx)));
  // Then
  assert.equal(valid.status, "PASS");
  assert.equal(
    valid.results.filter(
      (r) => r.status === "NOT_APPLICABLE" && r.reason === "ui=false",
    ).length,
    2,
  );
  for (const r of [untrusted, missing]) {
    assert.equal(r.status, "UNKNOWN");
    assert(!r.results.some((x) => x.status === "NOT_APPLICABLE"));
  }
});
it("P38-04 Given new positive receipts, when an authenticated violation remains, then a later success cannot erase it", () => {
  // Given
  const ctx = scope(),
    rows = receipts(planConformance(ctx));
  // When
  const result = inspect(ctx, [{ ...rows[0], outcome: "fail" }, ...rows]);
  // Then
  assert.equal(result.status, "FAIL");
  assert.equal(result.results.find((r) => r.id === rows[0].id).status, "FAIL");
});
it("P38-05 Given a valid observation set, when replaying it outside the trusted scope, then reject stale evidence", () => {
  // Given
  const ctx = scope(),
    rows = receipts(planConformance(ctx));
  // When
  for (const change of [
    { tenant: "other" },
    { tree: digest("other") },
    { profiles: ["python"] },
    { work: "fix" },
    { through: "review" },
    { task: "CODE-02" },
    { policy: digest("other") },
  ]) {
    const r = inspect({ ...ctx, ...change }, rows);
    // Then
    assert.equal(r.status, "UNKNOWN");
  }
  assert.equal(inspect(ctx, rows, witness, ctx.expires).status, "UNKNOWN");
});
it("P38-06 Given identical profiles in different orders, when binding the plan, then preserve identity and reject duplicate or unknown profiles", () => {
  // Given
  const ctx = scope(),
    pin = planConformance(ctx).pin;
  // When
  ctx.profiles.reverse();
  // Then
  assert.equal(planConformance(ctx).pin, pin);
  for (const profiles of [[], ["python", "python"], ["unlisted"]])
    assert.throws(() => planConformance({ ...ctx, profiles }));
  assert.throws(() => planConformance({ ...ctx, skip: ["QA-01"] }));
});
it("P38-07 Given conflicting or unauthenticated input, when evaluating the protocol, then invalid observations cannot satisfy required gates", () => {
  // Given
  const ctx = scope(),
    rows = receipts(planConformance(ctx));
  // When
  const reports = [
    inspect(ctx, rows, { ...witness, fact: () => false }),
    inspect(ctx, rows, {
      ...witness,
      scope: () => {
        throw Error();
      },
    }),
    inspect(ctx, [...rows, null]),
    inspect(ctx, [...rows, { ...rows[0], observer: "agent" }]),
    inspect(ctx, [...rows, { ...rows[0], disputed: true }]),
  ];
  // Then
  for (const result of reports) assert.equal(result.status, "UNKNOWN");
});
it("P38-08 Given a read only CLI request, when generating a plan, then match the library and reject repeated keys", () => {
  // Given
  const ctx = scope();
  const run = (input) =>
    spawnSync(process.execPath, ["dist/cli.js", "conformance", "--plan"], {
      encoding: "utf8",
      input,
    });
  // When
  const ok = run(JSON.stringify(ctx)),
    bad = run(JSON.stringify(ctx).replace("{", '{"version":1,'));
  // Then
  assert.deepEqual(JSON.parse(ok.stdout), planConformance(ctx));
  assert.equal(bad.status, 2);
  assert.equal(bad.stdout, "");
});
it("P38-09 Given the workflow, when advancing each work type, then obligations accumulate without premature learning checks", () => {
  // Given
  const contract = engineeringContract();
  for (const work of contract.work) {
    let previous = [];
    // When
    for (const through of contract.stages) {
      const next = planConformance({ ...scope(), work, through }).checks.map(
        (c) => c.id,
      );
      // Then
      assert(previous.every((id) => next.includes(id)));
      assert.equal(
        next.includes("LEARN-01.python"),
        ["learning", "complete"].includes(through),
      );
      previous = next;
    }
  }
});
it("P38-10 Given all rules, when each receipt fails or disappears, then no individual obligation can silently pass", (t) => {
  // Given
  for (const profile of inventory().profiles) {
    const ctx = { ...scope(), profiles: [profile] },
      rows = receipts(planConformance(ctx));
    for (const row of rows) {
      // When
      const other = rows.filter((r) => r !== row);
      const negative = inspect(ctx, [...other, { ...row, outcome: "fail" }]);
      // Then
      assert.equal(negative.status, "FAIL", row.id);
      assert.equal(inspect(ctx, other).status, "UNKNOWN", row.id);
      t.diagnostic("OTS:control/" + row.id);
    }
  }
});
it("P38-11 Given a reused receipt, when assigning it to another obligation, then withhold acceptance and preserve confirmed failures", () => {
  // Given
  const ctx = scope(),
    rows = receipts(planConformance(ctx));
  // When
  const replay = rows.map((row, i) =>
    i === rows.length - 1 ? { ...row, receipt: rows[0].receipt } : row,
  );
  // Then
  assert.equal(inspect(ctx, replay).status, "UNKNOWN");
  assert.equal(inspect(ctx, [...rows, rows[0]]).status, "PASS");
  assert.equal(
    inspect(ctx, [...replay, { ...rows[0], outcome: "fail" }]).status,
    "FAIL",
  );
});
