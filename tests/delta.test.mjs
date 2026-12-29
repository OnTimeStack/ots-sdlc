import { it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

it("P62-19 Given a retired Delta command, when invoked by old automation, then report retirement without installing anything", (t) => {
  // Given
  const cwd = mkdtempSync(join(tmpdir(), "retired-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  // When
  const result = spawnSync(
    process.execPath,
    [resolve("scripts/delta.mjs"), "install"],
    {
      cwd,
      env: { HOME: cwd },
      encoding: "utf8",
    },
  );
  // Then
  assert.equal(result.status, 2);
  assert.match(result.stderr, /support has ended/);
  assert.deepEqual(readdirSync(cwd), []);
});
