import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  inspectBundle,
  releaseReport,
  guardrails,
  adapterVersion,
} from "../dist/index.js";
import { views } from "../scripts/plugins.mjs";
const sha = (b) => createHash("sha256").update(b).digest("hex");
const target = {
  version: adapterVersion,
  artifact: sha("kit"),
  host: "codex",
  surface: "cli",
  hostVersion: "fixture",
  edition: "manual",
  capability: "hooks",
};
const receipt = (id, scope = target) => ({
  id,
  scope,
  proof: sha(id),
  status: "observed",
  issued: 5,
  expires: 15,
});
const request = (receipts = [], scope = target) => ({
  protocol: 1,
  target: scope,
  receipts,
});
const trust = { now: 10, verify: () => true };
const complete = () =>
  ["inventory", "privacy", "rights", "controls", "live", ...guardrails].map(
    (id) => receipt(id),
  );
const guide = () => readFileSync("docs/inspirations.md", "utf8");
const readme = () => readFileSync("README.md", "utf8");
const evaluator = "dist/domain/evaluation.js";
const manifest = { LICENSE: sha("license"), [evaluator]: sha("fixture") };
const files = {
  LICENSE: Buffer.from("license"),
  [evaluator]: Buffer.from("fixture"),
};

describe("release cases from 1", () => {
  it("P09-01 Given an offline installation, when running the documented refusal, then the expected safe refusal passes", () => {
    // Given
    const input = readFileSync("examples/refusal.json");
    // When
    const result = spawnSync(process.execPath, ["dist/cli.js", "check"], {
      input,
    });
    // Then
    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).authorized, false);
  });
  it("P09-02 Given a source map containing a private marker, when inspecting an archive, then the artifact is rejected", () => {
    // Given
    const map = "dist/index.js.map",
      marker = Buffer.from("synthetic-sensitive");
    // When
    const result = inspectBundle(
      "manual",
      { ...manifest, [map]: sha(marker) },
      { ...files, [map]: marker },
    );
    // Then
    assert.equal(result, false);
  });
  it("P09-03 Given a qualified local candidate, when computing distribution status, then no listing is inferred", () => {
    // Given
    const q = request(complete());
    // When
    const result = releaseReport(q, trust);
    // Then
    assert.equal(result.betaCandidate, true);
    assert.equal(result.listing, "unconfirmed");
    assert.equal(result.authorized, false);
  });
  it("P09-04 Given missing host evidence, when rendering a capability, then it remains unverified", () => {
    // Given
    const q = request(complete().filter((x) => x.id !== "live"));
    // When
    const result = releaseReport(q, trust);
    // Then
    assert.equal(result.capability, "unverified");
    assert.equal(result.betaCandidate, false);
  });
  it("P09-05 Given the inspiration map, when following a reference, then a reservation example and a verification path are visible", () => {
    // Given
    const names = [
      "ECC",
      "AI-DLC",
      "Evals for AI Engineers",
      "IFPUG",
      "OpenSpec",
      "Spec Kit",
      "Superpowers",
      "FAQ",
    ];
    // When
    const result = [readme(), guide()];
    // Then
    for (const text of result) {
      assert.match(text, /reservation/i);
      for (const name of names) assert.ok(text.includes(name), name);
    }
    assert.match(result[1], /tests\/workflow.test.mjs/);
  });
  it("P09-06 Given later design references, when reading the guide, then the origin of the early roles is distinguished", () => {
    // Given
    const text = guide();
    // When
    const result = text.split("## Later design references");
    // Then
    assert.match(result[0], /early influence/);
    assert.match(result[1], /Superpowers/);
  });
  it("P09-07 Given a manual edition without the evaluator, when inspecting even a reduced inventory, then it fails", () => {
    // Given
    const reduced = {};
    // When
    const result = inspectBundle("manual", reduced, reduced);
    // Then
    assert.equal(result, false);
  });
  it("P09-08 Given only simulated receipts, when reporting a host, then the capability is unverified", () => {
    // Given
    const q = request(complete().map((r) => ({ ...r, status: "simulated" })));
    // When
    const result = releaseReport(q, trust);
    // Then
    assert.equal(result.capability, "unverified");
  });
  it("P09-09 Given one missing preventive boundary, when inspecting release claims, then promotion is withheld", () => {
    // Given
    const q = request(complete().filter((x) => x.id !== "G05"));
    // When
    const result = releaseReport(q, trust);
    // Then
    assert.equal(result.production, false);
    assert.equal(result.betaCandidate, false);
    assert.deepEqual(result.missing, ["G05"]);
  });
  it("P09-10 Given verified manual hooks, when changing to a directory package, then the hook claim is withheld", () => {
    // Given
    const q = request(complete(), { ...target, edition: "directory" });
    // When
    const result = releaseReport(q, trust);
    // Then
    assert.equal(result.capability, "unverified");
    assert.equal(result.betaCandidate, false);
  });
});
const hashes = (data) =>
  Object.fromEntries(Object.entries(data).map(([k, v]) => [k, sha(v)]));
