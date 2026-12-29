import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  artifactMap,
  binding,
  decisions,
  nextLocal,
  safety,
} from "../plugins/opencode/native-phases.js";
import {
  frozen,
  qaFile as inspect,
  regressionContext,
  needsRegression,
  checkDraft,
  checkRepair,
  checkSpace,
  assessDraft,
  consistency,
  referenceModule,
  draftLocations,
  failedContract,
  pauseDraft,
  fileContext,
  checkCandidate,
  checkModule,
  reconcileContracts,
  singleFile,
  repairPaths,
  proposeRepair,
  reviewSnapshot,
  localOutcome,
  ownerGuidance,
} from "../plugins/opencode/native-greenfield.js";

const qaFile = (...args) => inspect(...args, import.meta.filename);
const consent =
  "I choose a modular architecture. Skip the prototype. Implement locally.";
const contracts = {
  "docs/spec.md": "One unit.",
  "docs/plan.md": "Test one unit.",
  "docs/manifest.json": JSON.stringify({
    requirements: [{ id: "ONE", test: "tests/check.mjs" }],
  }),
  "tests/check.mjs":
    "import assert from 'node:assert/strict'; import {one} from '../src/domain.mjs'; assert.equal(one(),1,'ONE');",
};
const files = {
  ...contracts,
  "src/domain.mjs": "export function one(){return 1}",
  "README.md": "src/ and node tests/check.mjs",
  "AGENTS.md": "Use local diagnostics.",
};
describe("Local project phases", () => {
  it("P62-122 Given a first prompt containing apparent consent, when selecting a phase, then always start with discovery", () => {
    // Given
    const state = {};
    // When
    const first = nextLocal(state, consent);
    // Then
    assert.equal(first, "discovery");
  });
  it("P62-123 Given an unresolved or negative decision, when considering local writes, then keep implementation blocked", () => {
    // Given
    const turns = [
      "I choose modular architecture. Implement locally.",
      "Don't " + consent,
      "If ready, " + consent,
      "Example: " + consent,
      consent + " Actually, hold off.",
      "I choose modular architecture on hold. Skip the prototype. Implement locally.",
      "I choose modular architecture. Skip the prototype. Build locally. Wait.",
      "I choose modular architecture. Skip the prototype. Build locally tomorrow.",
      "I choose modular architecture. Skip the prototype. Do not implement locally.",
      "I choose modular architecture. I validated the prototype. Build locally.",
    ];
    // When
    const permissions = turns.map((t) => decisions(t, "planning").build);
    // Then
    assert.deepEqual(
      permissions,
      turns.map(() => false),
    );
  });
  it("P62-124 Given a planning answer, when a user requests a prototype and later validates it, then separate preview from local consent", () => {
    // Given
    const turns = [{ answer: "Choose an architecture." }];
    // When
    const preview = nextLocal(
      { stage: "planning", turns },
      "Show the prototype.",
    );
    const action = nextLocal(
      { stage: preview, turns },
      "I choose modular architecture. I validated the prototype. Build locally.",
    );
    // Then
    assert.equal(preview, "prototype");
    const state = { stage: "discovery", turns };
    assert.equal(nextLocal(state, "I want to understand the risks"), "discovery");
    assert.equal(nextLocal(state, "I choose option A"), "planning");
    assert.equal(nextLocal(state, "I prefer option B"), "planning");
    assert.equal(
      nextLocal({ stage: "planning", turns },
        "I choose the modular architecture. Skip the prototype. Implement locally."),
      "implementation",
    );
    assert.equal(action, "implementation");
    assert.equal(
      nextLocal({ stage: "planning", turns }, consent),
      "implementation",
    );
  });
  it("P62-125 Given an existing session, when the grant or engine changes, then invalidate the previous binding", () => {
    // Given
    const live = { checkout: "a", engine: "first" },
      project = { directory: "one" },
      grant = { budget: "trial" };
    // When
    const original = binding(grant, project, live);
    // Then
    assert.notEqual(original, binding({ budget: "other" }, project, live));
    assert.notEqual(
      original,
      binding(grant, project, { ...live, engine: "second" }),
    );
  });
  it("P62-126 Given protected tests, when consuming an incomplete or duplicate proposal, then reject the proposed contracts", () => {
    // Given
    const duplicate = "@@ x\na\n@@ end\n@@ x\nb\n@@ end";
    // When
    const parse = () => artifactMap(duplicate);
    // Then
    assert.throws(parse, /duplicate/);
    assert.throws(() => frozen(files), /contracts/);
    assert.deepEqual(frozen(contracts), contracts);
  });
  it("P62-127 Given a matched requirement, when adding a remote dependency or changing the test reference, then fail local verification", () => {
    // Given
    const remote = { ...files, "src/ui.mjs": "fetch('/external')" };
    const changed = {
      ...files,
      "docs/manifest.json": files["docs/manifest.json"].replace("ONE", "TWO"),
    };
    // When
    const valid = safety(files);
    // Then
    assert.equal(valid, true);
    assert.throws(() => safety(remote), /external/);
    assert.throws(() => safety(changed), /unlinked/);
  });
});

