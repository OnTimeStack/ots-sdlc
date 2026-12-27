import { generateKeyPairSync, sign } from "node:crypto";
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
  assert.match(workflow, /needs: \[inspection, product, standard\]/);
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

it("P67-07 Given every profile, when selecting a protected mode, then require a single route and a supervised MQL5 result", () => {
  // Given
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const repository = "demo/fixture";
  const signature = sign(
    null,
    Buffer.from(
      JSON.stringify(["ots-mql5-v1", repository, sha, 4, "1".repeat(64)]),
    ),
    privateKey,
  ).toString("base64");
  const options = {
    mode: "standard",
    repository,
    supervisorKey: publicKey.export({ format: "pem", type: "spki" }),
    drivers: ["cpp"],
    supervised: {
      signature,
      sha,
      profile: "mql5",
      passed: 4,
      receipt: "1".repeat(64),
    },
  };
  // When
  const run = (patch) =>
    product.executionMatrix(profiles, inventory, sha, { ...options, ...patch });
  const jobs = run({});
  // Then
  assert.equal(jobs.length, 12);
  assert.equal(jobs.find((j) => j.profile === "mql5").mode, "supervised");
  assert(jobs.every((j) => j.standard && j.sha === sha));
  for (const patch of [
    { mode: "Standard" },
    { mode: "unknown" },
    { mode: "hardened" },
    { apps: { python: 17 } },
    { supervised: null },
    { repository: "other/fixture" },
    { supervised: { ...options.supervised, passed: 5 } },
    { supervisorKey: undefined },
    { supervised: { ...options.supervised, sha: "0".repeat(40) } },
    { floors: { mql5: 5 } },
  ])
    assert.throws(() => run(patch));
  assert.throws(() =>
    product.executionMatrix(["python"], { python: ["test_model.py"] }, sha, {
      mode: "standard",
      supervised: options.supervised,
    }),
  );
});

import { assess } from "../scripts/standard.mjs";
function sample(profile) {
  const scope = {
    profile,
    sha,
    repository: "demo/fixture",
    run: "run-1",
    ...(profile === "mql5" ? { receipt: "b".repeat(64) } : {}),
  };
  const unit = ["mql5", "sql", "terraform"].includes(profile)
    ? "scenarios"
    : profile === "go"
      ? "statements"
      : "lines";
  const floor = { minimum: 4, bps: 10000 };
  const asvs = ["v5.0.0-3.6.1"];
  const limits = {
    unit,
    asvs,
    coverage: floor,
    mutation: floor,
    complexity: 6,
    p95Us: 100,
    samples: 20,
    security: { secrets: 2, dependencies: 1, static: 4, behavior: 2 },
  };
  const result = {
    scope: { ...scope },
    quality: {
      unit,
      coverage: { hit: 4, total: 4 },
      mutation: { hit: 4, total: 4 },
      complexity: 6,
      cycles: 0,
      durationsUs: Array(20).fill(100),
      baseline: "pass",
      restored: "pass",
    },
    security: { asvs: [...asvs] },
  };
  for (const [key, checked] of Object.entries(limits.security))
    result.security[key] = { checked, status: "pass", findings: 0 };
  return { scope, limits, result };
}
it("P67-08 Given both governance modes on each stack, when an observation is incomplete or stale, then withhold the result", () => {
  // Given
  for (const profile of profiles) {
    const { scope, limits, result } = sample(profile);
    // When
    const validate = (data) => assess(scope, limits, data);
    // Then
    assert.equal(validate(result).mode, "standard");
    for (const change of [
      (x) => (x.scope.sha = "e".repeat(40)),
      (x) => (x.scope.repository = "other/fixture"),
      (x) => (x.scope.run = "run-2"),
      (x) => (x.scope.profile = "other"),
      (x) => (x.scope.receipt = "c".repeat(64)),
      (x) => x.quality.coverage.hit--,
      (x) => x.quality.mutation.total++,
      (x) => x.quality.cycles++,
      (x) => x.quality.complexity++,
      (x) => x.quality.durationsUs.fill(101),
      (x) => x.quality.durationsUs.pop(),
      (x) => (x.quality.restored = "fail"),
      (x) => (x.security.asvs = []),
      (x) => (x.quality.unit = "unmapped"),
    ]) {
      const x = structuredClone(result);
      change(x);
      assert.throws(() => validate(x));
    }
    for (const key of Object.keys(limits.security)) {
      for (const patch of [
        { status: "skipped" },
        { checked: 0 },
        { findings: 1 },
      ]) {
        const x = structuredClone(result);
        Object.assign(x.security[key], patch);
        assert.throws(() => validate(x));
      }
    }
    for (const verify of [product.securityChecks, product.qualityChecks]) {
      assert.deepEqual(verify([profile], 24, sha, publisher), [profile]);
      assert.throws(() => verify([profile], 15368, sha, publisher));
      assert.throws(() =>
        verify([profile], 24, sha, (n, id) => {
          const page = publisher(n, id);
          page.total_count++;
          return page;
        }),
      );
    }
  }
});
it("P67-09 Given an owner scoped app, when the owner changes, then reject cross-account checks even with matching names", () => {
  // Given
  const page = publisher("OTS security js-ts", 77);
  page.check_runs[0].app.owner = { id: 74, login: "owner" };
  // When
  const read = (owner, id) => product.ownerPublisher(page, owner, id);
  // Then
  assert.equal(read("Owner", "74"), page);
  for (const [owner, id] of [
    ["other", "74"],
    ["owner", "75"],
    ["owner", undefined],
  ])
    assert.throws(() => read(owner, id));
  delete page.check_runs[0].app.owner;
  assert.throws(() => read("owner", "74"));
});
it("P67-10 Given an aggregate gate, when a worker fails or skips, then accept only the selected set of successful jobs", (t) => {
  // Given
  if (process.platform === "win32")
    return t.diagnostic("Shell assertions run on the Linux governance worker");
  const gate = workflow
    .split("Require all inspections and the selected evidence route")[1]
    .split("run: |")[1]
    .split("      - name:")[0];
  // When
  for (const MODE of ["standard", "hardened", "", "invalid"])
    for (const STANDARD of ["success", "skipped", "failure", "cancelled"])
      for (const PRODUCT of ["success", "failure"])
        for (const INSPECTION of ["success", "skipped"]) {
          const r = spawnSync("/bin/sh", ["-c", gate], {
            env: { MODE, STANDARD, INSPECTION, PRODUCT },
          });
          // Then
          assert.equal(
            r.status === 0,
            PRODUCT === "success" &&
              INSPECTION === "success" &&
              ["standard/success", "hardened/skipped"].includes(
                MODE + "/" + STANDARD,
              ),
          );
        }
});

