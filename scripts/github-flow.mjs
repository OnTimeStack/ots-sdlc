// Explicit host operation. No discovery, push, merge or automatic retries.
import { changes, releaseNotes } from "./delivery.mjs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseIntegerMessage } from "../dist/adapters/strict-json.js";
import { z } from "zod";
const ref = z
  .string()
  .max(180)
  .regex(/^[\w-]+(?:[./][\w-]+)*$/)
  .refine((x) => !x.endsWith(".lock") && !x.startsWith("-"));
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
  releaseNotes([p.title]);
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
  if (
    remote("").default_branch !== p.base ||
    branch(p.base) !== p.baseSha ||
    branch(p.head) !== p.headSha
  )
    throw Error("Changed branch");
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
  return { number: result.number, created: existing.length === 0 };
}
if (import.meta.main) {
  try {
    const [, , mode, pin] = process.argv;
    if (
      !(
        (mode === "--preview" && process.argv.length === 3) ||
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
    console.log(JSON.stringify(draft(input, remote, changes, pin)));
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