it("P62-128 Given an inspection without reviewers, when preparing the review, then require the current finish assignments", () => {
  // Given
  const live = {
    checkout: "project",
    engine: "current",
    candidate: "revision",
    requests: { review: [] },
  };
  const finish = {
    ...live,
    requests: { review: Array.from({ length: 11 }, (_, role) => ({ role })) },
  };
  // When
  const snapshot = reviewSnapshot(live, finish);
  // Then
  assert.equal(snapshot, finish);
  assert.throws(() => reviewSnapshot(live, live), /finish/);
  assert.throws(
    () => reviewSnapshot(live, { ...finish, candidate: "other" }),
    /finish/,
  );
});

it("P62-129 Given a generated review date, when checking proposal integrity, then reject unsupported claims", () => {
  // Given
  const draft = {
    ...files,
    "README.md": files["README.md"] + "\nLast reviewed: 2026-01-01",
  };
  // When
  const verify = () => safety(draft);
  // Then
  assert.throws(verify, /unsupported review claim/);
});

it("P62-131 Given a specialist crossing a file boundary, when collecting a proposal, then reject extra paths and distinguish missing contracts", () => {
  // Given
  const proposal = "export function one(){}\n@@ tests/check.mjs\nfalse\n@@ end";
  const parse = () => singleFile(proposal, "src/domain.mjs");
  // When
  const module = singleFile(files["src/domain.mjs"], "src/domain.mjs");
  // Then
  assert.equal(module, files["src/domain.mjs"] + "\n");
  assert.throws(parse, /one raw file/);
  assert.throws(() => frozen(files), /unexpected file/);
  assert.throws(() => frozen({}), /missing frozen/);
});

it("P62-132 Given a loopback run instruction, when inspecting Markdown and executable files, then permit only the literal local preview in the guide", () => {
  // Given
  const local = "`http://127.0.0.1:8000/`";
  const readme = files["README.md"] + " " + local;
  // When
  const accepted = safety({ ...files, "README.md": readme });
  // Then
  assert.equal(accepted, true);
  assert.throws(
    () =>
      safety({
        ...files,
        "README.md": readme.replace("127.0.0.1", "example.org"),
      }),
    /external/,
  );
  assert.throws(
    () => safety({ ...files, "src/ui.mjs": "location.href=" + local }),
    /external/,
  );
  assert.throws(
    () =>
      safety({
        ...files,
        "README.md": readme.replace("8000/", "8000/private"),
      }),
    /external/,
  );
});

it("P62-133 Given a repair request naming a frozen verifier, when deriving targets, then allow only relevant owned implementation paths", () => {
  // Given
  const request = {
    integration: "Change tests/check.mjs and docs/spec.md",
    checks: { reason: "failed" },
    documentation: ["first-use"],
  };
  // When
  const targets = repairPaths(files, request);
  // Then
  assert.deepEqual(targets, ["src/domain.mjs", "README.md"]);
  assert.throws(
    () => repairPaths(files, { integration: "tests/check.mjs" }),
    /safe correction/,
  );
});

