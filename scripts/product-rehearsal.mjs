// Offline macOS integration probe. Never run arbitrary project code here.
import { fixtureProfiles, withFixture, boundaryDefect } from "./fixtures.mjs";
import { probeFixture, expectedFailure } from "./probe-fixtures.mjs";
import { productTests, execute } from "./product-tests.mjs";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const standalone = ["c", "cpp", "csharp", "dart", "java", "python", "sql"];
function summary(p, text) {
  const line = "OTS tests passed: 4";
  if (p === "c" || p === "cpp")
    return text.replace("return 0;", 'puts("' + line + '");return 0;');
  if (p === "java" || p === "csharp")
    return text.replace(
      /}}$/,
      (p === "java" ? "System.out.println" : "System.Console.WriteLine") +
        '("' +
        line +
        '");}}',
    );
  if (p === "python") return text + '\n    print("' + line + '")\n';
  if (p === "dart") return text.replace(/}$/, 'print("' + line + '");}');
  throw Error("Unsupported driver");
}
function worker(cwd, p) {
  const home = join(cwd, ".worker");
  const bin = dirname(process.execPath);
  const child = spawnSync(
    "/usr/bin/sandbox-exec",
    [
      "-p",
      "(version 1)(allow default)(deny network*)",
      process.execPath,
      fileURLToPath(import.meta.url),
      "--child",
      p,
    ],
    {
      cwd,
      encoding: "utf8",
      timeout: 145000,
      env: {
        HOME: home,
        RUNNER_TEMP: home,
        PATH: [
          process.env.SDLC_SDK_PATH,
          bin,
          "/usr/bin",
          "/bin",
          "/opt/homebrew/bin",
        ]
          .filter(Boolean)
          .join(":"),
      },
    },
  );
  if (child.signal || child.error || ![0, 1].includes(child.status))
    throw Error("Worker interrupted");
  return child.status;
}
if (import.meta.main) {
  const [mode, ...targets] = process.argv.slice(2);
  if (mode === "--child") {
    const p = targets[0];
    let assertion = false;
    function measured(tool, ...args) {
      const result = execute(tool, ...args);
      assertion =
        result.status !== 0 &&
        !result.signal &&
        !result.error &&
        expectedFailure(p, String(result.stdout) + String(result.stderr));
      return result;
    }
    try {
      productTests([p], measured, standalone.includes(p) ? [p] : []);
    } catch {
      process.exitCode = assertion ? 1 : 2;
    }
  } else {
    if (
      mode !== "--offline" ||
      process.platform !== "darwin" ||
      targets.some((p) => !fixtureProfiles().includes(p))
    )
      throw Error("Use --offline with supported profiles on macOS");
    for (const p of targets.length ? targets : fixtureProfiles()) {
      if (p === "mql5") {
        const portable = await probeFixture(p);
        assert.equal(portable.portable?.status, "PASS");
        assert.throws(() => productTests([p]), /supervised/);
        console.log(
          JSON.stringify({
            profile: p,
            mode: "portable",
            observed: portable.portable.observed,
            supervised: "pending",
          }),
        );
        continue;
      }
      await withFixture(p, (cwd, spec) => {
        mkdirSync(join(cwd, ".worker"), { mode: 0o700 });
        if (p === "rust")
          writeFileSync(
            join(cwd, "Cargo.lock"),
            'version = 3\n\n[[package]]\nname = "fixture"\nversion = "0.1.0"\n',
          );
        const test = Object.keys(spec.files).find((n) => /test/i.test(n));
        if (standalone.includes(p) && p !== "sql") {
          const path = join(cwd, test);
          const text = readFileSync(path, "utf8");
          const updated = summary(p, text);
          assert.notEqual(updated, text);
          writeFileSync(path, updated);
        }
        const { name, original, broken } = boundaryDefect(spec.files);
        const observed = [original, broken, original].map((body) => {
          writeFileSync(join(cwd, name), body);
          return worker(cwd, p);
        });
        console.log(
          JSON.stringify({
            profile: p,
            mode: standalone.includes(p) ? "standalone" : "default",
            observed,
          }),
        );
        assert.deepEqual(observed, [0, 1, 0]);
      });
    }
  }
}
