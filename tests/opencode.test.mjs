import { it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  existsSync,
  writeFileSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  readFileSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fixtureProfiles, withFixture } from "../scripts/fixtures.mjs";
import { opencodeSkills } from "../scripts/opencode.mjs";
function scratch(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "opencode project ")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "AGENTS.md"), "Project rules.");
  return root;
}
function git(root, ...args) {
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Example",
      "-c",
      "user.email=example@example.invalid",
      "-c",
      "core.hooksPath=/dev/null",
      ...args,
    ],
    {
      cwd: root,
      env: {
        PATH: process.env.PATH,
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_CONFIG_NOSYSTEM: "1",
      },
      stdio: "pipe",
    },
  );
}
function command(root, mode) {
  return spawnSync(process.execPath, [resolve("scripts/opencode.mjs"), mode], {
    cwd: root,
    env: { PATH: process.env.PATH },
    encoding: "utf8",
    timeout: 15000,
  });
}
function other(root, dir, metadata) {
  const path = join(root, dir, "skills/category/different");
  mkdirSync(path, { recursive: true });
  writeFileSync(
    join(path, "SKILL.md"),
    "---\n" + metadata + "\ndescription: Reviewed skill.\n---\nPrivate body.",
  );
}
it("P62-12 Given every stack profile, when preparing OpenCode twice, then share five idempotent skills without granting external access", async () => {
  // Given
  for (const profile of fixtureProfiles())
    await withFixture(profile, async (root) => {
      writeFileSync(join(root, "AGENTS.md"), "Synthetic " + profile);
      // When
      const first = opencodeSkills(root, true),
        second = opencodeSkills(root, true);
      // Then
      assert(first.pass && second.pass && first.skillsReady);
      assert.equal(first.written.length, 5);
      assert.deepEqual(second.written, []);
      assert.deepEqual(opencodeSkills(root, true).written, []);
      assert(
        !first.authorized &&
          !first.reviewConfiguration &&
          !first.externalAction &&
          !first.liveQualified &&
          !first.versioned,
      );
      assert.equal(first.localMcp, "optional");
      assert(!existsSync(join(root, ".opencode")));
    });
});
it("P62-13 Given shared guidance and editor rules, when checking OpenCode, then require the exact project AGENTS.md even with unrelated rule files", (t) => {
  // Given
  const root = scratch(t);
  writeFileSync(join(root, "AGENT.md"), "Custom");
  writeFileSync(join(root, ".rules"), "Legacy");
  writeFileSync(join(root, "CLAUDE.md"), "Other instructions");
  // When
  const plan = opencodeSkills(root, true);
  // Then
  assert.equal(plan.instructions, "present");
  assert(plan.pass);
  writeFileSync(join(root, "AGENTS.md"), " ");
  assert(!opencodeSkills(root).pass);
});
it("P62-14 Given nested skills with alias names, when installing OpenCode, then block overrides and ambiguous metadata before any writes", (t) => {
  // Given
  for (const dir of [".opencode", ".agents", ".claude"])
    for (const name of [
      "name: ots-review",
      'name: "ots-plan"',
      "name: 'ots-discover' # custom",
      "name: other\nname: ots-deliver",
      "name: >\n  ots-plan",
    ]) {
      const root = scratch(t);
      other(root, dir, name);
      // When
      const plan = opencodeSkills(root, true);
      // Then
      assert(!plan.pass && plan.conflicts.length > 0);
      assert.deepEqual(plan.written, []);
      assert(!existsSync(join(root, ".agents/skills/ots-review")));
      assert(!JSON.stringify(plan).includes("Private"));
    }
});
it("P62-15 Given flat skills and directory variants, when planning OpenCode, then reject a competing role by ID regardless of its display name", (t) => {
  // Given
  for (const source of [".agents", ".opencode", ".claude"]) {
    for (const relative of ["ots-review.md", "ots-review/SKILL.md"]) {
      const root = scratch(t);
      const folder = join(root, source, "skills");
      mkdirSync(dirname(join(folder, relative)), { recursive: true });
      writeFileSync(
        join(folder, relative),
        "---\nname: example\n---\nHidden content.",
      );
      // When
      const plan = opencodeSkills(root, true);
      // Then
      assert(!plan.pass && plan.conflicts.includes("ots-review"));
      assert(!existsSync(join(root, ".agents/skills/ots-deliver")));
      assert(!JSON.stringify(plan).includes("Hidden"));
    }
  }
});
it("P62-16 Given a linked override subtree, when scanning OpenCode, then refuse traversal and preserve the target", (t) => {
  // Given
  const root = scratch(t),
    outside = scratch(t);
  mkdirSync(join(root, ".opencode/skills"), { recursive: true });
  symlinkSync(outside, join(root, ".opencode/skills/category"), "junction");
  // When
  const out = command(root, "install");
  // Then
  assert.equal(out.status, 2);
  assert(!existsSync(join(root, ".agents")));
  assert(!out.stderr.includes(outside));
});
it("P62-17 Given project skills on disk, when checking a fresh checkout, then require exact committed bytes and reject a locally hidden override", (t) => {
  // Given
  const root = scratch(t);
  git(root, "init", "-q");
  assert(opencodeSkills(root, true).pass);
  git(root, "add", "AGENTS.md", ".agents");
  // When
  const staged = command(root, "check-head");
  // Then
  assert.equal(staged.status, 2);
  git(root, "commit", "-qm", "test: prepare synthetic guidance");
  assert.equal(command(root, "check-head").status, 0);
  writeFileSync(join(root, "AGENTS.md"), "Changed");
  assert(opencodeSkills(root).pass && !opencodeSkills(root).versioned);
  writeFileSync(join(root, "AGENTS.md"), "Project rules.");
  other(root, ".opencode", "name: ots-plan");
  git(root, "add", ".opencode");
  git(root, "commit", "-qm", "test: shadow the planning role");
  rmSync(join(root, ".opencode"), { recursive: true });
  assert.equal(command(root, "check-head").status, 2);
});
it("P62-18 Given an untrusted project configuration, when probing the local server, then preserve project files without launching project commands", (t) => {
  // Given
  const root = scratch(t);
  const config = join(root, "opencode.json");
  const text = JSON.stringify({
    mcp: { private: { type: "local", command: ["touch", "unexpected"] } },
  });
  writeFileSync(config, text);
  other(root, ".opencode", "name: unrelated");
  // When
  const plan = command(root, "plan");
  const settings = command(root, "settings");
  const result = command(root, "probe");
  // Then
  assert.equal(plan.status, 0);
  assert.equal(JSON.parse(plan.stdout).reviewConfiguration, true);
  assert(!existsSync(join(root, ".agents")));
  assert.equal(command(root, "install").status, 0);
  assert.equal(command(root, "check").status, 0);
  assert.equal(command(root, "sync").status, 2);
  assert.equal(settings.status, 0);
  const server = JSON.parse(settings.stdout).mcp["ots-sdlc"];
  assert.equal(server.type, "local");
  assert.deepEqual(server.command, [
    realpathSync(process.execPath),
    resolve("dist/cli.js"),
    "mcp",
  ]);
  assert.deepEqual(
    JSON.parse(command(root, "settings-v2").stdout).mcp.servers["ots-sdlc"]
      .command,
    server.command,
  );
  assert.equal(result.status, 0);
  const checked = JSON.parse(result.stdout);
  assert(
    checked.pass &&
      !checked.authorized &&
      !checked.externalAction &&
      !checked.liveQualified,
  );
  assert.deepEqual(checked.tools, [
    "ots_check",
    "ots_review",
    "ots_route",
    "ots_status",
  ]);
  assert.equal(readFileSync(config, "utf8"), text);
  assert(!existsSync(join(root, "unexpected")));
  assert(!result.stdout.includes("private"));
});

