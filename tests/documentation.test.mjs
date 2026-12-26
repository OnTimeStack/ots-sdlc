import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  existsSync,
  linkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { listing } from "../scripts/marketplace.mjs";

const intro =
  "# Demo\n\nA team uses this guide to review synthetic records safely.\n";
const guide =
  intro +
  `
## Usage
[Photo](index.html) and [video](clip.html) support sample files.
[Architecture](docs/design.md) and [requirements](CLIP-01.md).
## Privacy
Review locally.
## Run locally
    python3 -m http.server
## Verify
    node --test
`;
const design =
  "# Architecture notes\n\n## How it works\nSeparate views.\n## Project layout\n[View](../screen.js) and [rules](../rules.js).\n";
const spec =
  "# CLIP-01\n\n## Automated tests\nGiven a gap, when a track returns, then hide it.\n## Browser checks\nInspect the clip.\n";
const app = {
  "README.md": guide,
  "docs/design.md": design,
  "CLIP-01.md": spec,
  "index.html": "<input type=file>",
  "clip.html": "<video>",
  "screen.js": "import './rules.js'",
  "rules.js": "export const size=1",
  "clip.test.js": "// sample",
};
function project(t, files) {
  const root = mkdtempSync(join(tmpdir(), "docs check "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  return root;
}
function run(cwd, mode, input) {
  const r = spawnSync(
    process.execPath,
    [resolve("dist/cli.js"), "documentation", ...(mode ? [mode] : [])],
    { cwd, env: {}, input: input ?? "", encoding: "utf8", timeout: 12000 },
  );
  assert.equal(r.stderr, "");
  return { code: r.status, data: JSON.parse(r.stdout) };
}
const rules = (r) => r.data.findings.map((f) => f.rule);
describe("Documentation governance", () => {
  it("P29-01 Given a browser app with linked guides, when inspecting the project, then count both pages and their evidence without project execution", (t) => {
    // Given
    const root = project(t, {
      ...app,
      "rules.js": "throw Error('do not execute')",
    });
    // When
    const result = run(root);
    // Then
    assert.equal(result.code, 0);
    assert.deepEqual(result.data.coverage, {
      documents: 3,
      entryPoints: 2,
      specifications: 1,
      diagrams: 0,
    });
    assert.equal(result.data.authorized, false);
  });
  it("P29-02 Given a title containing privacy, when the file handling section is absent, then flag the missing explanation", (t) => {
    // Given
    const root = project(t, {
      ...app,
      "README.md": guide
        .replace("Demo", "Privacy Editor")
        .replace("## Privacy", "## Notes"),
    });
    // When
    const result = run(root);
    // Then
    assert.equal(result.code, 1);
    assert.deepEqual(rules(result), ["file-privacy"]);
  });
  it("P29-03 Given a documentation-only repository, when inspecting its main guide, then avoid imposing software instructions", (t) => {
    // Given
    const root = project(t, { "README.md": intro });
    // When
    const result = run(root);
    // Then
    assert.equal(result.code, 0);
  });
  it("P29-04 Given headings and links only in examples, when auditing Markdown, then ignore their content and never execute a command", (t) => {
    // Given
    const root = project(t, {
      "README.md":
        intro +
        "\n```md\n## Setup\n[link](absent)\n```\n\n```sh\ntouch ran\n```",
      "app.js": "",
    });
    // When
    const result = run(root);
    // Then
    assert.deepEqual(rules(result), ["first-use", "setup"]);
    assert(!existsSync(join(root, "ran")));
  });
  it("P29-05 Given a second entry page and a missing fragment, when auditing the README, then catch both omissions", (t) => {
    // Given
    const root = project(t, {
      ...app,
      "README.md": guide.replace(
        "[video](clip.html)",
        "[video](docs/design.md#gone)",
      ),
    });
    // When
    const result = run(root);
    // Then
    assert.deepEqual(rules(result), ["missing-heading", "entry-point"]);
  });
  it("P29-06 Given encoded escapes and untrusted external schemes, when resolving references, then reject them without printing private content", (t) => {
    // Given
    const root = project(t, {
      "README.md":
        intro +
        "[a](%2E%2e/hidden.md) [b](file:///hidden.md) [c](https://example.invalid/secret)",
    });
    // When
    const result = run(root);
    // Then
    assert.equal(result.code, 1);
    assert.equal(rules(result).length, 2);
    assert.doesNotMatch(JSON.stringify(result), /hidden|secret/);
  });
  it("P29-07 Given an edited implementation and unrelated documentation, when compared with a snapshot, then request review of the mapped source", (t) => {
    // Given
    const root = project(t, app);
    const base = run(root, "--snapshot");
    assert.equal(base.code, 0);
    writeFileSync(join(root, "rules.js"), "export const size=2");
    writeFileSync(join(root, "README.md"), guide + "More help.\n");
    // When
    const result = run(root, "--check", JSON.stringify(base.data));
    // Then
    assert.equal(result.code, 2);
    assert.deepEqual(result.data.pending, ["rules.js"]);
  });
  it("P29-08 Given a linked guide revised with its source, when comparing the snapshot, then show structural coverage without certifying accuracy", (t) => {
    // Given
    const root = project(t, app);
    const base = run(root, "--snapshot");
    writeFileSync(join(root, "rules.js"), "export const size=2");
    writeFileSync(join(root, "docs/design.md"), design + "The size is two.\n");
    // When
    const result = run(root, "--check", JSON.stringify(base.data));
    // Then
    assert.equal(result.code, 0);
    assert.deepEqual(result.data.changed, ["rules.js"]);
    assert.equal(result.data.authorized, false);
  });
  it("P29-09 Given a duplicate baseline path, when checking the project, then reject ambiguous evidence", (t) => {
    // Given
    const root = project(t, { "README.md": intro });
    const base = run(root, "--snapshot").data;
    base.files.push(base.files[0]);
    // When
    const result = run(root, "--check", JSON.stringify(base));
    // Then
    assert.equal(result.code, 2);
    assert.equal(result.data.verdict, "unknown");
  });
  it("P29-10 Given a linked README, when scanning, then withhold the result and avoid content disclosure", (t) => {
    // Given
    const root = project(t, { "sensitive.txt": "never print" });
    linkSync(join(root, "sensitive.txt"), join(root, "README.md"));
    // When
    const result = run(root);
    // Then
    assert.equal(result.code, 2);
    assert.doesNotMatch(JSON.stringify(result), /never print/);
  });
  it("P29-11 Given an undocumented acceptance rule, when a specification loses its scenarios, then flag the gap", (t) => {
    // Given
    const root = project(t, {
      ...app,
      "CLIP-01.md": "# CLIP-01\n\n## Automated tests\nRun them.\n",
    });
    // When
    const result = run(root);
    // Then
    assert.deepEqual(rules(result), [
      "acceptance-scenarios",
      "separate-browser-checks",
    ]);
  });
  it("P29-12 Given a stale npm script in a runnable example, when checking setup instructions, then identify the mismatch offline", (t) => {
    // Given
    const root = project(t, {
      ...app,
      "package.json": "{}",
      "README.md": guide.replace("python3 -m http.server", "npm run missing"),
    });
    // When
    const result = run(root);
    // Then
    assert.deepEqual(rules(result), ["missing-npm-script"]);
  });
  it("P29-13 Given a missing README, when asked for a snapshot, then refuse to promote an incomplete guide", (t) => {
    // Given
    const root = project(t, { "app.js": "" });
    // When
    const result = run(root, "--snapshot");
    // Then
    assert.equal(result.code, 1);
    assert.deepEqual(rules(result), ["missing-readme"]);
    assert(!result.data.files);
  });
  it("P29-14 Given the four editor profiles, when tracing documentation through the workflow, then all five roles preserve their duties", () => {
    // Given
    const files = listing("fixture");
    // When
    for (const host of ["claude", "codex", "grok", "antigravity"]) {
      const skill = (id) => files[`plugins/${host}/skills/ots-${id}/SKILL.md`];
      // Then
      assert.match(skill("discover"), /README audience/);
      assert.match(skill("plan"), /Plan documentation/);
      assert.match(skill("implement"), /Update affected documentation/);
      assert.match(skill("review"), /Challenge documentation drift/);
      assert.match(skill("deliver"), /unresolved documentation gaps/);
    }
  });
  it("P29-15 Given image references, when navigation is missing, then reject images as editor and specification links", (t) => {
    // Given
    const root = project(t, {
      ...app,
      "README.md": guide
        .replace("[Photo]", "![Photo]")
        .replace("[requirements]", "![requirements]"),
    });
    // When
    const result = run(root);
    // Then
    assert.deepEqual(rules(result), ["entry-point", "unlinked-spec"]);
  });
  it("P29-16 Given a source mislabeled as documentation, when comparing inventories, then reject the reference", (t) => {
    // Given
    const root = project(t, app);
    const baseline = run(root, "--snapshot").data;
    baseline.files.find((f) => f.path === "rules.js").kind = "document";
    // When
    const result = run(root, "--check", JSON.stringify(baseline));
    // Then
    assert.equal(result.code, 2);
    assert.equal(result.data.reason, "invalid-reference");
  });
  it("P29-17 Given a changed source, when edits only add whitespace and comments, then keep documentation review pending", (t) => {
    // Given
    const root = project(t, app);
    const baseline = run(root, "--snapshot").data;
    writeFileSync(join(root, "rules.js"), "export const size=3");
    writeFileSync(
      join(root, "docs/design.md"),
      design.replace("Separate views", "Separate  views") +
        "\n<!-- updated -->",
    );
    // When
    const result = run(root, "--check", JSON.stringify(baseline));
    // Then
    assert.equal(result.code, 2);
    assert.deepEqual(result.data.pending, ["rules.js"]);
  });
});
