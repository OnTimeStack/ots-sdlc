import { checkDirectory } from "./plugins.mjs";
import { generate, listing } from "./marketplace.mjs";
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  appendFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const dir = realpathSync(mkdtempSync(join(tmpdir(), "marketplace smoke ")));
try {
  const out = join(dir, "profiles");
  await generate("build", out);
  await generate("check", out);
  const reference = listing("unused");
  for (const folder of [
    ".cursor-plugin",
    "plugins/grok",
    "plugins/claude",
    "plugins/antigravity",
  ]) {
    const prefix = folder + "/";
    if (folder.startsWith("plugins/")) {
      const support =
        folder === "plugins/claude"
          ? readFileSync("docs/install.md", "utf8")
          : reference[prefix + "README.md"];
      if (folder === "plugins/claude") {
        assert.ok(
          support.includes(
            "https://github.com/OnTimeStack/ots-sdlc/security/advisories/new",
          ),
        );
        assert.ok(
          support.includes(
            "https://github.com/OnTimeStack/ots-sdlc/blob/main/PRIVACY.md",
          ),
        );
      }
      assert.match(
        support,
        /https:\/\/github.com\/OnTimeStack\/ots-sdlc\/issues/,
      );
      const path = Object.keys(reference).find(
        (x) => x.startsWith(prefix) && x.endsWith("/plugin.json"),
      );
      assert.equal(JSON.parse(reference[path]).author.name, "OnTimeStack");
    }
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