it("P62-134 Given separate and shared closing markers, when collecting four QA files, then preserve each payload and reject ambiguous boundaries", () => {
  // Given
  const entries = Object.entries(contracts);
  const explicit = entries
    .map(([p, v]) => "@@ path " + p + "\n" + v + "\n@@ end")
    .join("\n");
  const grouped =
    entries.map(([p, v]) => "@@ " + p + "\n" + v).join("\n") + "\n@@ end";
  // When
  const parsed = frozen(artifactMap(explicit));
  // Then
  assert.deepEqual(parsed, frozen(artifactMap(grouped)));
  assert.deepEqual(Object.keys(parsed), Object.keys(contracts));
  assert.throws(() => artifactMap(grouped.slice(0, -6)), /incomplete/);
  assert.throws(
    () => artifactMap("@@ ../outside.js\nx\n@@ end"),
    /invalid artifact/,
  );
  assert.throws(() => artifactMap(explicit + "\nextra"), /unbound/);
  assert.throws(() => artifactMap(grouped + "\n" + explicit), /duplicate/);
});

it("P62-135 Given executable or malformed source, when checking module syntax, then parse without executing and reject contamination", () => {
  // Given
  const valid = "throw new Error('must never execute'); export const sample=1;";
  const invalid = valid + "\n</parameter>";
  // When
  const parse = () => checkModule(process.execPath, invalid);
  // Then
  assert.doesNotThrow(() => checkModule(process.execPath, valid));
  assert.throws(parse, /invalid module syntax/);
  assert.throws(() => singleFile(invalid, "src/ui.mjs"), /model markup/);
});

it("P62-136 Given contradictory draft requirements, when the independent challenge rejects the first draft, then freeze only the corrected draft", async () => {
  // Given
  const events = [];
  const author = async (prior) => ({ version: prior ? 2 : 1 });
  const challenge = async (draft) =>
    draft.version === 1
      ? "CONFLICT\nThe required range contradicts the specified minimum."
      : "CONSISTENT\nAll boundaries match the declared minimum.";
  // When
  const selected = await reconcileContracts(author, challenge, (event, data) =>
    events.push(data),
  );
  // Then
  assert.equal(selected.version, 2);
  assert.deepEqual(
    events.map((e) => e.verdict),
    ["CONFLICT", "CONSISTENT"],
  );
  assert.notEqual(events[0].proposal, events[1].proposal);
});
it("P62-137 Given unresolved or ambiguous contract evidence, when attempting to freeze a draft, then halt without an owner override", async () => {
  // Given
  const freeze = (text) =>
    reconcileContracts(
      async () => contracts,
      async () => text,
      () => {},
    );
  // When
  const pending = freeze("OWNER\nChanging the scope requires the owner.");
  // Then
  await assert.rejects(pending, /owner decision/);
  await assert.rejects(freeze("CONSISTENT"), /invalid contract/);
  await assert.rejects(
    freeze("CONFLICT\nThe minimum always exceeds the maximum."),
    /unresolved/,
  );
});

it("P62-138 Given a second repair file, when forming bounded input, then keep exactly one copy of protected contracts and the latest code", () => {
  // Given
  const context = {
    contracts,
    existing: files,
    correction: { checks: { passed: false } },
  };
  // When
  const payload = fileContext(
    context,
    { "src/domain.mjs": "replacement" },
    "README.md",
  );
  // Then
  assert.equal(
    payload.existing["tests/check.mjs"],
    contracts["tests/check.mjs"],
  );
  assert.equal(payload.existing["src/domain.mjs"], "replacement");
  assert.equal(payload.contracts, undefined);
  assert.equal(payload.target, "README.md");
  assert.notEqual(context.existing["src/domain.mjs"], "replacement");
});

it("P62-139 Given unresolved draft evidence, when returning to the lead, then invalidate planning and consent before any retry", () => {
  // Given
  const state = {
    stage: "implementation",
    build: {},
    consent: {},
    phases: { discovery: {}, planning: {} },
  };
  // When
  const pause = pauseDraft(state, Error("OTS: unresolved contract conflict"), [
    {},
  ]);
  // Then
  assert.equal(pause.held, true);
  assert.equal(pause.authorized, false);
  assert.equal(state.stage, "planning");
  assert.equal(state.replan, true);
  assert.equal(state.consent, undefined);
  assert.equal(state.phases.planning, undefined);
  assert.throws(
    () =>
      pauseDraft(
        { ...state, build: { files: {} } },
        Error("OTS: contract needs owner decision"),
        [{}],
      ),
    /unsafe/,
  );
});