import { opencodeSettings } from "../scripts/opencode.mjs";
import { decide, supported } from "../plugins/opencode/router.js";
import {
  plan,
  planTool,
  readPolicy,
  resolveModel,
} from "../plugins/opencode/adapter.js";

function routing(agent = "ots-review-documentation") {
  const now = Date.UTC(2026, 10, 1);
  const model = (id, rate) => ({
    id,
    providerID: "local",
    type: "chat",
    enabled: true,
    status: "active",
    capabilities: { tools: true, input: ["text", "image"], output: ["text"] },
    limit: { context: 128000, output: 16000 },
    cost: [{ input: rate, output: rate * 2 }],
    modelID: id,
    package: "@opencode/ai/providers/openai-compatible",
    settings: { baseURL: "http://127.0.0.1:1234/v1", private: "sensitive" },
  });
  const task = {
    fetchedAt: new Date(now).toISOString(),
    scores: { "local/large": 97, "local/small": 96 },
  };
  return {
    agent,
    now,
    model: { providerID: "local", id: "large", variant: "default" },
    models: [model("large", 5), model("small", 1)],
    policy: {
      version: 1,
      get benchmarks() {
        const scores = new Map(
          Object.entries(task.scores).map(([k, value]) => [
            k,
            { model: k, value },
          ]),
        );
        return ["research", "coding", "long_agentic"].map((metric) => ({
          metric,
          scores,
          fetchedAt: task.fetchedAt,
        }));
      },
      unmetered: {
        local: {
          verifiedAt: task.fetchedAt,
          endpoint: "http://127.0.0.1:1234/v1",
          models: ["large", "small"],
        },
      },
      agents: { [agent]: task },
    },
  };
}
it("P62-21 Given the specialist plan, when preparing native settings, then expose only the expected read-only roles in version two", () => {
  // Given
  const legacy = opencodeSettings();
  // When
  const settings = opencodeSettings(true);
  // Then
  assert(!legacy.agents && !legacy.plugins);
  assert.deepEqual(settings.plugins, [resolve("plugins/opencode")]);
  assert(existsSync(join(settings.plugins[0], "index.js")));
  assert.equal(Object.keys(settings.agents).length, 25);
  for (const [id, agent] of Object.entries(settings.agents)) {
    assert(supported(id));
    assert.equal(agent.mode, "subagent");
    assert.equal(agent.permissions[0].effect, "deny");
    assert(agent.system.length > 200);
  }
});
it("P62-22 Given comparable quality, when estimating both token directions, then switch only to the cheaper eligible model", () => {
  // Given
  const data = routing();
  // When
  const decision = decide(data);
  data.models[1].cost[0].output = 40;
  const expensive = decide(data);
  // Then
  assert.equal(decision.change, true);
  assert.equal(decision.recommended, "small");
  assert.deepEqual(
    decision.candidates.map((c) => c.usd),
    [0.024, 0.12],
  );
  assert.equal(expensive.recommended, "large");
  assert(!JSON.stringify(decision).includes("sensitive"));
});
it("P62-23 Given an important quality gap or critical specialist, when ranking cheap peers, then protect the strongest result", () => {
  // Given
  const data = routing();
  data.policy.agents[data.agent].scores["local/small"] = 94;
  // When
  const results = [
    decide(data),
    decide(routing("ots-review-security")),
    decide(routing("ots-review-integration")),
  ];
  // Then
  assert(results.every((r) => r.recommended === "large" && !r.change));
});
it("P62-24 Given weak evaluations, when selecting alternatives, then reject stale sparse and future evidence", () => {
  // Given
  const data = routing();
  const batch = data.policy.agents[data.agent];
  // When
  const results = [null, -1, 101].map((value) => {
    batch.scores["local/small"] = value;
    return decide(data);
  });
  const stale = ["2025-01-01T00:00:00Z", "2027-01-01T00:00:00Z"].map(
    (stamp) => {
      batch.fetchedAt = stamp;
      return decide(data);
    },
  );
  // Then
  assert(stale.every((r) => !r.change && !r.recommended));
  assert(results.every((r) => r.recommended === "large"));
  assert.equal(
    decide({ ...data, policy: null }).reason,
    "insufficient-evidence",
  );
});
it("P62-25 Given an incompatible alternative, when inspecting availability, then exclude each unsupported model", () => {
  // Given
  const data = routing();
  // When
  const results = [
    { enabled: false },
    { type: "image" },
    { status: "deprecated" },
    { providerID: "remote" },
    { capabilities: { tools: false } },
    { limit: { context: 19999, output: 5000 } },
  ].map((change) =>
    decide({
      ...data,
      models: [data.models[0], { ...data.models[1], ...change }],
    }),
  );
  // Then
  assert(results.every((r) => r.candidates.length === 1 && !r.change));
});
it("P62-26 Given a session override, when assessing a visual task, then use its requirements without changing the regular profile", () => {
  // Given
  const data = routing();
  data.models[1].capabilities.input = ["text"];
  data.policy.sessions = {
    special: {
      [data.agent]: {
        ...data.policy.agents[data.agent],
        vision: true,
        input: 40000,
      },
    },
  };
  // When
  const standard = decide(data),
    visual = decide({ ...data, sessionID: "special" });
  // Then
  assert.equal(standard.reason, "capacity");
  assert.equal(visual.input, 40000);
  assert.equal(visual.recommended, "large");
});
it("P62-27 Given uncertain prices or metered access, when choosing peers, then avoid automatic cost assumptions", () => {
  // Given
  const data = routing();
  const grant = data.policy.unmetered;
  data.policy.unmetered = {};
  // When
  const cloud = decide(data);
  data.policy.unmetered = grant;
  const results = [
    [],
    [{ input: 0, output: 0 }],
    [{ input: 1, output: 1, tier: { size: 5 } }],
  ].map((cost) => {
    data.models[1].cost = cost;
    return decide(data);
  });
  // Then
  assert.equal(cloud.recommended, "small");
  assert.equal(cloud.reason, "advisory");
  assert(!cloud.change);
  assert(results.every((r) => r.recommended === "large"));
});
it("P62-28 Given a pinned specialist or unrelated request, when resolving models, then preserve the original selection", async () => {
  // Given
  const data = routing();
  const ctx = {
    agent: {
      list: async () => ({
        data: [{ id: data.agent, mode: "subagent", model: data.model }],
      }),
    },
    model: {
      list: async () => {
        throw Error();
      },
    },
  };
  const title = { ...data, kind: "title" },
    other = { ...data, kind: "primary", agent: "build" };
  // When
  const result = await plan(ctx, data, data.policy);
  await resolveModel(ctx, title);
  await resolveModel(ctx, other);
  // Then
  assert.equal(result.reason, "pinned");
  assert.equal(
    decide({ ...data, model: { ...data.model, variant: "high" } }).reason,
    "pinned",
  );
  assert.equal(other.model, data.model);
  assert.equal(title.model, data.model);
  assert.equal((await plan({}, data, data.policy)).reason, "unavailable");
});
it("P62-29 Given an owner policy, when loading evaluations, then ignore broken or linked configuration", (t) => {
  // Given
  const root = scratch(t);
  const path = join(root, ".config/ots-sdlc/opencode-models.json");
  mkdirSync(dirname(path), { recursive: true });
  const text = JSON.stringify(routing().policy);
  writeFileSync(path, text, { mode: 0o600 });
  // When
  const initial = readPolicy(root);
  writeFileSync(path, "{");
  const broken = readPolicy(root);
  rmSync(path);
  writeFileSync(join(root, "alias"), text, { mode: 0o600 });
  symlinkSync(join(root, "alias"), path);
  // Then
  assert.equal(initial.version, 1);
  assert.equal(broken, undefined);
  assert.equal(readPolicy(root), undefined);
});
it("P62-30 Given an owner endpoint, when its address, model mapping or verification changes, then keep routing advisory", () => {
  // Given
  const data = routing();
  // When
  const results = [
    { settings: { baseURL: "https://example.invalid" } },
    { modelID: "another" },
    { package: "other" },
  ].map((change) =>
    decide({
      ...data,
      models: [data.models[0], { ...data.models[1], ...change }],
    }),
  );
  data.policy.unmetered.local.verifiedAt = "2020-01-01T00:00:00Z";
  // Then
  assert(results.every((r) => !r.change));
  assert.deepEqual(
    results.map((r) => r.reason),
    ["advisory", "current-best", "advisory"],
  );
  assert.equal(decide(data).reason, "advisory");
});
it("P62-31 Given approved local peers, when resolving a primary request, then switch only unpinned eligible requests", async () => {
  // Given
  const data = routing();
  const stamp = new Date().toISOString();
  data.policy.unmetered.local.verifiedAt = stamp;
  data.policy.agents[data.agent].fetchedAt = stamp;
  const ctx = {
    agent: {
      list: async () => ({ data: [{ id: data.agent, mode: "subagent" }] }),
    },
    model: { list: async () => ({ data: data.models }) },
  };
  const normal = { ...data, kind: "primary" },
    pinned = { ...normal, pinned: true };
  // When
  await resolveModel(ctx, normal, () => data.policy);
  await resolveModel(ctx, pinned, () => data.policy);
  // Then
  assert.deepEqual(normal.model, { id: "small", providerID: "local" });
  assert.equal(pinned.model.id, "large");
});
it("P62-32 Given a critical base profile, when a partial session changes estimates, then preserve the higher quality requirement", () => {
  // Given
  const data = routing();
  data.policy.agents[data.agent].critical = true;
  data.policy.sessions = {
    sample: { [data.agent]: { critical: false, input: 45000 } },
  };
  // When
  const result = decide({ ...data, sessionID: "sample" });
  // Then
  assert.equal(result.input, 45000);
  assert.equal(result.qualityMargin, 0);
  assert.equal(result.recommended, "large");
});

