import { Script } from "node:vm";
import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  checks,
  ready,
  workflow,
  inventory,
  safePath,
} from "../scripts/pages.mjs";

const sha = "a".repeat(40);
function policy(id = 123) {
  return [
    { type: "pull_request" },
    ...[
      ["OTS SDLC governance", 15368],
      ["Release check", id],
    ].map(([context, integration_id]) => ({
      type: "required_status_checks",
      parameters: {
        strict_required_status_checks_policy: true,
        required_status_checks: [{ context, integration_id }],
      },
    })),
  ];
}
const required = checks(policy());
function page() {
  return {
    total_count: required.length,
    check_runs: required.map(([name, id]) => ({
      app: { id },
      name,
      status: "completed",
      conclusion: "success",
      head_sha: sha,
    })),
  };
}
it("P69-01 Given split protected rules, when both publishers pass for main, then accept only the matching revision", () => {
  // Given
  const rules = policy().reverse();
  // When
  const accepted = ready(sha, sha, required, rules, page());
  // Then
  assert.equal(accepted, true);
  assert.throws(() => ready("b".repeat(40), sha, required, rules, page()));
});
it("P69-02 Given unauthorized or duplicate evidence, when gating publication, then reject the entire deployment", () => {
  // Given
  for (const change of [
    { app: { id: 99 } },
    { head_sha: "b".repeat(40) },
    { conclusion: "skipped" },
    { conclusion: "failure" },
    { conclusion: "cancelled" },
  ]) {
    const p = page();
    // When
    Object.assign(p.check_runs[1], change);
    // Then
    assert.throws(() => ready(sha, sha, required, policy(), p));
  }
  const duplicate = page();
  duplicate.check_runs.push(duplicate.check_runs[0]);
  assert.throws(() => ready(sha, sha, required, policy(), duplicate));
  duplicate.total_count++;
  assert.throws(() => ready(sha, sha, required, policy(), duplicate));
});
it("P69-03 Given unfinished checks, when the job polls, then withhold success for missing or pending results", () => {
  // Given
  const p = page();
  // When
  p.check_runs[0].status = "in_progress";
  // Then
  assert.equal(ready(sha, sha, required, policy(), p), false);
  assert.equal(
    ready(sha, sha, required, policy(), { check_runs: [], total_count: 0 }),
    false,
  );
});
it("P69-04 Given drift in live rules, when rechecking after the queue, then require a reviewed publisher set", () => {
  // Given
  const relaxed = policy();
  // When
  relaxed[1].parameters.strict_required_status_checks_policy = false;
  // Then
  for (const rules of [
    policy(100),
    policy().slice(1),
    policy().slice(0, 2),
    relaxed,
    policy(null),
    [...policy(), policy()[1]],
  ]) {
    assert.throws(() => ready(sha, sha, required, rules, page()));
  }
});
it("P69-05 Given unsafe paths or expressions, when generating a workflow, then reject injection and hidden files", () => {
  // Given
  const rules = policy();
  // When
  rules[2].parameters.required_status_checks[0].context =
    "$" + "{{ github.token }}";
  // Then
  assert.throws(() => workflow("public", rules));
  for (const root of [
    ".",
    "../public",
    "my/dir",
    "node_modules",
    "public\nrun: bad",
  ])
    assert.throws(() => workflow(root, policy()));
  for (const path of [
    ".env",
    "nested/.git/config",
    "dir/../key",
    ".github/workflows/test.yml",
  ])
    assert.equal(safePath(path), false);
});
it("P69-06 Given a static output directory, when creating deployment jobs, then recheck after serialization without checking out code in the privileged job", () => {
  // Given
  const directory = "web-output";
  // When
  const text = workflow(directory, policy());
  const deploy = text.split("\n  deploy:\n")[1].split("\n  verify:\n")[0];
  // Then
  assert.match(text, /branches: \[main\]/);
  assert.match(text, /OTS_PAGES_ENABLED/);
  assert.match(text, /path: 'web-output'/);
  assert.match(deploy, /needs: package/);
  assert.match(deploy, /cancel-in-progress: false/);
  assert.match(deploy, /await gate\(1\);/);
  assert.doesNotMatch(deploy, /actions\/checkout/);
  assert.equal(text.match(/pages: write/g).length, 1);
  assert.equal(text.match(/id-token: write/g).length, 1);
  for (const line of text.matchAll(/uses: (.*)/g))
    assert.match(line[1], /^actions\/[a-z-]+@[a-f0-9]{40}$/);
  const blocks = [...text.matchAll(/<<'NODE'\n([\s\S]+?)\n          NODE/g)];
  assert.equal(blocks.length, 4);
  for (const [, body] of blocks)
    assert.doesNotThrow(() => new Script("(async()=>{" + body + "})"));
});
it("P69-07 Given a static export, when checking served bytes, then require a complete safe inventory and a deployment URL", async (t) => {
  // Given
  const dir = mkdtempSync(join(tmpdir(), "pages-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  await assert.rejects(inventory(dir, null), /Missing index/);
  writeFileSync(join(dir, "index.html"), "static");
  const fetch = t.mock.method(
    globalThis,
    "fetch",
    async () => new Response("static"),
  );
  // When
  await inventory(dir, "https://example.invalid/app/");
  // Then
  assert.equal(fetch.mock.callCount(), 1);
  await assert.rejects(inventory(dir, ""), /Missing deployment/);
  await assert.rejects(
    inventory(dir, "http://example.invalid"),
    /Invalid Pages/,
  );
  writeFileSync(join(dir, ".env"), "fixture");
  await assert.rejects(inventory(dir, null), /Unsafe/);
});
