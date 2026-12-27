import { it } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  readFileSync,
  realpathSync,
  mkdtempSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import {
  zedSkills,
  zedSettings,
  acpRequest,
  checkACP,
} from "../scripts/zed.mjs";
import { views } from "../scripts/plugins.mjs";
import { fixtureProfiles, withFixture } from "../scripts/fixtures.mjs";
const tools = ["ots_check", "ots_review", "ots_route", "ots_status"];
const command = resolve("scripts/zed.mjs");
function scratch(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "zed project ")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
function run(cwd, mode, input = "") {
  return spawnSync(process.execPath, [command, mode], {
    cwd,
    input,
    env: {},
    encoding: "utf8",
    timeout: 15000,
  });
}
function transcript(root) {
  return {
    protocolVersion: 1,
    request: acpRequest(root),
    tools: [...tools],
    nativeServer: false,
  };
}
it("P62-01 Given each project profile, when preparing Zed skills twice, then preserve user instructions and match shared guidance", async () => {
  // Given
  const canonical = views("manual");
  for (const profile of fixtureProfiles())
    await withFixture(profile, async (root) => {
      const file = join(root, "AGENTS.md"),
        text = "Review " + profile + " changes.";
      writeFileSync(file, text);
      const before = zedSkills(root);
      // When
      const first = zedSkills(root, true),
        second = zedSkills(root, true);
      // Then
      assert.equal(before.missing.length, 5);
      assert(first.pass && second.pass && !second.liveQualified);
      assert.equal(first.written.length, 5);
      assert.deepEqual(second.written, []);
      assert.equal(readFileSync(file, "utf8"), text);
      for (const role of first.written) {
        const payload = readFileSync(
          join(root, ".agents/skills", role, "SKILL.md"),
          "utf8",
        );
        assert(payload.startsWith("---\nname: " + role + "\n"));
        assert.equal(
          payload,
          canonical["plugins/codex/skills/" + role + "/SKILL.md"],
        );
      }
      assert(checkACP(root, transcript(root)).pass);
    });
});
it("P62-02 Given a custom role, when installing the distribution, then detect all conflicts before the first write", (t) => {
  // Given
  const root = scratch(t),
    dir = join(root, ".agents/skills/ots-review");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "SKILL.md"), "custom");
  // When
  const result = zedSkills(root, true);
  // Then
  assert.deepEqual(result.conflicts, ["ots-review"]);
  assert(!existsSync(join(root, ".agents/skills/ots-discover")));
  assert.equal(readFileSync(join(dir, "SKILL.md"), "utf8"), "custom");
});
it("P62-03 Given a linked skills directory, when planning or installing, then refuse to cross the project boundary", (t) => {
  // Given
  const root = scratch(t),
    other = scratch(t);
  symlinkSync(other, join(root, ".agents"), "junction");
  // When
  const attempt = () => zedSkills(root, true);
  // Then
  assert.throws(attempt);
  assert(!existsSync(join(other, "skills")));
});
it("P62-04 Given a higher priority instruction file, when installing Zed guidance, then report shadowing and preserve both files", (t) => {
  // Given
  for (const path of [
    ".rules",
    ".cursorrules",
    ".windsurfrules",
    ".clinerules",
    ".github/copilot-instructions.md",
    "AGENT.md",
  ]) {
    const root = scratch(t);
    mkdirSync(join(root, ".github"));
    writeFileSync(join(root, path), "custom");
    writeFileSync(join(root, "AGENTS.md"), "project");
    // When
    const result = zedSkills(root, true);
    // Then
    assert.equal(result.instructions, "shadowed");
    assert(!result.pass && !existsSync(join(root, ".agents")));
    assert.equal(readFileSync(join(root, path), "utf8"), "custom");
  }
});
it("P62-05 Given a minimized ACP observation, when routes or tools change, then withhold forwarding compatibility", (t) => {
  // Given
  const root = scratch(t);
  for (const edit of [
    (x) => (x.nativeServer = true),
    (x) => (x.protocolVersion = 2),
    (x) => x.tools.pop(),
    (x) => x.tools.push("ots_check"),
    (x) => (x.request.method = "session/prompt"),
    (x) => (x.request.params.cwd = scratch(t)),
    (x) => x.request.params.mcpServers.push(x.request.params.mcpServers[0]),
    (x) => (x.request.params.mcpServers[0].command = "untrusted"),
    (x) =>
      x.request.params.mcpServers[0].env.push({
        name: "example",
        value: "private",
      }),
    (x) => (x.text = "private"),
  ]) {
    const input = transcript(root);
    edit(input);
    // When
    const result = checkACP(root, input);
    // Then
    assert(!result.pass && !result.authorized && !result.liveQualified);
    assert(!JSON.stringify(result).includes("private"));
  }
});
it("P62-06 Given a local Zed configuration, when probing its stdio command, then negotiate the four tools without modifying settings", (t) => {
  // Given
  const root = scratch(t);
  const setting = join(root, ".zed/settings.json");
  mkdirSync(join(root, ".zed"));
  writeFileSync(setting, "custom");
  // When
  const config = run(root, "settings"),
    checked = run(root, "probe");
  // Then
  assert.deepEqual(JSON.parse(config.stdout), zedSettings());
  assert.equal(checked.status, 0);
  assert.deepEqual(JSON.parse(checked.stdout).tools, tools);
  assert.equal(readFileSync(setting, "utf8"), "custom");
  assert(!existsSync(join(root, ".agents")));
  const installed = run(root, "install");
  assert.equal(installed.status, 2);
  assert(JSON.parse(installed.stdout).skillsReady);
  writeFileSync(join(root, "AGENTS.md"), "  ");
  assert.equal(zedSkills(root).instructions, "invalid");
});
it("P62-07 Given an ACP projection, when processing it from standard input, then distinguish a contract check from live qualification", (t) => {
  // Given
  const root = scratch(t),
    example = run(root, "acp-example").stdout;
  // When
  const result = run(root, "acp-check", example);
  const stringId = JSON.parse(example);
  stringId.request.id = "session-start";
  assert.equal(run(root, "acp-check", JSON.stringify(stringId)).status, 0);
  const dup = run(
    root,
    "acp-check",
    example.replace("{", '{"nativeServer":true,'),
  );
  // Then
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout).liveQualified, false);
  assert.equal(dup.status, 2);
  assert.equal(run(root, "acp-check", example + "x".repeat(65536)).status, 2);
});