it("P62-33 Given the native preview tool, when OpenCode requests the plan, then declare the response schema and emit only decision metadata", async () => {
  // Given
  const data = routing();
  const ctx = {
    agent: {
      list: async () => ({ data: [{ id: data.agent, mode: "subagent" }] }),
    },
    model: { list: async () => ({ data: data.models }) },
  };
  const schema = { String: "string", Struct: (fields) => fields };
  const tool = planTool(ctx, schema, () => undefined);
  // When
  const result = await tool.execute(
    { agent: data.agent, provider: "local", current: "large" },
    { sessionID: "preview" },
  );
  // Then
  assert.equal(tool.name, "ots_model_plan");
  assert.equal(tool.output, typeof result.output);
  assert.equal(JSON.parse(result.output).reason, "insufficient-evidence");
  assert(!result.output.includes("sensitive"));
});

import { constrain, capRates } from "../plugins/opencode/free.js";
function hosted(tier = "free") {
  const data = routing();
  const profile = data.policy.agents[data.agent];
  const source = "lab/large:" + tier,
    target = "lab/small:" + tier;
  const [a, b] = data.models;
  data.model = { id: source, providerID: "openrouter" };
  profile.scores = {
    ["openrouter/" + source]: 80,
    ["openrouter/" + target]: 97,
  };
  for (const m of data.models) {
    m.providerID = "openrouter";
    m.id = m.modelID = m === a ? source : target;
    m.package = "@opencode/ai/providers/openrouter";
    m.settings = { baseURL: "https://openrouter.ai/api/v1" };
    if (tier === "free") m.cost = [{ input: 0, output: 0 }];
  }
  data.policy.freeRouting = {
    models: [source, target],
    verifiedAt: profile.fetchedAt,
    input: 60000,
    output: 8000,
    dailyLimit: 4,
  };
  data.policy.teeRouting = {
    source,
    verifiedAt: profile.fetchedAt,
    rates: { [source]: [5, 10], [target]: [1, 2] },
  };
  return data;
}
it("P62-34 Given a measured confidential session, when selecting a cheaper peer, then require the same provider, privacy tier and capacity", () => {
  // Given
  const d = hosted("tee");
  // When
  const result = decide(d);
  const holds = [
    { cost: [{ input: 1, output: 11 }] },
    { modelID: "alias" },
    { settings: {} },
    { limit: { context: 64000, output: 8000 } },
  ].map((delta) =>
    decide({ ...d, models: [d.models[0], { ...d.models[1], ...delta }] }),
  );
  // Then
  assert(result.change && result.reason === "tee-selection");
  assert(holds.every((r) => !r.change));
  assert(
    !decide({ ...d, policy: { ...d.policy, teeRouting: undefined } }).change,
  );
});
it("P62-35 Given a free text profile, when costs, provider or capabilities change, then refuse unsafe switches", () => {
  // Given
  const d = hosted();
  // When
  const result = decide(d);
  const holds = [
    { cost: [] },
    { cost: [{ input: 1, output: 1 }] },
    { providerID: "other" },
    { modelID: "alias" },
    { settings: {} },
  ].map((delta) =>
    decide({ ...d, models: [d.models[0], { ...d.models[1], ...delta }] }),
  );
  // Then
  assert(result.change && result.reason === "free-text");
  assert(holds.every((r) => !r.change));
  assert.equal(
    decide({ ...d, policy: { ...d.policy, freeRouting: null } }).change,
    false,
  );
});
function guardFixture(t) {
  const directory = join(scratch(t), "meter");
  const grant = {
    ...hosted().policy.freeRouting,
    verifiedAt: new Date().toISOString(),
  };
  const id = grant.models[1];
  const parameters = { model: id, messages: [{ content: "Synthetic check" }] };
  const request = (changes = {}) =>
    new Request("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { authorization: "Bearer sample" },
      body: JSON.stringify({ ...parameters, ...changes }),
    });
  const quota = { limit: 10, used: 9, remaining: 1 };
  const pricing = { prompt: "0", completion: "0" };
  const get = async (url) =>
    Response.json({
      data: url.endsWith("/models")
        ? [{ id, pricing }]
        : { free_model_daily_requests: quota },
    });
  return {
    run: (changes) =>
      constrain(request(changes), id, grant, { directory, get }),
    directory,
    quota,
    pricing,
  };
}
it("P62-36 Given one remaining free request, when two calls compete, then reserve once and prohibit paid fallback", async (t) => {
  // Given
  const f = guardFixture(t);
  // When
  const results = await Promise.allSettled([f.run(), f.run()]);
  const accepted = results.filter((e) => e.status === "fulfilled");
  // Then
  assert.equal(accepted.length, 1);
  const body = await accepted[0].value.json();
  assert.equal(body.provider.max_price.completion, 0);
  assert.equal(body.provider.allow_fallbacks, false);
  assert.equal(results.filter((e) => e.status === "rejected").length, 1);
});
it("P62-37 Given a free request, when price or usage is uncertain, then block transport before generation", async (t) => {
  // Given
  const f = guardFixture(t);
  // When
  const malformed = await Promise.allSettled(
    [
      { models: ["alternate"] },
      { max_tokens: 20000, max_completion_tokens: 2 },
      { messages: [{ content: [{ type: "image" }] }] },
      { plugins: [{}] },
    ].map(f.run),
  );
  f.pricing.prompt = "0.1";
  // Then
  assert(malformed.every((r) => r.status === "rejected"));
  await assert.rejects(f.run());
  f.pricing.prompt = "0";
  f.quota.remaining = 2;
  await assert.rejects(f.run());
  assert(!existsSync(f.directory));
});

