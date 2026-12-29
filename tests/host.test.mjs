import { it, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  readFileSync,
  writeFileSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import {
  capabilities,
  hosts,
  executionClients,
  adapterVersion,
  invoke,
  connectHost,
  combine,
  mcpSession,
} from "../dist/index.js";
import {
  directorySupervisionPolicy,
  supervisionPolicy,
} from "../dist/domain/instructions.js";
import { materialize, views } from "../scripts/plugins.mjs";
const cleanup = [];
afterEach(() => {
  while (cleanup.length) cleanup.pop()();
});
function temp() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "surface-")));
  cleanup.push(() => rmSync(root, { force: true, recursive: true }));
  return root;
}
const a = "a".repeat(64),
  b = "b".repeat(64);
const host = (id) => ({
  host: id,
  protocol: 1,
  edition: "manual",
  surface: "cli",
  version: "fixture",
  adapter: adapterVersion,
  core: adapterVersion,
  signals: ["editor", "git", "command", "hook"],
  telemetry: true,
  simulated: true,
  hooks: true,
  interception: true,
});
const event = {
  protocol: 1,
  signal: "editor",
  task: "sample",
  parent: "project",
  tenant: "garden",
  revision: a,
  policy: b,
  actor: "owner",
  operation: "check",
  attempt: "first",
  logical: "verify",
  arguments: a,
  deadline: 50,
  destination: "local",
  restricted: false,
};
const example = JSON.parse(
  readFileSync(new URL("../examples/refusal.json", import.meta.url)),
);
function fixture() {
  const dir = temp();
  const state = {
    calls: 0,
    now: 10,
    access: {
      grant: true,
      fresh: true,
      cancelled: false,
      vetoes: [],
      destination: "local",
    },
    reply: { destination: "local", receipt: b, status: "pass" },
  };
  const ports = {
    now: () => state.now,
    current: () => state.access,
    invoke: (e) => {
      state.calls++;
      return {
        ...state.reply,
        status:
          e.operation === "pause"
            ? "paused"
            : e.operation === "resume"
              ? "resumed"
              : invoke("ots_check", example).outcome,
      };
    },
    reconcile: (e, p) => (p === b ? state.reply : null),
  };
  function connect(h, d = dir) {
    const handle = connectHost(h, ports, d);
    cleanup.push(() => handle.close());
    return handle;
  }
  return { state, ports, connect, dir };
}
const message = (id, method, params = {}) =>
  JSON.stringify({ jsonrpc: "2.0", id, method, params });
