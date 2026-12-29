import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import {
  adapterVersion,
  executionClients as hosts,
  checkpoint,
  planConformance,
  connectLifecycle,
} from "../dist/index.js";
import { fixtureProfiles } from "../scripts/fixtures.mjs";
import { withProject } from "../scripts/project-rehearsal.mjs";
const hash = (s) => createHash("sha256").update(s).digest("hex");
const trust = { activation: () => true, scope: () => true, fact: () => true };
function packet(through = "delivery") {
  const scope = {
    ...JSON.parse(readFileSync("examples/conformance.json")),
    through,
    profiles: fixtureProfiles(),
    expires: Date.now() + 60000,
  };
  scope.features.ai = true;
  const facts = planConformance(scope).sessions.flatMap((s) =>
    s.protocol.base.map((g) => ({
      id: g.id,
      binding: s.binding,
      observer: g.observer,
      outcome: "pass",
      critical: true,
      disputed: false,
      receipt: hash(g.id),
    })),
  );
  return {
    scope,
    facts,
    activation: {
      firstSkill: "discover",
      pin: planConformance(scope).pin,
      receipt: hash("activation"),
    },
  };
}
describe("Protected lifecycle transitions", () => {
  it("P48-01 Given all profiles, when the complete delivery evidence is authenticated, then clear only the technical hold", () => {
    // Given
    const { scope, facts } = packet();
    // When
    const result = checkpoint("deliver", scope, facts, Date.now(), trust);
    // Then
    assert.equal(result.hold, false);
    assert.equal(result.authorized, false);
    assert.equal(result.skill, "ots-deliver");
  });
  it("P48-02 Given a skipped control in any profile, when a host attempts delivery, then route to the earliest unresolved skill", () => {
    // Given
    const { scope, facts } = packet();
    for (const [rule, skill] of Object.entries({
      "DISC-01": "ots-discover",
      "ARCH-01": "ots-plan",
      "ENV-01": "ots-implement",
      "EVAL-02": "ots-implement",
      "REV-01": "ots-review",
      "CI-01": "ots-deliver",
    })) {
      for (const p of scope.profiles) {
        // When
        const result = checkpoint(
          "deliver",
          scope,
          facts.filter((f) => f.id !== rule + "." + p),
          Date.now(),
          trust,
        );
        // Then
        assert.equal(result.hold, true);
        assert.equal(result.skill, skill);
      }
    }
  });
  it("P48-03 Given valid discovery receipts, when replayed for editing or after expiry, then hold the transition", () => {
    // Given
    const { scope, facts } = packet("discovery");
    // When
    const edit = () => checkpoint("edit", scope, facts, Date.now(), trust);
    // Then
    assert.throws(edit);
    assert(checkpoint("plan", scope, facts, scope.expires, trust).hold);
  });
  it("P48-04 Given a protected CLI observation, when the tree or envelope changes, then reject the substitution", () => {
    // Given
    const data = packet("preparation");
    const input = JSON.stringify(data);
    const run = (tree, raw) =>
      spawnSync(process.execPath, ["dist/cli.js", "checkpoint", "edit"], {
        env: { OTS_CHECKPOINT_TREE: tree, OTS_CHECKPOINT_SHA256: hash(input) },
        input: raw,
        encoding: "utf8",
      });
    // When
    const result = run(data.scope.tree, input);
    // Then
    assert.equal(result.status, 0, result.stderr);
    assert.equal(run(hash("other"), input).status, 2);
    assert.equal(run(data.scope.tree, input + " ").status, 2);
  });
  it("P48-05 Given a weakened trusted baseline, when both checkouts omit the same controls, then refuse the generated CI check", async () => {
    // Given
    await withProject("python", ({ base, target, verify, prepare }) => {
      const files = [base, target].map((root) =>
        join(root, "docs/engineering.json"),
      );
      const record = JSON.parse(readFileSync(files[0]));
      // When
      for (const file of files)
        writeFileSync(file, JSON.stringify({ ...record, obligations: [] }));
      // Then
      assert(verify().blockers.includes("engineering-drift"));
      assert.equal(prepare().pass, false);
      for (const file of files) unlinkSync(file);
      assert(verify().blockers.includes("missing-engineering"));
    });
  });
});

it("P48-06 Given complete artifacts without observed activation, when attempting to edit, then require discovery first", () => {
  // Given
  const { scope, facts } = packet("preparation");
  // When
  const result = checkpoint("edit", scope, facts, Date.now(), {
    ...trust,
    activation: () => false,
  });
  // Then
  assert(result.hold);
  assert.equal(result.skill, "ots-discover");
  assert.equal(result.status, "UNKNOWN");
});

it("P48-07 Given five protected launchers, when starting without discovery evidence, then load discovery and retain the hold until a fresh observation", () => {
  // Given
  const data = packet("discovery");
  for (const host of hosts) {
    let active = false;
    const loaded = [];
    const handle = connectLifecycle(
      {
        host,
        edition: "directory",
        protocol: 1,
        adapter: adapterVersion,
        core: adapterVersion,
        version: "fixture",
        surface: "cli",
        signals: ["command"],
        interception: false,
        telemetry: true,
        hooks: false,
        simulated: false,
      },
      {
        observe: () => data,
        trust: { ...trust, activation: () => active },
        current: (pin) => pin === data.activation.pin,
        load: (skill) => {
          loaded.push(skill);
          return true;
        },
      },
    );
    // When
    const first = handle.start();
    active = true;
    const next = handle.intercept("plan");
    // Then
    assert.equal(handle.mode, "launcher");
    assert(first.hold);
    assert(!next.hold);
    assert.deepEqual(loaded, ["ots-discover", "ots-plan"]);
    assert(handle.intercept("edit").hold);
  }
});
it("P48-08 Given a revision change during skill loading, when an opt-in hook intercepts an edit, then keep the edit on hold", () => {
  // Given
  const data = packet("preparation");
  let current = true;
  const handle = connectLifecycle(
    {
      host: "claude",
      edition: "manual",
      protocol: 1,
      adapter: adapterVersion,
      core: adapterVersion,
      version: "fixture",
      surface: "editor",
      signals: ["hook"],
      interception: true,
      telemetry: true,
      hooks: true,
      simulated: false,
    },
    {
      observe: () => data,
      trust,
      current: () => current,
      load: () => {
        current = false;
        return true;
      },
    },
  );
  // When
  const result = handle.intercept("edit");
  // Then
  assert.equal(handle.mode, "hook");
  assert(result.hold);
  assert(!result.loaded);
});