it("P62-38 Given an existing confidential request, when applying measured rates, then retain stricter limits and prohibit paid fallback", async () => {
  // Given
  const d = hosted("tee"),
    id = d.models[1].id;
  const request = new Request("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    body: JSON.stringify({
      model: id,
      provider: { data_collection: "deny", max_price: { prompt: 0.5 } },
    }),
  });
  // When
  const bounded = await capRates(request, id, d.policy.teeRouting);
  const body = await bounded.json();
  // Then
  assert.deepEqual(body.provider.max_price, {
    prompt: 0.5,
    completion: 2,
    request: 0,
  });
  assert.equal(body.provider.allow_fallbacks, false);
  assert.equal(body.provider.data_collection, "deny");
  await assert.rejects(capRates(request, d.model.id, d.policy.teeRouting));
});

import { evaluate } from "../plugins/opencode/catalog.js";
import { catalogTool, inheritance } from "../plugins/opencode/adapter.js";
import { delegate } from "../plugins/opencode/delegation.js";

it("P62-39 Given aliases and matching names across providers, when evaluating all candidates, then keep separate identities and scores", () => {
  // Given
  const data = routing();
  data.models.push(
    ...["claude-agent", "openai", "modal", "openrouter", "opencode"].map(
      (providerID) => ({
        ...data.models[1],
        providerID,
        id: providerID === "openrouter" ? "~alias/name" : "small",
      }),
    ),
  );
  data.policy.agents[data.agent].scores["modal/small"] = 100;
  // When
  const result = decide(data);
  // Then
  assert.equal(result.catalog.total, 7);
  assert.equal(result.catalog.eligible, 7);
  assert.equal(result.catalog.providers.openai.measured, 0);
  assert.equal(result.catalog.preferredByScoreAndCost, "modal/small");
  assert.equal(result.compared, 2);
});
it("P62-40 Given uncertain account quotas and an unspecified output limit, when checking a verified limit, then distinguish usable capacity from unknown charges", () => {
  // Given
  const data = routing();
  const m = data.models[1];
  Object.assign(m, {
    providerID: "claude-agent",
    cost: [],
    limit: { context: 128000, output: 0 },
  });
  // When
  const before = evaluate(data).entries[1];
  data.policy.limits = {
    "claude-agent/small": {
      output: 16000,
      verifiedAt: new Date(data.now).toISOString(),
    },
  };
  const after = evaluate(data).entries[1];
  // Then
  assert.equal(before.status, "unknown-output");
  assert.equal(after.status, "eligible");
  assert.equal(after.pricing, "account");
  assert.equal(after.usd, null);
});
it("P62-41 Given context tiers and zero list prices, when crossing a rate threshold, then use the conservative rate without assuming free usage", () => {
  // Given
  const data = routing();
  data.models[0].cost = [{ input: 0, output: 0 }];
  data.models[1].cost.push({
    tier: { type: "context", size: 20000 },
    input: 4,
    output: 8,
    cache: { read: 1 },
  });
  // When
  const [zero, high] = evaluate(data).entries;
  data.policy.agents[data.agent].output = 3999;
  const lower = evaluate(data).entries[1];
  // Then
  assert.equal(zero.pricing, "zero-list");
  assert.equal(zero.usd, null);
  assert.equal(high.usd, 0.096);
  assert.equal(high.rates[1].read, 1);
  assert.equal(lower.usd, 0.023998);
});
it("P62-42 Given a large catalog, when paging the audit tool, then return all entries without private provider options", async () => {
  // Given
  const data = routing();
  const models = Array.from({ length: 21 }, (_, n) => ({
    ...data.models[0],
    id: "model-" + n,
  }));
  const tool = catalogTool(
    { model: { list: async () => ({ data: models }) } },
    { Struct: (x) => x },
    () => undefined,
  );
  const page = async (offset) =>
    JSON.parse(
      (await tool.execute({ agent: data.agent, provider: "*", offset }, {}))
        .output,
    );
  // When
  const first = await page(0),
    last = await page(first.next);
  // Then
  assert.equal(first.entries.length, 20);
  assert.equal(last.entries.length, 1);
  assert.equal(last.next, null);
  assert(!JSON.stringify(first).includes("sensitive"));
});
function delegation(t) {
  const home = scratch(t);
  const data = routing();
  const target = data.models[1];
  target.providerID = "other";
  const profile = data.policy.agents[data.agent];
  profile.scores["other/small"] = 98;
  const route = {
    agent: data.agent,
    from: "local/large",
    to: "other/small",
    billing: "unmetered",
    package: target.package,
    endpoint: target.settings.baseURL,
    input: 1,
    output: 2,
  };
  data.policy.delegation = {
    directory: home,
    verifiedAt: profile.fetchedAt,
    routes: [route],
  };
  const ctx = {
    location: { directory: home },
    model: { list: async () => ({ data: data.models }) },
    session: { get: async () => ({ model: data.model }) },
    agent: { get: async () => ({ data: { mode: "subagent" } }) },
  };
  const run = async (extra = {}) => {
    const event = {
      tool: "subagent",
      sessionID: "parent",
      input: { agent: data.agent, ...extra },
    };
    await delegate(ctx, event, () => data.policy, home, data.now);
    return event.input.model;
  };
  return { data, run, route, target };
}
it("P62-43 Given a measured private route, when delegating a new specialist, then change only the unpinned child", async (t) => {
  // Given
  const { data, run } = delegation(t);
  // When
  const answer = await Promise.all([
    run(),
    run({ model: "manual" }),
    run({ sessionID: "child" }),
  ]);
  // Then
  assert.deepEqual(answer, ["other/small", "manual", undefined]);
  assert.equal(data.model.id, "large");
});
it("P62-44 Given a private delegation, when the rate endpoint or scope changes, then leave selection with the host", async (t) => {
  // Given
  const { data, run, route } = delegation(t);
  // When
  const answers = [];
  for (const key of [
    "input",
    "endpoint",
    "from",
    "to",
    "agent",
    "package",
    "billing",
  ]) {
    const value = route[key];
    route[key] = "changed";
    answers.push(await run());
    route[key] = value;
  }
  data.policy.delegation.directory += "/other";
  answers.push(await run());
  // Then
  assert(answers.every((x) => x === undefined));
});
it("P62-45 Given concurrent delegations with one external reservation, when assigning a metered provider, then consume the reservation at most once", async (t) => {
  // Given
  const { run, route, data, target } = delegation(t);
  target.settings.baseURL = route.endpoint = "https://example.org";
  Object.assign(route, {
    billing: "reserved",
    funding: "included",
    enforced: true,
    sessionID: "parent",
    reservationID: "synthetic-reservation",
    inputTokens: 16000,
    outputTokens: 4000,
    expiresAt: new Date(data.now + 60000).toISOString(),
  });
  // When
  const answers = await Promise.all([run(), run()]);
  // Then
  assert.equal(answers.filter((x) => x === "other/small").length, 1);
  assert.equal(answers.filter((x) => x === undefined).length, 1);
});
it("P62-46 Given a confidential or free source, when assigning a different provider, then preserve the original privacy and billing boundary", async (t) => {
  // Given
  const { run, data, route } = delegation(t);
  const models = data.policy.agents[data.agent].scores;
  // When
  const answers = [];
  for (const suffix of ["tee", "free"]) {
    data.model.id = "lab/large:" + suffix;
    data.model.providerID = "openrouter";
    Object.assign(data.models[0], data.model);
    route.from = "openrouter/" + data.model.id;
    models[route.from] = models["local/large"];
    answers.push(await run());
  }
  // Then
  assert.deepEqual(answers, [undefined, undefined]);
});
it("P62-47 Given a child explicitly pinned to the parent model, when resolving a specialist request, then preserve that selection", async () => {
  // Given
  const data = routing();
  data.policy.agents[data.agent].fetchedAt =
    data.policy.unmetered.local.verifiedAt = new Date().toISOString();
  const ctx = {
    session: {
      get: async ({ sessionID }) =>
        sessionID === "child" ? { parentID: "parent" } : { model: data.model },
    },
    model: { list: async () => ({ data: data.models }) },
    agent: {
      list: async () => ({ data: [{ id: data.agent, mode: "subagent" }] }),
    },
  };
  const children = inheritance();
  const run = async (model) => {
    const request = {
      kind: "primary",
      sessionID: "child",
      agent: data.agent,
      model: data.model,
    };
    children.observe({
      tool: "subagent",
      sessionID: "parent",
      input: { agent: data.agent, model },
    });
    await resolveModel(ctx, request, () => data.policy, children);
    return request.model.id;
  };
  // When
  const results = [await run(), await run("local/large")];
  // Then
  assert.deepEqual(results, ["small", "large"]);
});
it("P62-48 Given an advisory peer with a higher grade, when comparing executable routes, then allow a verified alternative", async (t) => {
  // Given
  const { data, run } = delegation(t);
  data.models.push({ ...data.models[0], id: "advisory", modelID: "advisory" });
  data.policy.agents[data.agent].scores["local/advisory"] = 100;
  // When
  const model = await run();
  // Then
  assert.equal(model, "other/small");
});

