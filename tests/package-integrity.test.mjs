import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { views } from "../scripts/plugins.mjs";
import { inspectBundle } from "../dist/index.js";

function fixture(host) {
  const prefix = "plugins/" + host + "/";
  return Object.fromEntries(
    Object.entries(views("directory"))
      .filter(([name]) => name.startsWith(prefix))
      .map(([name, text]) => [name.slice(prefix.length), Buffer.from(text)]),
  );
}
function inspect(files) {
  const expected = Object.fromEntries(
    Object.entries(files).map(([name, bytes]) => [
      name,
      createHash("sha256").update(bytes).digest("hex"),
    ]),
  );
  return inspectBundle("directory", expected, files);
}
describe("Distribution integrity", () => {
  it("P23-01 Given a fresh inventory, when a required skill is missing, then reject the incomplete edition", () => {
    // Given
    const files = fixture("codex");
    // When
    delete files["skills/ots-review/SKILL.md"];
    // Then
    assert.equal(inspect(files), false);
  });
  it("P23-02 Given a matching digest, when license bytes are empty, then reject the package", () => {
    // Given
    const files = fixture("claude");
    // When
    files.LICENSE = Buffer.alloc(0);
    // Then
    assert.equal(inspect(files), false);
  });
  it("P23-03 Given a guidance package, when an undeclared command is added, then reject the additional surface", () => {
    // Given
    const files = fixture("codex");
    // When
    files["commands/extra.md"] = Buffer.from("Extra guidance");
    // Then
    assert.equal(inspect(files), false);
  });
  it("P23-04 Given the manual rule edition, when its rule is omitted, then reject the incomplete inventory", () => {
    // Given
    const files = fixture("antigravity");
    // When
    delete files["rules/review.md"];
    // Then
    assert.equal(inspect(files), false);
  });
  it("P23-05 Given the right skill paths, when two bodies are exchanged, then reject inconsistent names", () => {
    // Given
    const files = fixture("claude");
    const a = "skills/ots-plan/SKILL.md",
      b = "skills/ots-implement/SKILL.md";
    // When
    [files[a], files[b]] = [files[b], files[a]];
    // Then
    assert.equal(inspect(files), false);
  });
});