function ready() {
  const run = mcpSession();
  run(message(1, "initialize", { protocolVersion: "2025-11-25" }));
  run(message(undefined, "notifications/initialized"));
  return run;
}
describe("host cases from 1", () => {
  it("P08-01 Given equivalent host grants, when the same evidence is replayed separately, then all decisions match", () => {
    // Given
    const f = fixture();
    // When
    const result = executionClients.map(
      (id) => f.connect(host(id), temp()).dispatch(event).status,
    );
    // Then
    assert.deepEqual(result, ["pass", "pass", "pass", "pass", "pass"]);
    for (const intent of [
      "discover",
      "plan",
      "implement",
      "review",
      "fix",
      "deliver",
    ]) {
      const route = invoke("ots_route", { intent });
      assert.equal(route.needsTrustedHost, true);
      assert.equal(route.specialistEvidence, "required-for-progression");
      assert.equal(route.authorized, false);
    }
  });
  it("P08-02 Given two event sources, when a Git notification repeats an editor action, then one call occurs", () => {
    // Given
    const f = fixture();
    f.connect(host("codex")).dispatch(event);
    // When
    const result = f
      .connect(host("claude"))
      .dispatch({ ...event, signal: "git", attempt: "second" });
    // Then
    assert.equal(result.status, "duplicate");
    assert.equal(f.state.calls, 1);
  });
  it("P08-03 Given no lifecycle hooks, when inspecting capabilities, then no automatic prevention is claimed", () => {
    // Given
    const h = { ...host("claude"), hooks: false };
    // When
    const result = capabilities(h);
    // Then
    assert.equal(result.automatic, false);
    assert.equal(result.liveQualified, false);
  });
  it("P08-04 Given an existing user hook, when removing generated plugin roots, then user settings remain unchanged", () => {
    // Given
    const root = temp(),
      target = join(root, "owned"),
      hook = join(root, "pre-commit");
    writeFileSync(hook, "user");
    materialize(target, "manual");
    // When
    const result = rmSync(target, { recursive: true });
    // Then
    assert.equal(result, undefined);
    assert.equal(readFileSync(hook, "utf8"), "user");
  });
  it("P08-05 Given an incompatible protocol, when connecting, then no local state is created", () => {
    // Given
    const f = fixture();
    // When
    const result = () => f.connect({ ...host("codex"), protocol: 2 });
    // Then
    assert.throws(result);
    assert.deepEqual(readdirSync(f.dir), []);
  });
  it("P08-06 Given a revoked grant, when another host resumes, then access is denied", () => {
    // Given
    const f = fixture();
    f.state.access.fresh = false;
    // When
    const result = f
      .connect(host("antigravity"))
      .dispatch({ ...event, operation: "resume", restricted: true });
    // Then
    assert.equal(result.status, "deny");
    assert.equal(f.state.calls, 0);
  });
  it("P08-07 Given an inferred model, when no receipt exists, then attribution is unknown", () => {
    // Given
    const f = fixture();
    f.state.access.model = { name: "guess" };
    // When
    const result = f.connect(host("claude")).dispatch(event);
    // Then
    assert.equal(result.model, null);
  });
  it("P08-08 Given no effects observer, when verifying a mandatory outcome, then the event stays unqualified", () => {
    // Given
    const f = fixture();
    // When
    const result = f
      .connect({ ...host("claude"), telemetry: false })
      .dispatch(event);
    // Then
    assert.equal(result.status, "unqualified");
    assert.equal(f.state.calls, 0);
  });
  it("P08-09 Given an MCP payload requesting access, when the tool receives extra grants, then no permission is created", () => {
    // Given
    const run = ready();
    // When
    const result = run(
      message(2, "tools/call", {
        name: "ots_check",
        arguments: { ...example, grant: "remote" },
      }),
    );
    // Then
    assert.equal(result.error.code, -32602);
    assert.equal(JSON.stringify(result).includes("remote"), false);
  });
  it("P08-10 Given a changed destination, when a tool requests further transfer, then no result is released", () => {
    // Given
    const f = fixture();
    f.state.reply.destination = "other";
    // When
    const result = f.connect(host("codex")).dispatch(event);
    // Then
    assert.deepEqual(result, { status: "pending" });
    assert.equal(f.state.calls, 1);
  });
  it("P08-11 Given an earlier veto, when another hook allows, then denial prevails", () => {
    // Given
    const votes = ["deny", "timeout", "allow"];
    // When
    const result = combine(votes);
    // Then
    assert.equal(result, "deny");
  });
  it("P08-12 Given a timed out call, when another connection retries, then reconciliation is required", () => {
    // Given
    const f = fixture();
    const run = f.ports.invoke;
    f.ports.invoke = (e) => {
      const r = run(e);
      f.state.now = 60;
      return r;
    };
    const first = f.connect(host("claude")).dispatch(event);
    assert.equal(first.status, "pending");
    const next = f.connect(host("codex"));
    const replay = { ...event, deadline: 100 };
    // When
    const result = next.dispatch(replay);
    // Then
    assert.equal(result.status, "pending");
    assert.equal(next.resolve(replay, b).status, "pass");
    assert.equal(f.state.calls, 1);
  });
  it("P08-13 Given reused attempt identity, when arguments change, then the new action is denied", () => {
    // Given
    const f = fixture(),
      c = f.connect(host("claude"));
    c.dispatch(event);
    // When
    const result = c.dispatch({ ...event, arguments: b, logical: "other" });
    // Then
    assert.equal(result.status, "conflict");
    assert.equal(f.state.calls, 1);
  });
  it("P08-14 Given three simulated hosts, when passing a paused task across adapters, then the same revision resumes", () => {
    // Given
    const f = fixture();
    const actions = ["check", "pause", "resume"];
    // When
    const result = hosts.slice(0, 3).map(
      (id, i) =>
        f.connect(host(id)).dispatch({
          ...event,
          operation: actions[i],
          attempt: actions[i],
          logical: actions[i],
        }).status,
    );
    // Then
    assert.deepEqual(result, ["pass", "paused", "resumed"]);
  });
  it("P08-15 Given a cancelled task, when an unsupported event arrives, then no operation starts", () => {
    // Given
    const f = fixture();
    f.state.access.cancelled = true;
    // When
    const result = hosts.map(
      (id) => f.connect(host(id)).dispatch(event).status,
    );
    // Then
    assert.deepEqual(
      result,
      hosts.map(() => "cancelled"),
    );
    assert.equal(f.state.calls, 0);
  });
  it("P08-16 Given existing unrelated settings, when installing into a conflicting root, then no user file is replaced", () => {
    // Given
    const root = temp();
    writeFileSync(join(root, "config"), "user");
    // When
    const result = () => materialize(root, "directory");
    // Then
    assert.throws(result);
    assert.deepEqual(readdirSync(root), ["config"]);
  });
  it("P08-17 Given an outdated adapter or core, when versions disagree, then negotiation fails in both directions", () => {
    // Given
    const f = fixture();
    // When
    const result = ["adapter", "core"].map(
      (field) => () => f.connect({ ...host("codex"), [field]: "old" }),
    );
    // Then
    for (const fn of result) assert.throws(fn);
    assert.deepEqual(readdirSync(f.dir), []);
  });
  it("P08-18 Given directory distributions, when generated, then only shared advisory workflows are offered", () => {
    // Given
    const files = views("directory");
    // When
    const result = hosts.map(
      (id) => files["plugins/" + id + "/skills/ots-review/SKILL.md"],
    );
    // Then
    const standalone = result[hosts.indexOf("claude")];
    assert.doesNotMatch(standalone, /ots_review/);
    assert.ok(standalone.includes(directorySupervisionPolicy));
    const integrated = standalone.replace(
      directorySupervisionPolicy,
      supervisionPolicy,
    );
    for (const [index, skill] of result.entries()) {
      const expected = hosts[index] === "claude" ? standalone : integrated;
      assert.ok(skill.startsWith(expected));
      assert.match(skill, /Challenge each invariant/);
    }
    assert.match(
      result[hosts.indexOf("codex")],
      /explicitly requests.*ots_review/,
    );
    assert.equal(
      Object.keys(files).some((k) => k.includes("hook") || k.includes("mcp")),
      false,
    );
  });
  it("P08-19 Given an offline client, when invoking the MCP evaluator, then only the bounded outcome returns", () => {
    // Given
    const input =
      [
        message(1, "initialize", { protocolVersion: "2025-11-25" }),
        message(undefined, "notifications/initialized"),
        message(2, "tools/list"),
        message(3, "tools/call", { name: "ots_check", arguments: example }),
      ].join("\n") + "\n";
    // When
    const result = spawnSync(process.execPath, ["dist/cli.js", "mcp"], {
      encoding: "utf8",
      input,
      env: {},
    });
    // Then
    assert.equal(result.status, 0);
    const rows = result.stdout
      .trim()
      .split("\n")
      .map((s) => JSON.parse(s));
    assert.equal(rows.length, 3);
    assert.equal(rows[1].result.tools.length, 4);
    assert.deepEqual(
      JSON.parse(rows[2].result.content[0].text),
      invoke("ots_check", example),
    );
  });
  it("P08-20 Given a new package version, when testing an upgrade in a separate root, then rollback remains possible", () => {
    // Given
    const root = temp(),
      old = join(root, "old");
    materialize(old, "directory");
    const original = readFileSync(
      join(old, "plugins/claude/.claude-plugin/plugin.json"),
    );
    // When
    const result = materialize(join(root, "new"), "manual");
    // Then
    assert.equal(result.edition, "manual");
    assert.deepEqual(
      readFileSync(join(old, "plugins/claude/.claude-plugin/plugin.json")),
      original,
    );
  });
});
describe("host cases from 21", () => {
  it("P08-21 Given a mismatched receipt type, when a check claims a paused session, then the outcome remains unresolved", () => {
    // Given
    const f = fixture();
    f.ports.invoke = () => ({ ...f.state.reply, status: "paused" });
    // When
    const result = f.connect(host("claude")).dispatch(event);
    // Then
    assert.equal(result.status, "pending");
  });
  it("P08-22 Given a crash after dispatch, when execution throws, then the first response acknowledges uncertainty", () => {
    // Given
    const f = fixture();
    f.ports.invoke = () => {
      throw Error("synthetic");
    };
    // When
    const result = f.connect(host("codex")).dispatch(event);
    // Then
    assert.equal(result.status, "pending");
  });
  it("P08-23 Given a revoked grant in flight, when results arrive, then the response is withheld", () => {
    // Given
    const f = fixture();
    f.ports.invoke = () => {
      f.state.access.grant = false;
      return f.state.reply;
    };
    // When
    const result = f.connect(host("antigravity")).dispatch(event);
    // Then
    assert.deepEqual(result, { status: "pending" });
  });
  it("P08-24 Given a lost observer with hook support, when capabilities are requested, then automatic intervention stays unavailable", () => {
    // Given
    const h = { ...host("codex"), telemetry: false };
    // When
    const result = capabilities(h);
    // Then
    assert.equal(result.automatic, false);
  });
  it("P08-25 Given an absent lifecycle event, when the signal is delivered, then all four brokers report unsupported", () => {
    // Given
    const f = fixture();
    // When
    const result = hosts.map(
      (id) =>
        f.connect({ ...host(id), signals: ["command"] }).dispatch(event).status,
    );
    // Then
    assert.deepEqual(
      result,
      hosts.map(() => "unsupported"),
    );
    assert.equal(f.state.calls, 0);
  });
  it("P08-26 Given an attempt ID reused across tenants, when its action binding changes, then the ID cannot be reused", () => {
    // Given
    const f = fixture();
    const c = f.connect(host("claude"));
    c.dispatch(event);
    // When
    const result = c.dispatch({ ...event, tenant: "other" });
    // Then
    assert.equal(result.status, "conflict");
    assert.equal(f.state.calls, 1);
  });
  it("P08-27 Given untrusted result extensions, when a tool returns new grants, then the result stays quarantined", () => {
    // Given
    const f = fixture();
    f.state.reply.grants = ["remote"];
    // When
    const result = f.connect(host("antigravity")).dispatch(event);
    // Then
    assert.deepEqual(result, { status: "pending" });
  });
  it("P08-28 Given an uninitialized session, when a client calls a tool, then the client receives a bounded error", () => {
    // Given
    const run = mcpSession();
    // When
    const result = run(message(1, "tools/call", { name: "ots_status" }));
    // Then
    assert.equal(result.error.code, -32600);
  });
  it("P08-29 Given a new operation with no unresolved event, when recovery is requested first, then it cannot reserve or complete an action", () => {
    // Given
    const f = fixture(),
      c = f.connect(host("claude"));
    // When
    const result = c.resolve(event, b);
    // Then
    assert.equal(result.status, "conflict");
    assert.equal(c.dispatch(event).status, "pass");
  });
  it("P08-30 Given an uncertain event, when action arguments change on another host, then reconciliation refuses the new binding", () => {
    // Given
    const f = fixture();
    f.state.reply.destination = "other";
    f.connect(host("claude")).dispatch(event);
    // When
    const result = f
      .connect(host("antigravity"))
      .resolve({ ...event, arguments: b }, b);
    // Then
    assert.equal(result.status, "conflict");
  });
  it("P08-31 Given untrusted request fields, when invoking the review tool, then unknown fields cannot cross the projection", () => {
    // Given
    const run = ready();
    // When
    const result = run(
      message(3, "tools/call", {
        name: "ots_review",
        arguments: { source: "private note" },
      }),
    );
    // Then
    assert.equal(result.error.code, -32602);
    assert.ok(!JSON.stringify(result).includes("private note"));
  });
});
describe("host cases from 32", () => {
  it("P08-32 Given explicit local opt in, when generating session hooks, then the three editions use the same literal runtime", () => {
    // Given
    const dir = join(temp(), "manual");
    // When
    const result = materialize(dir, "manual", true);
    // Then
    assert.equal(result.hooks, true);
    for (const h of hosts.filter((id) => id !== "grok")) {
      const file = h === "antigravity" ? "hooks.json" : "hooks/hooks.json";
      const hook = JSON.parse(readFileSync(join(dir, "plugins", h, file)));
      const row = (hook.hooks ?? hook["ots-sdlc"]).SessionStart[0];
      assert.equal(
        (row.hooks?.[0] ?? row).command,
        realpathSync(process.execPath) +
          " " +
          realpathSync("dist/cli.js") +
          " session",
      );
    }
  });
  it("P08-33 Given a directory build, when enabling a session hook, then generation stops before writing", () => {
    // Given
    const dir = join(temp(), "directory");
    // When
    const result = () => materialize(dir, "directory", true);
    // Then
    assert.throws(result);
  });
});
describe("host cases from 35", () => {
  it("P08-35 Given a clock reversal between guards, when invoking a host tool, then the call stays pending", () => {
    // Given
    const f = fixture();
    const times = [10, 20, 11, 21];
    f.ports.now = () => times.shift();
    const api = f.connect(host("codex"));
    // When
    const result = api.dispatch(event);
    // Then
    assert.equal(result.status, "pending");
    assert.equal(f.state.calls, 0);
  });
});

describe("Private status", () => {
  it("P08-36 Given an isolated host, when checking continuity, then only non-content metadata leaves the host", () => {
    // Given
    let allowed = true;
    const run = mcpSession({
      current: () => allowed,
      resume: () => ({
        stage: "review",
        next: "claim",
        sequence: 3,
        authorized: false,
        decisions: ["private"],
      }),
    });
    run(message(1, "initialize", { protocolVersion: "2025-11-25" }));
    run(message(undefined, "notifications/initialized"));
    const request = message(2, "tools/call", { name: "ots_continuity" });
    // When
    const response = run(request);
    allowed = false;
    // Then
    assert.equal(JSON.parse(response.result.content[0].text).stage, "review");
    assert.ok(!JSON.stringify(response).includes("private"));
    assert.equal(run(request).error.code, -32602);
    assert.equal(ready()(request).error.code, -32602);
  });
});