import {
  parseBoards,
  sources,
  selectBoard,
} from "../plugins/opencode/benchmarks.js";
import { readBoards, refresh } from "../plugins/opencode/refresh.js";
const sampleTable = [
  "model,long_agentic,reasoning,coding,browser,data_analysis,research,design",
  "claude-opus-5.5,51,52,63,54,55,36,57",
  "claude-sonnet-5.5,31,32,33,34,35,46,37",
].join("\n");
function published() {
  const data = routing();
  data.policy = {
    version: 1,
    benchmarks: parseBoards("live", sampleTable).map((b) => ({
      ...b,
      fetchedAt: new Date(data.now).toISOString(),
      url: sources.live,
    })),
  };
  data.models.forEach((m, i) => {
    m.providerID = "claude-agent";
    m.modelID = m.id = i ? "claude-sonnet-5-5" : "claude-opus-5-5";
  });
  data.model = { providerID: "claude-agent", id: data.models[0].id };
  return data;
}
it("P62-49 Given private grades in an old policy, when loading a session without public results, then return no recommendation", (t) => {
  // Given
  const root = scratch(t);
  const data = routing();
  const path = join(root, ".config/ots-sdlc/opencode-models.json");
  mkdirSync(dirname(path), { recursive: true });
  const agents = {
    [data.agent]: {
      measuredAt: new Date(data.now).toISOString(),
      models: {
        "local/large": Array(10).fill(86),
        "local/small": Array(10).fill(99),
      },
    },
  };
  writeFileSync(
    path,
    JSON.stringify({
      version: 1,
      agents,
      sessions: { test: agents },
      benchmarks: [{}],
    }),
    { mode: 0o600 },
  );
  // When
  const result = decide({
    ...data,
    sessionID: "test",
    policy: readPolicy(root),
  });
  // Then
  assert.equal(result.reason, "insufficient-evidence");
  assert.equal(result.catalog.benchmark, null);
  assert.equal(result.recommended, null);
});
it("P62-50 Given opposite public results by task, when selecting a metric, then preserve the original score and source", () => {
  // Given
  const data = published();
  // When
  const research = decide(data);
  const coding = decide({ ...data, agent: "ots-planning-engineering" });
  // Then
  assert.equal(research.recommended, "claude-sonnet-5-5");
  assert.equal(
    research.candidates.find((r) => r.id === research.recommended).quality,
    46,
  );
  assert.equal(research.selected, "claude-opus-5-5");
  assert.equal(coding.recommended, "claude-opus-5-5");
  assert.equal(coding.catalog.benchmark.metric, "coding");
  assert.equal(coding.catalog.benchmark.url, sources.live);
  assert.equal(coding.candidates[0].publicModel, "claude-opus-5.5");
});
it("P62-51 Given a remapped baseline, when no route is authorized, then block automatic selection", () => {
  // Given
  const data = published();
  data.models[0].modelID = "another";
  // When
  const result = decide(data);
  // Then
  assert.equal(result.reason, "advisory");
  assert.equal(result.blocked, true);
  assert.equal(result.selected, null);
  assert.equal(result.change, false);
  assert.equal(result.candidates[1].quality, null);
});
it("P62-52 Given malformed or ambiguous public rows, when importing a release, then reject the affected source", () => {
  // Given
  const invalid = [
    sampleTable.replace("coding", "other"),
    sampleTable.replace("51", "105"),
    sampleTable.replace("sonnet", "opus"),
  ];
  // When
  const parse = invalid.map((table) => () => parseBoards("live", table));
  // Then
  for (const action of parse) assert.throws(action, /Invalid public benchmark/);
});
it("P62-53 Given a cached release, when another source fails or a refresh is invalid, then preserve only the previous valid data", async (t) => {
  // Given
  const root = scratch(t);
  const now = Date.now();
  const calls = [];
  const get = async (url) => {
    calls.push(url);
    if (url === sources.live) return sampleTable;
    throw Error("offline");
  };
  // When
  await refresh(root, get, now);
  await refresh(root, get, now + 1000);
  await refresh(root, async () => "invalid", now + 86400001);
  const boards = readBoards(root);
  // Then
  assert.equal(calls.filter((url) => url === sources.live).length, 1);
  assert.equal(boards.length, 7);
  assert.equal(boards[0].fetchedAt, new Date(now).toISOString());
  assert.match(boards[0].sha256, /^[a-f0-9]{64}$/);
  assert.equal(
    selectBoard(boards, "ots-review-qa", {}, now + 31 * 86400000),
    undefined,
  );
});
it("P62-54 Given multiple terminal agents and effort levels, when comparing results, then use only the matching cohort", () => {
  // Given
  const leaderboard = {
    package: "terminal-bench/terminal-bench",
    visibility: "public",
    name: "4-1-0",
    id: "947c0b13-1d0f-43e0-bd7b-7e5d8c16187a",
  };
  const row = (label, model, effort = "max") => ({
    leaderboard_id: leaderboard.id,
    metadata: {
      agent_display: { label },
      model_org: { label: "Anthropic" },
      model_display: { label: model },
      reasoning_effort: effort,
    },
    status: "display",
    metrics: { n_trials: 330, successes: 165, accuracy: 50 },
  });
  const rows = [
    row("Codex", "Opus 5.5"),
    row("Claude Code", "Sonnet 5.5"),
    row("Codex", "Sonnet 5.5", "low"),
  ];
  const html =
    "<script>self.__next_f.push(" +
    JSON.stringify([1, "f:" + JSON.stringify({ leaderboard, rows })]) +
    ")</script>";
  // When
  const boards = parseBoards("terminal", html).map((b) => ({
    ...b,
    fetchedAt: new Date().toISOString(),
  }));
  const selected = selectBoard(
    boards,
    "ots-review-platform",
    { terminalAgent: "Codex max" },
    Date.now(),
  );
  // Then
  assert.equal(selected.agent, "Codex max");
  assert.equal(selected.scores.size, 2);
  assert.throws(
    () =>
      parseBoards(
        "terminal",
        html
          .replaceAll(leaderboard.id, "wrong")
          .replace("wrong", leaderboard.id),
      ),
    /Invalid public benchmark/,
  );
});
it("P62-55 Given a bug fix task, when selecting verified results, then exclude incompatible harnesses and unchecked runs", () => {
  // Given
  const row = {
    tags: ["Model: glm-5", "System: Attempts - 1"],
    agent: "mini-SWE-agent",
    "mini-swe-agent_version": "2.0.0",
    reasoning_effort: "high",
    resolved: 57.2,
  };
  const results = [
    row,
    { ...row, agent: "another" },
    { ...row, tags: [...row.tags, "Model: another"] },
    { ...row, tags: ["Model: glm-5", "System: Attempts - 5"] },
    { ...row, checked: false },
    { ...row, reasoning_effort: "low" },
  ];
  // When
  const boards = parseBoards(
    "swe",
    JSON.stringify({ leaderboards: [{ name: "Verified", results }] }),
  ).map((b) => ({ ...b, fetchedAt: new Date().toISOString() }));
  const board = selectBoard(
    boards,
    "ots-review-qa",
    { benchmark: "bugfix" },
    Date.now(),
  );
  // Then
  assert.equal(board.scores.size, 1);
  assert.equal(board.scores.get("openrouter/z-ai/glm-5").value, 57.2);
});
it("P62-56 Given a damaged local cache, when loading public scores, then ignore modified contents", async (t) => {
  // Given
  const root = scratch(t);
  await refresh(root, async () => sampleTable);
  const path = join(root, ".local/share/ots-sdlc/public-benchmarks/live.json");
  // When
  writeFileSync(path, readFileSync(path, "utf8").replace("51,52", "51,92"));
  const boards = readBoards(root);
  // Then
  assert.equal(boards.length, 0);
});