import { peer, rehearsalSettings } from "../scripts/zed-rehearsal.mjs";
const init = {
  jsonrpc: "2.0",
  id: 0,
  method: "initialize",
  params: { protocolVersion: 1 },
};
function configured(root) {
  writeFileSync(join(root, "AGENTS.md"), "Synthetic checks only");
  assert(zedSkills(root, true).pass);
  return rehearsalSettings(root).agent_servers["OTS local verification"];
}
it("P62-08 Given every profile, when Zed creates an ACP session, then run the trusted MCP check without model authority", async () => {
  // Given
  for (const profile of fixtureProfiles())
    await withFixture(profile, async (root) => {
      const local = configured(root);
      const input =
        [init, acpRequest(root)].map((v) => JSON.stringify(v)).join("\n") +
        "\n";
      // When
      const out = spawnSync(local.command, local.args, {
        cwd: root,
        input,
        encoding: "utf8",
        env: {},
        timeout: 15000,
      });
      // Then
      assert.equal(out.status, 0);
      const [hello, session, notice] = out.stdout
        .trim()
        .split("\n")
        .map((x) => JSON.parse(x));
      assert.equal(hello.result.protocolVersion, 1);
      assert.deepEqual(session.result._meta, {
        skills: 5,
        tools: 4,
        syntheticCheck: "pass",
        liveQualified: false,
        authorized: false,
      });
      assert.equal(notice.params.sessionId, session.result.sessionId);
      assert.equal(notice.method, "session/update");
      assert(!out.stdout.includes(root));
    });
});
it("P62-09 Given an initialized editor, when a second thread opens or project rules drift, then issue unique results and recheck the project", (t) => {
  // Given
  const root = scratch(t);
  configured(root);
  const handle = peer(root);
  handle(init);
  // When
  const a = handle(acpRequest(root)),
    b = handle({ ...acpRequest(root), id: 2 });
  writeFileSync(join(root, ".rules"), "custom");
  // Then
  assert.notEqual(a.result.sessionId, b.result.sessionId);
  assert(handle(acpRequest(root)).error);
  assert.throws(() => rehearsalSettings(root));
});
it("P62-10 Given untrusted ACP fields, when the peer receives changed settings or a prompt, then reject before invoking any supplied command", (t) => {
  // Given
  const root = scratch(t);
  configured(root);
  for (const mutate of [
    (r) => (r.params.cwd = scratch(t)),
    (r) => r.params.mcpServers.push(r.params.mcpServers[0]),
    (r) => r.params.mcpServers[0].args.push("private"),
    (r) => (r.params.mcpServers[0].command = "private"),
    (r) =>
      r.params.mcpServers[0].env.push({ name: "private", value: "private" }),
    (r) => (r.method = "session/prompt"),
  ]) {
    const handle = peer(root),
      request = acpRequest(root);
    handle(init);
    mutate(request);
    // When
    const out = handle(request);
    // Then
    assert(out.error && !JSON.stringify(out).includes("private"));
    assert(handle(acpRequest(root)).error);
  }
});
it("P62-11 Given ambiguous or oversized input, when starting the local verifier, then fail without forwarding private data", (t) => {
  // Given
  const root = scratch(t),
    local = configured(root);
  for (const input of [
    JSON.stringify(init),
    JSON.stringify(acpRequest(root)),
    JSON.stringify(init).replace("{", '{"id":1,'),
    "private".repeat(10000),
    JSON.stringify({ ...init, params: { protocolVersion: 2 } }),
  ]) {
    // When
    const out = spawnSync(local.command, local.args, {
      cwd: root,
      input: input + "\n",
      encoding: "utf8",
      env: {},
      timeout: 15000,
    });
    // Then
    assert.equal(out.status, 2);
    assert(!/private|verification passed/.test(out.stdout + out.stderr));
  }
});
