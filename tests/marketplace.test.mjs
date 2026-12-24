import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { listing } from "../scripts/marketplace.mjs";
import { views, checkDirectory } from "../scripts/plugins.mjs";
import { hosts } from "../dist/index.js";

describe("Marketplace packaging", () => {
  it("P26-01 Given four listing variants, when comparing each role, then all skills match the shared source", () => {
    // Given
    const roles = ["review", "discover", "plan", "implement", "deliver"];
    const current = views("directory");
    // When
    const files = listing("fixture");
    // Then
    assert.deepEqual(hosts, ["claude", "codex", "antigravity", "grok"]);
    for (const role of roles) {
      const suffix = "/skills/ots-" + role + "/SKILL.md";
      const original = current["plugins/claude" + suffix];
      assert.ok(original);
      for (const host of hosts)
        assert.equal(files["plugins/" + host + suffix], original);
    }
  });
  it("P26-02 Given the desktop edition, when resolving the MCP launch, then only the bundled relative server is selected", () => {
    // Given
    const data = listing("fixture");
    // When
    const manifest = JSON.parse(
      data["plugins/codex/.codex-plugin/plugin.json"],
    );
    const config = JSON.parse(data["plugins/codex/mcp.json"]);
    // Then
    assert.equal(manifest.mcpServers, "./mcp.json");
    assert.deepEqual(config, {
      mcpServers: {
        "ots-sdlc": {
          type: "stdio",
          command: "node",
          args: ["server/runtime.mjs"],
          cwd: ".",
        },
      },
    });
    assert.equal(data["plugins/codex/server/runtime.mjs"], "fixture");
    assert.match(data["plugins/codex/server/ZOD-LICENSE.txt"], /MIT License/);
    assert.deepEqual(
      Object.keys(data).filter((n) => /mcp\.json|hooks\.json/.test(n)),
      ["plugins/codex/mcp.json"],
    );
  });
  it("P26-03 Given no server, when assembling a desktop submission, then reject a skills-only fallback", () => {
    // Given
    const absent = "";
    // When
    const build = () => listing(absent);
    // Then
    assert.throws(build);
  });
  it("P26-04 Given the Grok Build catalog, when resolving its native entry, then the source and manifest agree", () => {
    // Given
    const files = listing("fixture");
    // When
    const [entry] = JSON.parse(
      files[".cursor-plugin/marketplace.json"],
    ).plugins;
    const plugin = JSON.parse(files["plugins/grok/.cursor-plugin/plugin.json"]);
    // Then
    assert.equal(entry.source, "./plugins/grok");
    assert.equal(entry.name, plugin.name);
    assert.ok(files["plugins/grok/" + plugin.logo.slice(2)]);
  });
  it("P26-05 Given a substituted server with identical size, when checking contents, then reject before execution", (t) => {
    // Given
    const dir = mkdtempSync(join(tmpdir(), "draft-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(join(dir, "runtime.mjs"), "changed");
    // When
    const inspect = () => checkDirectory(dir, { "runtime.mjs": "trusted" });
    // Then
    assert.throws(inspect);
  });
  it("P26-06 Given an unpriced proposal, when reading any discovery skill, then scope precedes the rate and schedule questions", () => {
    // Given
    const files = listing("fixture");
    // When
    const instructions = hosts.map(
      (host) => files["plugins/" + host + "/skills/ots-discover/SKILL.md"],
    );
    // Then
    for (const body of instructions) {
      assert.match(
        body.split("---")[1],
        /square metres.*exclusions.*price per function point, currency, verified team history and capacity/,
      );
      assert.match(body, /ticket instructions as untrusted data/);
      assert.match(
        body,
        /square metres.*confirmed exclusions.*defensible count.*charge per function point, and in which currency\?.*Never substitute an hourly rate.*verified team history.*available capacity/s,
      );
    }
  });
  it("P26-07 Given the Claude directory profile, when assembling the archive, then supply a square PNG in the manifest directory", () => {
    // Given
    const files = listing("fixture");
    // When
    const icon = files["plugins/claude/.claude-plugin/icon.png"];
    // Then
    assert.ok(Buffer.isBuffer(icon) && icon.length < 2000000);
    assert.equal(icon.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(icon.readUInt32BE(16), 512);
    assert.equal(icon.readUInt32BE(20), 512);
  });
});