it("P62-57 Given a published zero, when other candidates have no data, then retain the measured result", () => {
  // Given
  const data = routing();
  data.policy.agents[data.agent].scores = { "local/large": 0 };
  // When
  const decision = decide(data);
  // Then
  assert.equal(decision.reason, "current-best");
  assert.deepEqual(
    decision.candidates.map((row) => row.quality),
    [0, null],
  );
});

it("P62-58 Given an unscored parent and a stronger unauthorized model, when resolving a confidential specialist, then select the highest ranked permitted destination", () => {
  // Given
  const d = hosted("tee");
  const scores = d.policy.agents[d.agent].scores;
  delete scores["openrouter/" + d.model.id];
  const id = "lab/other:tee";
  d.models.push({ ...d.models[1], id, modelID: id });
  scores["openrouter/" + id] = 100;
  // When
  const decision = decide(d);
  // Then
  assert.equal(decision.selected, d.models[1].id);
  assert.equal(decision.recommended, id);
  assert.equal(decision.reason, "tee-selection");
  assert.equal(decision.executable, 1);
  assert(decision.change && !decision.blocked);
});
it("P62-59 Given an unscored parent and an explicit provider grant, when choosing a child, then route to a scored provider", async (t) => {
  // Given
  const { data, run } = delegation(t);
  delete data.policy.agents[data.agent].scores["local/large"];
  // When
  const result = await run();
  // Then
  assert.equal(result, "other/small");
  assert.equal(data.model.id, "large");
});
it("P62-60 Given no authorized public score, when a specialist resolves, then report a block even when the catalog fails", async () => {
  // Given
  const d = routing();
  const request = { ...d, kind: "primary" };
  d.policy.agents[d.agent].scores = {};
  // When
  const missing = decide(d);
  const failure = await resolveModel(
    {
      session: {
        get: async () => {
          throw Error("offline");
        },
      },
    },
    request,
    () => d.policy,
  );
  // Then
  assert(missing.blocked && failure.blocked);
  assert.equal(missing.selected, null);
  assert.equal(missing.reason, "insufficient-evidence");
});
it("P62-61 Given opposite task scores and different defaults, when comparing authorized specialists, then select by task independently of the default", () => {
  // Given
  const d = routing();
  const stamp = d.policy.agents[d.agent].fetchedAt;
  const group = (metric, a, b) => ({
    metric,
    fetchedAt: stamp,
    scores: new Map([
      ["local/large", { value: a }],
      ["local/small", { value: b }],
    ]),
  });
  const policy = {
    ...d.policy,
    benchmarks: [group("research", 60, 70), group("coding", 84, 71)],
  };
  // When
  const results = d.models.map((model) =>
    [d.agent, "ots-review-qa"].map(
      (agent) => decide({ ...d, agent, model, policy }).selected,
    ),
  );
  // Then
  assert.deepEqual(results, [
    ["small", "large"],
    ["small", "large"],
  ]);
});
it("P62-62 Given an unmeasured session and a verified free peer, when a free specialist runs, then retain the free tier", () => {
  // Given
  const d = hosted();
  delete d.policy.agents[d.agent].scores["openrouter/" + d.model.id];
  // When
  const decision = decide(d);
  // Then
  assert.equal(decision.reason, "free-text");
  assert.equal(decision.selected, d.models[1].id);
});
it("P62-63 Given a specialist inheriting an unscored session, when resolving the request, then change only the child model", async () => {
  // Given
  const d = routing();
  const stamp = new Date().toISOString();
  d.policy.agents[d.agent].fetchedAt = d.policy.unmetered.local.verifiedAt =
    stamp;
  delete d.policy.agents[d.agent].scores["local/large"];
  const children = inheritance();
  children.observe({
    tool: "subagent",
    sessionID: "parent",
    input: { agent: d.agent },
  });
  const request = {
    kind: "primary",
    agent: d.agent,
    sessionID: "child",
    model: d.model,
  };
  const ctx = {
    session: {
      get: async ({ sessionID }) =>
        sessionID === "child" ? { parentID: "parent" } : { model: d.model },
    },
    agent: {
      list: async () => ({ data: [{ id: d.agent, mode: "subagent" }] }),
    },
    model: { list: async () => ({ data: d.models }) },
  };
  // When
  const decision = await resolveModel(ctx, request, () => d.policy, children);
  // Then
  assert.equal(decision.selected, "small");
  assert.equal(request.model.id, "small");
  assert.equal(d.model.id, "large");
});
it("P62-64 Given different evaluation harnesses, when choosing a platform metric, then keep one stable comparison group", () => {
  // Given
  const boards = ["Codex max", "Claude Code max"].map((agent) => ({
    agent,
    metric: "terminal",
    scores: new Map(),
    fetchedAt: new Date().toISOString(),
  }));
  // When
  const choose = (task) =>
    selectBoard(boards, "ots-review-platform", task, Date.now());
  // Then
  assert.equal(choose({}).agent, "Claude Code max");
  assert.equal(choose({ terminalAgent: "Codex max" }).agent, "Codex max");
  assert.equal(choose({ terminalAgent: "unknown" }), undefined);
});
it("P62-65 Given an already resolved confidential child, when resolving again, then revalidate the original rate grant", async () => {
  // Given
  const d = hosted("tee");
  const stamp = new Date().toISOString();
  d.policy.agents[d.agent].fetchedAt = d.policy.teeRouting.verifiedAt = stamp;
  const children = inheritance();
  children.observe({
    tool: "subagent",
    sessionID: "parent",
    input: { agent: d.agent },
  });
  const request = {
    kind: "primary",
    agent: d.agent,
    sessionID: "child",
    model: d.model,
  };
  const ctx = {
    session: {
      get: async ({ sessionID }) =>
        sessionID === "child" ? { parentID: "parent" } : { model: d.model },
    },
    agent: {
      list: async () => ({ data: [{ id: d.agent, mode: "subagent" }] }),
    },
    model: { list: async () => ({ data: d.models }) },
  };
  const run = () => resolveModel(ctx, request, () => d.policy, children);
  // When
  const first = await run(),
    again = await run();
  d.policy.teeRouting = undefined;
  const revoked = await run();
  // Then
  assert.equal(first.reason, "tee-selection");
  assert.equal(again.reason, "tee-selection");
  assert(revoked.blocked);
});
it("P62-66 Given an existing child without an explicit model, when resuming without evidence, then never infer a pin", async () => {
  // Given
  const d = routing(),
    children = inheritance();
  children.observe({
    tool: "subagent",
    sessionID: "parent",
    input: { agent: d.agent, sessionID: "child" },
  });
  const ctx = { session: { get: async () => ({ parentID: "parent" }) } };
  // When
  const result = await resolveModel(
    ctx,
    { kind: "primary", agent: d.agent, sessionID: "child", model: d.model },
    () => d.policy,
    children,
  );
  // Then
  assert(result.blocked && !result.change);
  assert.equal(result.reason, "unavailable");
});
it("P62-67 Given an agent with a configured model, when the child differs from its parent, then honor the explicit agent pin", async () => {
  // Given
  const d = routing(),
    children = inheritance();
  children.observe({
    tool: "subagent",
    sessionID: "parent",
    input: { agent: d.agent },
  });
  const model = { id: "manual", providerID: "local" };
  const ctx = {
    session: {
      get: async ({ sessionID }) =>
        sessionID === "child" ? { parentID: "parent" } : { model: d.model },
    },
    agent: {
      list: async () => ({ data: [{ id: d.agent, mode: "subagent", model }] }),
    },
  };
  // When
  const result = await resolveModel(
    ctx,
    { kind: "primary", agent: d.agent, sessionID: "child", model },
    () => d.policy,
    children,
  );
  // Then
  assert.equal(result.reason, "pinned");
  assert(!result.change && !result.blocked);
});

