import { mkdirSync } from "node:fs";
import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { withProject } from "../scripts/project-rehearsal.mjs";
import { fixtureProfiles } from "../scripts/fixtures.mjs";
it("P54-01 Given every profile, when provisioning a registered project, then pin public agent context and detect missing rules", async () => {
  // Given
  for (const p of fixtureProfiles())
    await withProject(p, ({ base, target, verify, prepare }) => {
      // When
      const read = (k) => readFileSync(join(base, k), "utf8");
      const rules = read("RULES.md");
      // Then
      assert(rules.includes(p) && rules.includes("modular"));
      assert.doesNotMatch(
        rules,
        /synthetic-owner|fixture policy isolated|unnecessary factory/,
      );
      for (const k of ["AGENTS.md", "CLAUDE.md", "GEMINI.md"])
        assert(read(k).includes("RULES.md"));
      assert(verify().pass);
      unlinkSync(join(target, "RULES.md"));
      assert(!verify().pass);
      writeFileSync(join(base, "AGENTS.md"), "Local guidance");
      assert(prepare().blockers.includes("artifact-conflict"));
      assert.equal(read("AGENTS.md"), "Local guidance");
    });
});
it("P54-02 Given conventional commits, when preparing delivery, then reject hidden coauthors and unsafe or empty changes", async () => {
  // Given
  const { releaseNotes } = await import("../scripts/delivery.mjs");
  const good = "feat(api)!: add filter\n\nOTS-Review: sample";
  // When
  const notes = releaseNotes([good, "fix: handle missing input"]);
  // Then
  assert.match(notes, /Breaking/);
  for (const bad of [
    "Example",
    "fix:   ",
    "fix: foo\nCo-Authored-By: bot",
    "fix: foo\r\n  co-authored-by : Bot",
    "fix: foo\nCO-AUTHORED-BY=bot",
    "fix: foo\nCo-Authored-By： bot",
    "fix: foo\nCo-\u200bauthored-by: bot",
  ])
    assert.throws(() => releaseNotes([bad]));
  assert.throws(() => releaseNotes([]));
});
it("P54-03 Given a failing native suite, when a product job runs, then withhold governance even for a valid test file", async () => {
  // Given
  const { productTests } = await import("../scripts/product-tests.mjs");
  const { workflow } = await import("../dist/adapters/ci-template.js");
  const { policy } = await import("../scripts/require-governance.mjs");
  // When
  for (const p of fixtureProfiles()) {
    const bad = () =>
      productTests([p], () => ({ status: 1, stdout: "passed" }));
    const empty = () => productTests([p], () => ({ status: 0, stdout: "" }));
    // Then
    assert.throws(bad);
    assert.throws(empty);
  }
  assert.match(workflow, /needs: \[inspection, product, standard\]/);
  assert(policy.rules.some((r) => r.type === "pull_request"));
  assert.doesNotMatch(workflow, /pull_request_target|secrets\./);
});
it("P54-04 Given missing security evidence or excessive complexity, when reviewing a release, then block the decision", async () => {
  // Given
  const { qualityReview } = await import("../dist/domain/operations.js");
  const expected = {
    tree: "a".repeat(64),
    limits: { complexity: 10, p95: 200, mutationBps: 9000, cycles: 0 },
    controls: ["v5.0.0-1.1.1"],
  };
  const evidence = {
    tree: expected.tree,
    measured: { ...expected.limits },
    controls: expected.controls,
    critical: 0,
    staticChecks: true,
    behaviorChecks: true,
  };
  // When
  const check = (patch) => qualityReview(expected, { ...evidence, ...patch });
  // Then
  assert(check({}).pass);
  const policy = { ...expected, requireIndependentReport: true };
  assert(!qualityReview(policy, evidence).pass);
  assert(
    !qualityReview(policy, {
      ...evidence,
      report: {
        source: "strix",
        receipt: "b".repeat(64),
        tree: expected.tree,
        unresolvedHigh: 1,
      },
    }).pass,
  );
  for (const patch of [
    { controls: [] },
    { tree: "b".repeat(64) },
    { critical: 1 },
    { staticChecks: false },
    { measured: { ...expected.limits, complexity: 11 } },
  ])
    assert(!check(patch).pass);
});
it("P54-05 Given minimized telemetry, when analyzing a day, then deduplicate findings and hold incomplete signals", async () => {
  // Given
  const { learn } = await import("../dist/domain/operations.js");
  const now = 200000,
    release = "a".repeat(64);
  const row = {
    release,
    family: "b".repeat(64),
    at: now - 1,
    requests: 1000,
    errors: 5,
    p95: 300,
    security: 0,
    logs: true,
    traces: true,
    metrics: true,
  };
  const plan = { release, now, maxErrorBps: 100, p95: 200, minRequests: 100 };
  // When
  const report = learn(plan, [row, row]);
  // Then
  assert.equal(report.drafts.length, 1);
  assert.equal(report.drafts[0].route, "specification");
  assert.equal(learn(plan, [row], [report.drafts[0].id]).drafts.length, 0);
  for (const patch of [
    { at: now - 86400 },
    { at: now + 1 },
    { traces: false },
    { requests: 0 },
    { release: "c".repeat(64) },
  ])
    assert(learn(plan, [{ ...row, ...patch }]).hold);
  assert.throws(() => learn(plan, [{ ...row, body: "untrusted" }]));
});
it("P54-06 Given a scored cohort, when a higher score is stale or unsafe, then recommend only a matching agent without granting authority", async () => {
  // Given
  const { recommendAgent } = await import("../dist/domain/operations.js");
  const scope = {
    task: "test",
    profile: "rust",
    benchmark: "d".repeat(64),
    now: 100,
    minimum: 100,
    floor: 9500,
  };
  const a = {
    agent: "first",
    task: "test",
    profile: "rust",
    benchmark: scope.benchmark,
    total: 100,
    passed: 96,
    expires: 101,
    critical: 0,
    unauthorized: 0,
  };
  // When
  for (const patch of [
    { critical: 1 },
    { unauthorized: 1 },
    { expires: 99 },
    { profile: "python" },
    { task: "review" },
    { benchmark: "e".repeat(64) },
  ]) {
    const best = recommendAgent(scope, [
      a,
      { ...a, agent: "second", passed: 100, ...patch },
    ]);
    // Then
    assert.deepEqual(best, {
      suggestion: "first",
      authority: "unchanged",
      authorized: false,
    });
  }
  assert.equal(recommendAgent(scope, []).suggestion, null);
});
it("P54-07 Given a matching remote branch, when preparing a draft PR twice, then reuse an existing request without publishing by default", async () => {
  // Given
  const { draft } = await import("../scripts/github-flow.mjs");
  const input = {
    repo: "org/demo",
    base: "main",
    head: "fix/report",
    baseSha: "1".repeat(40),
    headSha: "2".repeat(40),
    title: "fix: report timeouts",
  };
  let submitted = 0;
  const remote = (path, body) => {
    if (path === "") return { default_branch: "main", full_name: input.repo };
    if (path.includes("/branches/"))
      return {
        commit: { sha: path.endsWith("main") ? input.baseSha : input.headSha },
      };
    if (body) {
      submitted++;
      return {
        number: 4,
        state: "open",
        draft: true,
        title: input.title,
        body: body?.body,
        head: {
          sha: input.headSha,
          ref: input.head,
          repo: { full_name: input.repo },
        },
        base: {
          sha: input.baseSha,
          ref: input.base,
          repo: { full_name: input.repo },
        },
      };
    }
    return submitted
      ? [
          {
            number: 4,
            state: "open",
            draft: true,
            title: input.title,
            body: body?.body,
            head: {
              sha: input.headSha,
              ref: input.head,
              repo: { full_name: input.repo },
            },
            base: {
              sha: input.baseSha,
              ref: input.base,
              repo: { full_name: input.repo },
            },
          },
        ]
      : [];
  };
  // When
  const preview = draft(input, remote, () => ({ notes: "fix" }));
  // Then
  assert.equal(submitted, 0);
  const apply = () =>
    draft(input, remote, () => ({ notes: "fix" }), preview.pin);
  assert.equal(apply().number, 4);
  assert.equal(apply().number, 4);
  assert.equal(submitted, 1);
  assert.throws(() => draft({ ...input, head: "main" }, remote));
  assert.throws(() => draft({ ...input, headSha: "3".repeat(40) }, remote));
});
it("P54-08 Given an Elastic search response, when reading minimized aggregates, then block partial and raw input", async () => {
  // Given
  const { fromElastic } = await import("../dist/domain/operations.js");
  const row = {
    release: "a".repeat(64),
    family: "b".repeat(64),
    at: 100,
    requests: 4,
    errors: 1,
    p95: 90,
    security: 0,
    logs: true,
    traces: true,
    metrics: true,
  };
  const hit = { _source: row };
  const batch = {
    timed_out: false,
    _shards: { failed: 0 },
    hits: { total: { relation: "eq", value: 1 }, hits: [hit] },
  };
  // When
  const rows = fromElastic(batch);
  // Then
  assert.deepEqual(rows, [row]);
  assert.throws(() => fromElastic({ ...batch, timed_out: true }));
  assert.throws(() => fromElastic({ ...batch, _shards: { failed: 1 } }));
  assert.throws(() =>
    fromElastic({ ...batch, hits: { ...batch.hits, hits: [] } }),
  );
  assert.throws(() =>
    fromElastic({
      ...batch,
      hits: {
        ...batch.hits,
        hits: [{ _source: { ...row, message: "private" } }],
      },
    }),
  );
});
import { withFixture, boundaryDefect } from "../scripts/fixtures.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
it("P54-09 Given a native Node suite, when changing its inclusive comparison, then reject the regression and accept the restoration", async () => {
  // Given

  await withFixture("js-ts", (root, fixture) => {
    const run = () =>
      execFileSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          "import {productTests} from " +
            JSON.stringify(
              new URL("../scripts/product-tests.mjs", import.meta.url).href,
            ) +
            '; productTests(["js-ts"])',
        ],
        { cwd: root, stdio: "pipe", timeout: 15000 },
      );
    const { name, original, broken } = boundaryDefect(fixture.files);
    // When
    run();
    writeFileSync(join(root, name), broken);
    // Then
    assert.throws(run);
    writeFileSync(join(root, name), original);
    run();
  });
});
it("P54-10 Given Git history, when building the changelog, then reject a hidden coauthor anywhere in the range", (t) => {
  // Given
  const root = mkdtempSync(join(tmpdir(), "delivery-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cli = resolve("scripts/delivery.mjs");
  const opts = {
    cwd: root,
    encoding: "utf8",
    stdio: "pipe",
    env: {
      PATH: process.env.PATH,
      HOME: root,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
    },
  };
  const git = (...args) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Fixture",
        "-c",
        "user.email=test@example.invalid",
        ...args,
      ],
      opts,
    ).trim();
  git("init", "--template=", "-q", "-b", "main");
  const commit = (message) => git("commit", "-qm", message, "--allow-empty");
  commit("init");
  const base = git("rev-parse", "HEAD");
  commit("fix: improve feedback");
  // When
  const run = (mode) =>
    execFileSync(
      process.execPath,
      [cli, base, git("rev-parse", "HEAD"), mode],
      opts,
    );
  run("--changelog");
  const destination = join(root, "post.md");
  execFileSync(
    process.execPath,
    [cli, base, git("rev-parse", "HEAD"), "--after-merge"],
    {
      ...opts,
      env: {
        ...opts.env,
        GITHUB_ACTIONS: "true",
        GITHUB_STEP_SUMMARY: destination,
      },
    },
  );
  assert.match(readFileSync(destination, "utf8"), /Follow-up for [0-9a-f]{40}/);
  // Then
  assert.match(
    readFileSync(join(root, "CHANGELOG.md"), "utf8"),
    /improve feedback/,
  );
  commit("docs: add note\n\nCo-authored-by: Bot");
  commit("feat: add help");
  assert.throws(() => run("--check"));
});
it("P54-11 Given a supervised native check, when the app, revision or disposition differs, then withhold external test credit", async () => {
  // Given
  const { externalChecks } = await import("../scripts/product-tests.mjs");
  const sha = "b".repeat(40);
  const row = {
    app: { id: 987 },
    name: "OTS native mql5",
    output: { summary: "OTS tests passed: 4" },
    head_sha: sha,
    status: "completed",
    conclusion: "success",
  };
  const test = (patch, app = 987) =>
    externalChecks(["mql5"], { mql5: app }, sha, () => ({
      total_count: 1,
      check_runs: [{ ...row, ...patch }],
    }));
  // When
  const verified = test({});
  // Then
  assert.deepEqual(verified, ["mql5"]);
  for (const patch of [
    { output: null },
    { app: { id: 123 } },
    { head_sha: "1".repeat(40) },
    { status: "queued" },
    { conclusion: "skipped" },
    { name: "other" },
  ])
    assert.throws(() => test(patch));
  assert.throws(() => test({}, 15368));
});
it("P54-12 Given a generated MQL5 job, when testing the protected app binding, then accept the exact observer and reject absence", (t) => {
  // Given
  const root = mkdtempSync(join(tmpdir(), "external-check-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const runner = join(root, ".github/ots-sdlc/product-tests.mjs"),
    sha = "a".repeat(40);
  for (const d of [".github/ots-sdlc", "docs"])
    mkdirSync(join(root, d), { recursive: true });
  writeFileSync(runner, readFileSync("scripts/product-tests.mjs"));
  writeFileSync(
    join(root, "docs/engineering.json"),
    JSON.stringify({ profiles: [{ profile: "mql5" }] }),
  );
  const env = {
    GITHUB_OUTPUT: join(root, "out"),
    GITHUB_REPOSITORY: "test/demo",
    GITHUB_REPOSITORY_OWNER_ID: "34",
    GITHUB_SHA: sha,
    OTS_TEST_INVENTORY: '{"mql5":["model_test.mq5"]}',
    OTS_NATIVE_APPS: '{"mql5":123}',
    PATH: root,
  };
  const invoke = () =>
    execFileSync(process.execPath, [runner, "--inspect"], {
      cwd: root,
      env,
      stdio: "pipe",
    });
  // When
  assert.throws(invoke);
  // Then
  if (process.platform !== "win32") {
    const page = {
      total_count: 1,
      check_runs: [
        {
          name: "OTS native mql5",
          output: { summary: "OTS tests passed: 4" },
          head_sha: sha,
          app: { id: 123, owner: { id: 34, login: "test" } },
          status: "completed",
          conclusion: "success",
        },
      ],
    };
    writeFileSync(
      join(root, "gh"),
      '#!/bin/sh\ncase "$*" in *quality*) echo \'' +
        JSON.stringify(page).replace("OTS native", "OTS quality") +
        "';; *security*) echo '" +
        JSON.stringify(page).replace("OTS native", "OTS security") +
        "';; *) echo '" +
        JSON.stringify(page) +
        "';; esac\n",
      { mode: 0o700 },
    );
    assert.throws(invoke);
    env.OTS_QUALITY_APP = "123";
    const broker = join(root, "gh");
    const all = readFileSync(broker, "utf8");
    writeFileSync(broker, all.replace("OTS security", "OTS quality"));
    assert.throws(invoke);
    writeFileSync(broker, all);
    invoke();
    assert.equal(
      readFileSync(env.GITHUB_OUTPUT, "utf8"),
      "mode=hardened\njobs=" +
        JSON.stringify([
          {
            profile: "mql5",
            sha,
            minimum: 1,
            mode: "external",
            entries: [],
            passed: 4,
          },
        ]) +
        "\n",
    );
  }
});

import { analyze } from "../scripts/telemetry.mjs";
const release = "a".repeat(64),
  family = "b".repeat(64),
  now = 200000;
const policy = { release, now, maxErrorBps: 100, p95: 200, minRequests: 1 };
function signals(id, ms) {
  const labels = { release, family, at: now - 1, event: id.repeat(64) };
  return [
    { ...labels, kind: "log", security: false },
    { ...labels, kind: "trace", ms },
    { ...labels, kind: "metric", error: false },
  ];
}
it("P54-13 Given repeated signals, when counting requests, then require three signals and deduplicate retries", () => {
  // Given
  const a = signals("c", 50),
    b = signals("d", 450);
  // When
  const result = analyze({
    policy,
    families: [family],
    signals: [...a, ...b, ...a],
  });
  // Then
  assert.equal(result.aggregate[0].requests, 2);
  assert.equal(result.aggregate[0].p95, 450);
  assert.equal(result.decision.drafts[0].route, "specification");
  assert(!result.decision.authorized);
});
it("P54-14 Given missing traces or families, when analyzing a release, then hold the decision", () => {
  // Given
  const complete = signals("c", 50);
  // When
  for (const inputs of [[], complete.slice(1), complete.slice(0, 2)])
    // Then
    assert(
      analyze({ policy, families: [family], signals: inputs }).decision.hold,
    );
  assert(
    analyze({
      policy,
      families: [family, "e".repeat(64)],
      signals: signals("c", 50),
    }).decision.hold,
  );
});
it("P54-15 Given untrusted or conflicting data, when ingesting signals, then reject the batch", () => {
  // Given
  const rows = signals("c", 20);
  // When
  for (const patch of [
    { message: "raw text" },
    { security: true },
    { at: now + 1 },
    { at: now - 86400 },
    { release: "f".repeat(64) },
  ])
    // Then
    assert.throws(() =>
      analyze({
        policy,
        families: [family],
        signals: [...rows, { ...rows[0], ...patch }],
      }),
    );
});
it("P54-16 Given a security observation, when grouping incidents, then keep it private even if other signals are absent", () => {
  // Given
  const row = { ...signals("c", 50)[0], security: true };
  // When
  const report = analyze({ policy, families: [family], signals: [row] });
  // Then
  assert.equal(report.decision.drafts[0].route, "private-security-review");
  assert(report.decision.hold);
  assert(!JSON.stringify(report).includes(row.event));
});

it("P54-17 Given all native formats, when a suite reports incomplete execution, then reject skips and mixed outcomes", async () => {
  // Given
  const { productTests } = await import("../scripts/product-tests.mjs");
  const reports = {
    "js-ts": [
      "# tests 1\n# pass 1\n# cancelled 0\n# fail 0\n# skipped 0\n# todo 0",
      "# skipped 1",
    ],
    python: ["1 passed in 0.2s", "1 skipped"],
    go: [
      '{"Action":"pass","Test":"TestRule"}',
      '{"Action":"skip","Test":"TestOther"}',
    ],
    rust: [
      "test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out",
      "test result: ok. 0 passed; 0 failed; 1 ignored; 0 measured; 0 filtered out",
    ],
    java: [
      "Tests run: 1, Failures: 0, Errors: 0, Skipped: 0",
      "Tests run: 1, Failures: 0, Errors: 0, Skipped: 1",
    ],
    csharp: [
      "Passed! - Failed: 0, Passed: 1, Skipped: 0, Total: 1",
      "Skipped: 1",
    ],
    dart: ["00:01 +1: All tests passed!", "00:01 +1 ~1: skipped"],
    sql: ["Files=1, Tests=1\nResult: PASS", "ok 1 # SKIP"],
    terraform: ["Success! 1 passed, 0 failed.", 'run "second"... skip'],
    c: ["100% tests passed, 0 tests failed out of 1", "2 - skipped (Not Run)"],
  };
  reports.cpp = reports.c;
  // When
  for (const profile of fixtureProfiles()) {
    const invoke = (stdout) =>
      productTests([profile], () => ({ status: 0, stdout }));
    // Then
    if (profile === "mql5") {
      assert.throws(() => invoke("success"));
      continue;
    }
    const [ok, skip] = reports[profile];
    assert.equal(invoke(ok), 1);
    assert.throws(() => invoke(ok + "\n" + skip));
    if (profile === "js-ts") assert.throws(() => invoke("# pass 1"));
    if (profile === "sql")
      assert.throws(() => invoke(ok + "\n1 subtest UNEXPECTEDLY SUCCEEDED"));
  }
});
it("P54-18 Given reviewed standalone drivers, when routing a profile, then reject missing positive assertions and external overlaps", async () => {
  // Given
  const { productTests } = await import("../scripts/product-tests.mjs");
  const call = (p, stdout) =>
    productTests([p], () => ({ status: 0, stdout }), [p]);
  // When
  for (const p of ["c", "cpp", "csharp", "dart", "java", "python", "sql"]) {
    // Then
    assert.equal(call(p, "OTS tests passed: 4\n"), 1);
    for (const bad of [
      "",
      "OTS tests passed: 0",
      "OTS tests passed: 2\nOTS tests passed: 1",
    ])
      assert.throws(() => call(p, bad));
  }
  assert.throws(() => call("mql5", "OTS tests passed: 1"));
  assert.throws(() =>
    productTests(
      ["go"],
      () => ({ status: 0, stdout: '{"Action":"pass","Test":"Rule"}' }),
      ["c"],
    ),
  );
});
it("P54-19 Given a multi-profile gate, when reading quality measurements, then reject substitutions and incomplete scope", async () => {
  // Given
  const { operations } = await import("../dist/domain/operations.js");
  const tree = "a".repeat(64),
    limits = { complexity: 8, cycles: 0, p95: 150, mutationBps: 9000 },
    controls = ["v5.0.0-1.1.1"];
  const policy = fixtureProfiles().map((profile) => ({
    profile,
    tree,
    limits,
    controls,
    requireIndependentReport: true,
  }));
  const evidence = policy.map(({ profile }, i) => ({
    profile,
    tree,
    controls,
    staticChecks: true,
    behaviorChecks: true,
    critical: 0,
    measured: limits,
    report: {
      source: "independent",
      profile,
      tree,
      unresolvedHigh: 0,
      receipt: (i + 1).toString(16).repeat(64),
    },
  }));
  // When
  const check = (rows) =>
    operations({ mode: "matrix", policy, evidence: rows });
  // Then
  assert.equal(check(evidence).pass, true);
  for (const row of evidence) {
    for (const patch of [
      { tree: "f".repeat(64) },
      { measured: { ...limits, cycles: 1 } },
      { report: undefined },
      { critical: 1 },
    ]) {
      const result = check(
        evidence.map((v) => (v === row ? { ...v, ...patch } : v)),
      );
      assert(!result.pass && !result.authorized);
    }
  }
  for (const bad of [
    evidence.slice(1),
    evidence.map((r, i) => ({
      ...r,
      report: evidence[(i + 1) % evidence.length].report,
    })),
    [...evidence, evidence[0]],
    evidence.map((r) => ({ ...r, report: evidence[0].report })),
  ])
    assert(!check(bad).pass);
});
it("P54-20 Given a security alert and service degradation, when preparing a handoff, then suppress public drafts and preserve a private hold", async () => {
  // Given
  const { learn } = await import("../dist/domain/operations.js");
  const { policy, evidence } = JSON.parse(readFileSync("examples/learn.json"));
  // When
  const result = learn(policy, [
    { ...evidence[0], security: 1, errors: 200, p95: 999 },
  ]);
  // Then
  assert(result.hold);
  assert.deepEqual(
    result.drafts.map((d) => d.route),
    ["private-security-review"],
  );
  assert(
    learn(
      { ...policy, families: [evidence[0].family, "f".repeat(64)] },
      evidence,
    ).incomplete,
  );
});
it("P54-21 Given a merged change, when preparing a follow-up, then bind review notes to the release and suppress ineligible issue drafts", async () => {
  // Given
  const { handoff } = await import("../scripts/telemetry.mjs");
  const input = JSON.parse(readFileSync("examples/signals.json"));
  // When
  const result = handoff(input);
  // Then
  assert.equal(result.issues.length, 1);
  assert.equal(result.issues[0].route, "specification");
  assert(!result.authorized);
  assert.equal(
    handoff({ ...input, open: [result.issues[0].id] }).issues.length,
    0,
  );
  assert.equal(
    handoff({ ...input, signals: input.signals.slice(1) }).issues.length,
    0,
  );
  assert(!JSON.stringify(result).includes(input.signals[0].event));
});
it("P54-22 Given an unsupported profile, when external results are supplied, then prevent bypass of the official profile list", async () => {
  // Given
  const { externalChecks } = await import("../scripts/product-tests.mjs");
  const sha = "a".repeat(40);
  // When
  const check = (profiles) =>
    externalChecks(profiles, {}, sha, () => {
      throw Error();
    });
  // Then
  for (const bad of [["other"], ["c", "c"], [null]])
    assert.throws(() => check(bad));
});
it("P54-23 Given a mixed stack, when a protected quality publisher misses a profile, then withhold credit even with green product checks", async () => {
  // Given
  const { qualityChecks } = await import("../scripts/product-tests.mjs");
  const { workflow } = await import("../dist/adapters/ci-template.js");
  const sha = "b".repeat(40),
    profiles = fixtureProfiles();
  // When
  const invoke = (id, bad) =>
    qualityChecks(profiles, id, sha, (name, app) => ({
      total_count: 1,
      check_runs: [
        {
          name,
          app: { id: app },
          head_sha: sha,
          status: "completed",
          conclusion: name === bad ? "skipped" : "success",
        },
      ],
    }));
  // Then
  assert.deepEqual(invoke(101), profiles);
  for (const p of profiles)
    assert.throws(() => invoke(101, "OTS quality " + p));
  for (const id of [0, 15368, null]) assert.throws(() => invoke(id));
  assert.match(workflow, /OTS_QUALITY_APP/);
  assert.match(workflow, /--after-merge/);
});
it("P54-24 Given a pull request with the same hashes on another fork, when reusing a draft, then require the full repository and branch identity", async () => {
  // Given
  const { draft } = await import("../scripts/github-flow.mjs");
  const input = {
    repo: "org/project",
    base: "main",
    head: "change",
    baseSha: "a".repeat(40),
    headSha: "b".repeat(40),
    title: "fix: validate evidence",
  };
  const branch = (ref, sha) => ({ ref, sha, repo: { full_name: input.repo } });
  const result = {
    state: "open",
    number: 3,
    head: branch("change", input.headSha),
    base: branch("main", input.baseSha),
  };
  // When
  const lookup = (patch) => (path) =>
    !path
      ? { default_branch: "main", full_name: input.repo }
      : path.startsWith("/branches/")
        ? {
            commit: {
              sha: path.endsWith("main") ? input.baseSha : input.headSha,
            },
          }
        : [{ ...result, ...patch }];
  // Then
  assert.equal(
    draft(input, lookup({}), () => ({ notes: "checked" })).number,
    3,
  );
  for (const patch of [
    { state: "closed" },
    { head: { ...result.head, repo: { full_name: "another/project" } } },
    { base: { ...result.base, ref: "other" } },
  ])
    assert.throws(() =>
      draft(input, lookup(patch), () => ({ notes: "checked" })),
    );
});
it("P54-25 Given changed instructions, when preparing agent guidance, then reject ambiguous profiles and empty decision rationale", async () => {
  // Given
  const { instructions } = await import("../dist/domain/instructions.js");
  const record = {
    status: "accepted",
    decision: "modular",
    rationale: "reason",
    owner: "owner",
    consequences: "cost",
    modules: [{ role: "domain" }],
  };
  // When
  for (const profile of fixtureProfiles()) {
    // Then
    assert.throws(() => instructions(record, [profile, profile]));
    assert.throws(() =>
      instructions({ ...record, rationale: "   " }, [profile]),
    );
    assert.match(instructions(record, [profile]).get("RULES.md"), /OWASP/);
  }
});

it("P54-26 Given colored Dart output, when evaluating a suite, then accept complete success and reject skipped or failed results", async () => {
  // Given
  const { productTests } = await import("../scripts/product-tests.mjs");
  const line = "00:00 \x1b[32m+1\x1b[0m: All tests passed!\x1b[0m";
  // When
  const check = (stdout) =>
    productTests(["dart"], () => ({ status: 0, stdout }));
  // Then
  assert.equal(check(line), 1);
  for (const flag of ["~1", "-1"])
    assert.throws(() =>
      check("00:00 +1 \x1b[31m" + flag + "\x1b[0m: result\n" + line),
    );
  assert.throws(() => check(line.replace("+1", "+0")));
});
it("P54-27 Given successive CMake builds, when rerunning C or C++ checks, then use a fresh directory for each execution", async () => {
  // Given
  const { productTests } = await import("../scripts/product-tests.mjs");
  const { existsSync } = await import("node:fs");
  const dirs = new Set();
  // When
  for (const p of ["c", "cpp", "c", "cpp"]) {
    let build;
    productTests([p], (tool, ...args) => {
      if (args.includes("-B")) {
        build = args.at(-1);
        assert.ok(existsSync(build));
        dirs.add(build);
      } else assert.equal(args[1], build);
      return {
        status: 0,
        stdout: "100% tests passed, 0 tests failed out of 1",
      };
    });
    // Then
    assert(!existsSync(build));
  }
  assert.equal(dirs.size, 4);
});

it("P54-28 Given a fresh SQL project, when reading its test instructions, then load the model before the test driver", async () => {
  // Given
  await withProject("sql", ({ target, documentation }) => {
    // When
    const text = readFileSync(join(target, "README.md"), "utf8");
    // Then
    assert.equal(documentation().verdict, "pass");
    assert.deepEqual(
      text.split("\n").filter((line) => line.trim().startsWith("sqlite3 ")),
      [
        "    sqlite3 -batch -bail :memory: -cmd '.read model.sql' < model_test.sql",
      ],
    );
  });
});

it("P54-29 Given a populated SQL fixture, when expanding and reverting the schema, then preserve both writer forms and existing rows", async () => {
  // Given
  const { DatabaseSync } = await import("node:sqlite");
  const { fixture } = await import("../scripts/fixtures.mjs");
  const files = fixture("sql").files;
  const db = new DatabaseSync(":memory:");
  try {
    const sql = files["model.sql"];
    const offset = sql.indexOf(";") + 1;
    db.exec(sql.slice(0, offset));
    db.exec("INSERT INTO seats VALUES(2),(2)");
    const snapshot = () =>
      db
        .prepare("SELECT * FROM seats ORDER BY rowid")
        .all()
        .map((r) => Object.values(r));
    // When
    db.exec(sql.slice(offset));
    db.exec("INSERT INTO seats VALUES (10); INSERT INTO seats(n) VALUES (11)");
    const after = snapshot();
    const states = db
      .prepare("SELECT active FROM seat_status ORDER BY n")
      .all()
      .map((r) => r.active);
    const choices = db
      .prepare("SELECT allowed FROM decisions ORDER BY n")
      .all()
      .map((r) => r.allowed);
    db.exec(files["model_test.sql"]);
    const tested = snapshot();
    db.exec(
      "DROP VIEW decisions; DROP VIEW seat_status; INSERT INTO seats VALUES (12)",
    );
    // Then
    assert.deepEqual(after, [[2], [2], [10], [11]]);
    assert.deepEqual(tested, after);
    assert.deepEqual(states, [1, 1, 1, 1]);
    assert.deepEqual(choices, [1, 1, 1, 0]);
    assert.deepEqual(snapshot(), [...after, [12]]);
  } finally {
    db.close();
  }
});

it("P54-30 Given a SQL boundary defect, when executing the standalone checks, then fail on the exact assertion before reporting success", async () => {
  // Given
  const { DatabaseSync } = await import("node:sqlite");
  const { fixture, boundaryDefect } = await import("../scripts/fixtures.mjs");
  const { files } = fixture("sql");
  const db = new DatabaseSync(":memory:");
  try {
    // When
    db.exec(boundaryDefect(files).broken);
    // Then
    assert.throws(
      () => db.exec(files["model_test.sql"]),
      /CHECK constraint failed: boundary_matches/,
    );
    assert.match(files["model_test.sql"], /OTS tests passed: /);
  } finally {
    db.close();
  }
});

it("P54-31 Given incomplete SQL evidence, when a native worker exits successfully or fails another check, then withhold mutant credit", async () => {
  // Given
  const { fixture } = await import("../scripts/fixtures.mjs");
  const { exercise, expectedFailure } =
    await import("../scripts/probe-fixtures.mjs");
  const spec = fixture("sql");
  const inspection = { profile: "sql", tree: spec.tree, structure: "PASS" };
  for (const stdout of [
    "",
    "OTS tests passed: 3",
    "OTS tests passed: 4\nOTS tests passed: 4",
  ]) {
    // When
    const result = exercise(
      inspection,
      spec,
      () => ({ state: "PASS", stdout }),
      () => {},
    );
    // Then
    assert.equal(result.runtime, "UNKNOWN");
    assert.equal(result.reason, "incomplete-sql-summary");
  }
  assert(!expectedFailure("sql", "CHECK constraint failed: other_matches"));
  assert(
    !expectedFailure("sql", "CHECK constraint failed: boundary_matches_extra"),
  );
});
