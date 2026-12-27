import { it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  assessSecurity,
  securityPlan,
  securityReceipt,
} from "../dist/index.js";
import { securityChecks } from "../scripts/product-tests.mjs";
import { fixtureProfiles } from "../scripts/fixtures.mjs";
import { metricPin } from "../scripts/metric-gate.mjs";
const profiles = fixtureProfiles();
const controls = ["v5.0.0-1.1.1"];
const web = { surface: "web", controls };
const external = {
  provider: "strix",
  scope: metricPin("limited"),
  approval: metricPin("reference"),
  units: 2,
};
function sample(names = profiles) {
  const policy = {
    version: 1,
    revision: "1".repeat(40),
    tree: metricPin("tree"),
    run: metricPin("run"),
    approvedAt: 10,
    expiresAt: 30,
    profiles: names.map((profile) => ({
      profile,
      population: { secrets: 2, static: 3, dependencies: 1, behavior: 4 },
      applicability:
        profile === "terraform"
          ? { surface: "non-web", rationale: metricPin("review") }
          : web,
      external: profile === "go" ? external : null,
    })),
  };
  const { binding, required } = securityPlan(policy);
  const evidence = required.map(({ profile, check, units }, i) => ({
    profile,
    check,
    binding,
    receipt: metricPin(i),
    status: "pass",
    observedAt: 12,
    controls: profile !== "terraform" && check === "behavior" ? controls : [],
    required: units,
    executed: units,
    critical: 0,
    high: 0,
    unresolved: 0,
    ...(profile === "mql5" && check === "behavior"
      ? { supervision: metricPin("supervision") }
      : {}),
  }));
  const trusted = new Map(
    evidence.map((row) => [row.receipt, securityReceipt(row).payload]),
  );
  return {
    batch: { policy, evidence },
    verify: {
      binding,
      authenticate: (proof) => trusted.get(proof.receipt) === proof.payload,
    },
  };
}
it("P57-01 Given a mixed application, when assessing every authenticated check, then cover each official profile without authorizing effects", () => {
  // Given
  const { batch, verify } = sample();
  // When
  const r = assessSecurity(batch, 20, verify);
  // Then
  assert(r.pass);
  assert.equal(batch.evidence.length, 49);
  assert(!r.authorized && !r.externalAction);
  assert(!assessSecurity(batch, 20).pass);
  assert(
    !assessSecurity(batch, 20, {
      ...verify,
      binding: metricPin("other policy"),
    }).pass,
  );
  assert(!assessSecurity(sample(["go"]).batch, 20, verify).pass);
  assert(
    !assessSecurity(batch, 20, {
      ...verify,
      authenticate: () => {
        throw Error();
      },
    }).pass,
  );
  assert(!assessSecurity(batch, 30, verify).pass);
});
it("P57-02 Given a complete report, when any mandatory result is weakened, then hold every profile to its frozen policy", () => {
  // Given
  const { batch } = sample();
  for (const [i, row] of batch.evidence.entries()) {
    const change = (patch) => ({
      ...batch,
      evidence: batch.evidence.with(i, { ...row, ...patch }),
    });
    // When
    for (const patch of [
      { status: "skipped" },
      { status: "interrupted" },
      { observedAt: 21 },
      { observedAt: 9 },
      { executed: 0 },
      { executed: 7, required: 7 },
      { binding: metricPin("stale") },
      { controls: row.controls.length ? [] : controls },
      { high: 1 },
      { critical: 1 },
      { unresolved: 1 },
    ]) {
      const result = assessSecurity(change(patch), 20, {
        binding: batch.evidence[0].binding,
        authenticate: () => true,
      });
      // Then
      assert(!result.pass, row.profile + row.check);
    }
    assert(
      !assessSecurity(
        { ...batch, evidence: batch.evidence.toSpliced(i, 1) },
        20,
        { binding: batch.evidence[0].binding, authenticate: () => true },
      ).pass,
    );
  }
});
it("P57-03 Given scoped external evidence, when a receipt is replayed or a report contains private text, then reject without exposing details", () => {
  // Given
  const { batch, verify } = sample(["go"]);
  const row = batch.evidence.at(-1);
  const changed = (patch) => ({
    ...batch,
    evidence: batch.evidence.with(-1, { ...row, ...patch }),
  });
  // When
  const blocked = assessSecurity(changed({ high: 1 }), 20, {
    binding: batch.evidence[0].binding,
    authenticate: () => true,
  });
  // Then
  assert.equal(blocked.route, "private-remediation");
  assert(
    !assessSecurity(changed({ receipt: batch.evidence[0].receipt }), 20, {
      binding: batch.evidence[0].binding,
      authenticate: () => true,
    }).pass,
  );
  assert(!assessSecurity(changed({ observedAt: 13 }), 20, verify).pass);
  assert(
    !assessSecurity(changed({ check: "independent" }), 20, {
      binding: batch.evidence[0].binding,
      authenticate: () => true,
    }).pass,
  );
  const sensitive = assessSecurity(
    changed({ text: "private synthetic input" }),
    20,
    verify,
  );
  assert(!sensitive.pass);
  assert(!JSON.stringify(sensitive).includes("synthetic"));
  for (const key of ["tree", "run", "revision"]) {
    const result = assessSecurity(
      {
        ...batch,
        policy: {
          ...batch.policy,
          [key]: "b".repeat(batch.policy[key].length),
        },
      },
      20,
      verify,
    );
    assert(!result.pass);
  }
  const { batch: terminal } = sample(["mql5"]);
  delete terminal.evidence.at(-1).supervision;
  assert(
    !assessSecurity(terminal, 20, {
      binding: terminal.evidence[0].binding,
      authenticate: () => true,
    }).pass,
  );
});
it("P57-04 Given a protected publisher, when checking a mixed revision, then reject absent or substituted security checks", () => {
  // Given
  const sha = "a".repeat(40);
  const inspect = (bad) =>
    securityChecks(profiles, 42, sha, (name, id) => ({
      total_count: 1,
      check_runs: [
        {
          app: { id },
          name: bad === name ? "OTS quality go" : name,
          head_sha: sha,
          status: "completed",
          conclusion: "success",
        },
      ],
    }));
  // When
  const ok = inspect();
  // Then
  assert.deepEqual(ok, profiles);
  for (const p of profiles) assert.throws(() => inspect("OTS security " + p));
});
it("P57-05 Given a local preview, when presented with self-declared results, then withhold authenticated credit and reject duplicate keys", () => {
  // Given
  const { batch } = sample(["go"]);
  const invoke = (mode, input) =>
    spawnSync(process.execPath, ["dist/cli.js", "security", mode], {
      input,
      encoding: "utf8",
    });
  // When
  const preview = invoke("plan", JSON.stringify(batch.policy));
  const report = invoke("check", JSON.stringify(batch));
  // Then
  assert.deepEqual(JSON.parse(preview.stdout), securityPlan(batch.policy));
  assert.equal(report.status, 2);
  assert(!JSON.parse(report.stdout).pass);
  assert.equal(
    invoke("plan", '{"version":1,' + JSON.stringify(batch.policy).slice(1))
      .status,
    2,
  );
  assert.throws(() => securityPlan({ ...batch.policy, profiles: [] }));
});
