// Explicit host operation. No discovery, push, merge or automatic retries.
import { changes, validateTitle, authorPolicy } from "./delivery.mjs";
import { protect } from "./require-governance.mjs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseIntegerMessage } from "../dist/adapters/strict-json.js";
import { z } from "zod";
const ref = z
  .string()
  .max(180)
  .regex(/^[\w-]+(?:[./][\w-]+)*$/)
  .refine(
    (x) =>
      !x.split("/").some((part) => part.endsWith(".lock")) &&
      !x.startsWith("-") &&
      x !== "HEAD",
  );
const sha = z.string().regex(/^[0-9a-f]{40}$/);
const policy = z.strictObject({
  repo: z.string().regex(/^[\w-]+\/[\w-][\w.-]*$/),
  base: ref,
  head: ref,
  baseSha: sha,
  headSha: sha,
  title: z
    .string()
    .max(100)
    .regex(/^[^\r\n]+$/),
});
export function draft(input, remote, range = changes, approved) {
  const p = policy.parse(input);
  validateTitle(p.title);
  if (p.base === p.head || p.baseSha === p.headSha)
    throw Error("Use a separate branch");
  const { notes } = range(p.baseSha, p.headSha);
  const body = {
    title: p.title,
    head: p.head,
    base: p.base,
    draft: true,
    body:
      notes +
      "\n## Review\n\n- [ ] Acceptance and test evidence\n- [ ] Security and operational risk\n- [ ] Documentation and recovery\n",
  };
  if (body.body.length > 60000) throw Error("Review scope");
  const pin = createHash("sha256")
    .update(JSON.stringify([p, body]))
    .digest("hex");
  if (approved !== undefined && approved !== pin) throw Error("Stale approval");
  const branch = (name) =>
    remote("/branches/" + encodeURIComponent(name)).commit.sha;
  function recheck() {
    const target = remote("");
    if (
      target.full_name !== p.repo ||
      target.default_branch !== p.base ||
      branch(p.base) !== p.baseSha ||
      branch(p.head) !== p.headSha
    )
      throw Error("Changed branch");
  }
  recheck();
  const existing = remote(
    "/pulls?" +
      new URLSearchParams({
        state: "open",
        base: p.base,
        head: p.repo.split("/")[0] + ":" + p.head,
      }),
  );
  if (!Array.isArray(existing) || existing.length > 1)
    throw Error("Ambiguous target");
  if (!existing.length && approved === undefined)
    return { preview: body, pin, created: false };
  if (existing.length === 1 && !existing[0]) throw Error("Invalid response");
  if (!existing.length) recheck();
  const result = existing.length ? existing[0] : remote("/pulls", body);
  if (
    !Number.isSafeInteger(result.number) ||
    result.number < 1 ||
    result.state !== "open" ||
    result.head?.repo?.full_name !== p.repo ||
    result.base?.repo?.full_name !== p.repo ||
    result.head.ref !== p.head ||
    result.base.ref !== p.base ||
    (!existing.length &&
      (result.draft !== true ||
        result.title !== p.title ||
        result.body !== body.body)) ||
    result.head.sha !== p.headSha ||
    result.base.sha !== p.baseSha
  )
    throw Error("Reconcile before retry");
  return {
    number: result.number,
    created: existing.length === 0,
    matchesPreview: result.title === body.title && result.body === body.body,
  };
}
// Read-only evidence for a single PR. Never grant merge or change review settings.
export function readiness(input, remote, range = changes) {
  const p = policy.parse(input);
  const hold = (reason) => ({
    pass: false,
    blockers: [reason],
    authorized: false,
  });
  const request = draft(p, remote, range);
  if (!request.number) return hold("pull-request-missing");
  const protection = protect(remote, false);
  if (protection.branch !== p.base || protection.sha !== p.baseSha)
    return hold("stale-protection");
  const read = () => remote("/pulls/" + request.number);
  const matches = (pr) =>
    pr.number === request.number &&
    pr.state === "open" &&
    pr.draft === false &&
    pr.merged === false &&
    pr.title === p.title &&
    pr.head?.repo?.full_name === p.repo &&
    pr.base?.repo?.full_name === p.repo &&
    pr.head.ref === p.head &&
    pr.base.ref === p.base &&
    pr.head.sha === p.headSha &&
    pr.base.sha === p.baseSha &&
    pr.mergeable === true &&
    pr.mergeable_state === "clean" &&
    sha.safeParse(pr.merge_commit_sha).success;
  const pr = read();
  if (!matches(pr)) return hold("pull-request-not-ready");
  const latest = () =>
    remote(
      "/actions/workflows/ots-governance.yml/runs?" +
        new URLSearchParams({
          event: "pull_request",
          head_sha: p.headSha,
          per_page: "100",
        }),
    ).workflow_runs[0];
  const run = latest();
  const current = (r) =>
    r &&
    r.head_sha === p.headSha &&
    r.head_branch === p.head &&
    r.event === "pull_request" &&
    r.pull_requests?.some(
      (entry) =>
        entry.number === pr.number &&
        entry.head.sha === p.headSha &&
        entry.base.sha === p.baseSha,
    );
  if (
    !current(run) ||
    run.status !== "completed" ||
    run.conclusion !== "success" ||
    !Number.isSafeInteger(run.id) ||
    run.id <= 0
  )
    return hold("missing-governance-run");
  const jobs = remote("/actions/runs/" + run.id + "/jobs").jobs.filter(
    (j) => j.name === "OTS SDLC governance",
  );
  if (
    jobs.length !== 1 ||
    !Number.isSafeInteger(jobs[0].id) ||
    jobs[0].id <= 0 ||
    jobs[0].status !== "completed" ||
    jobs[0].head_sha !== p.headSha ||
    jobs[0].conclusion !== "success"
  )
    return hold("missing-governance-job");
  const after = read();
  const confirmed = latest();
  if (
    !current(confirmed) ||
    confirmed.id !== run.id ||
    confirmed.run_attempt !== run.run_attempt ||
    confirmed.status !== "completed" ||
    confirmed.conclusion !== "success"
  )
    return hold("changed-run");
  if (
    !matches(after) ||
    pr.body !== after.body ||
    pr.merge_commit_sha !== after.merge_commit_sha
  )
    return hold("changed-pull-request");
  return {
    pass: true,
    number: pr.number,
    run: run.id,
    revision: p.headSha,
    authorized: false,
  };
}
if (import.meta.main) {
  try {
    const [, , mode, pin] = process.argv;
    if (
      !(
        (["--preview", "--status"].includes(mode) &&
          process.argv.length === 3) ||
        (mode === "--open" && process.argv.length === 4 && sha256(pin))
      )
    )
      throw Error();
    const input = policy.parse(parseIntegerMessage(readFileSync(0, "utf8")));
    const remote = (path, body) =>
      JSON.parse(
        execFileSync(
          "gh",
          [
            "api",
            "--hostname",
            "github.com",
            "repos/" + input.repo + path,
            ...(body ? ["--method", "POST", "--input", "-"] : []),
          ],
          {
            input: body ? JSON.stringify(body) : "",
            timeout: 30000,
            maxBuffer: 4194304,
            stdio: ["pipe", "pipe", "pipe"],
            encoding: "utf8",
          },
        ),
      );
    const range = (base, head) =>
      changes(base, head, {
        authors: authorPolicy(process.env.OTS_AUTHOR_IDS),
      });
    const result =
      mode === "--status"
        ? readiness(input, remote, range)
        : draft(input, remote, range, pin);
    console.log(JSON.stringify(result));
    if (result.pass === false) process.exitCode = 2;
  } catch {
    console.error(
      "Check branch, authority, remote state and existing requests before retrying.",
    );
    process.exitCode = 2;
  }
}
function sha256(x) {
  return /^[a-f0-9]{64}$/.test(x);
}
