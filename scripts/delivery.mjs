import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  writeFileSync,
  mkdirSync,
  realpathSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { isAbsolute, join } from "node:path";

function subject(message) {
  if (
    typeof message !== "string" ||
    message.length > 65536 ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\uFFFD]/u.test(message)
  )
    throw Error("Invalid message");
  const normalized = message.normalize("NFKC").replace(/\p{Cf}/gu, "");
  if (/co[\s_‐‑‒–—-]*author(?:ed)?[\s_‐‑‒–—-]*by\s*[:=]/iu.test(normalized))
    throw Error("Coauthor trailer");
  const head = message.split(/\r?\n/, 1)[0];
  const match =
    /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(?:\([a-z0-9._/-]+\))?(!)?: (\S.*)$/u.exec(
      head,
    );
  if (
    !match ||
    head.length > 100 ||
    head.trim() !== head ||
    /[\t\u0085]/.test(head) ||
    /[\p{Cf}\p{Zl}\p{Zp}\r]/u.test(head)
  )
    throw Error("Invalid conventional subject");
  return {
    type: match[1],
    breaking: !!match[2] || /^BREAKING[ -]CHANGE: \S/m.test(message),
    head,
  };
}
export function releaseNotes(messages) {
  if (!Array.isArray(messages) || !messages.length || messages.length > 512)
    throw Error("Invalid range");
  const sections = new Map();
  for (const message of messages) {
    const s = subject(message);
    const group = s.breaking
      ? "Breaking changes"
      : s.type === "feat"
        ? "Added"
        : s.type === "fix"
          ? "Fixed"
          : "Changed";
    if (!sections.has(group)) sections.set(group, []);
    sections
      .get(group)
      .push(
        "- " +
          s.head.replace(
            /[^\p{L}\p{N} .,:/-]/gu,
            (x) => "&#" + x.codePointAt(0) + ";",
          ),
      );
  }
  return (
    "# Changelog\n\n" +
    [...sections]
      .map(([title, items]) => "## " + title + "\n\n" + items.join("\n"))
      .join("\n\n") +
    "\n"
  );
}
export function validateTitle(title) {
  if (typeof title !== "string" || /[\r\n]/.test(title))
    throw Error("Missing conventional title");
  subject(title);
}
// The private allowlist constrains declared Git identities. Signing is a separate check.
function author(headers, allow) {
  const lines = headers.split("\n").filter((s) => /^author(?:\s|$)/.test(s));
  const match = lines[0]?.match(
    /^author ([^<>]+) <([^<>\s@]+@[^<>\s@]+)> \d+ [+-]\d{4}$/u,
  );
  if (
    lines.length !== 1 ||
    !match ||
    !match[1].trim() ||
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\uFFFD]/u.test(lines[0])
  )
    throw Error("Malformed author");
  if (allow !== undefined) {
    const id = createHash("sha256")
      .update(match[2].toLowerCase())
      .digest("hex");
    if (!allow.has(id)) throw Error("Unrecognized author");
  }
}
export function authorPolicy(text) {
  if (text === undefined || text === "") return undefined;
  const ids = JSON.parse(text);
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 4096 ||
    ids.some((i) => typeof i !== "string" || !/^[a-f0-9]{64}$/.test(i)) ||
    new Set(ids).size !== ids.length
  )
    throw Error("Invalid author policy");
  return new Set(ids);
}
export function changes(base, head, { afterMerge = false, authors } = {}) {
  const git = (...args) =>
    execFileSync("git", ["--no-replace-objects", ...args], {
      encoding: "utf8",
      maxBuffer: 4194304,
      timeout: 15000,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        PATH: process.env.PATH,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_NO_LAZY_FETCH: "1",
        GIT_TERMINAL_PROMPT: "0",
      },
    });
  if (
    ![base, head].every(
      (x) => typeof x === "string" && /^[a-f0-9]{40}$/.test(x),
    ) ||
    base === head
  )
    throw Error("Invalid range");
  if (
    git("rev-parse", "--is-shallow-repository").trim() !== "false" ||
    [base, head].some((id) => git("cat-file", "-t", id).trim() !== "commit")
  )
    throw Error("Incomplete range");
  if (afterMerge) git("merge-base", "--is-ancestor", base, head);
  else git("merge-base", base, head);
  const ids = git("rev-list", "--max-count=513", base + ".." + head)
    .trim()
    .split("\n");
  if (ids.length > 512) throw Error("Oversized range");
  const messages = ids.map((id) => {
    if (!/^[0-9a-f]{40}$/.test(id)) throw Error("Missing commit");
    const raw = git("cat-file", "commit", id);
    const start = raw.indexOf("\n\n");
    if (start < 0) throw Error("Malformed commit");
    author(raw.slice(0, start), authors);
    return raw.slice(start + 2);
  });
  return { notes: releaseNotes(messages), count: ids.length };
}
export function deliveryBundle(base, head, { notes, count }) {
  const followup =
    "## Follow-up for " +
    head +
    "\n\n- [ ] Reconcile acceptance, documentation and reviewed project context.\n- [ ] Verify release health and rollback readiness.\n- [ ] Where authorized, check minimized logs, traces and metrics after 24 hours. Route confirmed findings to a regression or a new specification.\n";
  return {
    notes,
    followup,
    record: {
      version: 1,
      base,
      head,
      count,
      changelog: createHash("sha256").update(notes).digest("hex"),
      status: "review-required",
      authorized: false,
    },
  };
}
function persistBundle(directory, bundle) {
  if (!isAbsolute(directory) || realpathSync(directory) !== directory)
    throw Error("Unsafe artifact path");
  const dir = join(directory, "ots-delivery");
  mkdirSync(dir, { mode: 0o700 });
  for (const [name, body] of [
    ["CHANGELOG.md", bundle.notes],
    ["FOLLOW-UP.md", bundle.followup],
    ["delivery.json", JSON.stringify(bundle.record, null, 2) + "\n"],
  ]) {
    writeFileSync(join(dir, name), body, { flag: "wx", mode: 0o600 });
  }
}
if (import.meta.main) {
  try {
    const [, , base, head, mode] = process.argv;
    if (process.argv.length !== 5) throw Error();
    const afterMerge = mode === "--after-merge";
    const { notes, count } = changes(base, head, {
      afterMerge,
      authors: authorPolicy(process.env.OTS_AUTHOR_IDS),
    });
    if (
      mode === "--summary" &&
      process.env.GITHUB_EVENT_NAME === "pull_request"
    )
      validateTitle(process.env.OTS_PR_TITLE);
    if (mode === "--check") console.log("Validated commits", count);
    else if (mode === "--changelog")
      writeFileSync("CHANGELOG.md", notes, { flag: "wx" });
    else if (
      (mode === "--summary" || mode === "--after-merge") &&
      process.env.GITHUB_ACTIONS === "true" &&
      process.env.GITHUB_STEP_SUMMARY
    ) {
      const bundle = deliveryBundle(base, head, { notes, count });
      if (afterMerge && process.env.GITHUB_EVENT_NAME === "push")
        persistBundle(process.env.RUNNER_TEMP, bundle);
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        notes + (afterMerge ? "\n" + bundle.followup : ""),
      );
    } else if (mode === "--pr")
      process.stdout.write(
        notes +
          "\n## Review\n\n- [ ] Acceptance and test evidence\n- [ ] Security, observability and recovery\n- [ ] Documentation and release impact\n",
      );
    else throw Error();
  } catch {
    console.error(
      "Review the commit range, authorship policy and output destination.",
    );
    process.exitCode = 1;
  }
}