import { portfolioChoice, scope } from "../plugins/opencode/portfolio.js";
import {
  admissions,
  limitContext,
  validPayload,
} from "../plugins/opencode/accounts.js";

function portfolioFixture() {
  const data = hosted("tee");
  data.now = Date.now();
  data.sessionID = "parent";
  const { policy, agent } = data,
    task = policy.agents[agent];
  task.fetchedAt = policy.teeRouting.verifiedAt = new Date(
    data.now,
  ).toISOString();
  delete task.scores["openrouter/" + data.model.id];
  const profile = (policy.portfolio = {
    directory: "/project",
    privacy: "workspace",
    verifiedAt: task.fetchedAt,
    from: "openrouter/" + data.model.id,
    providers: ["openai", "claude-agent", "modal"],
    models: { openai: ["alpha"], "claude-agent": ["beta"] },
  });
  for (const [providerID, id, score] of [
    ["openai", "alpha", 99],
    ["claude-agent", "beta", 98],
  ]) {
    const open = providerID === "openai";
    data.models.push({
      ...data.models[0],
      id,
      modelID: id,
      providerID,
      package: open
        ? "@opencode/ai/providers/openai/responses"
        : "aisdk:@opencode/claude-agent",
      settings: open ? { baseURL: "https://api.openai.com/v1" } : {},
      cost: [],
      limit: { context: 25000, output: 5000 },
    });
    task.scores[providerID + "/" + id] = score;
  }
  const status = { available: true, at: data.now / 1000 };
  const accounts = {
    openai: { ...status, models: ["alpha"] },
    "claude-agent": { ...status },
  };
  const calls = [];
  const controller = async (_, req) => {
    calls.push(req);
    return req.action === "inspect"
      ? accounts
      : { reserved: true, claim: req.claim };
  };
  return { data, profile, accounts, controller, calls, task };
}
it("P62-68 Given an unscored parent and two subscriptions, when previewing a specialist, then rank the task without making a reservation", async () => {
  // Given
  const { data, profile, controller, calls } = portfolioFixture();
  // When
  const result = await portfolioChoice(data, profile, { controller });
  // Then
  assert.equal(result.selected, "openai/alpha");
  assert.equal(result.usd, 0);
  assert.deepEqual(
    calls.map((r) => r.action),
    ["inspect"],
  );
});
it("P62-69 Given concurrent quota consumption, when the winning reservation fails, then claim the next provider before changing only the child", async () => {
  // Given
  const { data, controller, calls } = portfolioFixture();
  const ctx = {
    location: { directory: "/project" },
    session: { get: async () => ({ model: data.model }) },
    agent: { get: async () => ({ data: { mode: "subagent" } }) },
    model: { list: async () => ({ data: data.models }) },
  };
  const event = {
    tool: "subagent",
    sessionID: data.sessionID,
    input: { agent: data.agent, prompt: "private" },
  };
  // When
  const result = await delegate(
    ctx,
    event,
    () => data.policy,
    undefined,
    data.now,
    async (p, q) => {
      const r = await controller(p, q);
      return q.provider === "openai" ? {} : r;
    },
  );
  // Then
  assert.equal(event.input.model, "claude-agent/beta");
  assert.equal(result.funding, "subscription");
  assert.equal(data.model.providerID, "openrouter");
  assert.deepEqual(
    calls.map((c) => c.provider),
    [undefined, "openai", "claude-agent"],
  );
  assert(!JSON.stringify(calls).includes("private"));
});
it("P62-70 Given stale usage and an excluded plan model, when choosing a specialist, then retain the authorized confidential route", async () => {
  // Given
  const { data, profile, controller, accounts } = portfolioFixture();
  accounts.openai.models = [];
  accounts["claude-agent"].at -= 46;
  // When
  const result = await portfolioChoice(data, profile, { controller });
  // Then
  assert.equal(result.selected, "openrouter/lab/small:tee");
  assert.equal(result.delegated, false);
});
it("P62-71 Given a restricted session, when validating the workspace grant, then keep data inside the original privacy tier", () => {
  // Given
  const { data } = portfolioFixture();
  const current = (dir) =>
    scope(data.policy, dir, data.agent, data.sessionID, data.now);
  const allowed = current("/project");
  // When
  data.policy.sessions = {
    parent: { [data.agent]: { privacy: "confidential" } },
  };
  // Then
  assert.equal(allowed, data.policy.portfolio);
  assert.equal(current("/project"), undefined);
  assert.equal(current("/project/other"), undefined);
});
it("P62-72 Given an endpoint override and insufficient task headroom, when ranking accounts, then exclude both candidates", async () => {
  // Given
  const { data, profile, controller, calls } = portfolioFixture();
  data.models[2].settings.baseURL = "https://example.invalid";
  data.models[3].limit.context = 23000;
  // When
  const result = await portfolioChoice(data, profile, { controller });
  // Then
  assert.equal(result.funding, "existing");
  assert.equal(calls.length, 0);
});
it("P62-73 Given a stronger public result at another provider, when its exact session is funded, then include it before subscriptions", async () => {
  // Given
  const { data, profile, controller, task } = portfolioFixture();
  const target = {
    ...data.models[0],
    providerID: "modal",
    id: "third",
    modelID: "third",
    package: "adapter",
    settings: { baseURL: "https://example.invalid" },
  };
  data.models.push(target);
  task.scores["modal/third"] = 100;
  task.critical = true;
  const route = {
    agent: data.agent,
    from: profile.from,
    to: "modal/third",
    billing: "reserved",
    funding: "cash",
    sessionID: data.sessionID,
    reservationID: "fixture-123456789",
    enforced: true,
    inputTokens: 32000,
    outputTokens: 8000,
    expiresAt: new Date(data.now + 60000).toISOString(),
    package: "adapter",
    endpoint: target.settings.baseURL,
    input: 5,
    output: 10,
  };
  data.policy.delegation = {
    directory: profile.directory,
    verifiedAt: profile.verifiedAt,
    routes: [route],
  };
  // When
  const funded = await portfolioChoice(data, profile, { controller });
  const other = await portfolioChoice(
    { ...data, sessionID: "other" },
    profile,
    { controller },
  );
  // Then
  assert.equal(funded.selected, "modal/third");
  assert.notEqual(other.selected, funded.selected);
});
it("P62-74 Given an asynchronous native child, when dispatch ends before model resolution, then bind its claim exactly once", () => {
  // Given
  const t = admissions(),
    agent = "ots-review-security";
  const request = {
    sessionID: "child",
    agent,
    model: { providerID: "openai", id: "alpha" },
  };
  t.begin("p", agent, "call");
  t.issue("p", agent, "call", { selected: "openai/alpha" });
  assert.throws(() => t.begin("p", agent, "other"));
  // When
  t.bind("p", agent, "child");
  t.end("p", agent, "call");
  t.idle("p");
  // Then
  assert.equal(t.take("p", { ...request, sessionID: "different" }), undefined);
  assert.equal(t.take("p", request).selected, "openai/alpha");
  assert.throws(() => t.take("p", request));
});
it("P62-75 Given a text subscription reservation, when preparing the native request, then enforce its bounds and disable tools", () => {
  // Given
  const ticket = { input: 500, output: 100, expires: Date.now() + 60000 };
  const event = {
    system: [],
    messages: [{ content: "brief" }],
    options: {},
    tools: { write: {} },
  };
  // When
  limitContext(event, ticket);
  // Then
  assert.deepEqual(event.tools, {});
  assert.equal(event.options.maxTokens, 100);
  assert.throws(() =>
    limitContext(
      { ...event, messages: [{ content: "x".repeat(501) }] },
      ticket,
    ),
  );
  assert.throws(() =>
    limitContext(
      { ...event, messages: [{ content: [{ type: "image" }] }] },
      ticket,
    ),
  );
});
it("P62-76 Given a single approved response, when the transport changes model or limits, then deny the payload", () => {
  // Given
  const route = {
    ticket: { input: 100, output: 50, expires: Date.now() + 60000 },
    id: "alpha",
  };
  const body = { input: "brief", max_output_tokens: 50, model: "alpha" };
  // When
  const allowed = validPayload(route, body);
  // Then
  assert(allowed);
  for (const patch of [
    { model: "other" },
    { max_output_tokens: 51 },
    { previous_response_id: "other" },
    { tools: [{}] },
  ])
    assert(!validPayload(route, { ...body, ...patch }));
});

