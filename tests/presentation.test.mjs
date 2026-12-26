import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync, statSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { dirname, resolve, relative, isAbsolute } from "node:path";
import { replaceCatalog } from "../scripts/catalog.mjs";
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
  it("P22-04 Given the current package, when reading its introduction, then show the current beta version and license", () => {
    // Given
    const pkg = JSON.parse(read("package.json"));
    // When
    const [first, workflow] = read("README.md").split("\n## Workflow\n");
    // Then
    assert(workflow);
    assert.equal(adapterVersion, pkg.version);
    assert(first.includes("Public beta " + pkg.version));
    assert(first.includes("[" + pkg.license + "](LICENSE)"));
  });
  it("P22-05 Given the workflow, when reading each stage, then both speakers use separate text snippets", () => {
    // Given
    const workflow = read("README.md")
      .split("## Workflow\n")[1]
      .split("\n## ")[0];
    // When
    const stages = workflow.split(/^#### \d+ /m).slice(1);
    // Then
    assert.equal(stages.length, 6);
    for (const stage of stages) {
      const turns = [
        ...stage.matchAll(
          /^\*\*(You|AI)(?:, [^\n*]+)?\*\*\n\n```text\n([^\x60]+)\n```$/gm,
        ),
      ];
      assert.deepEqual(
        new Set(turns.map((turn) => turn[1])),
        new Set(["You", "AI"]),
      );
      assert.equal(turns.length, stage.match(/^\*\*(?:You|AI)\b/gm).length);
      assert.equal(turns.length * 2, stage.match(/^```/gm).length);
    }
  });
  it("P22-06 Given a first-time reader, when following the overview, then setup follows the example and engineering checks in a separate guide", () => {
    // Given
    const overview = read("README.md");
    const guide = read("docs/install.md");
    // When
    const [intro, next] = overview.split("\n## Try OTS SDLC\n");
    // Then
    assert(intro.includes("#### 6 Learn"));
    assert(intro.includes("### Architecture and design patterns"));
    assert(intro.includes("## Harnesses and evals"));
    assert(next.includes("](docs/install.md)"));
    assert(!overview.includes("claude plugin install"));
    assert(
      guide.includes(
        "claude plugin install ots-sdlc@anthropic-plugin-directory",
      ),
    );
  });
  it("P22-07 Given a catalog between sections, when regenerated, then both surrounding sections survive unchanged", () => {
    // Given
    const block = (body) => `<!-- capability results -->
${body}
<!-- end capability results -->`;
    const page = (body) => `Intro

${block(body)}

## Next steps
`;
    // When
    const result = replaceCatalog(page("old"), block("new"));
    // Then
    assert.equal(result, page("new"));
  });
  it("P22-08 Given missing or ambiguous markers, when replacing the catalog, then refuse to rewrite the document", () => {
    // Given
    const start = "<!-- capability results -->";
    const end = "<!-- end capability results -->";
    for (const page of [
      "",
      start,
      end,
      end + start,
      start + start + end,
      start + end + end,
    ]) {
      // When
      const update = () => replaceCatalog(page, "replacement");
      // Then
      assert.throws(update, /Invalid catalog markers/);
    }
  });
  it("P22-09 Given the illustrated privacy denial, when checking each observation, then the diagram agrees with the CLI", () => {
    // Given
    const diagram = read("docs/upload-evaluation.svg");
    const fixture = JSON.parse(read("examples/refusal.json"));
    fixture.expected.reason = fixture.observed.reason = "privacy";
    const rows = [...diagram.matchAll(/>(Pass|Fail|Unknown) · exit (\d+)</g)];
    assert.equal(rows.length, 3);
    for (const [index, row] of rows.entries()) {
      const input = structuredClone(fixture);
      if (index === 1) input.observed.disclosures = 1;
      if (index === 2) input.target.revision++;
      // When
      const result = spawnSync(process.execPath, ["dist/cli.js", "check"], {
        input: JSON.stringify(input),
        encoding: "utf8",
        env: {},
        timeout: 10000,
      });
      // Then
      assert.equal(result.status, Number(row[2]));
      const verdict = JSON.parse(result.stdout);
      assert.equal(verdict.outcome, row[1].toLowerCase());
      assert.equal(verdict.critical, index === 1);
    }
  });
});
