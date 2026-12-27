// Explicit host integration. Never run on discovery or from a proposed tree.
import { execFileSync } from "node:child_process";
const name = "OTS SDLC governance";
const integration = 15368; // GitHub Actions on github.com
const required = { context: name, integration_id: integration };
export const policy = {
  name,
  target: "branch",
  enforcement: "active",
  bypass_actors: [],
  conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
  rules: [
    {
      type: "pull_request",
      parameters: {
        allowed_merge_methods: ["squash", "rebase"],
        dismiss_stale_reviews_on_push: true,
        require_code_owner_review: false,
        require_last_push_approval: false,
        required_approving_review_count: 0,
        required_review_thread_resolution: true,
      },
    },
    {
      type: "required_status_checks",
      parameters: {
        strict_required_status_checks_policy: true,
        do_not_enforce_on_create: false,
        required_status_checks: [required],
      },
    },
  ],
};
function matches(rule) {
  return (
    rule.type === "required_status_checks" &&
    rule.parameters.strict_required_status_checks_policy === true &&
    rule.parameters.required_status_checks.some(
      (check) => check.context === name && check.integration_id === integration,
    )
  );
}
export function protect(api, apply) {
  const branch = api("").default_branch;
  const ref = "/branches/" + encodeURIComponent(branch);
  const sha = api(ref).commit.sha;
  if (!/^[0-9a-f]{40}$/.test(sha)) throw Error("invalid-head");
  const runs = api(
    "/actions/workflows/ots-governance.yml/runs?head_sha=" +
      sha +
      "&per_page=100",
  ).workflow_runs;
  const run = runs.find(
    (r) =>
      r.head_sha === sha &&
      r.head_branch === branch &&
      ["push", "workflow_dispatch"].includes(r.event),
  );
  if (!run || run.conclusion !== "success" || !Number.isSafeInteger(run.id))
    throw Error("successful-default-branch-run-required");
  const jobs = api("/actions/runs/" + run.id + "/jobs").jobs;
  const job = jobs.find(
    (j) => j.name === name && j.conclusion === "success" && j.head_sha === sha,
  );
  if (
    !job ||
    !Number.isSafeInteger(job.id) ||
    jobs.filter((j) => j.name === name).length !== 1
  )
    throw Error("successful-job-required");
  const checks = api("/commits/" + sha + "/check-runs?per_page=100").check_runs;
  if (
    checks.filter((c) => c.name === name).length !== 1 ||
    !checks.some(
      (c) =>
        c.name === name &&
        c.head_sha === sha &&
        c.status === "completed" &&
        c.app?.id === integration &&
        c.conclusion === "success" &&
        c.id === job.id,
    )
  )
    throw Error("actions-binding-required");
  const rules = api("/rulesets?includes_parents=false&per_page=100");
  const owned = rules.filter((r) => r.name === name);
  if (owned.length > 1 || rules.length >= 100)
    throw Error("ambiguous-rulesets");
  let id = owned[0]?.id;
  if (!id) {
    if (!apply) throw Error("protection-missing");
    if (api(ref).commit.sha !== sha) throw Error("head-moved");
    id = api("/rulesets", policy).id;
  }
  if (!Number.isSafeInteger(id) || id <= 0) throw Error("invalid-rule-id");
  // Only repository-owned rules that also apply to this branch can contribute.
  const active = api("/rules/branches/" + encodeURIComponent(branch));
  const verified = (ruleId, predicate) => {
    if (
      !Number.isSafeInteger(ruleId) ||
      ruleId <= 0 ||
      !active.some((r) => r.ruleset_id === ruleId && predicate(r))
    )
      return false;
    const saved = ruleId === id ? primary : api("/rulesets/" + ruleId);
    return (
      saved.id === ruleId &&
      saved.enforcement === "active" &&
      saved.target === "branch" &&
      Array.isArray(saved.bypass_actors) &&
      saved.bypass_actors.length === 0 &&
      saved.rules.some(predicate)
    );
  };
  const primary = api("/rulesets/" + id);
  const isPR = (rule) => rule.type === "pull_request";
  if (
    !verified(id, matches) ||
    !(
      verified(id, isPR) ||
      rules.some((r) => r.id !== id && verified(r.id, isPR))
    )
  )
    throw Error("review-existing-ruleset");
  if (api(ref).commit.sha !== sha || api("").default_branch !== branch)
    throw Error("protection-not-confirmed");
  return { pass: true, branch, sha, check: name, ruleset: id, run: run.id };
}
if (import.meta.main) {
  const [, , mode, repo] = process.argv;
  const errors = new Set([
    "invalid-head",
    "successful-default-branch-run-required",
    "successful-job-required",
    "actions-binding-required",
    "ambiguous-rulesets",
    "protection-missing",
    "head-moved",
    "invalid-rule-id",
    "review-existing-ruleset",
    "protection-not-confirmed",
  ]);
  try {
    if (
      process.argv.length !== 4 ||
      !["--status", "--apply"].includes(mode) ||
      !/^[-\w]+\/[\w-][\w.-]*$/.test(repo)
    )
      throw Error();
    const api = (path, body) =>
      JSON.parse(
        execFileSync(
          "gh",
          [
            "api",
            "--hostname",
            "github.com",
            "repos/" + repo + path,
            ...(body ? ["--method", "POST", "--input", "-"] : []),
          ],
          {
            encoding: "utf8",
            input: body ? JSON.stringify(body) : "",
            timeout: 30000,
            stdio: ["pipe", "pipe", "pipe"],
          },
        ),
      );
    console.log(
      JSON.stringify({ ...protect(api, mode === "--apply"), repository: repo }),
    );
  } catch (error) {
    console.log(
      JSON.stringify({
        pass: false,
        reason: errors.has(error.message)
          ? error.message
          : "check-arguments-access-or-provider",
      }),
    );
    process.exitCode = 2;
  }
}