it("P62-140 Given a frozen supplemental check, when a repair validates the complete map, then preserve separate size and drift limits", () => {
  // Given
  const initial = { ...files, "src/ui.mjs": " ".repeat(27500) + "export {}" };
  const regression = {
    "tests/regression-1.mjs": " ".repeat(3500) + "assert.ok(true)",
  };
  const combined = { ...initial, ...regression };
  // When
  const validate = () => checkCandidate(combined, regression);
  // Then
  assert.doesNotThrow(validate);
  assert.throws(() => checkCandidate(combined), /oversized/);
  assert.throws(
    () => checkCandidate(combined, { "src/ui.mjs": initial["src/ui.mjs"] }),
    /drift/,
  );
  assert.throws(
    () => checkCandidate(combined, { "tests/regression-1.mjs": "changed" }),
    /drift/,
  );
  assert.throws(
    () =>
      checkCandidate(
        { ...combined, "src/ui.mjs": " ".repeat(31000) },
        regression,
      ),
    /oversized/,
  );
});

it("P62-141 Given a mandatory QA path, when a proposal has missing or duplicate framing, then reject it before accepting a raw replacement", () => {
  // Given
  const path = "docs/spec.md";
  const marked = "@@ docs/spec.md\nOne unit.";
  // When
  const parse = (text) => qaFile(process.execPath, path, text, {});
  // Then
  assert.throws(() => parse(marked), /raw file/);
  assert.throws(() => parse(marked + "\n@@ end\n@@ end"), /raw file/);
  assert.equal(parse("One unit."), "One unit.\n");
  assert.throws(
    () => qaFile(process.execPath, "index.html", "other", {}),
    /QA path/,
  );
});

it("P62-142 Given a draft manifest, when QA omits a linked test or sends invalid syntax, then block construction", () => {
  // Given
  const path = "tests/check.mjs";
  const valid = contracts[path];
  // When
  const parse = (text) => qaFile(process.execPath, path, text, contracts);
  // Then
  assert.throws(() => parse(valid.replace("ONE", "OTHER")), /unlinked/);
  assert.throws(() => parse(valid + "}"), /syntax/);
  assert.equal(parse(valid), valid + "\n");
});

it("P62-143 Given frozen checks, when QA proposes a supplemental test, then restrict the file to an additive verification module", () => {
  // Given
  const path = "tests/regression-1.mjs";
  const valid = contracts["tests/check.mjs"].replace("one(),1", "one()+1,2");
  // When
  const parse = (text) => qaFile(process.execPath, path, text, files);
  // Then
  assert.throws(
    () => parse(contracts["tests/check.mjs"]),
    /duplicate regression/,
  );
  assert.throws(() => parse("export const n=1"), /assertions/);
  assert.throws(() => parse(valid + "\n@@ end"), /raw file/);
  assert.equal(parse(valid), valid + "\n");
});

it("P62-144 Given overlapping identifiers, when a short requirement lacks evidence, then reject longer matches", () => {
  // Given
  const manifest = JSON.stringify({
    requirements: ["REQ-1", "REQ-10"].map((id) => ({
      id,
      test: "tests/check.mjs",
    })),
  });
  const prior = {
    ...files,
    "docs/spec.md": "REQ-10",
    "docs/manifest.json": manifest,
    "tests/check.mjs": contracts["tests/check.mjs"].replace("ONE", "REQ-10"),
  };
  // When
  const parse = (path) => qaFile(process.execPath, path, prior[path], prior);
  // Then
  assert.throws(() => parse("docs/manifest.json"), /references/);
  assert.throws(() => parse("tests/check.mjs"), /unlinked/);
  assert.throws(() => safety(prior), /unlinked/);
});

it("P62-145 Given inert assertions or undeclared imports, when inspecting a test draft, then reject it before construction", () => {
  // Given
  const path = "tests/check.mjs",
    valid = contracts[path];
  // When
  const parse = (body) => qaFile(process.execPath, path, body, contracts);
  // Then
  assert.throws(() => parse("// " + valid), /assertions/);
  assert.throws(() => parse(valid + " import 'node:fs';"), /imports/);
  assert.throws(() => parse(valid + " process.exitCode=0;"), /unverified/);
  assert.throws(() => parse(valid + " import('fs');"), /imports/);
});

