import { execFileSync } from "node:child_process";
export function matchesTag(env, commit, now) {
  const { QUALIFIED_COMMIT, QUALIFIED_TAG, GITHUB_REF_NAME, EXPIRES } = env;
  return (
    typeof QUALIFIED_TAG === "string" &&
    QUALIFIED_TAG.length > 0 &&
    QUALIFIED_TAG === GITHUB_REF_NAME &&
    /^[0-9a-f]{40}$/.test(commit) &&
    QUALIFIED_COMMIT === commit &&
    typeof EXPIRES === "string" &&
    /^[1-9][0-9]{9}$/.test(EXPIRES) &&
    Number.isSafeInteger(now) &&
    Number(EXPIRES) > now &&
    Number(EXPIRES) <= now + 30 * 86400
  );
}
if (import.meta.main) {
  const commit = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  if (!matchesTag(process.env, commit, Math.floor(Date.now() / 1000))) {
    console.error("Missing, mismatched or expired tag qualification");
    process.exitCode = 1;
  }
}
