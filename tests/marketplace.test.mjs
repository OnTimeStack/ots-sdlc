import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { checkClaudeText, listing } from "../scripts/marketplace.mjs";
import { views, checkDirectory } from "../scripts/plugins.mjs";
import { hosts, executionClients } from "../dist/index.js";
import {
  directorySupervisionPolicy,
  supervisionPolicy,
} from "../dist/domain/instructions.js";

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
      for (const host of hosts) {
        const path = "plugins/" + host + suffix;
        assert.equal(files[path], current[path]);
        const comparable = files[path]
          .replace(supervisionPolicy, directorySupervisionPolicy)
          .replace(" scripts/pages.mjs", "");
        assert.equal(comparable.slice(0, original.length), original);
        const extra = comparable.slice(original.length).trim();
        if (host === "claude" || role === "plan") assert.equal(extra, "");
        else {
          if (role === "discover" || role === "implement")
            assert.match(extra, /^For .*authorized .*devcontainer --write/);
          else assert.match(extra, /^Only if the user explicitly requests/);
          assert.doesNotMatch(extra, /[\r\n]/);
          assert.equal(files[path], files["plugins/codex" + suffix]);
        }
      }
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
      assert.match(
        body,
        /Skip the commercial section entirely unless the user explicitly asks/,
      );
      assert.match(
        body,
        /If no defensible count exists, cover size and scope only/,
      );
      assert.match(
        body,
        /product, technology, engineering, ux, design-system, accessibility and i18n/,
      );
      assert.match(body, /express delegation/);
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

