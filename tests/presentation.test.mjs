import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve, relative, isAbsolute } from "node:path";
import { adapterVersion } from "../dist/index.js";

const read = (path) => readFileSync(path, "utf8");
function broken(file, body) {
  const failures = [];
  for (const [, ref] of body.matchAll(/(?:\]\(|<img src=")([^)"\s]+)/g)) {
    if (ref.startsWith("https://")) continue;
    const [name, anchor] = ref.split("#");
    const target = name ? resolve(dirname(file), name) : resolve(file);
    const path = relative(process.cwd(), target);
    if (
      isAbsolute(path) ||
      path.startsWith("..") ||
      !statSync(target, { throwIfNoEntry: false })?.isFile()
    ) {
      failures.push(ref);
      continue;
    }
    if (anchor) {
      const headings = [...read(target).matchAll(/^#+ (.+)$/gm)].map(
        ([, text]) =>
          text
            .toLowerCase()
            .replace(/[^\p{L}\p{N}\s_-]/gu, "")
            .replaceAll(" ", "-"),
      );
      if (!headings.includes(anchor)) failures.push(ref);
    }
  }
  return failures;
}
describe("First use", () => {
  it("P22-01 Given the booking tour, when run offline, then ask for a rate after measuring scope and distinguish all three decisions", () => {
    // Given
    const args = ["scripts/tour.mjs"];
    // When
    const lines = execFileSync(process.execPath, args, {
      env: {},
      encoding: "utf8",
      timeout: 20000,
    })
      .trim()
      .split("\n");
    // Then
    assert.equal(lines.length, 5);
    assert.match(lines[0], /13 FP .*Reminders excluded/);
    assert.match(lines[1], /charge per function point.*currency/);
    assert.deepEqual(
      lines.slice(2).map((row) => row.split(" | ").slice(1)),
      [
        ["pass", "match", "exit 0"],
        ["fail", "excess", "exit 1"],
        ["unknown", "stale", "exit 2"],
      ],
    );
  });
  it("P22-02 Given the local documentation, when resolving links, then all local files and anchors exist", () => {
    // Given
    const pages = globSync(["*.md", "docs/*.md"]);
    // When
    const missing = pages.flatMap((path) => broken(path, read(path)));
    // Then
    assert.deepEqual(missing, []);
  });
  it("P22-03 Given an obsolete heading and an absent page, when resolving links, then report both failures", () => {
    // Given
    const text = "[first](#unknown-section) [second](docs/absent.md)";
    // When
    const result = broken("README.md", text);
    // Then
    assert.deepEqual(result, ["#unknown-section", "docs/absent.md"]);
  });
  it("P22-04 Given the current package, when reading its introduction, then show the current private version and license", () => {
    // Given
    const pkg = JSON.parse(read("package.json"));
    // When
    const first = read("README.md").split("## Run locally")[0];
    // Then
    assert.equal(adapterVersion, pkg.version);
    assert(first.includes("Private candidate " + pkg.version));
    assert(first.includes("[" + pkg.license + "](LICENSE)"));
  });
});
