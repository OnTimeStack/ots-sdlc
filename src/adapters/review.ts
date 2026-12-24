import { createHash } from "node:crypto";
import {
  readdirSync,
  lstatSync,
  realpathSync,
  openSync,
  closeSync,
  fstatSync,
  readSync,
  constants,
} from "node:fs";
import { join } from "node:path";
import { reviewSchema } from "../domain/review.js";
import { review, type ReviewAuthority } from "../application/review.js";
const hash = (v: string | Buffer) =>
  createHash("sha256").update(v).digest("hex");
// Inventory only. Never import source, load configuration, follow links or invoke repository tools.
export function inventoryReview(root: string, maximum = 512) {
  if (
    !Number.isSafeInteger(maximum) ||
    maximum < 1 ||
    maximum > 4096 ||
    realpathSync(root) !== root
  )
    throw Error("Invalid review root");
  const files: { location: string; digest: string }[] = [];
  let excluded = 0,
    unresolved = 0,
    bytes = 0;
  function walk(dir: string, depth: number) {
    if (depth > 32 || realpathSync(dir) !== dir) {
      unresolved++;
      return;
    }
    for (const name of readdirSync(dir).sort()) {
      if (name === ".git") continue;
      const path = join(dir, name);
      if (
        name.startsWith(".") ||
        ["node_modules", "vendor", "dist", "coverage"].includes(name)
      ) {
        excluded++;
        continue;
      }
      if (files.length >= maximum) {
        unresolved++;
        continue;
      }
      const meta = lstatSync(path);
      if (meta.isDirectory()) {
        walk(path, depth + 1);
        continue;
      }
      if (
        !meta.isFile() ||
        meta.nlink !== 1 ||
        !/[.](?:ts|js|mjs|tsx|jsx|py|dart|md|json)$/.test(name) ||
        meta.size > 524288 ||
        bytes + meta.size > 8000000 ||
        realpathSync(path) !== path
      ) {
        excluded++;
        continue;
      }
      const fd = openSync(
        path,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const current = fstatSync(fd);
        if (
          current.ino !== meta.ino ||
          current.dev !== meta.dev ||
          !current.isFile() ||
          current.nlink !== 1
        )
          throw Error();
        const data = Buffer.alloc(meta.size);
        if (
          readSync(fd, data, 0, data.length, 0) !== data.length ||
          fstatSync(fd).mtimeMs !== meta.mtimeMs
        )
          throw Error();
        bytes += data.length;
        files.push({
          location: hash(path.slice(root.length + 1)),
          digest: hash(data),
        });
      } finally {
        closeSync(fd);
      }
    }
  }
  walk(root, 0);
  return {
    files,
    revision: hash(JSON.stringify(files)),
    visited: files.length,
    total: files.length + excluded + unresolved,
    excluded,
    unresolved,
    externalAction: false,
  };
}
export function frozenReview(input: unknown) {
  const s = reviewSchema.parse(input);
  const bytes = JSON.stringify(s);
  const fingerprint = hash(bytes);
  return Object.freeze({
    fingerprint,
    run: (attest?: ReviewAuthority) => review(JSON.parse(bytes), attest),
  });
}

// Require independently supplied evidence for every examined file. Reading bytes alone
// never counts as reviewing behavior. Hash comparisons also catch drift across collection.
export function reviewRepository(
  root: string,
  input: unknown,
  attest?: ReviewAuthority,
) {
  const s = reviewSchema.parse(input);
  const inventory = inventoryReview(root);
  if (s.scope !== "repository" || s.revision !== inventory.revision)
    throw Error("Stale repository");
  const locations = new Set(inventory.files.map((f) => f.location));
  const tested = new Set(s.probes.map((p) => p.location));
  if ([...tested].some((k) => !locations.has(k))) throw Error("Unknown target");
  const result = review(
    {
      ...s,
      total: inventory.total,
      visited: tested.size,
      excluded: inventory.excluded,
      unresolved: inventory.unresolved,
    },
    attest,
  );
  const after = inventoryReview(root);
  if (JSON.stringify(after) !== JSON.stringify(inventory))
    throw Error("Repository changed");
  return result;
}
