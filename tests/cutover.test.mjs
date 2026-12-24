import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import {
  cutoverPin,
  cohortPin,
  cutoverReport,
  openCohort,
  adapterVersion,
  guardrails,
} from "../dist/index.js";

const hash = (x) =>
  createHash("sha256").update(JSON.stringify(x)).digest("hex");
const cleanup = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()();
});
function setup() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "upgrade-")));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const target = {
    scope: {
      version: adapterVersion,
      artifact: hash("plugin"),
      host: "codex",
      edition: "manual",
      surface: "cli",
      hostVersion: "trial",
      capability: "hooks",
    },
    core: hash("next"),
    evaluator: hash("evaluator"),
    policy: hash("policy"),
    context: hash("context"),
    contextVersion: 1,
    mode: "production",
    owner: "lead",
    supportUntil: 70,
    claim: hash("statement"),
  };
  const pin = cutoverPin(target);
  const receipt = (id, patch = {}) => {
    const claim = {
      pin,
      id,
      reviewer: "peer",
      issued: 1,
      expires: 50,
      status: "observed",
      ...patch,
    };
    return { ...claim, proof: hash(["cutover", claim]) };
  };
  const evidence = [
    "inventory",
    "offline",
    "upgrade",
    "rollback",
    "remove",
    "privacy",
    "rights",
    "controls",
    "independent",
    "history",
    "security",
    "support",
    "live",
    ...guardrails,
    "installed",
  ].map((id) => receipt(id));
  const input = { version: 1, target, review: "reviewed", evidence };
  const prior = {
    engine: hash("prior"),
    config: hash("local"),
    policy: target.policy,
    context: target.context,
    hooks: hash("existing"),
    pipeline: hash("workflow"),
    trust: hash("trust"),
    ledger: hash("ledger"),
    verdict: hash("outcome"),
    review: hash("decision"),
    resolution: hash("resolved"),
    capabilities: ["checks", "review"],
  };
  const next = {
    ...structuredClone(prior),
    engine: target.core,
    config: hash("updated"),
  };
  const member = {
    consumer: hash("one"),
    prior,
    next,
    optIn: true,
    falseBlocks: 0,
    leaked: false,
    writers: 1,
    reservations: 0,
    signedWork: "none",
  };
  const cohort = {
    version: 1,
    tenant: hash("tenant"),
    id: hash("group"),
    release: pin,
    expires: 60,
    members: [member],
  };
  const authority = {
    now: () => 10,
    current: (x) => x === pin,
    verify: (x, y) => x === y,
  };
  const permit = (kind = "adopt") => hash([kind, cohortPin(cohort)]);
  function open() {
    const api = openCohort(root, cohort, authority);
    cleanup.push(api.close);
    return api;
  }
  const change = () => open().switchVersion(input, permit());
  const report = () => cutoverReport(input, authority);
  return {
    root,
    authority,
    report,
    permit,
    change,
    member,
    open,
    cohort,
    input,
    pin,
    receipt,
    prior,
    next,
    target,
    evidence,
  };
}
describe("cutover cases from 1", () => {
  it("P16-01 Given existing hooks, when rehearsing adoption, then the original hooks and pipeline survive", () => {
    // Given
    const f = setup();
    // When
    const result = f.change();
    // Then
    assert.equal(result.stage, "switched");
    assert.equal(result.members[0].active.hooks, f.prior.hooks);
    assert.equal(result.members[0].active.pipeline, f.prior.pipeline);
    assert.equal(result.authorized, false);
  });
  it("P16-02 Given a changed policy, when switching, then the prior version remains", () => {
    // Given
    const f = setup();
    f.next.policy = hash("other");
    // When
    const result = f.change();
    // Then
    assert.equal(result.stage, "previous");
    assert.deepEqual(result.members[0].active, f.prior);
  });
  it("P16-03 Given a failed cohort, when restoring after a restart, then the prior pinned configuration returns", () => {
    // Given
    const f = setup();
    f.change();
    f.authority.current = () => false;
    // When
    const result = f.open().rollback(f.permit("rollback"));
    // Then
    assert.equal(result.stage, "restored");
    assert.deepEqual(result.members[0].active, f.prior);
  });
  it("P16-04 Given a replacement artifact, when reusing privacy review, then release remains blocked", () => {
    // Given
    const f = setup();
    f.target.scope.artifact = hash("replacement");
    f.authority.current = () => true;
    // When
    const result = f.report();
    // Then
    assert.ok(result.missing.includes("privacy"));
    assert.equal(result.qualified, false);
  });
  it("P16-05 Given one marketplace approval, when checking a second host, then approval stays local", () => {
    // Given
    const f = setup();
    f.evidence.push(f.receipt("approved"));
    assert.ok(f.report().distribution.approved);
    f.target.scope.host = "claude";
    // When
    const result = f.report();
    // Then
    assert.equal(result.distribution.approved, false);
  });
  it("P16-06 Given a successful dry run, when distribution receipts are absent, then the candidate stays private", () => {
    // Given
    const f = setup();
    f.evidence.splice(5);
    // When
    const result = f.report();
    // Then
    assert.equal(result.stage, "private-candidate");
    assert.equal(result.qualified, false);
    assert.equal(result.distribution.installed, false);
  });
  it("P16-07 Given a missing mandatory control, when assessing the candidate, then the existing engine stays selected", () => {
    // Given
    const f = setup();
    f.next.capabilities.pop();
    // When
    const result = f.change();
    // Then
    assert.equal(result.stage, "previous");
  });
  it("P16-08 Given a skipped task review, when checking production controls, then every guardrail is still required", () => {
    // Given
    const f = setup();
    f.input.review = "skipped";
    f.input.evidence = f.evidence.filter((r) => !guardrails.includes(r.id));
    // When
    const result = f.report();
    // Then
    assert.deepEqual(result.missing, guardrails);
    assert.equal(result.qualified, false);
  });
  it("P16-09 Given a duplicated observed check, when reviewing the inventory, then the conflict blocks preparation", () => {
    // Given
    const f = setup();
    f.evidence.push(f.receipt("inventory"));
    // When
    const result = f.report();
    // Then
    assert.equal(result.prepared, false);
    assert.deepEqual(result.conflicts, ["inventory"]);
  });
  it("P16-10 Given a pending replan, when signed work is transferred, then prior trust cannot be carried forward", () => {
    // Given
    const f = setup();
    f.member.signedWork = "pending";
    // When
    const result = f.change();
    // Then
    assert.equal(result.stage, "previous");
  });
  it("P16-11 Given a consumer without opt in, when it joins a cohort, then the entire cohort stays unchanged", () => {
    // Given
    const f = setup();
    f.cohort.members.push({ ...f.member, consumer: hash("two"), optIn: false });
    // When
    const result = f.change();
    // Then
    assert.equal(result.stage, "previous");
    assert.deepEqual(
      result.members.map((m) => m.active),
      [f.prior, f.prior],
    );
  });
  it("P16-12 Given an unverified permission, when adopting, then no switch is recorded", () => {
    // Given
    const f = setup();
    // When
    const result = f.open().switchVersion(f.input, hash("other"));
    // Then
    assert.equal(result.stage, "previous");
  });
  it("P16-13 Given a restored cohort, when an earlier adoption is replayed, then the prior engine stays active", () => {
    // Given
    const f = setup();
    f.change();
    f.open().rollback(f.permit("rollback"));
    // When
    const result = f.change();
    // Then
    assert.equal(result.stage, "restored");
  });
  it("P16-14 Given a second cohort claiming an active consumer, when switching, then the new group stays inactive", () => {
    // Given
    const f = setup();
    f.change();
    f.cohort.id = hash("other");
    // When
    const result = f.change();
    // Then
    assert.equal(result.stage, "previous");
  });
  it("P16-15 Given a changed cohort under a reused identity, when reopening, then the old record is protected", () => {
    // Given
    const f = setup();
    f.change();
    f.member.optIn = false;
    // When
    const result = () => f.open().status();
    // Then
    assert.throws(result, /Changed/);
  });
  it("P16-16 Given an expired recovery window, when a separately approved rollback arrives, then safe restoration remains possible", () => {
    // Given
    const f = setup();
    f.change();
    f.authority.now = () => 90;
    // When
    const result = f.open().rollback(f.permit("rollback"));
    // Then
    assert.equal(result.stage, "restored");
  });
  it("P16-17 Given a wrong rollback receipt, when restoring, then the rehearsal remains on the last selection", () => {
    // Given
    const f = setup();
    f.change();
    // When
    const result = () => f.open().rollback(f.permit());
    // Then
    assert.throws(result, /denied/);
    assert.equal(f.open().status().stage, "switched");
  });
  it("P16-18 Given a release owner reviewing their own privacy evidence, when qualifying, then independent review remains missing", () => {
    // Given
    const f = setup();
    f.evidence[5] = f.receipt("privacy", { reviewer: "lead" });
    // When
    const result = f.report();
    // Then
    assert.ok(result.missing.includes("privacy"));
  });
  it("P16-19 Given a simulated live receipt, when checking capabilities, then host qualification stays open", () => {
    // Given
    const f = setup();
    f.input.evidence = f.evidence.map((r) =>
      r.id === "live" ? f.receipt("live", { status: "simulated" }) : r,
    );
    // When
    const result = f.report();
    // Then
    assert.ok(result.missing.includes("live"));
  });
  it("P16-20 Given a withdrawn package, when installation evidence survives, then migration stops", () => {
    // Given
    const f = setup();
    f.evidence.push(f.receipt("withdrawn"));
    // When
    const result = f.change();
    // Then
    assert.equal(result.stage, "previous");
  });
  it("P16-21 Given a changed evaluator, when checking approval, then fresh evidence is necessary", () => {
    // Given
    const f = setup();
    f.target.evaluator = hash("new");
    // When
    const result = f.report();
    // Then
    assert.equal(result.qualified, false);
    assert.ok(result.missing.includes("independent"));
  });
  it("P16-22 Given a second context version, when reading a frozen release, then unsupported schemas are rejected", () => {
    // Given
    const f = setup();
    f.target.contextVersion = 2;
    // When
    const result = () => f.report();
    // Then
    assert.throws(result);
  });
  it("P16-23 Given a shadow reservation, when attempting adoption, then the ledger stays unchanged", () => {
    // Given
    const f = setup();
    f.member.reservations = 1;
    // When
    const result = f.change();
    // Then
    assert.equal(result.stage, "previous");
    assert.equal(result.members[0].active.ledger, f.prior.ledger);
  });
  it("P16-24 Given a stopped verifier, when rechecking the release, then no capability is qualified", () => {
    // Given
    const f = setup();
    f.authority.verify = () => {
      throw Error("offline");
    };
    // When
    const result = f.report();
    // Then
    assert.equal(result.qualified, false);
  });
  it("P16-25 Given a lost acknowledgement, when adoption repeats, then only a single active pointer exists", () => {
    // Given
    const f = setup();
    const original = f.change();
    // When
    const result = f.change();
    // Then
    assert.deepEqual(result, original);
    assert.equal(result.members.length, 1);
  });
  it("P16-26 Given a private comparison, when shadow checks find drift, then every affected boundary is visible", () => {
    // Given
    const f = setup();
    for (const k of [
      "trust",
      "hooks",
      "ledger",
      "pipeline",
      "review",
      "resolution",
      "verdict",
    ])
      f.next[k] = hash("different");
    // When
    const result = f.open().shadow(f.input);
    // Then
    assert.deepEqual(result[0].reasons.sort(), [
      "hooks",
      "ledger",
      "pipeline",
      "resolution",
      "review",
      "trust",
      "verdict",
    ]);
  });
  it("P16-27 Given a conflicting vendor approval, when rejection is also current, then adoption stays blocked", () => {
    // Given
    const f = setup();
    f.evidence.push(f.receipt("approved"), f.receipt("rejected"));
    // When
    const result = f.report();
    // Then
    assert.equal(result.contradictory, true);
    assert.equal(result.adoptionEligible, false);
  });
  it("P16-28 Given a stable offline package, when there is no installation receipt, then adoption stays unverified", () => {
    // Given
    const f = setup();
    f.evidence.pop();
    // When
    const result = f.report();
    // Then
    assert.equal(result.qualified, true);
    assert.equal(result.adoptionEligible, false);
  });
});
describe("cutover cases from 29", () => {
  it("P16-29 Given a pending task review, when the cohort attempts adoption, then the task cannot switch", () => {
    // Given
    const f = setup();
    f.input.review = "pending";
    // When
    const result = f.change();
    // Then
    assert.equal(result.stage, "previous");
  });
  it("P16-30 Given a package with a disabled mandatory guardrail, when a consumer requires that guardrail, then the existing implementation stays active", () => {
    // Given
    const f = setup();
    f.prior.capabilities.push("G02");
    f.next.capabilities.push("G02");
    f.input.evidence = f.evidence.map((r) =>
      r.id === "G02" ? f.receipt("G02", { status: "disabled" }) : r,
    );
    // When
    const result = f.change();
    // Then
    assert.equal(result.stage, "previous");
  });
  it("P16-31 Given a reused global consumer under another tenant, when claiming ownership, then there is no second writer", () => {
    // Given
    const f = setup();
    f.change();
    f.cohort.tenant = hash("second");
    // When
    const result = f.change();
    // Then
    assert.equal(result.stage, "previous");
  });
  it("P16-32 Given an expired withdrawal record, when the release is evaluated without reinstatement, then missing renewal cannot reactivate it", () => {
    // Given
    const f = setup();
    f.evidence.push(f.receipt("withdrawn", { expires: 9 }));
    // When
    const result = f.report();
    // Then
    assert.equal(result.adoptionEligible, false);
  });
  it("P16-33 Given a shared role approving rights, when the owner is also reviewer, then independent review is required", () => {
    // Given
    const f = setup();
    f.input.evidence = f.evidence.map((r) =>
      r.id === "rights" ? f.receipt("rights", { reviewer: "lead" }) : r,
    );
    // When
    const result = f.report();
    // Then
    assert.equal(result.qualified, false);
  });
  it("P16-34 Given a grant expiring in the verifier, when switching, then stale evidence stays blocked", () => {
    // Given
    const f = setup();
    let time = 10;
    f.authority.now = () => time;
    f.authority.verify = (x, y) => {
      if (y === f.permit()) time = 50;
      return x === y;
    };
    // When
    const result = f.change();
    // Then
    assert.equal(result.stage, "previous");
  });
  it("P16-35 Given a directory edition without hooks, when receipt names claim interception, then the capability cannot qualify", () => {
    // Given
    const f = setup();
    f.target.scope.edition = "directory";
    const pin = cutoverPin(f.target);
    f.authority.current = () => true;
    f.input.evidence = f.evidence.map((r) => f.receipt(r.id, { pin }));
    // When
    const result = f.report();
    // Then
    assert.equal(result.qualified, false);
  });
  it("P16-36 Given a failed privacy check, when all other observations are positive, then eligibility is withheld", () => {
    // Given
    const f = setup();
    f.evidence[5] = f.receipt("privacy", { status: "failed" });
    // When
    const result = f.report();
    // Then
    assert.equal(result.qualified, false);
  });
  it("P16-37 Given a previously green release, when registration changes during approval, then the old binding is rejected", () => {
    // Given
    const f = setup();
    let checks = 0;
    f.authority.current = () => ++checks === 1;
    // When
    const result = f.change();
    // Then
    assert.equal(result.stage, "previous");
  });
  it("P16-38 Given two identical consumers, when enrolling a cohort, then the registry rejects duplicates", () => {
    // Given
    const f = setup();
    f.cohort.members.push(f.member);
    // When
    const result = () => f.open();
    // Then
    assert.throws(result, /Repeated/);
  });
  it("P16-39 Given a leaked field, when assessing a rehearsal, then consumer changes remain blocked", () => {
    // Given
    const f = setup();
    f.member.leaked = true;
    // When
    const result = f.change();
    // Then
    assert.equal(result.stage, "previous");
  });
  it("P16-40 Given a false block, when shadow behavior changes, then the group stays on its prior engine", () => {
    // Given
    const f = setup();
    f.member.falseBlocks = 1;
    // When
    const result = f.change();
    // Then
    assert.equal(result.stage, "previous");
  });
  it("P16-41 Given an unsupported host mode, when comparing shadow evidence with production, then the pin cannot be reused", () => {
    // Given
    const f = setup();
    f.target.mode = "shadow";
    // When
    const result = f.report();
    // Then
    assert.equal(result.adoptionEligible, false);
    assert.equal(result.qualified, false);
  });
  it("P16-42 Given a clock rollback during control verification, when changing versions, then the simulated pointer stays fixed", () => {
    // Given
    const f = setup();
    const ticks = [20, 10, 10, 21];
    f.authority.now = () => ticks.shift();
    // When
    const result = f.change();
    // Then
    assert.equal(result.stage, "previous");
  });
});
describe("cutover cases from 43", () => {
  it("P16-43 Given two missing review receipts, when comparing shadow behavior, then the gap stays visible", () => {
    // Given
    const f = setup();
    f.prior.review = f.next.review = null;
    // When
    const result = f.open().shadow(f.input);
    // Then
    assert.deepEqual(result[0].reasons, ["review"]);
  });
  it("P16-44 Given two absent configurations, when trying to switch, then no unrecoverable state is created", () => {
    // Given
    const f = setup();
    f.prior.config = f.next.config = null;
    // When
    const result = f.change();
    // Then
    assert.equal(result.stage, "previous");
  });
  it("P16-45 Given a supported independent control, when the owner skips a task review, then qualification still requires independent release evidence", () => {
    // Given
    const f = setup();
    f.input.review = "skipped";
    f.input.evidence = f.evidence.filter((r) => r.id !== "independent");
    // When
    const result = f.report();
    // Then
    assert.equal(result.qualified, false);
    assert.deepEqual(result.missing, ["independent"]);
  });
});
describe("cutover cases from 46", () => {
  it("P16-46 Given different local core and package digests, when receipts cover contradictory identities, then the package is unqualified", () => {
    // Given
    const f = setup();
    f.target.scope = {
      version: adapterVersion,
      artifact: hash("unrelated"),
      host: "local",
      edition: "core",
      surface: "cli",
      hostVersion: "trial",
      capability: "check",
    };
    const pin = cutoverPin(f.target);
    f.authority.current = () => true;
    f.input.evidence = f.evidence.map((r) => f.receipt(r.id, { pin }));
    // When
    const result = f.report();
    // Then
    assert.equal(result.qualified, false);
  });
});
describe("Release role separation", () => {
  it("P16-47 Given an owner attesting a disabled control, when checking evidence, then independent proof remains required", () => {
    // Given
    const f = setup();
    f.input.evidence = f.evidence.map((r) =>
      r.id === "G01"
        ? f.receipt(r.id, { reviewer: "lead", status: "disabled" })
        : r,
    );
    // When
    const result = f.report();
    // Then
    assert.equal(result.qualified, false);
    assert.ok(result.missing.includes("G01"));
  });
  it("P16-48 Given different casing for the owner identity, when checking rights, then the same account cannot qualify its own work", () => {
    // Given
    const f = setup();
    f.input.evidence = f.evidence.map((r) =>
      r.id === "rights" ? f.receipt(r.id, { reviewer: "Lead" }) : r,
    );
    // When
    const result = f.report();
    // Then
    assert.equal(result.qualified, false);
    assert.ok(result.missing.includes("rights"));
  });
});
describe("Clock continuity across release receipts", () => {
  it("P16-49 Given a clock that retreats between receipt checks, when the final time recovers, then the release remains unqualified", () => {
    // Given
    const f = setup();
    let time = 10;
    let checks = 0;
    f.authority.now = () => time;
    f.authority.verify = (binding, proof) => {
      time = ++checks === 1 ? 55 : 12;
      return binding === proof;
    };
    // When
    const result = f.report();
    // Then
    assert.equal(result.qualified, false);
    assert.equal(result.adoptionEligible, false);
  });
});
