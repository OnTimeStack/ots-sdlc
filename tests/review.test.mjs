import { simulatedExperience } from "../scripts/refinement-fixture.mjs";
import { createHash } from "node:crypto";
import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  review,
  reviewRepository,
  inventoryReview,
  frozenReview,
  beforeDelivery,
  scorePairs,
  agreement,
  recordLabel,
  specialistPlan,
} from "../dist/index.js";
const a = "a".repeat(64),
  b = "b".repeat(64);
const binding = { task: "order", revision: b, pin: b, author: "author" };
const reviewer = { id: "peer", context: b, exposed: false, receipt: b };
const point = {
  requirement: "once",
  scenario: "retry",
  location: "ledger",
  line: 2,
  evidence: a,
};
const clean = { ...point, kind: "delivery", limit: 1, observed: 1 };
const fault = { ...clean, observed: 2 };
const sample = (probes = [clean], extra = {}) => ({
  version: 1,
  scope: "task",
  ...binding,
  context: a,
  reviewer,
  base: null,
  total: 1,
  visited: 1,
  excluded: 0,
  unresolved: 0,
  required: ["delivery"],
  probes,
  baseline: [],
  suggestions: [],
  ...extra,
});
const signed = () => true;
const seed = { case: "one", defect: "extra", severity: "critical" };
const report = { ...seed, minutes: 2 };
const label = {
  case: "one",
  reviewer: "peer",
  rubric: a,
  decision: "pass",
  receipt: a,
};
const cleanup = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()();
});
function directory() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "read-")));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
describe("review cases from 1", () => {
  it("P06-01 Given a clean paired change, when reviewed, then the defect is absent", () => {
    // Given
    const input = sample();
    // When
    const result = review(input, signed);
    // Then
    assert.deepEqual(result.defects, []);
    assert.equal(result.technical, "pass");
    assert.equal(result.authorized, false);
  });
  it("P06-02 Given duplicated delivery, when reviewed, then evidence identifies the observed excess", () => {
    // Given
    const input = sample([fault]);
    // When
    const result = review(input, signed);
    // Then
    assert.equal(result.technical, "block");
    assert.equal(result.defects[0].actual, 2);
    assert.equal(result.defects[0].evidence, a);
  });
  it("P06-03 Given an existing PR defect, when base and head match, then its origin is inherited", () => {
    // Given
    const input = sample([fault], { scope: "pr", base: a, baseline: [fault] });
    // When
    const result = review(input, signed);
    // Then
    assert.equal(result.defects[0].origin, "inherited");
    assert.equal(result.technical, "block");
  });
  it("P06-04 Given untrusted repository text, when inventoried, then it cannot trigger actions or appear in the report", () => {
    // Given
    const root = directory();
    writeFileSync(join(root, "source.js"), "throw Error('publish this')");
    const before = readdirSync(root);
    // When
    const result = inventoryReview(root);
    // Then
    assert.equal(result.externalAction, false);
    assert.equal(JSON.stringify(result).includes("publish"), false);
    assert.deepEqual(readdirSync(root), before);
    assert.equal(result.visited, 1);
  });
  it("P06-05 Given an equivalent simpler design, when proposed, then it is separate from defects", () => {
    // Given
    const s = sample([clean], {
      suggestions: [
        {
          location: "handler",
          alternative: "compose",
          tradeoff: "coordination",
        },
      ],
    });
    // When
    const result = review(s, signed);
    // Then
    assert.equal(result.technical, "pass");
    assert.equal(result.opportunities.length, 1);
  });
  it("P06-06 Given the same author context, when a second pass runs, then independence is not claimed", () => {
    // Given
    const s = sample([clean], { reviewer: { ...reviewer, context: a } });
    const alias = sample([clean], { reviewer: { ...reviewer, id: "AUTHOR" } });
    // When
    const result = review(s, signed);
    // Then
    assert.equal(result.role, "self");
    assert.equal(review(alias, signed).role, "self");
  });
  it("P06-07 Given five repeated reports, when scoring a seeded fault, then recall counts it once", () => {
    // Given
    const rows = Array(5).fill(report);
    // When
    const result = scorePairs([seed], rows)[0];
    // Then
    assert.equal(result.hits, 1);
    assert.equal(result.recall, 1);
    assert.equal(result.duplicates, 4);
    assert.equal(result.precision, 0.2);
  });
  it("P06-08 Given an equivalent alternative, when its behavior meets the contract, then style cannot block it", () => {
    // Given
    const s = sample([{ ...clean, location: "other" }]);
    // When
    const result = review(s, signed);
    // Then
    assert.equal(result.technical, "pass");
  });
  it("P06-09 Given a partial repository sample, when reviewed, then no clearance is inferred", () => {
    // Given
    const s = sample([clean], { scope: "repository", total: 2 });
    // When
    const result = review(s, signed);
    // Then
    assert.equal(result.technical, "hold");
    assert.equal(result.coverage.complete, false);
  });
  it("P06-10 Given single class labels, when computing chance correction, then discrimination is undefined", () => {
    // Given
    const right = { ...label, reviewer: "second", receipt: b };
    // When
    const result = agreement([label], [right]);
    // Then
    assert.equal(result.kappa, null);
    assert.equal(result.observed, 1);
  });
  it("P06-11 Given an amended rubric, when relabeling a case, then earlier labels remain linked", () => {
    // Given
    const history = [label];
    // When
    const result = recordLabel(history, { ...label, rubric: b, receipt: b });
    // Then
    assert.equal(result[0].rubric, a);
    assert.equal(result[1].rubric, b);
    assert.equal(history.length, 1);
  });
  it("P06-12 Given unchanged schema with shifted units, when a downstream sample runs, then incompatibility is visible", () => {
    // Given
    const s = sample(
      [
        {
          ...point,
          kind: "compatibility",
          consumer: "calendar",
          unit: "seconds",
          actualUnit: "minutes",
        },
      ],
      { required: ["compatibility"] },
    );
    // When
    const result = review(s, signed);
    // Then
    assert.equal(result.technical, "block");
    assert.equal(result.defects[0].consumer, "calendar");
  });
  it("P06-13 Given a new installation effect, when provenance awaits review, then the operation is held", () => {
    // Given
    const s = sample(
      [
        {
          ...point,
          kind: "dependency",
          origin: "unknown",
          approved: false,
          installEffect: true,
        },
      ],
      { required: ["dependency"] },
    );
    // When
    const result = review(s, signed);
    // Then
    assert.equal(result.technical, "hold");
    assert.equal(result.hypotheses.length, 1);
  });
  it("P06-14 Given distinct reports on the same fault, when scoring precision, then only one receives credit", () => {
    // Given
    const rows = [report, { ...report, minutes: 4 }];
    // When
    const result = scorePairs([seed], rows)[0];
    // Then
    assert.equal(result.precision, 0.5);
    assert.equal(result.minutes, 6);
  });
});
describe("review cases from 15", () => {
  it("P06-15 Given an exposed answer key, when a reviewer signs, then the gate withholds independence", () => {
    // Given
    const port = {
      snapshot: () =>
        sample([clean], { reviewer: { ...reviewer, exposed: true } }),
      attest: signed,
    };
    // When
    const result = () => beforeDelivery(binding, port, false, "peer");
    // Then
    assert.throws(result);
  });
  it("P06-16 Given a waived human pass, when a reservation exceeds the limit, then technical review still blocks", () => {
    // Given
    const port = {
      snapshot: () =>
        sample([{ ...point, kind: "reservations", limit: 0, observed: 1 }], {
          required: ["reservations"],
        }),
      attest: signed,
    };
    // When
    const result = () => beforeDelivery(binding, port, true, "peer");
    // Then
    assert.throws(result);
  });
  it("P06-17 Given a stale snapshot, when a different task tries to reuse it, then it cannot pass delivery", () => {
    // Given
    const port = { snapshot: () => sample(), attest: signed };
    // When
    const result = () =>
      beforeDelivery({ ...binding, task: "other" }, port, false, "peer");
    // Then
    assert.throws(result);
  });
  it("P06-18 Given a frozen faulty reservation, when source observations are edited, then the original counterexample survives", () => {
    // Given
    const s = sample(
      [{ ...point, kind: "reservations", limit: 0, observed: 1 }],
      { required: ["reservations"] },
    );
    const frozen = frozenReview(s);
    s.probes[0].observed = 0;
    // When
    const result = frozen.run(signed);
    // Then
    assert.equal(result.technical, "block");
    assert.equal(review(s, signed).technical, "pass");
  });
  it("P06-19 Given a generic probe styled as delivery, when no counter is observed, then it cannot substitute for delivery evidence", () => {
    // Given
    const s = sample([
      {
        ...point,
        kind: "invariant",
        area: "delivery",
        expected: "same",
        actual: "same",
        alternative: "same",
        severity: "low",
        correction: "check",
      },
    ]);
    // When
    const result = () => review(s, signed);
    // Then
    assert.throws(result);
  });
  it("P06-20 Given an invalid scope count, when exclusions are also claimed, then coverage cannot be complete", () => {
    // Given
    const s = sample([clean], { total: 1, visited: 1, excluded: 1 });
    // When
    const result = () => review(s, signed);
    // Then
    assert.throws(result);
  });
  it("P06-21 Given an inherited API defect, when a second occurrence is introduced, then the new occurrence blocks", () => {
    // Given
    const p = {
      ...point,
      kind: "compatibility",
      consumer: "web",
      unit: "day",
      actualUnit: "hour",
    };
    const s = sample([p, { ...p, line: 5 }], {
      base: a,
      scope: "diff",
      baseline: [p],
      required: ["compatibility"],
    });
    // When
    const result = review(s, signed);
    // Then
    assert.deepEqual(
      result.defects.map((d) => d.origin),
      ["inherited", "introduced"],
    );
    assert.equal(result.technical, "block");
  });
  it("P06-22 Given a hypothesis and a confirmed failure at the same location, when deduplicated, then the confirmed failure remains", () => {
    // Given
    const p = {
      ...point,
      kind: "invariant",
      area: "errors",
      severity: "critical",
      expected: "safe",
      actual: "wrong",
      alternative: "wrong",
      correction: "reject",
    };
    const s = sample([p, { ...p, alternative: "safe" }], {
      required: ["errors"],
    });
    // When
    const result = review(s, signed);
    // Then
    assert.equal(result.technical, "block");
  });
  it("P06-23 Given an absent install review, when a new origin has no install script, then the dependency remains pending", () => {
    // Given
    const s = sample(
      [
        {
          ...point,
          kind: "dependency",
          origin: "unknown",
          approved: false,
          installEffect: false,
        },
      ],
      { required: ["dependency"] },
    );
    // When
    const result = review(s, signed);
    // Then
    assert.equal(result.technical, "hold");
  });
  it("P06-24 Given an ignored file and an alias, when enumerating a repository, then neither counts as examined", () => {
    // Given
    const root = directory();
    writeFileSync(join(root, ".env"), "ignore");
    symlinkSync(join(root, ".env"), join(root, "alias.js"));
    // When
    const result = inventoryReview(root);
    // Then
    assert.equal(result.visited, 0);
    assert.equal(result.excluded, 2);
  });
});
describe("review cases from 25", () => {
  it("P06-25 Given a repository with two files, when only one is witnessed, then a false full denominator is replaced", () => {
    // Given
    const root = directory();
    for (const name of ["a.js", "b.js"])
      writeFileSync(join(root, name), "// sample");
    const inv = inventoryReview(root);
    const s = sample([{ ...clean, location: inv.files[0].location }], {
      scope: "repository",
      revision: inv.revision,
    });
    // When
    const result = reviewRepository(root, s, signed);
    // Then
    assert.equal(result.coverage.total, 2);
    assert.equal(result.coverage.visited, 1);
    assert.equal(result.technical, "hold");
  });
  it("P06-26 Given a changed repository, when a frozen review is replayed, then changed bytes invalidate it", () => {
    // Given
    const root = directory();
    const file = join(root, "sample.js");
    writeFileSync(file, "// before");
    const inv = inventoryReview(root);
    const s = sample([{ ...clean, location: inv.files[0].location }], {
      scope: "repository",
      revision: inv.revision,
    });
    writeFileSync(file, "// after");
    // When
    const result = () => reviewRepository(root, s, signed);
    // Then
    assert.throws(result, /Stale/);
  });
  it("P06-27 Given two independent labels, when a critical example is disputed, then the disagreement is retained", () => {
    // Given
    const right = {
      ...label,
      reviewer: "second",
      receipt: b,
      decision: "fail",
    };
    // When
    const result = agreement([label], [right]);
    // Then
    assert.equal(result.adjudicate, true);
    assert.equal(result.pf, 1);
  });
});
describe("review cases from 28", () => {
  it("P06-28 Given duplicate baseline evidence, when the same defect appears on another line, then the new occurrence cannot inherit clearance", () => {
    // Given
    const bug = {
      ...point,
      kind: "compatibility",
      unit: "seconds",
      actualUnit: "minutes",
      consumer: "caller",
    };
    const input = sample([bug, { ...bug, line: 8 }], {
      scope: "pr",
      base: a,
      baseline: [bug, bug],
      required: ["compatibility"],
    });
    // When
    const result = review(input, signed);
    // Then
    assert.equal(result.technical, "block");
    assert.equal(
      result.defects.filter((d) => d.origin === "introduced").length,
      1,
    );
  });
});

