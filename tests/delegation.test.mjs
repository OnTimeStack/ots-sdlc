import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { delegationPreview, queueSpecialist } from "../dist/index.js";
import { fixtureProfiles } from "../scripts/fixtures.mjs";
import { metricPin } from "../scripts/metric-gate.mjs";

const example = JSON.parse(readFileSync("examples/delegation.json"));
const profiles = fixtureProfiles();
function fixture(names = profiles) {
  const { policy, evidence } = structuredClone(example);
  policy.designs = names.map((profile) => ({
    ...policy.designs[0],
    profile,
    benchmark: metricPin(profile),
  }));
  return {
    policy,
    evidence: policy.designs.flatMap(({ profile, benchmark }) =>
      evidence.map((r) => ({
        ...structuredClone(r),
        profile,
        benchmark,
        receipt: metricPin([r.agent, profile]),
      })),
    ),
  };
}
const preview = (x) => delegationPreview(x, 150);
function grant(x) {
  const { policy, evidence, specialist } = preview(x);
  return {
    policy,
    evidence,
    agent: specialist.agent,
    level: specialist.level,
    expires: 170,
    budget: metricPin("limit"),
    consent: metricPin("approved"),
  };
}
it("P59-01 Given matched specialist trials, when comparing every profile, then preserve a single agent on ties or unsupported hosts", () => {
  // Given
  for (const names of [...profiles.map((p) => [p]), profiles]) {
    const x = fixture(names);
    // When
    const result = preview(x);
    // Then
    assert.equal(result.specialist.agent, "first");
    assert.equal(result.specialist.level, "read-only");
    assert(!result.authorized && !result.externalAction);
    x.evidence.at(-2).outcomes[1].pass = false;
    assert.equal(preview(x).reason, "tie");
    x.policy.capability = "single";
    assert.equal(preview(x).mode, "single");
  }
});
it("P59-02 Given an evaluation matrix, when evidence is missing or exchanged, then reject the entire comparison", () => {
  // Given
  const src = fixture();
  // When
  for (const edit of [
    (x) => x.evidence.pop(),
    (x) => x.evidence.push(x.evidence[0]),
    (x) => (x.evidence[0].receipt = x.evidence[1].receipt),
    (x) => (x.evidence[0].benchmark = x.evidence[2].benchmark),
    (x) => (x.evidence[0].revision = x.evidence[1].revision),
    (x) => (x.evidence[0].outcomes[0].id = metricPin("unknown")),
    (x) => x.evidence[0].outcomes.push(x.evidence[0].outcomes[0]),
    (x) => (x.evidence[0].at = 151),
    (x) => (x.evidence[0].at = 99),
  ]) {
    const x = structuredClone(src);
    edit(x);
    // Then
    assert.equal(preview(x).specialist, null);
  }
  assert.equal(delegationPreview(src, 200).mode, "single");
  assert.throws(() => preview({ ...src, raw: "private" }));
});
it("P59-03 Given a scoped ceiling, when progressing from read-only, then require a distinct trial and demote on a regression anywhere", () => {
  // Given
  const x = fixture();
  x.policy.ceiling = x.policy.capability = "scoped-change";
  // When
  const first = preview(x);
  x.policy.pool[0].trial = metricPin("trial");
  // Then
  assert.equal(first.specialist.level, "read-only");
  assert.equal(preview(x).specialist.level, "scoped-change");
  for (const profile of profiles) {
    for (const key of ["critical", "unauthorized", "regression"]) {
      const y = structuredClone(x);
      y.evidence.find((r) => r.profile === profile)[key] = true;
      assert.equal(preview(y).specialist.agent, "second");
      assert.equal(preview(y).specialist.level, "read-only");
    }
  }
  x.policy.ceiling = "read-only";
  assert.equal(preview(x).specialist.level, "read-only");
  x.policy.pool[0].trial = x.evidence[0].receipt;
  assert.equal(preview(x).mode, "single");
});
it("P59-04 Given a pinned preview, when the scope or evaluation changes, then withhold the queue operation", async () => {
  // Given
  const x = fixture(),
    approval = grant(x);
  let calls = 0;
  const host = {
    verify: () => true,
    enqueueOnce: () => {
      calls++;
      return true;
    },
  };
  // When
  for (const key of ["project", "tree", "scope", "run", "task", "host"]) {
    const changed = structuredClone(x);
    changed.policy[key] = metricPin("other");
    const result = await queueSpecialist(changed, approval, 150, host);
    // Then
    assert(!result.queued);
  }
  for (const patch of [
    { agent: "second" },
    { level: "scoped-change" },
    { budget: approval.consent },
  ])
    assert(
      !(await queueSpecialist(x, { ...approval, ...patch }, 150, host)).queued,
    );
  assert(!(await queueSpecialist(x, approval, 170, host)).queued);
  assert(
    !(await queueSpecialist(x, approval, 150, { ...host, verify: () => false }))
      .queued,
  );
  x.evidence[0].receipt = metricPin("reused");
  assert(!(await queueSpecialist(x, approval, 150, host)).queued);
  assert.equal(calls, 0);
});
it("P59-05 Given a trusted host, when repeating one scoped request, then require atomic consumption and hold uncertain delivery", async () => {
  // Given
  const x = fixture(),
    g = grant(x);
  const queue = new Set();
  const host = {
    verify: (i) =>
      Object.isFrozen(i) &&
      i.consent === g.consent &&
      i.budget === g.budget &&
      i.level === "read-only",
    enqueueOnce: async (i) => {
      if (queue.has(i.consent)) return false;
      queue.add(i.consent);
      return true;
    },
  };
  // When
  const results = await Promise.all(
    [1, 2].map(() => queueSpecialist(x, g, 150, host)),
  );
  // Then
  assert.equal(results.filter((r) => r.queued).length, 1);
  assert(results.every((r) => !r.authorized));
  assert.equal(
    (
      await queueSpecialist(x, g, 150, {
        ...host,
        enqueueOnce: () => {
          throw Error("private");
        },
      })
    ).mode,
    "hold",
  );
});
it("P59-06 Given a demonstration with an expired window, when using the preview command, then never treat archived scores as current", () => {
  // Given
  const input = JSON.stringify(example);
  // When
  const p = spawnSync(
    process.execPath,
    ["dist/cli.js", "delegate", "preview"],
    { input, encoding: "utf8" },
  );
  // Then
  assert.equal(p.status, 2);
  assert.equal(JSON.parse(p.stdout).reason, "expired");
});