it("P62-146 Given an additive regression, when preparing the request, then omit implementation sources and history", () => {
  // Given
  const input = {
    existing: files,
    conversation: ["discussion"],
    correction: { integration: "REPAIR: add coverage" },
  };
  // When
  const proposal = regressionContext(input);
  // Then
  assert.equal(proposal.conversation, undefined);
  assert.equal(proposal.existing["src/domain.mjs"], undefined);
  assert.equal(proposal.existing["tests/check.mjs"], files["tests/check.mjs"]);
  assert.equal(proposal.existing["docs/spec.md"], files["docs/spec.md"]);
  assert.equal(proposal.finding, input.correction.integration);
});

it("P62-147 Given an exhausted draft, when reporting the hold, then allow fresh planning without write authority", () => {
  // Given
  const state = {
    stage: "implementation",
    build: {},
    consent: {},
    phases: { planning: {} },
  };
  // When
  const pause = pauseDraft(state, Error("OTS: invalid proposal"), []);
  // Then
  assert.equal(state.stage, "planning");
  assert.equal(state.consent, undefined);
  assert.equal(pause.authorized, false);
  assert.equal(pause.held, true);
  assert.throws(
    () =>
      pauseDraft(
        { ...state, build: { files } },
        Error("OTS: invalid proposal"),
        [],
      ),
    /unsafe/,
  );
});

it("P62-148 Given a review mentioning domain tests, when the repair targets the interface, then do not add an unrelated domain test", () => {
  // Given
  const issue =
    "REPAIR: src/ui.mjs — focus loss is absent from tests/check.mjs";
  const gap = "REPAIR: tests/check.mjs — missing domain boundary";
  // When
  const route = (integration) =>
    needsRegression({ checks: { passed: true }, integration });
  // Then
  assert.equal(route(issue), false);
  assert.equal(route(gap), true);
  assert.equal(route("REPORT: no browser evidence"), false);
  assert.equal(
    route("REPAIR: tests/check.mjs — missing screen reader checks"),
    false,
  );
});

it("P62-149 Given a plausible but invalid expected value, when checking a draft in isolation, then a specialist verdict cannot override the conflict", async () => {
  // Given
  const test = contracts["tests/check.mjs"];
  const module = "export function one(){return 2}";
  // When
  if (process.platform !== "darwin")
    return assert.rejects(checkDraft(process.execPath, "", ""), /unavailable/);
  const evidence = await checkDraft(process.execPath, module, test);
  // Then
  assert.equal(evidence.passed, false);
  assert.equal(evidence.authorized, false);
  if (process.platform === "darwin") {
    assert.equal(evidence.reason, "failed");
    assert.deepEqual(evidence.testLines, [1]);
    assert.match(
      assessDraft("CONSISTENT\nThe document is completely aligned.", evidence),
      /^CONFLICT/,
    );
  }
});

it("P62-150 Given an independent reference, when a draft passes, then preserve the expert objection without issuing authority", async () => {
  // Given
  const test = contracts["tests/check.mjs"];
  const conflict = "CONFLICT\nThis scope lacks its required boundary check.";
  // When
  if (process.platform !== "darwin")
    return assert.rejects(checkDraft(process.execPath, "", ""), /unavailable/);
  const evidence = await checkDraft(
    process.execPath,
    files["src/domain.mjs"],
    test,
  );
  // Then
  assert.equal(evidence.authorized, false);
  if (process.platform === "darwin") {
    assert.equal(evidence.passed, true);
    assert.equal(assessDraft(conflict, evidence), conflict);
  }
  assert.throws(
    () => assessDraft(conflict, { reason: "invalid", passed: false }),
    /unavailable/,
  );
});

it("P62-151 Given a request to edit a failing frozen check, when resolving repairs, then hold instead of changing code to match a disputed expectation", () => {
  // Given
  const fix = "REPAIR: tests/check.mjs\nDisputed expectation.";
  // When
  const stop = failedContract({ reason: "failed" }, fix);
  // Then
  assert.equal(stop, true);
  assert.equal(failedContract({ reason: "passed" }, fix), false);
  assert.equal(
    failedContract({ reason: "failed" }, "REPAIR: src/domain.mjs"),
    false,
  );
});

