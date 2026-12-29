import { readFileSync } from "node:fs";
import { reportRange } from "./signed-range.mjs";

reportRange(() => {
  const env = process.env;
  if (
    env.GITHUB_ACTIONS !== "true" ||
    env.GITHUB_EVENT_NAME !== "pull_request" ||
    !env.GITHUB_WORKSPACE
  )
    throw Error();
  const { pull_request: pr } = JSON.parse(
    readFileSync(env.GITHUB_EVENT_PATH, "utf8"),
  );
  if (String(pr.base.repo.id) !== env.GITHUB_REPOSITORY_ID) throw Error();
  return {
    cwd: env.GITHUB_WORKSPACE,
    base: pr.base.sha,
    head: pr.head.sha,
    repository: env.GITHUB_REPOSITORY_ID,
    publicKey: env["INPUT_PUBLIC-KEY"],
    specialistKey: env["INPUT_SPECIALIST-KEY"],
    specialistProofs: JSON.parse(env["INPUT_SPECIALIST-PROOFS"]),
  };
});
