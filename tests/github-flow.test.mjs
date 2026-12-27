import { it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  existsSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { draft, readiness } from "../scripts/github-flow.mjs";
import { releaseNotes, authorPolicy } from "../scripts/delivery.mjs";
import { policy } from "../scripts/require-governance.mjs";
import { fixtureProfiles } from "../scripts/fixtures.mjs";
import { workflow } from "../dist/adapters/ci-template.js";

const sha = (value) => createHash("sha256").update(value).digest("hex");
function repo(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "delivery-")));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const env = {
    HOME: root,
    PATH: process.env.PATH,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GITHUB_ACTIONS: "true",
    GITHUB_STEP_SUMMARY: join(root, "summary"),
    RUNNER_TEMP: root,
  };
  const execute = (tool, args, extra = {}) =>
    execFileSync(tool, args, {
      cwd: root,
      env: { ...env, ...extra },
      encoding: "utf8",
      stdio: "pipe",
    }).trim();
  const git = (...args) =>
    execute("git", [
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=test@example.invalid",
      ...args,
    ]);
  const commit = (message) => {
    git("commit", "-qm", message, "--allow-empty");
    return git("rev-parse", "HEAD");
  };
  git("init", "--template=", "-q", "-b", "main");
  const base = commit("Initial commit");
  const run = (mode, extra = {}, from = base) =>
    execute(
      process.execPath,
      [resolve("scripts/delivery.mjs"), from, git("rev-parse", "HEAD"), mode],
      extra,
    );
  return { root, base, commit, run, git };
}
it("P58-01 Given an approved author and commits for every profile, when processing the merged range, then generate a bound changelog and preserve the project file", (t) => {
  // Given
  const { root, base, commit, run } = repo(t);
  const profiles = fixtureProfiles();
  const heads = profiles.map((p) => commit("feat(" + p + "): add example"));
  const opts = {
    GITHUB_EVENT_NAME: "push",
    OTS_AUTHOR_IDS: JSON.stringify([sha("test@example.invalid")]),
  };
  writeFileSync(join(root, "CHANGELOG.md"), "Maintained by the project");
  // When
  run("--after-merge", opts);
  const read = (file) => readFileSync(join(root, "ots-delivery", file), "utf8");
  const record = JSON.parse(read("delivery.json"));
  // Then
  assert.equal(record.head, heads.at(-1));
  assert.equal(record.base, base);
  assert.equal(record.count, 12);
  assert.equal(record.changelog, sha(read("CHANGELOG.md")));
  assert.equal(record.authorized, false);
  assert.match(read("FOLLOW-UP.md"), /documentation/);
  assert(!read("CHANGELOG.md").includes("@"));
  assert.equal(
    readFileSync(join(root, "CHANGELOG.md"), "utf8"),
    "Maintained by the project",
  );
  assert.throws(() => run("--after-merge", opts));
});
it("P58-02 Given hostile titles or unapproved authors, when reviewing the proposed range, then never produce an approved summary", (t) => {
  // Given
  const { commit, run, root } = repo(t);
  commit("fix: preserve display");
  const pull = (title) =>
    run("--summary", {
      GITHUB_EVENT_NAME: "pull_request",
      OTS_PR_TITLE: title,
    });
  // When
  const bad = [
    "no type",
    "fix: name\nother",
    "fix: name\tmore",
    "feat: add Co-Author-By: bot",
  ];
  // Then
  for (const title of bad) assert.throws(() => pull(title));
  assert.throws(() =>
    run("--summary", { OTS_AUTHOR_IDS: JSON.stringify([sha("other")]) }),
  );
  assert.throws(() => authorPolicy("[]"));
  assert(!existsSync(join(root, "summary")));
  pull("fix: preserve display");
  assert.match(readFileSync(join(root, "summary"), "utf8"), /preserve display/);
  assert.throws(() => releaseNotes(["fix: text\n\nCo‑Authored‑By: Other"]));
});
it("P58-03 Given two branches with a common ancestor, when generating merged notes, then reject a divergent range", (t) => {
  // Given
  const { root, base, commit, git, run } = repo(t);
  const prior = commit("docs: previous change");
  git("switch", "-c", "other", base);
  commit("feat: new change");
  // When
  const attempt = () =>
    run("--after-merge", { GITHUB_EVENT_NAME: "push" }, prior);
  // Then
  assert.throws(attempt);
  assert(!existsSync(join(root, "ots-delivery")));
});
const input = {
  repo: "sample/demo",
  base: "main",
  head: "feature/view",
  baseSha: "1".repeat(40),
  headSha: "2".repeat(40),
  title: "feat: show the preview",
};
const range = () => ({ notes: "Reviewed notes" });
it("P58-04 Given a reviewed draft, when the head moves during lookup, then stop before any write", () => {
  // Given
  let moved = false,
    writes = 0;
  const remote = (path, body) => {
    if (body) writes++;
    if (path === "") return { default_branch: "main", full_name: input.repo };
    if (path.startsWith("/branches/"))
      return {
        commit: {
          sha: path.endsWith("main")
            ? input.baseSha
            : moved
              ? "3".repeat(40)
              : input.headSha,
        },
      };
    moved = true;
    return [];
  };
  const preview = draft(input, remote, range);
  moved = false;
  // When
  const submit = () => draft(input, remote, range, preview.pin);
  // Then
  assert.throws(submit, /Changed branch/);
  assert.equal(writes, 0);
  assert.throws(() =>
    draft({ ...input, head: "bad.lock/branch" }, remote, range),
  );
});
function status(patch = {}) {
  const branch = (ref, sha) => ({ ref, sha, repo: { full_name: input.repo } });
  const pr = {
    number: 47,
    base: branch(input.base, input.baseSha),
    head: branch(input.head, input.headSha),
    title: input.title,
    mergeable: true,
    mergeable_state: "clean",
    merge_commit_sha: "3".repeat(40),
    merged: false,
    state: "open",
    draft: false,
    ...patch.pr,
  };
  const base = {
    head_sha: input.baseSha,
    head_branch: "main",
    event: "push",
    conclusion: "success",
    id: 1,
  };
  const run = {
    id: 2,
    event: "pull_request",
    head_sha: input.headSha,
    head_branch: input.head,
    pull_requests: [pr],
    status: "completed",
    conclusion: "success",
    ...patch.run,
  };
  const job = {
    name: policy.name,
    head_sha: input.baseSha,
    id: 10,
    conclusion: "success",
    status: "completed",
  };
  let reads = 0,
    polls = 0;
  const api = (path, body) => {
    assert.equal(body, undefined);
    if (!path) return { default_branch: "main", full_name: input.repo };
    if (path.startsWith("/branches/"))
      return {
        commit: { sha: path.endsWith("main") ? input.baseSha : input.headSha },
      };
    if (path.startsWith("/pulls?")) return [pr];
    if (path === "/pulls/47")
      return ++reads === 1 ? pr : { ...pr, ...patch.after };
    if (path.startsWith("/actions/workflows/"))
      return {
        workflow_runs: path.includes("event=")
          ? [
              { ...run, ...(polls++ ? patch.newer : {}) },
              {
                ...run,
                id: 3,
                pull_requests: [pr],
                status: "completed",
                conclusion: "success",
              },
            ]
          : [base],
      };
    if (path === "/actions/runs/1/jobs") return { jobs: [job] };
    if (path === "/actions/runs/2/jobs")
      return { jobs: [{ ...job, head_sha: input.headSha, ...patch.job }] };
    if (path.startsWith("/commits/"))
      return { check_runs: [{ ...job, app: { id: 15368 } }] };
    if (path.startsWith("/rulesets?")) return [{ name: policy.name, id: 7 }];
    if (path === "/rulesets/7") return { ...policy, id: 7, ...patch.policy };
    if (path === "/rules/branches/main")
      return policy.rules.map((rule) => ({ ...rule, ruleset_id: 7 }));
    throw Error("Unexpected request");
  };
  return readiness(input, api, range);
}
it("P58-05 Given a protected PR, when verifying readiness, then require fresh workflow and job evidence without granting a merge", () => {
  // Given
  const failures = [
    { pr: { draft: true } },
    { pr: { mergeable: false } },
    { after: { merge_commit_sha: "7".repeat(40) } },
    { run: { status: "queued" } },
    { newer: { status: "queued", id: 4 } },
    { newer: { run_attempt: 2 } },
    { run: { head_branch: "other" } },
    { after: { body: "edited" } },
    { job: { status: "in_progress" } },
    { run: { pull_requests: [] } },
    { job: { conclusion: "skipped" } },
    { job: { head_sha: input.baseSha } },
  ];
  // When
  const result = status();
  // Then
  assert(result.pass && !result.authorized);
  for (const patch of failures) assert(!status(patch).pass);
  assert.throws(() => status({ policy: { bypass_actors: [{ id: 1 }] } }));
  assert.equal(
    policy.rules.find((r) => r.type === "pull_request").parameters
      .required_approving_review_count,
    0,
  );
});
it("P58-06 Given a generated workflow, when publishing merged artifacts, then isolate product code and pin the uploader after all required jobs", () => {
  // Given
  const aggregate = workflow.slice(workflow.indexOf("\n  governance:"));
  const gate = aggregate.indexOf('case "$MODE/$STANDARD" in');
  // When
  const artifact = aggregate.indexOf("actions/upload-artifact@");
  // Then
  assert(gate > 0 && artifact > gate);
  assert.match(
    aggregate.slice(0, gate),
    /needs: \[inspection, product, standard\]/,
  );
  assert.match(
    aggregate.slice(gate, artifact),
    /standard\/success\|hardened\/skipped/,
  );
  assert.doesNotMatch(
    workflow.slice(0, workflow.indexOf("\n  governance:")),
    /actions\/upload-artifact@/,
  );
  assert.match(workflow, /actions\/upload-artifact@[a-f0-9]{40}/);
  assert.match(workflow, /OTS_PR_TITLE:/);
  assert.match(workflow, /types: \[.*edited/);
  assert.doesNotMatch(workflow, /contents: write|pull_request_target/);
});