it("P62-152 Given little remaining space, when reviewing an individual replacement, then request a shorter response before assembling the candidate", () => {
  // Given
  const stored = { ...files, "README.md": "x".repeat(28500) };
  const proposed = { "src/domain.mjs": "y".repeat(2200) };
  // When
  const check = () => checkSpace(stored, proposed, {}, []);
  // Then
  assert.throws(check, /space/);
  assert.doesNotThrow(() =>
    checkSpace(stored, { "src/domain.mjs": "export const result=1;" }, {}, []),
  );
  assert.throws(
    () => checkSpace(stored, {}, {}, ["styles.css", "index.html"]),
    /space/,
  );
});

it("P62-153 Given an unsupported date in page content, when accepting a single file, then reject the claimed review before writing", () => {
  // Given
  const page = "<p>Reviewed: 2025-01-01.</p>";
  // When
  const accept = () => singleFile(page, "docs/spec.md");
  // Then
  assert.throws(accept, /unsupported review/);
  assert.throws(
    () => safety({ ...files, "docs/spec.md": page }),
    /unsupported review/,
  );
  assert.doesNotThrow(() => singleFile("Review pending", "docs/spec.md"));
});

it("P62-154 Given a failed check and an unchanged proposal, when assessing a repair, then reject it without another write", async () => {
  // Given
  const source = files["src/domain.mjs"];
  // When
  const repair = () => checkRepair(process.execPath, source, files);
  // Then
  await assert.rejects(repair, /unchanged/);
});

it("P62-155 Given a new repair proposal, when an additional regression fails, then preserve the previous revision", async () => {
  // Given
  const source = "export function one(){return 1;}";
  const prior = {
    ...files,
    "src/domain.mjs": "export function one(){return 0}",
    "tests/regression-1.mjs": contracts["tests/check.mjs"].replace(
      "one(),1",
      "one(),2",
    ),
  };
  // When
  const repair = () => checkRepair(process.execPath, source, prior);
  // Then
  if (process.platform === "darwin") {
    await assert.rejects(repair, /regression-1/);
    assert.equal(prior["src/domain.mjs"], "export function one(){return 0}");
  } else await assert.rejects(repair, /unavailable/);
});

it("P62-160 Given an advisory report and a passing check, when stopping locally, then retain outstanding evidence for the lead", () => {
  // Given
  const checks = { passed: true, reason: "passed" };
  const blockers = ["registration-required"];
  // When
  const stop = localOutcome(checks, "REPORT: pending observations", blockers);
  // Then
  assert.equal(stop.unresolved, true);
  assert.equal(stop.authorized, false);
  assert.equal(stop.localCheckPassed, true);
  assert.deepEqual(stop.missingEvidence, blockers);
  assert.equal(stop.reviewDisposition, "report");
  assert.match(ownerGuidance(stop), /no pending owner decision/);
  assert.equal(stop.interfaceVerified, false);
});

it("P62-161 Given an exhausted review cycle, when recording its outcome, then keep repair and owner requests distinct from advisory reports", () => {
  // Given
  const checks = { passed: false, reason: "failed" };
  // When
  const repair = localOutcome(checks, "REPAIR: tests/check.mjs", []);
  const owner = localOutcome(checks, "OWNER: change scope", []);
  const unknown = localOutcome(checks, "All fine", []);
  // Then
  assert.equal(repair.reviewDisposition, "repair");
  assert.equal(repair.disputedCheck, true);
  assert.equal(repair.localCheckPassed, false);
  assert.equal(owner.ownerRequired, true);
  assert.equal(owner.reviewDisposition, "owner");
  assert.match(ownerGuidance(owner), /only that specific choice/);
  assert.equal(ownerGuidance({ held: true }), "");
  assert.equal(unknown.reviewDisposition, "unknown");
  assert.equal(unknown.unresolved, true);
});

it("P62-162 Given a protected test and a request for browser evidence, when no safe patch exists, then stop for review without changing the verifier", async () => {
  // Given
  const correction = {
    checks: { passed: true },
    integration: "REPAIR: tests/check.mjs verify keyboard focus in a browser",
  };
  const input = { existing: files, correction };
  const construct = async (request) =>
    repairPaths(request.existing, request.correction);
  // When
  const changes = await proposeRepair(construct, input);
  // Then
  assert.equal(needsRegression(correction), false);
  assert.equal(changes, null);
  assert.equal(files["tests/check.mjs"], contracts["tests/check.mjs"]);
});