function directory(host) {
  const prefix = "plugins/" + host + "/";
  return Object.fromEntries(
    Object.entries(views("directory"))
      .filter(([n]) => n.startsWith(prefix))
      .map(([n, text]) => [n.slice(prefix.length), Buffer.from(text)]),
  );
}
describe("release cases from 11", () => {
  it("P09-11 Given an expired observation, when reporting beta eligibility, then promotion is blocked", () => {
    // Given
    const q = request(complete());
    // When
    const result = releaseReport(q, { ...trust, now: 15 });
    // Then
    assert.equal(result.betaCandidate, false);
  });
  it("P09-12 Given a failing authority, when verification throws, then local eligibility is withheld", () => {
    // Given
    const q = request(complete());
    // When
    const result = releaseReport(q, {
      ...trust,
      verify: () => {
        throw Error();
      },
    });
    // Then
    assert.equal(result.betaCandidate, false);
  });
  it("P09-13 Given a replaced build or client, when using older evidence, then all prior receipts are inapplicable", () => {
    // Given
    const variants = [
      { artifact: sha("next") },
      { hostVersion: "next" },
      { host: "claude" },
      { surface: "editor" },
      { capability: "review" },
    ];
    // When
    const result = variants.map((v) =>
      releaseReport(request(complete(), { ...target, ...v }), trust),
    );
    // Then
    assert.ok(
      result.every((x) => !x.betaCandidate && x.missing.includes("live")),
    );
  });
  it("P09-14 Given all four generated directories, when matching approved bytes, then the layouts pass", () => {
    // Given
    const sets = ["codex", "claude", "antigravity", "grok"].map(directory);
    // When
    const result = sets.map((f) => inspectBundle("directory", hashes(f), f));
    // Then
    assert.deepEqual(result, [true, true, true, true]);
  });
  it("P09-15 Given a tampered skill, when matching an earlier inventory, then changes are detected", () => {
    // Given
    const f = directory("codex"),
      h = hashes(f);
    f["skills/ots-plan/SKILL.md"] = Buffer.from("other");
    // When
    const result = inspectBundle("directory", h, f);
    // Then
    assert.equal(result, false);
  });
  it("P09-16 Given a second receipt contradicting a guardrail, when verifying its scope, then qualification is held", () => {
    // Given
    const q = request([...complete(), { ...receipt("G04"), status: "failed" }]);
    // When
    const result = releaseReport(q, trust);
    // Then
    assert.deepEqual(result.missing, ["G04"]);
  });
  it("P09-17 Given a manual kit with only a license and evaluator, when reviewing completeness, then the kit is rejected", () => {
    // Given

    // When
    const result = inspectBundle("manual", manifest, files);
    // Then
    assert.equal(result, false);
  });
  it("P09-18 Given an incomplete directory, when a descriptor is absent, then the package is rejected", () => {
    // Given
    const f = directory("codex");
    delete f[".codex-plugin/plugin.json"];
    // When
    const result = inspectBundle("directory", hashes(f), f);
    // Then
    assert.equal(result, false);
  });
  it("P09-19 Given a local decision with unknown Git visibility, when reporting release status, then privacy is never assumed", () => {
    // Given
    const q = request([]);
    // When
    const result = releaseReport(q, trust);
    // Then
    assert.equal(result.git, "unconfirmed");
  });
  it("P09-20 Given a disguised hook or credential file, when checking an approved directory, then unsafe extensions remain disallowed", () => {
    // Given
    const f = directory("codex");
    f["hooks/hooks.json"] = Buffer.from("{}");
    // When
    const result = inspectBundle("directory", hashes(f), f);
    // Then
    assert.equal(result, false);
  });
  it("P09-21 Given a new review only ZIP with valid receipts, when requesting MCP, then the missing transport is not qualified", () => {
    // Given
    const scope = { ...target, edition: "directory", capability: "mcp" };
    // When
    const result = releaseReport(
      request(
        complete().map((r) => ({ ...r, scope })),
        scope,
      ),
      trust,
    );
    // Then
    assert.equal(result.betaCandidate, false);
  });
});
describe("release cases from 22", () => {
  it("P09-22 Given a hidden executable integration, when a directory manifest embeds an MCP server, then the inspection fails", () => {
    // Given
    const f = directory("codex"),
      name = ".codex-plugin/plugin.json";
    f[name] = Buffer.from(
      JSON.stringify({ ...JSON.parse(f[name]), mcpServers: {} }),
    );
    // When
    const result = inspectBundle("directory", hashes(f), f);
    // Then
    assert.equal(result, false);
  });
  it("P09-23 Given a malformed descriptor, when another version is substituted, then inspection fails", () => {
    // Given
    const f = directory("claude"),
      name = ".claude-plugin/plugin.json";
    f[name] = Buffer.from(
      JSON.stringify({ ...JSON.parse(f[name]), version: "9.0.0" }),
    );
    // When
    const result = inspectBundle("directory", hashes(f), f);
    // Then
    assert.equal(result, false);
  });
  it("P09-24 Given an untrusted environment, when running a packaged MCP exchange, then the result is the same refusal without authorizing effects", () => {
    // Given
    const request = (method, id, params) =>
      JSON.stringify({ jsonrpc: "2.0", id, method, params });
    const input =
      [
        request("initialize", 1, {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "local", version: "1" },
        }),
        request("notifications/initialized"),
        request("tools/list", 2),
        request("tools/call", 3, {
          name: "ots_check",
          arguments: JSON.parse(readFileSync("examples/refusal.json")),
        }),
      ].join("\n") + "\n";
    // When
    const result = spawnSync(process.execPath, ["dist/cli.js", "mcp"], {
      input,
      env: {},
      encoding: "utf8",
    });
    // Then
    assert.equal(result.status, 0);
    const messages = result.stdout
      .trim()
      .split("\n")
      .map((x) => JSON.parse(x));
    assert.equal(messages.length, 3);
    assert.equal(messages[1].result.tools.length, 4);
    const outcome = JSON.parse(messages[2].result.content[0].text);
    assert.equal(outcome.authorized, false);
    assert.equal(outcome.outcome, "pass");
  });
  it("P09-25 Given every mandatory guardrail, when one at a time goes missing, then beta eligibility is withheld", () => {
    // Given
    const required = ["G01", "G02", "G03", "G04", "G05", "G06", "G07", "G08"];
    // When
    const result = required.map((name) =>
      releaseReport(request(complete().filter((r) => r.id !== name)), trust),
    );
    // Then
    assert.ok(result.every((x) => !x.betaCandidate));
  });
});
describe("Release evidence boundaries", () => {
  it("P09-26 Given a last verification that crosses expiry, when qualifying a build, then stale receipts cannot pass", () => {
    // Given
    const q = request(complete());
    const authority = {
      now: 10,
      verify: (r) => {
        if (r.id === "live") authority.now = 15;
        return true;
      },
    };
    // When
    const result = releaseReport(q, authority);
    // Then
    assert.equal(result.betaCandidate, false);
    assert.ok(result.missing.includes("inventory"));
  });
  it("P09-27 Given a clock reversal during verification, when reporting a candidate, then qualification is withheld", () => {
    // Given
    const authority = {
      now: 10,
      verify: (r) => {
        if (r.id === "inventory") authority.now = 12;
        if (r.id === "privacy") authority.now = 11;
        return true;
      },
    };
    // When
    const result = releaseReport(request(complete()), authority);
    // Then
    assert.equal(result.betaCandidate, false);
  });
  it("P09-28 Given conflicting directory and file paths, when inspecting an approved inventory, then extraction is refused", () => {
    // Given
    const f = coreFixture();
    assert(inspectBundle("core", hashes(f), f));
    f.DIST = Buffer.from("fixture");
    // When
    const result = inspectBundle("core", hashes(f), f);
    // Then
    assert.equal(result, false);
  });
  it("P09-29 Given a reserved device filename, when inspecting an approved inventory, then the archive fails portability checks", () => {
    // Given
    const f = coreFixture();
    assert(inspectBundle("core", hashes(f), f));
    f["skills/CON.md"] = Buffer.from("fixture");
    // When
    const result = inspectBundle("core", hashes(f), f);
    // Then
    assert.equal(result, false);
  });
  it("P09-30 Given the core contributor profile, when inspecting its exact files, then both setup inputs are portable", () => {
    // Given
    const f = coreFixture();
    for (const path of [
      ".nvmrc",
      ".devcontainer/devcontainer.json",
      ".devcontainer/setup.mjs",
    ])
      f[path] = Buffer.from("fixture");
    // When
    const result = inspectBundle("core", hashes(f), f);
    // Then
    assert.equal(result, true);
  });
  it("P09-31 Given an unrecognized container script, when inspecting the archive, then reject even a matching checksum", () => {
    // Given
    const f = coreFixture();
    f[".devcontainer/other.sh"] = Buffer.from("fixture");
    // When
    const result = inspectBundle("core", hashes(f), f);
    // Then
    assert.equal(result, false);
  });
});

function coreFixture() {
  return {
    ...files,
    ...Object.fromEntries(
      [
        "dist/cli.js",
        "dist/index.js",
        "dist/application/review.js",
        "dist/application/harness.js",
        "package.json",
        "NOTICE.md",
        "contracts/capabilities.v1.json",
        "README.md",
        "scripts/plugins.mjs",
        "scripts/tour.mjs",
        "scripts/signed-range.mjs",
        "SECURITY.md",
        "PRIVACY.md",
      ].map((n) => [n, Buffer.from("fixture")]),
    ),
  };
}
