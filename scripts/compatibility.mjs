import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { adapterVersion, hosts } from "../dist/index.js";

// Run this script from a trusted installation. Do not execute generated commands.
function inspect() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "profile probe ")));
  try {
    const run = (entry, ...args) =>
      JSON.parse(
        execFileSync(
          process.execPath,
          [fileURLToPath(new URL(entry, import.meta.url)), ...args],
          {
            cwd: home,
            env: { HOME: home, TMPDIR: home, TEMP: home, TMP: home },
            timeout: 20000,
            encoding: "utf8",
            maxBuffer: 262144,
            stdio: ["ignore", "pipe", "pipe"],
          },
        ),
      );
    const status = run("../dist/cli.js", "capabilities");
    assert.equal(status.version, adapterVersion);
    assert.equal(status.automatic, false);
    assert.equal(status.authorized, false);
    const editions = [];
    for (const edition of ["directory", "manual"]) {
      const path = join(home, edition);
      const built = run("plugins.mjs", edition, path);
      assert.equal(built.version, adapterVersion);
      assert.equal(built.hooks, false);
      const row = run("plugins.mjs", "check", edition, path);
      assert.deepEqual(row, {
        status: "passed",
        version: adapterVersion,
        hosts,
        edition,
        mcp: edition === "manual" ? "passed" : "absent",
      });
      editions.push(row);
    }
    return {
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      editions,
      scope: "local-runtime",
      liveQualified: false,
      authorized: false,
    };
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}
try {
  console.log(JSON.stringify(inspect()));
} catch {
  console.log(JSON.stringify({ status: "unverified" }));
  process.exitCode = 1;
}
