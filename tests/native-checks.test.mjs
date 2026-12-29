import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { revision, verifyLocal } from "../plugins/opencode/native-checks.js";

function fixture(t, source) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "native-check-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const directory = join(root, "project");
  mkdirSync(join(directory, "tests"), { recursive: true });
  const path = "tests/check.mjs";
  const sha256 = createHash("sha256").update(source).digest("hex");
  writeFileSync(join(directory, path), source);
  writeFileSync(join(directory, "value.js"), "export default 42;");
  writeFileSync(join(directory, ".env"), "synthetic");
  writeFileSync(join(root, "outside"), "synthetic");
  const options = {
    node: realpathSync(process.execPath),
    verifier: { path, sha256 },
    candidate: revision(directory),
  };
  return {
    directory,
    options,
    run: (fields = {}) => verifyLocal(directory, { ...options, ...fields }),
  };
}

describe("Isolated native checks", () => {
  it("P62-96 Given a reviewed verifier, when it checks local code, then only the isolated candidate is readable", async (t) => {
    // Given
    const { run } = fixture(
      t,
      `
      import {readFileSync, writeFileSync} from "node:fs";
      import {spawnSync} from "node:child_process";
      import assert from "node:assert/strict";
      import value from "../value.js";
      assert.equal(value,42);
      assert.equal(process.env.HOME,undefined);
      assert.equal(process.env.NODE_OPTIONS,undefined);
      assert.throws(()=>readFileSync(".env"));
      assert.throws(()=>readFileSync("../outside"), {code:"ERR_ACCESS_DENIED"});
      assert.throws(()=>writeFileSync("value.js","changed"));
      assert.throws(()=>spawnSync(process.execPath,["--version"]));
    `,
    );
    // When
    const result = await run();
    // Then
    assert.equal(result.authorized, false);
    if (process.platform === "darwin") {
      assert.equal(result.reason, "passed");
      assert.equal(result.passed, true);
      assert.equal(result.exitCode, 0);
    } else assert.equal(result.reason, "sandbox-unavailable");
  });

  it("P62-97 Given invalid command identity, when checking the verifier, then no process starts", async (t) => {
    // Given
    const { directory, options, run } = fixture(t, "process.exit(0);");
    const { verifier } = options;
    // When
    const results = await Promise.all([
      run({ verifier: { ...verifier, sha256: "0".repeat(64) } }),
      run({ verifier: { ...verifier, path: "tests/../tests/check.mjs" } }),
      run({ node: join(directory, "tests/check.mjs") }),
      run({ candidate: "0".repeat(64) }),
    ]);
    symlinkSync("check.mjs", join(directory, "tests/link.mjs"));
    results.push(
      await run({ verifier: { ...verifier, path: "tests/link.mjs" } }),
    );
    // Then
    for (const r of results) {
      assert.equal(r.passed, false);
      assert.equal(r.exitCode, null);
      assert.equal(r.authorized, false);
    }
    assert.throws(() => revision(directory));
  });

  it("P62-98 Given private process output, when the verifier fails, then return only a fixed reason and numeric status", async (t) => {
    // Given
    const { run } = fixture(
      t,
      'console.log("synthetic output");console.error("private detail");process.exitCode=7;',
    );
    // When
    const result = await run();
    // Then
    assert.deepEqual(result, {
      passed: false,
      authorized: false,
      reason: process.platform === "darwin" ? "failed" : "sandbox-unavailable",
      exitCode: process.platform === "darwin" ? 7 : null,
    });
  });

  it("P62-99 Given an in-flight check, when the checkout changes, then discard successful evidence", async (t) => {
    // Given
    const { run, directory, options } = fixture(
      t,
      "await new Promise(resolve=>setTimeout(resolve,80));",
    );
    // When
    const pending = run();
    writeFileSync(join(directory, "value.js"), "export default 43;");
    const result = await pending;
    // Then
    assert.notEqual(revision(directory), options.candidate);
    assert.equal(result.passed, false);
    assert.equal(
      result.reason,
      process.platform === "darwin" ? "stale" : "sandbox-unavailable",
    );
  });
});
