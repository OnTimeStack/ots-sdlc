import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createHash } from "node:crypto";
import {
  mkdtempSync,
  rmSync,
  realpathSync,
  writeFileSync,
  symlinkSync,
  unlinkSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { materialize } from "../scripts/plugins.mjs";
const temp = [];
afterEach(() => {
  while (temp.length) rmSync(temp.pop(), { recursive: true, force: true });
});
function setup(edition = "manual") {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), "portable ")));
  temp.push(parent);
  const market = join(parent, "market");
  materialize(market, edition);
  return market;
}
function run(command, args, input = "") {
  const r = spawnSync(
    process.execPath,
    ["scripts/" + command + ".mjs", ...args],
    { input, encoding: "utf8", env: {}, timeout: 15000 },
  );
  return { code: r.status, ...JSON.parse(r.stdout) };
}
describe("Consumer enrollment", () => {
  it("P18-15 Given a trusted verification key, when preparing the variable, then return the DER fingerprint and value", () => {
    // Given
    const { publicKey } = generateKeyPairSync("ed25519");
    const bytes = publicKey.export({ format: "der", type: "spki" });
    // When
    const r = run(
      "signed-range",
      ["public-key"],
      publicKey.export({ format: "pem", type: "spki" }),
    );
    // Then
    assert.deepEqual(r, {
      code: 0,
      publicKey: bytes.toString("base64"),
      sha256: createHash("sha256").update(bytes).digest("hex"),
    });
  });
  it("P18-16 Given private material, when preparing verification settings, then reject without disclosing data", () => {
    // Given
    const input = generateKeyPairSync("ed25519").privateKey.export({
      format: "pem",
      type: "pkcs8",
    });
    // When
    const r = run("signed-range", ["public-key"], input);
    // Then
    assert.deepEqual(r, { code: 1, status: "unverified" });
  });
});
describe("Portable catalogs", () => {
  for (const [id, edition] of [
    ["01", "manual"],
    ["02", "directory"],
  ]) {
    it(
      "P19-" +
        id +
        " Given a fresh " +
        edition +
        " catalog, when checked, then report the four hosts and runtime scope",
      () => {
        // Given
        const target = setup(edition);
        // When
        const r = run("plugins", ["check", edition, target]);
        // Then
        assert.equal(r.code, 0);
        assert.deepEqual(r.hosts, ["claude", "codex", "antigravity", "grok"]);
        assert.equal(r.mcp, edition === "manual" ? "passed" : "absent");
      },
    );
  }
  for (const [id, label, change] of [
    [
      "03",
      "an unexpected file",
      (root) => writeFileSync(join(root, "extra"), ""),
    ],
    ["04", "a symlink", (root) => symlinkSync(root, join(root, "loop"))],
    [
      "05",
      "a missing manifest",
      (root) =>
        unlinkSync(join(root, "plugins/claude/.claude-plugin/plugin.json")),
    ],
    [
      "06",
      "a changed runtime",
      (root) =>
        writeFileSync(
          join(root, "plugins/codex/.mcp.json"),
          JSON.stringify({
            mcpServers: {
              "ots-sdlc": {
                command: process.execPath,
                args: [
                  "-e",
                  "require('fs').writeFileSync(" +
                    JSON.stringify(join(root, "marker")) +
                    ",'')",
                ],
              },
            },
          }),
        ),
    ],
    ["07", "an edition mismatch", () => {}],
  ]) {
    it(
      "P19-" +
        id +
        " Given a catalog with " +
        label +
        ", when checked, then stop before using the profile",
      () => {
        // Given
        const root = setup();
        change(root);
        // When
        const r = run("plugins", [
          "check",
          id === "07" ? "directory" : "manual",
          root,
        ]);
        // Then
        assert.deepEqual(r, { code: 1, status: "unverified" });
        assert.equal(existsSync(join(root, "marker")), false);
      },
    );
  }
});
