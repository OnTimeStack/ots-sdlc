import { checkDirectory } from "./plugins.mjs";
import { generate, listing } from "./marketplace.mjs";
import { mkdtempSync, realpathSync, rmSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const dir = realpathSync(mkdtempSync(join(tmpdir(), "marketplace smoke ")));
try {
  const out = join(dir, "profiles");
  await generate("build", out);
  await generate("check", out);
  const reference = listing("unused");
  for (const folder of [".cursor-plugin", "plugins/grok"]) {
    const prefix = folder + "/";
    checkDirectory(
      folder,
      Object.fromEntries(
        Object.entries(reference)
          .filter(([path]) => path.startsWith(prefix))
          .map(([path, text]) => [path.slice(prefix.length), text]),
      ),
    );
  }
  appendFileSync(join(out, "plugins/codex/server/runtime.mjs"), "\n");
  await assert.rejects(generate("check", out), { code: "ERR_ASSERTION" });
} finally {
  rmSync(dir, { recursive: true, force: true });
}