import { advance, digest } from "../plugins/opencode/lifecycle.js";
const trial = {
  mode: "rehearsal",
  base: digest("empty"),
  checkout: digest("project"),
  task: "FLOW-1",
  goal: "Help a reader organize notes.",
  direction: { summary: "Use existing local inputs." },
  delegated: true,
  implementation: {
    prototype: "One draft and one undo.",
    contract: "Return a bounded data proposal.",
  },
};
function observed(j) {
  const answer = j.brief.includes("four plain lines")
    ? "A: Choose the existing note.\nB: Provide a second note.\nChoice: Choose from the list.\nTest: Recover from a wrong choice."
    : "One independent challenge for " + j.role;
  return {
    agent: j.agent,
    revision: j.revision,
    id: j.id,
    observed: true,
    output: digest(answer),
    answer,
    finish: "stop",
    session: "ses_" + j.id,
  };
}
function completeTrial() {
  const rows = {};
  const phases = [];
  let verification;
  for (let i = 0; i < 7; i++) {
    const step = advance(trial, rows, verification);
    phases.push([step.stage, step.jobs.length]);
    if (step.stage === "verification")
      verification = {
        build: step.build,
        pass: true,
        checkout: trial.checkout,
        candidate: digest("change"),
        facts: "Observed passing checks.",
        checks: digest("passed"),
      };
    for (const j of step.jobs) rows[j.id] = observed(j);
  }
  return { rows, verification, phases };
}
it("P62-83 Given an isolated trial, when the host finishes each phase, then integration follows ten reviews without granting release", () => {
  // Given
  const { rows, verification, phases } = completeTrial();
  // When
  const result = advance(trial, rows, verification);
  // Then
  assert.deepEqual(phases, [
    ["discovery", 7],
    ["planning", 7],
    ["comparison", 1],
    ["implementation", 1],
    ["verification", 0],
    ["review", 10],
    ["integration", 1],
  ]);
  assert.equal(result.stage, "observed");
  assert.equal(result.authorized, false);
});
it("P62-84 Given interrupted or reused sessions, when scheduling resumes, then invalid observations cannot advance", () => {
  // Given
  const { rows } = completeTrial();
  // When
  const [a, b] = Object.keys(rows);
  // Then
  for (const patch of [
    { finish: "length" },
    { session: rows[b].session },
    { observed: false },
    { answer: "modified after capture" },
    { revision: digest("stale") },
  ]) {
    assert.throws(() =>
      advance(trial, { ...rows, [a]: { ...rows[a], ...patch } }),
    );
  }
  delete rows[a];
  assert.deepEqual(
    advance(trial, rows).jobs.map((j) => j.id),
    [a],
  );
});
it("P62-85 Given changed evidence, when rerunning review, then stale reports and failed checks block integration", () => {
  // Given
  const { rows, verification } = completeTrial();
  // When
  const paused = advance(trial, rows, { ...verification, pass: false });
  // Then
  for (const patch of [
    { checks: digest("new") },
    { candidate: digest("fix") },
  ]) {
    const result = advance(trial, rows, { ...verification, ...patch });
    assert.equal(result.jobs.length, 10);
  }
  assert.equal(paused.stage, "verification");
  assert.equal(advance({ ...trial, delegated: false }, rows).stage, "choice");
  assert.equal(advance({ ...trial, task: "FLOW-2" }, rows).stage, "discovery");
});

it("P62-86 Given a completed planning panel, when the product comparison lacks a test, then implementation stays blocked", () => {
  // Given
  const { rows } = completeTrial();
  const row = Object.values(rows).find((r) => r.answer.startsWith("A:"));
  row.answer = row.answer.split("Test:")[0];
  row.output = digest(row.answer);
  // When
  const state = advance(trial, rows);
  // Then
  assert.equal(state.stage, "incomplete-comparison");
  assert.deepEqual(state.jobs, []);
});
