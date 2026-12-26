import { it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { fixtureProfiles, withFixture, fixture } from "../scripts/fixtures.mjs";
import {
  scratch,
  boundaryDefect,
  inspectFixture,
  probeFixture,
  expectedFailure,
} from "../scripts/probe-fixtures.mjs";
import { engineeringContract } from "../dist/index.js";
import { metricPin } from "../scripts/metric-gate.mjs";

it("P40-01 Given the official matrix, when scanning disposable projects, then every family has independently detected tests and sources", async (t) => {
  // Given
  const profiles = engineeringContract().matrix.map((m) => m.profile);
  // When
  for (const profile of profiles) {
    const report = await inspectFixture(profile);
    // Then
    assert.equal(report.structure, "PASS", profile);
    assert.equal(report.authorized, false);
    t.diagnostic("OTS:structure/" + profile);
  }
  assert.deepEqual(fixtureProfiles(), profiles);
});
it("P40-02 Given hostile or unsupported selections, when generating fixtures, then refuse before opening a directory", async () => {
  // Given
  let visited = false;
  // When
  for (const profile of [
    "../",
    {},
    null,
    "constructor",
    "__proto__",
    "",
    ["python"],
  ]) {
    // Then
    await assert.rejects(
      withFixture(profile, () => {
        visited = true;
      }),
    );
  }
  assert.equal(visited, false);
});
it("P40-03 Given identical inputs, when generating concurrent projects, then isolate roots and reproduce every byte", async () => {
  // Given
  const seen = new Set();
  for (const p of fixtureProfiles()) {
    const a = fixture(p);
    // When
    await withFixture(p, (root) =>
      withFixture(p, (other, b) => {
        // Then
        assert.notEqual(root, other);
        assert.equal(a.tree, b.tree);
        assert.equal(
          a.tree,
          metricPin(
            Object.fromEntries(
              Object.keys(a.files).map((f) => [
                f,
                readFileSync(join(other, f), "utf8"),
              ]),
            ),
          ),
        );
        assert.equal(new Set(a.cases.map((c) => c[1])).size, 4);
        assert.deepEqual(
          a.cases.map((c) => c[2]),
          b.cases.map((c) => c[2]),
        );
        assert(!seen.has(b.tree));
        seen.add(b.tree);
      }),
    );
  }
});
it("P40-04 Given an interrupted visitor, when cleanup runs, then remove only the temporary project", async () => {
  // Given
  let root;
  const target = new URL("./fixtures.test.mjs", import.meta.url);
  // When
  await assert.rejects(
    withFixture("c", async (cwd) => {
      root = cwd;
      if (process.platform !== "win32") symlinkSync(target, join(root, "link"));
      await Promise.resolve();
      throw Error("Stopped");
    }),
    /Stopped/,
  );
  // Then
  assert(!existsSync(root));
  assert(existsSync(target));
});
it("P40-05 Given the bundled Node runtime, when running a boundary mutation and restoring the source, then observe successful recovery", async () => {
  // Given
  const profile = "js-ts";
  // When
  const result = await probeFixture(profile);
  // Then
  assert.equal(result.runtime, "PASS", result.reason);
  assert.deepEqual(result.observed, ["pass", "assertion", "pass"]);
  assert.equal(result.authorized, false);
});
it("P40-06 Given a platform-only test, when tooling is absent, then structural success cannot qualify runtime behavior", async () => {
  // Given
  const profile = "mql5";
  // When
  const result = await probeFixture(profile);
  // Then
  assert.equal(result.structure, "PASS");
  assert.equal(result.runtime, "UNKNOWN");
  assert.equal(result.reason, "isolated-platform-required");
});
it("P40-07 Given unrelated failures, when scoring detection, then reject generic errors from every adapter", () => {
  // Given
  const failure = "SyntaxError: could not run the program";
  // When
  for (const p of fixtureProfiles()) {
    // Then
    assert.equal(expectedFailure(p, failure), false);
  }
  assert(expectedFailure("python", "AssertionError"));
});
it("P40-08 Given an independent boundary oracle, when introducing a defect, then mutate exactly one source and leave tests intact", () => {
  // Given
  for (const p of fixtureProfiles()) {
    const { files, cases } = fixture(p);
    // When
    const { name, broken, original } = boundaryDefect(files);
    // Then
    assert(!/test/i.test(name));
    assert.equal(broken.length, original.length - 1);
    const limit = cases.find((c) => c[0] === "boundary")[1];
    assert(original.includes("n <= " + limit));
    for (const [, n, accepted] of cases)
      assert.equal(accepted, n >= 0 && n <= limit);
    assert.throws(() => boundaryDefect({ ...files, other: original }));
  }
  assert.throws(() => boundaryDefect({}));
});

it("P40-09 Given a Go module, when configuring the compiler, then never treat the project as the system temp root", async (t) => {
  // Given
  await withFixture("go", (cwd) => {
    assert.ok(existsSync(join(cwd, "go.mod")));
    // When
    const temp = scratch(cwd);
    // Then
    assert.equal(temp, join(cwd, ".probe-tmp"));
  });
});