it("P62-163 Given an unexpected repair failure, when gathering a proposal, then preserve the failure", async () => {
  // Given
  const failure = Error("OTS: changed during verification");
  // When
  const action = () =>
    proposeRepair(async () => {
      throw failure;
    }, {});
  // Then
  await assert.rejects(action, failure);
});

it("P62-164 Given a disputed draft, when identifying a failed assertion, then use the matching one-based line of that draft only", () => {
  // Given
  const evidence = { passed: false, testLines: [2], stderr: "excluded" };
  const source = "assert.ok(first);\r\nassert.ok(second);\nassert.ok(third);";
  // When
  const locations = draftLocations(evidence, source);
  // Then
  assert.deepEqual(locations, [{ line: 2, statement: "assert.ok(second);" }]);
  assert.deepEqual(draftLocations({ ...evidence, passed: true }, source), []);
});

it("P62-165 Given invalid locations and oversized lines, when preparing the draft challenge, then bound the hints to valid statements", () => {
  // Given
  const evidence = { passed: false, testLines: [-1, 0, "3", 9, 2, 3, 4, 5] };
  const source = "first\n" + "x".repeat(400) + "\nthird\nfourth\nfifth";
  // When
  const locations = draftLocations(evidence, source);
  // Then
  assert.deepEqual(
    locations.map((row) => row.line),
    [2, 3, 4],
  );
  assert.equal(locations[0].statement.length, 240);
});

it("P62-166 Given an invalid reference proposal, when receiving a fresh module, then validate it independently against the same public scope", async () => {
  // Given
  const source = files["src/domain.mjs"];
  const prompts = [];
  const rejected = [];
  const run = async (stage, input, task) => {
    prompts.push({ stage, input, task });
    return [
      { text: prompts.length === 1 ? source + "// document result" : source },
    ];
  };
  // When
  const sample = await referenceModule(
    process.execPath,
    "public",
    run,
    (_, data) => rejected.push(data),
  );
  // Then
  assert.equal(sample, source + "\n");
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].stage, "reference");
  assert.deepEqual(prompts[1].input, { specification: "public" });
  assert.notEqual(prompts[0].task.focus, prompts[1].task.focus);
});

it("P62-167 Given repeated invalid reference modules, when the second fails, then pause the draft", async () => {
  // Given
  let calls = 0;
  const run = async () => {
    calls++;
    return [{ text: "export const value = window.name" }];
  };
  // When
  const attempt = () =>
    referenceModule(process.execPath, "public", run, () => {});
  // Then
  await assert.rejects(attempt, /invalid proposal/);
  assert.equal(calls, 2);
});

it("P62-168 Given an assignment failure, when the reference cannot run, then propagate the failure without another assignment", async () => {
  // Given
  let calls = 0;
  const run = async () => {
    calls++;
    throw Error("OTS: missing authority");
  };
  // When
  const attempt = () =>
    referenceModule(process.execPath, "public", run, () => {});
  // Then
  await assert.rejects(attempt, /missing authority/);
  assert.equal(calls, 1);
});

it("P62-169 Given a failing draft and a positive assessment, when reading the combined verdict, then retain a single actionable conflict", () => {
  // Given
  const report = "CONSISTENT\r\nThe proposed specification looks consistent.";
  const evidence = { passed: false, reason: "failed", authorized: false };
  // When
  const verdict = assessDraft(report, evidence);
  // Then
  assert.equal(consistency(verdict), "CONFLICT");
  assert.match(verdict, /proposed specification/);
});

it("P62-170 Given a missing parser executable, when checking a reference proposal, then stop without charging for another proposal", async () => {
  // Given
  let calls = 0;
  const run = async () => {
    calls++;
    return [{ text: "export const value = 1;" }];
  };
  // When
  const attempt = () =>
    referenceModule(import.meta.filename + "/missing", "public", run, () => {});
  // Then
  await assert.rejects(attempt, /parser unavailable/);
  assert.equal(calls, 1);
});