describe("Claude directory policy", () => {
  it("P26-08 Given the Claude listing, when reading its instructions, then no external integration is assumed", () => {
    // Given
    const all = listing("fixture");
    // When
    const files = Object.entries(all).filter(([k]) =>
      k.startsWith("plugins/claude/"),
    );
    const text = files
      .filter(([k]) => k.endsWith(".md"))
      .map(([, v]) => v)
      .join("\n");
    // Then
    assert.doesNotMatch(
      text,
      /ots_(?:status|review|check|route)|ots-sdlc (?:devcontainer|architecture|documentation)|\/plugin install|@ots-local|--write|allowed-tools:|!\x60/,
    );
    assert.match(
      all["plugins/claude/commands/status.md"],
      /without calling tools/i,
    );
    assert.ok(text.match(/^- `\/ots-sdlc:ots-/gm)?.length >= 3);
    assert.match(text, /troubleshooting/i);
    assert.match(text, /without changing exposure/i);
    const manifest = JSON.parse(
      all["plugins/claude/.claude-plugin/plugin.json"],
    );
    assert.equal(manifest.author.name, "OnTimeStack");
    assert.match(text, /GitHub Issues/);
    assert.match(text, /privately/);
    assert.match(text, /privacy policy/);
    for (const [name, content] of files) {
      if (name.endsWith(".png")) continue;
      assert.doesNotMatch(content, /https?:\/\//i);
      for (const sample of [
        "https://example.org",
        "[support](https://example.org)",
        "www.example.org",
        "example.org",
        "specialists.review",
        "specialists.implementationReady",
        "scripts/supervisor.mjs",
        "npm install example",
        "SessionStart",
        "$TOKEN",
        "CLAUDE.md",
        "~~~sh",
        "&#39;",
      ]) {
        const changed = name.endsWith(".json")
          ? JSON.stringify({ ...JSON.parse(content), description: sample })
          : content + "\n" + sample;
        assert.throws(
          () => checkClaudeText({ ...all, [name]: changed }),
          /Claude directory/,
        );
      }
    }
    assert.equal(files.length, 10);
    assert.equal(manifest.mcpServers, undefined);
    assert.equal(manifest.hooks, undefined);
  });
  it("P26-09 Given no folder binding, when invoking any skill, then a prompt suffices and the user chooses any project scope", () => {
    // Given
    const manual = views("manual");
    const profiles = [listing("fixture"), manual, views("directory")];
    // When
    for (const profile of profiles) {
      const skills = Object.entries(profile).filter(([k]) =>
        k.endsWith("/SKILL.md"),
      );
      // Then
      assert.equal(skills.length, executionClients.length * 5);
      for (const host of hosts) {
        for (const role of [
          "discover",
          "plan",
          "implement",
          "review",
          "deliver",
        ]) {
          const skill = profile[`plugins/${host}/skills/ots-${role}/SKILL.md`];
          assert.match(
            skill,
            /page group and locale.*indexable, excluded, private or local/,
          );
          assert.match(skill, /SEO.*AEO.*GEO/);
          assert.match(
            skill,
            /Lighthouse.*three mobile and three desktop runs.*pre-agreed budgets/,
          );
          assert.match(skill, /SEO score only for indexable pages/);
          assert.match(
            skill,
            /Never publish or change crawler or training policy/,
          );
        }
      }
      for (const [path, text] of skills) {
        assert.match(text, /No folder binding is required/);
        assert.match(text, /project the user selects/);
        assert.match(text, /Never search parent or sibling folders/);
        assert.match(
          text,
          /start with discovery before planning or writing code/,
        );
        assert.match(
          text,
          /trusted host automatically dispatch a distinct read-only agent per role/,
        );
        assert.match(
          text,
          /product, technology, engineering, ux, design-system, accessibility and i18n in discovery and again in planning/,
        );
        assert.match(
          text,
          /architecture, documentation, agent guidance, security, QA, platform, ux, design-system, accessibility and i18n\. Run integration only after all ten reports/,
        );
        assert.match(
          text,
          /externally authenticated execution receipts for each role, task, phase and revision/,
        );
        assert.match(
          text,
          /absent or unqualified.*guidance only.*block delivery/,
        );
        if (profile !== manual && path.startsWith("plugins/claude/")) {
          assert.match(
            text,
            /operator runs.*outside the checkout.*all five editors/,
          );
          assert.match(
            text,
            /Require confirmed specialist readiness before coding/,
          );
          assert.match(
            text,
            /Require verified specialist review and all other gates to pass before delivery/,
          );
          assert.doesNotMatch(
            text,
            /scripts\/|auto prepare|auto finish|specialists\./,
          );
        } else {
          if (path.endsWith("/ots-deliver/SKILL.md"))
            assert.match(text, /trusted core scripts\/pages\.mjs/);
          assert.match(
            text,
            /operator runs.*scripts\/supervisor\.mjs.*outside the checkout.*all five editors/,
          );
          assert.match(
            text,
            /auto prepare.*specialists\.implementationReady.*true.*before coding/,
          );
          assert.match(
            text,
            /auto finish.*specialists\.review.*verified.*before delivery/,
          );
        }
        assert.match(
          text,
          /Wait for current.*Never start duplicate agents or attest your own work/,
        );
        assert.match(
          text,
          /adaptive layout scenario.*container resizing.*virtual keyboard.*state continuity/,
        );
        assert.match(text, /Even for non-UI work.*each role.*scope/);
        assert.match(text, /Stop on missing, blocked, unavailable or expired/);
        assert.match(text, /Never pass prompts, source or secrets to the CLI/);
        assert.doesNotMatch(
          text,
          /\/(?:Users|home)\/|\b[A-Z]:[\\/]|\bfile:\/\//i,
        );
      }
    }
  });
  it("P26-10 Given a manual Claude profile, when comparing directory guidance, then explicit local integrations remain available only on request", () => {
    // Given
    const manual = views("manual");
    // When
    const skill = (id) =>
      manual["plugins/claude/skills/ots-" + id + "/SKILL.md"];
    // Then
    assert.match(skill("discover"), /ots-sdlc devcontainer --write/);
    assert.match(skill("discover"), /ots-sdlc architecture/);
    assert.match(skill("review"), /architecture --check.*trusted ADR/);
    assert.match(skill("implement"), /include a Dev Container by default/);
    assert.match(skill("implement"), /auto prepare --write/);
    assert.match(skill("review"), /explicitly requests.*ots_review/);
    assert.match(skill("deliver"), /explicitly requests.*ots_check/);
    assert.match(
      manual["plugins/claude/commands/status.md"],
      /explicitly requests.*ots_status/,
    );
  });
  it("P26-11 Given the four listings, when planning and reviewing a UI, then design approval stays separate from measured evidence", () => {
    // Given
    const files = listing("fixture");
    // When
    for (const host of hosts) {
      const skill = (role) =>
        files[`plugins/${host}/skills/ots-${role}/SKILL.md`];
      // Then
      assert.match(skill("discover"), /Nielsen.*friction.*recovery/);
      assert.match(skill("plan"), /challenge the MVP/);
      assert.match(skill("plan"), /UX\/UI acceptance criteria.*specification/);
      assert.match(skill("plan"), /Material Design.*reference/);
      assert.match(
        skill("implement"),
        /tokens.*typography.*spacing.*Storybook/,
      );
      assert.match(skill("review"), /overlap.*overflow.*peeking/);
      assert.match(skill("review"), /WCAG 2\.2 AA.*keyboard.*screen reader/);
      assert.match(skill("review"), /light and dark.*touch targets/);
      assert.match(skill("review"), /locale.*expansion.*RTL/);
      assert.match(skill("deliver"), /missing.*assistive technology.*open/);
      assert.match(skill("plan"), /offer a prototype/);
      assert.match(skill("implement"), /explicit decline or validation/);
      assert.match(
        skill("plan"),
        /high-fidelity HTML prototype with synthetic data/,
      );
      assert.match(
        skill("plan"),
        /Separate design approval from feasibility and release/,
      );
      assert.match(
        skill("review"),
        /compare measured results with agreed limits/,
      );
      assert.match(
        skill("review"),
        /minimal synthetic regression.*healthy neighboring case/,
      );
      assert.match(
        skill("deliver"),
        /reviewed lessons.*each affected profile.*Reopen recurring defects/,
      );
      assert.match(skill("review"), /test the working app locally/);
      assert.match(skill("review"), /human review of each final artifact/);
    }
  });
});
