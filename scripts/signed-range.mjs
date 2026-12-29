#!/usr/bin/env node
import { releaseNotes } from "./delivery.mjs";
import { createHash, createPublicKey, verify } from "node:crypto";
import { existsSync, readSync } from "node:fs";
import { execFileSync } from "node:child_process";
// The published package ships JavaScript. The GitHub Action runs from source.
const compiled = new URL(
  "../dist/adapters/specialist-proof.js",
  import.meta.url,
);
const { verifySpecialists } = await import(
  existsSync(compiled) ? compiled.href : "../src/adapters/specialist-proof.ts"
);
const oid = /^[a-f0-9]{40}$/;
const inventory = ".ots-artifacts.json";
function requireEvidence(ok) {
  if (!ok) throw Error("Invalid signed change");
}
function decode(data) {
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    data,
  );
}
function manifest(raw, task) {
  const data = JSON.parse(raw);
  const { scope, contract } = data;
  requireEvidence(
    [JSON.stringify(data), JSON.stringify(data, null, 2)].includes(
      raw.trim(),
    ) &&
      data.version === 1 &&
      data.task === task &&
      typeof contract === "string" &&
      Array.isArray(scope) &&
      scope.length &&
      new Set(scope).size === scope.length,
  );
  const units = data.unitContracts === undefined ? [] : data.unitContracts;
  requireEvidence(
    Array.isArray(units) && units.length <= 64 && scope.length <= 4096,
  );
  const files = [
    contract,
    ...units,
    ...scope,
    inventory,
    "docs/" + task + ".json",
  ];
  requireEvidence(new Set(files).size === files.length);
  for (const name of files)
    requireEvidence(
      typeof name === "string" &&
        name.length > 0 &&
        name.length <= 4096 &&
        !name.split("/").some((s) => !s || s === "." || s === "..") &&
        !/[\\\x00-\x1f]/.test(name),
    );
  return data;
}
export function verifyRange({
  cwd,
  base,
  head,
  repository,
  publicKey,
  specialistKey,
  specialistProofs,
}) {
  requireEvidence(
    typeof repository === "string" &&
      /^[1-9][0-9]{0,19}$/.test(repository) &&
      [base, head].every((s) => typeof s === "string" && oid.test(s)) &&
      head !== base &&
      typeof specialistKey === "string" &&
      specialistKey !== publicKey &&
      specialistProofs &&
      typeof specialistProofs === "object" &&
      !Array.isArray(specialistProofs),
  );
  const key = createPublicKey({
    key: Buffer.from(publicKey, "base64"),
    format: "der",
    type: "spki",
  });
  requireEvidence(
    key.asymmetricKeyType === "ed25519" &&
      key.export({ type: "spki", format: "der" }).toString("base64") ===
        publicKey,
  );
  const until = Date.now() + 60000;
  function git(...args) {
    const timeout = until - Date.now();
    requireEvidence(timeout > 0);
    return execFileSync("git", ["--no-replace-objects", ...args], {
      cwd,
      timeout,
      maxBuffer: 12000000,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        PATH: process.env.PATH,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_NO_LAZY_FETCH: "1",
        GIT_TERMINAL_PROMPT: "0",
      },
    });
  }
  function blob(tree, path, optional = false) {
    const entry = decode(git("ls-tree", "-z", tree, "--", ":(literal)" + path));
    if (optional && !entry) return;
    requireEvidence(
      /^100644 blob [0-9a-f]{40}\t/.test(entry) &&
        entry.slice(53) === path + "\0",
    );
    return git("cat-file", "blob", tree + ":" + path);
  }
  requireEvidence(decode(git("cat-file", "-t", base)) === "commit\n");
  const tasks = new Set();
  let cursor = head,
    pending,
    signedSkips = 0,
    signedReviews = 0;
  while (cursor !== base) {
    requireEvidence(signedSkips + signedReviews < 100);
    const commit = decode(git("cat-file", "commit", cursor));
    const headers = commit.split("\n\n", 1)[0].split("\n");
    const tree = headers[0].slice(5);
    const parents = headers.filter((h) => h.startsWith("parent "));
    const parent = parents[0]?.slice(7);
    requireEvidence(
      headers[0] === "tree " + tree &&
        oid.test(tree) &&
        parents.length === 1 &&
        oid.test(parent),
    );
    releaseNotes([commit.slice(commit.indexOf("\n\n") + 2)]);
    const trailers = commit
      .slice(commit.indexOf("\n\n") + 2)
      .split("\n")
      .filter((line) => /^\s*OTS-Review\s*:/i.test(line));
    requireEvidence(
      trailers.length === 1 && commit.trimEnd().endsWith(trailers[0]),
    );
    const [, task, phase, skip, encoded] =
      /^OTS-Review: ([A-Z]{2,10}-[0-9]{2,4}) (baseline|implementation)(-skipped)? ([A-Za-z0-9_-]{86})$/.exec(
        trailers[0],
      ) ?? [];
    requireEvidence(
      task && phase === (pending ? "baseline" : "implementation"),
    );
    const bytes = blob(tree, inventory, true);
    const digest = bytes
      ? createHash("sha256").update(bytes).digest("hex")
      : "";
    const payload = JSON.stringify([
      skip ? "ots-skip-v1" : "ots-review-v1",
      repository,
      task,
      phase,
      parent,
      tree,
      digest,
    ]);
    const sig = Buffer.from(encoded, "base64url");
    requireEvidence(
      sig.toString("base64url") === encoded &&
        verify(null, Buffer.from(payload), key, sig),
    );
    if (skip) signedSkips++;
    else signedReviews++;
    if (!pending) pending = { tree, task, skip, digest };
    else {
      requireEvidence(
        !tasks.has(task) &&
          pending.task === task &&
          pending.skip === skip &&
          pending.digest === digest,
      );
      const spec = manifest(decode(blob(tree, "docs/" + task + ".json")), task);
      for (const path of [spec.contract, ...(spec.unitContracts ?? [])])
        requireEvidence(blob(tree, path).length > 0);
      const names = decode(
        git(
          "diff-tree",
          "--no-ext-diff",
          "--no-renames",
          "--no-textconv",
          "-r",
          "-z",
          "--raw",
          "--no-abbrev",
          "--ignore-submodules=none",
          tree,
          pending.tree,
        ),
      )
        .split("\0")
        .slice(0, -1);
      const allowed = new Set(spec.scope);
      requireEvidence(names.length > 0 && names.length % 2 === 0);
      for (let i = 0; i < names.length; i += 2) {
        requireEvidence(
          /^:(?:100644|100755|000000) (?:100644|100755|000000) [0-9a-f]{40} [0-9a-f]{40} [AMD]$/.test(
            names[i],
          ) && allowed.has(names[i + 1]),
        );
      }
      tasks.add(task);
      pending = undefined;
    }
    cursor = parent;
  }
  requireEvidence(
    !pending &&
      tasks.size > 0 &&
      Object.keys(specialistProofs).length === tasks.size,
  );
  const used = new Set();
  for (const task of tasks) {
    requireEvidence(Object.hasOwn(specialistProofs, task));
    const proof = { ...specialistProofs[task] };
    requireEvidence(
      verifySpecialists(
        specialistKey,
        proof,
        { scope: "range", repository, revision: head, base, task },
        "review",
      ) === true,
    );
    for (const row of JSON.parse(proof.payload).rows)
      for (const digest of [row.context, row.output, row.receipt]) {
        requireEvidence(!used.has(digest));
        used.add(digest);
      }
  }
  return { status: "passed", tasks: tasks.size, signedReviews, signedSkips };
}
export function reportRange(input) {
  try {
    console.log(JSON.stringify(verifyRange(input())));
  } catch {
    console.log(JSON.stringify({ status: "unverified" }));
    process.exitCode = 1;
  }
}
function enrollment() {
  const buffer = Buffer.alloc(512);
  let n = 0;
  while (n < buffer.length) {
    const size = readSync(0, buffer, n, buffer.length - n, null);
    if (!size) break;
    n += size;
  }
  const pem = decode(buffer.subarray(0, n)).replaceAll("\r\n", "\n").trim();
  requireEvidence(
    n < 512 &&
      /^-----BEGIN PUBLIC KEY-----\n[A-Za-z0-9+/=\n]+\n-----END PUBLIC KEY-----$/.test(
        pem,
      ),
  );
  const key = createPublicKey(pem);
  const der = key.export({ format: "der", type: "spki" });
  const publicKey = der.toString("base64");
  requireEvidence(
    key.asymmetricKeyType === "ed25519" &&
      pem.split("\n").slice(1, -1).join("") === publicKey,
  );
  return { publicKey, sha256: createHash("sha256").update(der).digest("hex") };
}
if (
  import.meta.main &&
  process.argv.length === 3 &&
  process.argv[2] === "public-key"
) {
  try {
    console.log(JSON.stringify(enrollment()));
  } catch {
    console.log(JSON.stringify({ status: "unverified" }));
    process.exitCode = 1;
  }
} else if (import.meta.main)
  reportRange(() => {
    requireEvidence(process.argv.length === 5);
    const [repository, base, head] = process.argv.slice(2);
    return {
      cwd: process.cwd(),
      repository,
      base,
      head,
      publicKey: process.env.OTS_REVIEW_PUBLIC_KEY,
      specialistKey: process.env.OTS_SPECIALIST_KEY,
      specialistProofs: JSON.parse(process.env.OTS_SPECIALIST_PROOFS),
    };
  });
