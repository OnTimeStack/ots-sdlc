import { it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fixtureProfiles, withFixture } from "../scripts/fixtures.mjs";
import { withProject } from "../scripts/project-rehearsal.mjs";
import * as product from "../scripts/product-tests.mjs";
import { workflow } from "../dist/adapters/ci-template.js";
const sha = "a".repeat(40),
  profiles = fixtureProfiles();
const inventory = Object.fromEntries(
  profiles.map((p) => [
    p,
    [
      p === "js-ts"
        ? "rule.spec.cjs"
        : p === "cpp"
          ? "model_test.cpp"
          : "tests/model",
    ],
  ]),
);
const publisher = (name, id) => ({
  total_count: 1,
  check_runs: [
    {
      name,
      head_sha: sha,
      app: { id },
      conclusion: "success",
      status: "completed",
      output: { summary: "OTS tests passed: 2" },
    },
  ],
});
const plan = (options = {}) =>
  product.executionMatrix(profiles, inventory, sha, {
    apps: { mql5: 112 },
    drivers: ["cpp"],
    lookup: publisher,
    ...options,
  });
it("P67-01 Given every profile in one candidate, when planning product jobs, then isolate the local suites and bind supervised results to the revision", () => {
  // Given
  const expected = [...profiles].sort();
  // When
  const jobs = plan();
  // Then
  assert.deepEqual(jobs.map((j) => j.profile).sort(), expected);
  assert(jobs.every((j) => j.sha === sha && j.minimum === 1));
  assert.equal(jobs.find((j) => j.profile === "mql5").mode, "external");
  assert.equal(jobs.find((j) => j.profile === "cpp").mode, "standalone");
  assert.match(workflow, /fromJSON\(needs.inspection.outputs.jobs\)/);
  assert.match(workflow, /needs: \[inspection, product\]/);
  assert.match(workflow, /test "\$PRODUCT" = success/);
});
it("P67-02 Given missing or stale product evidence for any profile, when validating a protected result, then fail the whole batch", () => {
  // Given
  const apps = Object.fromEntries(profiles.map((p) => [p, 112]));
  // When
  for (const p of profiles) {
    const attempt = (patch) =>
      plan({
        apps,
        drivers: [],
        lookup: (name, id) => {
          const page = publisher(name, id);
          if (name === "OTS native " + p)
            Object.assign(page.check_runs[0], patch);
          return page;
        },
      });
    // Then
    assert.equal(attempt({}).length, 12);
    for (const patch of [
      { output: null },
      { output: { summary: "OTS tests passed: 0" } },
      { head_sha: "b".repeat(40) },
      { conclusion: "skipped" },
    ])
      assert.throws(() => attempt(patch));
    assert.throws(() => plan({ apps, drivers: [], floors: { [p]: 3 } }));
  }
});
it("P67-03 Given a green default test and a failing specification outside default discovery, when the copied worker runs, then require both results without printing their contents", async () => {
  // Given
  await withFixture("js-ts", (dir) => {
    const policy = join(dir, "policy"),
      target = join(dir, "candidate");
    mkdirSync(join(policy, "docs"), { recursive: true });
    mkdirSync(join(policy, ".github/ots-sdlc"), { recursive: true });
    mkdirSync(target);
    const runner = join(policy, ".github/ots-sdlc/product-tests.mjs");
    writeFileSync(runner, readFileSync("scripts/product-tests.mjs"));
    writeFileSync(
      join(policy, "docs/engineering.json"),
      JSON.stringify({ profiles: [{ profile: "js-ts" }] }),
    );
    const entries = ["green.test.cjs", "privacy.spec.cjs"];
    const body = (b) =>
      'const assert=require("node:assert/strict");assert.equal(' +
      b +
      ',true,"private sample");';
    for (const file of entries) writeFileSync(join(target, file), body(true));
    const [job] = product.executionMatrix(
      ["js-ts"],
      { "js-ts": entries },
      sha,
      {},
    );
    const run = () =>
      spawnSync(process.execPath, [runner], {
        cwd: target,
        env: {
          PATH: process.env.PATH,
          HOME: dir,
          GITHUB_SHA: sha,
          OTS_PRODUCT_JOB: JSON.stringify(job),
        },
        encoding: "utf8",
      });
    // When
    const ok = run();
    writeFileSync(join(target, entries[1]), body(false));
    const red = run();
    // Then
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /"passed":2/);
    assert.equal(red.status, 1);
    assert(!/private sample/.test(red.stdout + red.stderr));
  });
});
it("P67-04 Given a smaller native run than the protected floor, when reading each local format, then reject partial test credit", () => {
  // Given
  const formats = {
    "js-ts":
      "# tests 1\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0",
    python: "1 passed in 0.1s",
    go: '{"Action":"pass","Test":"TestRule"}',
    rust: "test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out",
    java: "Tests run: 1, Failures: 0, Errors: 0, Skipped: 0",
    csharp: "Passed! - Failed: 0, Passed: 1, Skipped: 0, Total: 1",
    dart: "00:00 +1: All tests passed!",
    c: "100% tests passed, 0 tests failed out of 1",
    sql: "Files=1, Tests=1\nResult: PASS",
    terraform: "Success! 1 passed, 0 failed.",
  };
  formats.cpp = formats.c;
  // When
  for (const [profile, stdout] of Object.entries(formats)) {
    const job = {
      profile,
      mode: "native",
      sha,
      minimum: 1,
      entries: profile === "js-ts" ? ["model.test.js"] : [],
    };
    const run = () => ({ status: 0, stdout });
    // Then
    assert.equal(product.runJob(job, sha, run).passed, 1);
    assert.throws(() => product.runJob({ ...job, minimum: 2 }, sha, run));
    assert.throws(() => product.runJob(job, "b".repeat(40), run));
  }
  assert.equal(Object.keys(formats).length, 11);
});
it("P67-05 Given overlapping or incomplete routes, when building the matrix, then reject ambiguous execution before starting product code", () => {
  // Given
  const invalid = [
    { drivers: ["python", "cpp"] },
    { drivers: [] },
    { apps: {} },
    { drivers: ["cpp", "cpp"] },
    { drivers: ["mql5"] },
    { floors: { other: 2 } },
    { floors: { go: 0 } },
  ];
  // When
  const build = (options) => plan(options);
  // Then
  for (const options of invalid) assert.throws(() => build(options));
  for (const entries of [
    [],
    ["../extra.cjs"],
    ["a.js", "a.js"],
    ["--help"],
    ["mock.*.js"],
  ])
    assert.throws(() =>
      product.executionMatrix(["js-ts"], { "js-ts": entries }, sha, {}),
    );
});
it("P67-06 Given generated governance on each supported project, when the trusted inspector exports test paths, then plan a matching executable route without granting execution credit", async () => {
  // Given
  const drivers = ["c", "cpp", "python", "dart", "java", "csharp", "sql"];
  // When
  for (const p of profiles)
    await withProject(p, ({ home, base, target }) => {
      const out = join(home, "out");
      const result = spawnSync(
        process.execPath,
        [join(base, ".github/ots-sdlc/adapters/ci-runner.js"), "--inventory"],
        {
          cwd: target,
          env: { HOME: home, GITHUB_OUTPUT: out },
          encoding: "utf8",
        },
      );
      // Then
      assert.equal(result.status, 0, p + result.stdout);
      assert.equal(JSON.parse(result.stdout).execution, "unverified");
      const raw = readFileSync(out, "utf8");
      assert.match(raw, /^inventory=/);
      const files = JSON.parse(raw.slice("inventory=".length));
      const [job] = product.executionMatrix([p], files, sha, {
        apps: p === "mql5" ? { mql5: 112 } : {},
        drivers: drivers.filter((n) => n === p),
        lookup: publisher,
      });
      assert.equal(job.profile, p);
      assert.equal(job.minimum, 1);
      assert.equal(readFileSync(join(target, files[p][0])).length > 0, true);
    });
});
