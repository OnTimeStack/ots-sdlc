import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { digest } from "../domain/workflow.js";
import { restricted } from "./local.js";
const artifact = z.object({ artifact: digest });
const manifest = z.object({
  candidate: digest,
  pages: z
    .array(z.object({ runs: z.array(artifact).length(6) }))
    .min(1)
    .max(100),
  screenReader: artifact,
  readerSessions: z.array(artifact).max(64).optional(),
});
// Verify protected originals even after the watcher exits.
export function checkBrowserArchive(dir: string, input: unknown) {
  const data = manifest.parse(input),
    root = join(dir, "artifacts");
  restricted(root, true);
  const seen = new Set<string>();
  for (const { artifact: id } of [
    data.screenReader,
    ...(data.readerSessions ?? []),
    ...data.pages.flatMap((p) => p.runs),
  ]) {
    const file = join(root, id);
    restricted(file);
    const size = lstatSync(file).size;
    if (
      seen.has(id) ||
      size < 1 ||
      size > 64 * 1024 * 1024 ||
      createHash("sha256").update(readFileSync(file)).digest("hex") !== id
    )
      throw Error("Invalid browser archive");
    seen.add(id);
  }
}
