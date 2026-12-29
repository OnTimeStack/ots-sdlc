import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { revision } from "../plugins/opencode/native-checks.js";
import {
  addRegression,
  materialize,
} from "../plugins/opencode/native-materialize.js";

function fixture(t) {
  const root = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), "native-write-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const directory = join(root, "project");
  fs.mkdirSync(directory);
  const files = {
    "tests/check.mjs": "throw Error('synthetic');",
    "src/view.ts": "export const title = 'Hello';",
    "README.md": "# Local example\n",
    "AGENTS.md": "Use synthetic data.",
    "index.html": "<h1>Hello</h1>",
    "public/styles.css": "h1 { color: navy; }",
    "docs/data.json": '{"value":1}',
  };
  return { directory, files, root };
}

describe("Local synthetic project materialization", () => {
  it("P62-117 Given a Git-only directory, when installing generated files, then return the exact private non-executable candidate without authority", (t) => {
    // Given
    const { directory, files } = fixture(t);
    fs.mkdirSync(join(directory, ".git"));
    fs.writeFileSync(join(directory, ".git/HEAD"), "synthetic");
    const before = revision(directory);
    // When
    const result = materialize(directory, files, before);
    // Then
    assert.deepEqual(result, {
      written: Object.keys(files).sort(),
      revision: revision(directory),
      authorized: false,
    });
    assert.notEqual(result.revision, before);
    for (const path of result.written) {
      assert.equal(fs.readFileSync(join(directory, path), "utf8"), files[path]);
      assert.equal(fs.statSync(join(directory, path)).mode & 0o177, 0);
    }
    assert.equal(
      fs.readFileSync(join(directory, ".git/HEAD"), "utf8"),
      "synthetic",
    );
  });

  it("P62-118 Given unsafe proposals, when validating the complete batch, then no files are installed", (t) => {
    // Given
    const { directory, files, root } = fixture(t);
    const before = revision(directory);
    const paths = [
      "../outside.js",
      "/tmp/outside.js",
      "src/../../outside.js",
      "src\\outside.js",
      ".git/hooks/pre-commit",
      "src/.hidden.js",
      "src/node_modules/a.js",
      "src/credentials.json",
      "src/setup.js",
      "src/package.json",
      "package.json",
      "src/vite.config.js",
      "docs/tsconfig.json",
      "src/a.sh",
      "public/avatar.png",
      "src/View.ts",
      "src//index.js",
      "scripts/install.js",
    ];
    // When
    const proposals = paths.map((path) => ({ ...files, [path]: "synthetic" }));
    proposals.push(
      {},
      [],
      { "src/a.js": 42 },
      { "src/a.js": "#!/bin/sh" },
      { "src/a.js": "\u0000" },
      { "src/a.js": "\ud800" },
      { "src/a.json": "{" },
    );
    // Then
    for (const proposal of proposals)
      assert.throws(() => materialize(directory, proposal, before));
    assert.deepEqual(fs.readdirSync(directory), []);
    assert.deepEqual(fs.readdirSync(root), ["project"]);
  });

  it("P62-119 Given stale, occupied or linked targets, when installing, then preserve all existing entries", (t) => {
    // Given
    const { directory, files, root } = fixture(t);
    const before = revision(directory);
    const outside = join(root, "outside");
    fs.writeFileSync(outside, "original");
    // When
    const install = (expected) => materialize(directory, files, expected);
    // Then
    assert.throws(() => install("0".repeat(64)));
    for (const name of [".env", "README.md", "other.md"]) {
      const target = join(directory, name);
      fs.writeFileSync(target, "private");
      assert.throws(() => install(revision(directory)));
      assert.equal(fs.readFileSync(target, "utf8"), "private");
      fs.unlinkSync(target);
    }
    for (const name of [".git", "src", "README.md"]) {
      const target = join(directory, name);
      fs.symlinkSync(root, target);
      assert.throws(() => install(before));
      fs.unlinkSync(target);
    }
    fs.linkSync(outside, join(directory, "README.md"));
    assert.throws(() => install(before));
    assert.equal(fs.readFileSync(outside, "utf8"), "original");
    assert.deepEqual(fs.readdirSync(directory), ["README.md"]);
  });

  it("P62-120 Given installed files, when repairing, then only owned matching sources change and tests remain frozen", (t) => {
    // Given
    const { directory, files } = fixture(t);
    files["src/view.test.ts"] = "throw Error('synthetic');";
    const initial = materialize(directory, files, revision(directory));
    const patch = { "src/view.ts": "export const title = 'Updated';" };
    // When
    const result = materialize(directory, patch, initial.revision, files);
    // Then
    assert.deepEqual(result.written, ["src/view.ts"]);
    assert.equal(result.revision, revision(directory));
    assert.equal(
      fs.readFileSync(join(directory, "src/view.ts"), "utf8"),
      patch["src/view.ts"],
    );
    const owned = { ...files, ...patch };
    for (const path of [
      "tests/check.mjs",
      "src/view.test.ts",
      "tests/extra.js",
    ])
      assert.throws(() =>
        materialize(directory, { [path]: "changed" }, result.revision, owned),
      );
    assert.throws(() => materialize(directory, patch, result.revision, files));
    assert.throws(() => materialize(directory, files, initial.revision, owned));
    fs.writeFileSync(join(directory, "src/other.js"), "private");
    assert.throws(() =>
      materialize(
        directory,
        { "src/other.js": "changed" },
        revision(directory),
        owned,
      ),
    );
    assert.equal(
      fs.readFileSync(join(directory, "src/other.js"), "utf8"),
      "private",
    );
  });

  it("P62-121 Given a partial write failure, when repairing multiple files, then restore the original bytes and remove created paths", (t) => {
    // Given
    const { directory, files } = fixture(t);
    const initial = materialize(directory, files, revision(directory));
    const write = fs.writeFileSync;
    let attempts = 0;
    t.mock.method(fs, "writeFileSync", (file, ...args) => {
      if (++attempts === 2) {
        write(file, "partial");
        throw Error("synthetic write failure");
      }
      return write(file, ...args);
    });
    // When
    const repair = () =>
      materialize(
        directory,
        {
          "README.md": "Updated",
          "docs/nested/extra.md": "Additional",
        },
        initial.revision,
        files,
      );
    // Then
    assert.throws(repair);
    assert.equal(attempts, 2);
    assert.equal(revision(directory), initial.revision);
    assert.deepEqual(fs.readdirSync(directory).sort(), [
      "AGENTS.md",
      "README.md",
      "docs",
      "index.html",
      "public",
      "src",
      "tests",
    ]);
  });
});

it("P62-130 Given frozen checks, when adding a separate regression, then preserve both tests and reject replacement", (t) => {
  // Given
  const { directory, files } = fixture(t);
  const start = materialize(directory, files, revision(directory));
  const extra = { "tests/regression-1.mjs": "throw Error('new');" };
  // When
  const next = addRegression(directory, extra, start.revision, files);
  // Then
  assert.notEqual(next.revision, start.revision);
  assert.equal(
    fs.readFileSync(join(directory, "tests/check.mjs"), "utf8"),
    files["tests/check.mjs"],
  );
  assert.throws(() =>
    addRegression(
      directory,
      { "tests/check.mjs": "replacement" },
      next.revision,
      { ...files, ...extra },
    ),
  );
  assert.throws(() =>
    addRegression(
      directory,
      { "tests/regression-1.mjs": "replacement" },
      next.revision,
      { ...files, ...extra },
    ),
  );
  assert.throws(() =>
    addRegression(
      directory,
      { ...extra, "src/view.ts": "replacement" },
      next.revision,
      { ...files, ...extra },
    ),
  );
  assert.equal(revision(directory), next.revision);
});