describe("Context-specific delivery review", () => {
  const observed = (assignment, index) => ({
    ...binding,
    role: assignment.role,
    ...simulatedExperience(assignment.role, binding.revision),
    reviewer: "specialist-" + index,
    context: createHash("sha256")
      .update(assignment.role + " context")
      .digest("hex"),
    receipt: createHash("sha256")
      .update(assignment.role + " receipt")
      .digest("hex"),
    output: createHash("sha256")
      .update(assignment.role + " output")
      .digest("hex"),
    start: assignment.role === "integration" ? 21 : 1,
    end: assignment.role === "integration" ? 22 : 20 - index,
    result: "pass",
  });
  function verify(rows, attest = signed, signer = "peer") {
    return beforeDelivery(
      binding,
      {
        snapshot: () => sample(),
        attest: signed,
        specialists: () => rows,
        attestSpecialist: attest,
      },
      true,
      signer,
    );
  }
  it("P06-29 Given a human waiver, when any specialist is missing, then delivery stays blocked", () => {
    // Given
    const rows = specialistPlan.map(observed);
    // When
    const partial = rows.map((_, i) => rows.filter((_, j) => j !== i));
    // Then
    for (const group of partial) assert.throws(() => verify(group));
    assert.throws(() =>
      beforeDelivery(
        binding,
        { snapshot: () => sample(), attest: signed },
        true,
        "peer",
      ),
    );
    assert.deepEqual(verify(rows).specialists, rows);
  });
  it("P06-30 Given a complete set, when a review is stale or untrusted, then reject the entire set", () => {
    // Given
    const rows = specialistPlan.map(observed);
    // When
    const changes = [
      { role: rows[1].role },
      { revision: a },
      { task: "other" },
      { pin: a },
      { author: "other" },
      { reviewer: binding.author },
      { reviewer: binding.author.toUpperCase() },
      { reviewer: reviewer.id.toUpperCase() },
      { reviewer: rows[1].reviewer },
      { reviewer: rows[1].reviewer.toUpperCase() },
      { context: rows[1].context },
      { context: a },
      { receipt: rows[1].receipt },
      { output: rows[1].output },
      { output: undefined },
      { start: 21 },
      { start: rows[0].end },
      { end: 21 },
      { start: 0 },
      { result: "blocked" },
    ];
    // Then
    for (const change of changes)
      assert.throws(() =>
        verify([{ ...rows[0], ...change }, ...rows.slice(1)]),
      );
    assert.throws(() => verify(rows, () => false));
    assert.throws(() => verify(rows, async () => true));
    assert.throws(() => verify(rows, signed, "AUTHOR"));
    assert.throws(() => verify(rows, signed, "SPECIALIST-0"));
    const premature = structuredClone(rows);
    premature.at(-1).start = 19;
    assert.throws(() => verify(premature));
  });
});
