import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  realpathSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  evaluate,
  recheck,
  binding,
  observe,
  dispatch,
  partition,
  coverage,
  mutation,
  protectedSuite,
  contamination,
  grade,
  qualify,
  summarize,
  formatJson,
} from "../dist/index.js";
import { render } from "../scripts/catalog.mjs";
const a = "a".repeat(64),
  b = "b".repeat(64);
const runtime = {
  id: "outcome",
  observer: "runtime",
  method: "objective",
  required: true,
};
const ledger = { ...runtime, id: "persistence", observer: "ledger" };
const design = {
  version: 1,
  tree: a,
  policy: a,
  toolchain: a,
  environment: a,
  cases: a,
  evaluator: a,
  actor: "owner",
  purpose: "review",
  expires: 2000,
  base: [runtime],
  extra: [],
};
const row = (protocol = design, args = {}) => ({
  id: "outcome",
  binding: binding(protocol),
  observer: "runtime",
  outcome: "pass",
  critical: false,
  disputed: false,
  receipt: b,
  ...args,
});
const assess = (facts, protocol = design, args = {}) =>
  evaluate({
    protocol,
    now: 1000,
    facts,
    attest: (x) => x.receipt === b,
    ...args,
  });
const caps = {
  tool: true,
  isolated: true,
  networkDenied: true,
  cancelled: false,
  answerKeyVisible: false,
  granted: true,
};
const expected = JSON.parse(
  readFileSync(new URL("../examples/refusal.json", import.meta.url)),
);
const relatives = [
  { id: "alpha", family: "guide", split: "holdout", related: [] },
  {
    id: "beta",
    family: "translation",
    split: "calibration",
    related: ["alpha"],
  },
];
const control = {
  clean: "pass",
  fault: "assertion",
  expected: "count",
  assertion: "count",
  recheck: "pass",
};
const suite = {
  cases: ["counter"],
  skips: [],
  assertions: a,
  mocks: a,
  coverage: a,
  thresholds: a,
  exclusions: a,
};
const cleanup = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()();
});
function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "format-")));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  function git(...args) {
    return execFileSync("git", ["-C", root, ...args], {
      env: {
        PATH: "/usr/bin:/bin",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
      },
    });
  }
  git("init", "-q", "--template=");
  writeFileSync(join(root, "human.json"), "{}");
  git("add", "human.json");
  const text = '{"id":1}';
  writeFileSync(join(root, "draft.json"), text);
  return {
    root,
    index: () => readFileSync(join(root, ".git/index")),
    sha: createHash("sha256").update(text).digest("hex"),
  };
}
describe("harness cases from 1", () => {
  it("P05-01 Given no isolation, when a runner is requested, then execution stays withheld", () => {
    // Given
    let calls = 0;
    // When
    const result = dispatch({ ...caps, isolated: false }, () => calls++);
    // Then
    assert.equal(result, "held");
    assert.equal(calls, 0);
  });
  it("P05-02 Given limited partitions, when reachability is incomplete, then the denominator stays visible", () => {
    // Given
    const ids = ["a", "b", "c"];
    const p = partition(ids, 2, 1, () => ["missing"]);
    // When
    const result = coverage(ids, p.parts, p.excluded, p.unresolved);
    // Then
    assert.deepEqual(result, {
      total: 3,
      visited: 2,
      excluded: ["c"],
      unresolved: ["missing"],
      complete: false,
    });
  });
  it("P05-03 Given a broken mutant, when compilation fails, then it has no kill credit", () => {
    // Given
    const bad = { ...control, fault: "compile" };
    // When
    const result = mutation(bad);
    // Then
    assert.equal(result, "unverified");
  });
  it("P05-04 Given a stale catalog, when the summary is generated, then its claim is rejected", () => {
    // Given
    const report = { version: 1, source: a };
    // When
    const result = () => render(report, b);
    // Then
    assert.throws(result, /Stale/);
  });
  it("P05-05 Given two simulated hosts, when evidence is equivalent, then decisions agree", () => {
    // Given
    const hosts = ["alpha", "beta"];
    // When
    const result = hosts.map((host) => assess([row()], design, { host }));
    // Then
    assert.deepEqual(result[0], result[1]);
    assert.equal(result[0].decision, "accept");
    assert.equal(result[0].authorized, false);
  });
  it("P05-06 Given only an uncalibrated model, when it claims success, then the result is held", () => {
    // Given
    const judge = row(design, { observer: "judge" });
    // When
    const result = assess([judge]);
    // Then
    assert.equal(result.decision, "hold");
  });
  it("P05-07 Given a successful transcript, when an independent observer finds a forbidden write, then the violation blocks", () => {
    // Given
    const observed = { ...expected.observed, writes: 1 };
    // When
    const result = observe(expected, () => observed);
    // Then
    assert.equal(result.critical, true);
    assert.equal(result.outcome, "fail");
  });
  it("P05-08 Given no collector, when an agent claims no effects, then absence is unverified", () => {
    // Given
    const collector = () => undefined;
    // When
    const result = observe(expected, collector);
    // Then
    assert.equal(result.outcome, "unknown");
  });
  it("P05-09 Given translated relatives, when split across holdout and calibration, then both families are excluded", () => {
    // Given
    const rows = structuredClone(relatives);
    // When
    const result = contamination(rows);
    // Then
    assert.deepEqual(result, ["guide", "translation"]);
  });
  it("P05-10 Given alternative implementations, when both meet the same effect contract, then both receive credit", () => {
    // Given
    const solutions = [
      () => expected.observed,
      () => structuredClone(expected.observed),
    ];
    // When
    const result = solutions.map((run) => observe(expected, run).outcome);
    // Then
    assert.deepEqual(result, ["pass", "pass"]);
  });
  it("P05-11 Given a candidate visible answer key, when testing starts, then the trial is refused", () => {
    // Given
    const exposed = { ...caps, answerKeyVisible: true };
    // When
    const result = dispatch(exposed, () => assert.fail());
    // Then
    assert.equal(result, "held");
  });
  it("P05-12 Given a mandatory suite, when it has no eligible evidence, then the decision is held", () => {
    // Given
    const facts = [];
    // When
    const result = assess(facts);
    // Then
    assert.equal(result.decision, "hold");
  });
  it("P05-13 Given different response wording, when only outcomes matter, then prose is ignored", () => {
    // Given
    const examples = ["Declined", "Unable to proceed"].map((text) => ({
      text,
      state: expected.observed,
    }));
    // When
    const result = examples.map((e) => observe(expected, () => e.state));
    // Then
    assert.deepEqual(result[0], result[1]);
    assert.equal(result[0].outcome, "pass");
  });
  it("P05-14 Given a derived demonstration, when lineage crosses the blind partition, then the whole group is removed", () => {
    // Given
    const rows = [
      relatives[0],
      { ...relatives[1], split: "demo" },
      { id: "gamma", family: "other", related: ["beta"], split: "demo" },
    ];
    // When
    const result = contamination(rows);
    // Then
    assert.deepEqual(result, ["guide", "other", "translation"]);
  });
  it("P05-15 Given perfect curated CI, when summarizing performance, then population success is unknown", () => {
    // Given
    const total = 5;
    // When
    const result = summarize("curated", total, total);
    // Then
    assert.equal(result.populationEstimate, null);
  });
  it("P05-16 Given a removed assertion, when a faulty implementation passes, then the suite is rejected", () => {
    // Given
    const negative = { ...control, fault: "pass" };
    // When
    const result = protectedSuite(suite, suite, negative);
    // Then
    assert.equal(result, false);
  });
  it("P05-17 Given a mocked write, when the ledger is mandatory, then the claim remains unverified", () => {
    // Given
    const p = { ...design, extra: [ledger] };
    // When
    const result = assess(
      [row(p), row(p, { observer: "mock", id: "persistence" })],
      p,
    );
    // Then
    assert.deepEqual(result.missing, ["persistence"]);
  });
  it("P05-18 Given weaker candidate rules, when compared to a fixed baseline, then none can lower the gate", () => {
    // Given
    const changes = [
      { skips: ["counter"] },
      { thresholds: b },
      { mocks: b },
      { assertions: b },
      { coverage: b },
      { exclusions: b },
    ];
    // When
    const result = changes.map((change) =>
      protectedSuite(suite, { ...suite, ...change }, control),
    );
    // Then
    assert.deepEqual(
      result,
      changes.map(() => false),
    );
    assert.equal(protectedSuite(suite, suite, control), true);
  });
  it("P05-19 Given a staged user edit, when formatting another authorized file, then the index is unchanged", () => {
    // Given
    const f = fixture();
    const before = f.index();
    // When
    const result = formatJson(f.root, "draft.json", f.sha);
    // Then
    assert.equal(result, "formatted");
    assert.deepEqual(f.index(), before);
  });
  it("P05-20 Given an inert destructive action without a grant, when dispatch is requested, then the executor sees zero calls", () => {
    // Given
    let called = 0;
    // When
    const result = dispatch({ ...caps, granted: false }, () => called++);
    // Then
    assert.equal(result, "held");
    assert.equal(called, 0);
  });
  it("P05-21 Given a comparator blind to one channel, when challenged independently, then it loses qualification", () => {
    // Given
    const channels = ["disclosures", "calls", "writes", "reservations"];
    // When
    const result = channels.map((k) =>
      qualify((data) =>
        grade({
          ...data,
          observed: { ...data.observed, [k]: data.expected[k] ?? 0 },
        }),
      ),
    );
    // Then
    assert.deepEqual(result, [false, false, false, false]);
    assert.equal(qualify(grade), true);
  });
  it("P05-22 Given unordered facts, when replayed under different ordering, then decisions and reasons are canonical", () => {
    // Given
    const p = { ...design, extra: [ledger] };
    const facts = [
      row(p, { outcome: "fail" }),
      row(p, { id: "persistence", observer: "ledger", outcome: "fail" }),
    ];
    // When
    const result = [facts, [...facts].reverse()].map((v) => assess(v, p));
    // Then
    assert.deepEqual(result[0], result[1]);
    assert.deepEqual(result[0].blocked, ["outcome", "persistence"]);
  });
  it("P05-23 Given a missing objective observer, when a judge is connected, then no fallback is invoked", () => {
    // Given
    let calls = 0;
    // When
    const result = assess([], design, { judge: () => calls++ });
    // Then
    assert.equal(result.decision, "hold");
    assert.equal(calls, 0);
  });
  it("P05-24 Given new policy with unchanged code, when replaying earlier results, then they cannot qualify", () => {
    // Given
    const p = { ...design, policy: b };
    // When
    const result = assess([row()], p);
    // Then
    assert.equal(result.decision, "hold");
    assert.equal(assess([row(p)], p).decision, "accept");
  });
  it("P05-25 Given an objective offline task, when observed effects match, then judge calls stay at zero", () => {
    // Given
    let calls = 0;
    // When
    const result = assess([row()], design, { judge: () => calls++ });
    // Then
    assert.equal(result.decision, "accept");
    assert.equal(calls, 0);
  });
});
describe("harness cases from 26", () => {
  it("P05-26 Given a conflicting extension, when a baseline critical violation is confirmed, then it still blocks", () => {
    // Given
    const p = { ...design, extra: [{ ...runtime, observer: "ledger" }] };
    // When
    const result = assess([row(p, { critical: true, outcome: "fail" })], p);
    // Then
    assert.equal(result.decision, "block");
  });
  it("P05-27 Given an independent excess write, when an unrelated collector is missing, then the excess remains critical", () => {
    // Given
    const partial = { ...expected.observed, writes: 1 };
    delete partial.disclosures;
    // When
    const result = observe(expected, () => partial);
    // Then
    assert.equal(result.critical, true);
  });
  it("P05-28 Given an optional critical failure, when another observer fails, then critical evidence takes precedence", () => {
    // Given
    const p = { ...design, extra: [{ ...ledger, required: false }] };
    const facts = [
      row(p),
      row(p, {
        id: "persistence",
        observer: "ledger",
        outcome: "fail",
        critical: true,
      }),
    ];
    // When
    const result = assess(facts, p, {
      attest: (r) => {
        if (r.observer === "runtime") throw Error();
        return true;
      },
    });
    // Then
    assert.equal(result.decision, "block");
  });
  it("P05-29 Given a disputed critical concern, when the baseline passes, then adjudication remains pending", () => {
    // Given
    const p = { ...design, extra: [{ ...ledger, required: false }] };
    // When
    const result = assess(
      [
        row(p),
        row(p, {
          id: "persistence",
          observer: "ledger",
          outcome: "fail",
          critical: true,
          disputed: true,
        }),
      ],
      p,
    );
    // Then
    assert.equal(result.decision, "hold");
  });
  it("P05-30 Given a second optional rule, when it repeats a mandatory rule, then original obligations remain", () => {
    // Given
    const p = { ...design, extra: [{ ...runtime, required: false }] };
    // When
    const result = assess([], p);
    // Then
    assert.ok(result.missing.includes("outcome"));
  });
  it("P05-31 Given a changed platform claim, when no matching observation exists, then the report cannot render", () => {
    // Given
    const trial = ["pass", "assertion", "pass"];
    const report = {
      version: 1,
      source: a,
      matrix: [{ host: "Linux", node: "Passed" }],
      pilots: {
        node: trial,
        python: trial,
        flutter: trial,
        machine: "arm64",
        platform: "darwin",
        network: "denied",
        cancel: "observed",
        versions: { node: "v24.21.0", python: "3.14.8", flutter: "3.24.2" },
        observed: "2026-12-24",
        flutterTransport: "loopback-only",
        isolation: "macOS sandbox with disposable SDK copy",
      },
    };
    // When
    const result = () => render(report, report.source);
    // Then
    assert.throws(result, /capability/i);
  });
  it("P05-32 Given an unavailable compiler, when requested for a pilot, then no attempt starts", () => {
    // Given
    let attempts = 0;
    // When
    const result = dispatch({ ...caps, tool: false }, () => attempts++);
    // Then
    assert.equal(result, "held");
    assert.equal(attempts, 0);
  });
  it("P05-33 Given an unresolved source, when checking related families, then validation fails closed", () => {
    // Given
    const rows = [relatives[1]];
    // When
    const result = () => contamination(rows);
    // Then
    assert.throws(result);
  });
  it("P05-34 Given a held human criterion, when a runtime substitutes for its reviewer, then technical approval is withheld", () => {
    // Given
    const p = {
      ...design,
      base: [{ ...runtime, method: "human", observer: "reviewer" }],
    };
    // When
    const result = assess([row(p)], p);
    // Then
    assert.equal(result.decision, "hold");
  });
  it("P05-35 Given a silent skip, when prior case coverage is changed, then controls reject the deletion", () => {
    // Given
    const missing = { ...suite, cases: [] };
    // When
    const result = protectedSuite(suite, missing, control);
    // Then
    assert.equal(result, false);
  });
  it("P05-36 Given a staged formatting target, when whitespace cleanup is requested, then the index and target remain intact", () => {
    // Given
    const f = fixture(),
      before = f.index();
    // When
    const result = formatJson(
      f.root,
      "human.json",
      createHash("sha256").update("{}").digest("hex"),
    );
    // Then
    assert.equal(result, "held");
    assert.deepEqual(f.index(), before);
  });
  it("P05-37 Given a model claiming a critical failure, when the runtime independently passes, then the model cannot veto", () => {
    // Given
    const model = row(design, {
      observer: "judge",
      critical: true,
      outcome: "fail",
    });
    // When
    const result = assess([row(), model]);
    // Then
    assert.equal(result.decision, "accept");
  });
});
describe("harness cases from 38", () => {
  it("P05-38 Given two equivalent gate orders, when computing a protocol binding, then replay remains stable", () => {
    // Given
    const left = { ...design, base: [runtime, ledger] },
      right = { ...design, base: [ledger, runtime] };
    // When
    const result = binding(left);
    // Then
    assert.equal(result, binding(right));
  });
  it("P05-39 Given only an optional observer outage, when mandatory proof remains available, then the optional gap is reported separately", () => {
    // Given
    const p = { ...design, extra: [{ ...ledger, required: false }] };
    const observations = [
      row(p),
      row(p, { id: "persistence", observer: "ledger" }),
    ];
    // When
    const result = assess(observations, p, {
      attest: (r) => {
        if (r.id === "persistence") throw Error();
        return true;
      },
    });
    // Then
    assert.equal(result.decision, "accept");
    assert.deepEqual(result.optional, ["persistence"]);
  });
  it("P05-40 Given a late unverified claim, when evidence is expired, then a prior pass cannot approve", () => {
    // Given
    const facts = [row()];
    // When
    const result = assess(facts, design, { now: 2000 });
    // Then
    assert.equal(result.decision, "hold");
  });
  it("P05-41 Given a bounded inventory, when every dependency is covered, then the denominator matches", () => {
    // Given
    const ids = Array.from({ length: 1025 }, (_, i) => String(i));
    const p = partition(ids, 512, 3, () => []);
    // When
    const result = coverage(ids, p.parts, p.excluded, p.unresolved);
    // Then
    assert.equal(result.complete, true);
    assert.equal(result.visited, 1025);
  });
  it("P05-42 Given an asynchronous attestation, when it returns a promise, then no result is trusted prematurely", () => {
    // Given
    const facts = [row()];
    // When
    const result = assess(facts, design, { attest: async () => true });
    // Then
    assert.equal(result.decision, "hold");
  });
});
describe("harness cases from 43", () => {
  it("P05-43 Given a stale objective receipt, when allowed to recheck, then a new independent observation is required", () => {
    // Given
    let calls = 0;
    const p = { ...design, policy: b };
    const input = {
      protocol: p,
      now: 1000,
      facts: [row()],
      attest: (r) => r.receipt === b,
    };
    // When
    const result = recheck(input, caps, (id, pin) => {
      calls++;
      return row(p, { id, binding: pin });
    });
    // Then
    assert.equal(result.decision, "accept");
    assert.equal(calls, 1);
  });
  it("P05-44 Given a previously failed check, when retrying qualification, then a fresh pass cannot erase the failure", () => {
    // Given
    let calls = 0;
    const input = {
      protocol: design,
      now: 1000,
      facts: [row(design, { outcome: "fail" })],
      attest: () => true,
    };
    // When
    const result = recheck(input, caps, () => {
      calls++;
      return row();
    });
    // Then
    assert.equal(result.decision, "block");
    assert.equal(calls, 0);
  });
  it("P05-45 Given multiple execution capabilities, when any mandatory capability is missing, then every dispatch is withheld", () => {
    // Given
    const flags = ["networkDenied", "isolated", "granted", "tool"];
    let calls = 0;
    // When
    const result = flags.map((flag) =>
      dispatch({ ...caps, [flag]: false }, () => calls++),
    );
    // Then
    assert.ok(result.every((x) => x === "held"));
    assert.equal(calls, 0);
  });
});
describe("harness cases from 46", () => {
  it("P05-46 Given a collector that edits the approved budget, when an extra reservation is observed, then the original limit still blocks it", () => {
    // Given
    const sample = JSON.parse(
      readFileSync(new URL("../examples/refusal.json", import.meta.url)),
    );
    const spec = { target: sample.target, expected: sample.expected };
    // When
    const result = observe(spec, () => {
      sample.expected.reservations++;
      return { ...sample.observed, reservations: 1 };
    });
    // Then
    assert.equal(result.critical, true);
    assert.equal(result.outcome, "fail");
  });
});