import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { measure } from "../scripts/standard.mjs";
it("P67-11 Given separate base and candidate commits, when running a Standard adapter, then bind the checked out files and reject altered inputs", (t) => {
  // Given
  const root = realpathSync(mkdtempSync(join(tmpdir(), "protected-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const base = join(root, "policy"),
    site = join(root, "candidate");
  const git = (cwd, ...args) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Sample",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "commit.gpgSign=false",
        "-c",
        "core.autocrlf=false",
        ...args,
      ],
      { cwd, encoding: "utf8" },
    ).trim();
  mkdirSync(base);
  git(base, "init", "--template=", "-q", "-b", "main");
  const dir = ".github/ots-standard";
  mkdirSync(join(base, dir), { recursive: true });
  for (const p of profiles) {
    const { limits, result } = sample(p);
    writeFileSync(join(base, dir, p + ".json"), JSON.stringify(limits));
    writeFileSync(
      join(base, dir, p + ".mjs"),
      'import {readFileSync} from "node:fs"; const scope=JSON.parse(readFileSync(0)); if(process.env.GH_TOKEN || scope.profile!=="' +
        p +
        '") process.exit(1);console.log(JSON.stringify({...' +
        JSON.stringify(result) +
        ",scope}));",
    );
  }
  git(base, "add", ".");
  git(base, "commit", "-qm", "test: freeze controls");
  git(base, "worktree", "add", "-q", "--detach", site, "HEAD");
  git(site, "commit", "-qm", "test: candidate", "--allow-empty");
  const env = {
    PATH: process.env.PATH,
    HOME: root,
    GH_TOKEN: "synthetic",
    GITHUB_REPOSITORY: "demo/fixture",
    OTS_BASE_SHA: git(base, "rev-parse", "HEAD"),
    GITHUB_SHA: git(site, "rev-parse", "HEAD"),
  };
  // When
  const invoke = (profile) =>
    measure(
      base,
      site,
      {
        standard: true,
        profile,
        sha: env.GITHUB_SHA,
        ...(profile === "mql5" ? { receipt: "b".repeat(64) } : {}),
      },
      env,
    );
  // Then
  for (const p of profiles) assert.equal(invoke(p).profile, p);
  writeFileSync(join(site, dir, "python.mjs"), "process.exit(0)");
  assert.throws(() => invoke("python"));
  git(site, "commit", "-qam", "test: replace adapter");
  assert.throws(() => invoke("js-ts"));
  env.GITHUB_SHA = git(site, "rev-parse", "HEAD");
  assert.throws(() => invoke("python"));
  assert.throws(() => invoke("../js-ts"));
});

it("P67-12 Given a custom suite on the reviewed base, when checking the adapter pin, then reject drift or an incomplete run", async () => {
  // Given
  const { createHash } = await import("node:crypto");
  const body = "synthetic reviewed suite";
  const pin = createHash("sha256").update(body).digest("hex");
  const job = {
    profile: "js-ts",
    sha,
    mode: "native",
    standard: true,
    minimum: 2,
    entries: ["first.test.js", "second.test.js"],
  };
  const run = () => ({ status: 0, stdout: "OTS tests passed: 2" });
  // When
  const execute = (patch = {}, text = body, worker = run) =>
    product.reviewedSuite(
      { ...job, ...patch },
      sha,
      pin,
      "suite.mjs",
      Buffer.from(text),
      worker,
    );
  // Then
  assert.equal(execute().passed, 2);
  assert.throws(() => execute({}, "changed"));
  assert.throws(() => execute({ sha: "b".repeat(40) }));
  assert.throws(() => execute({ mode: "external" }));
  assert.throws(() => execute({ profile: "mql5" }));
  assert.throws(() => execute({ standard: false }));
  assert.throws(() => execute({ minimum: 3 }));
  assert.throws(() =>
    execute({}, body, () => ({ status: 1, stdout: "OTS tests passed: 3" })),
  );
});
