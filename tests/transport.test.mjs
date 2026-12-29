import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { executionClients as hosts } from "../dist/index.js";
import { generate } from "../scripts/marketplace.mjs";
import { metricPin as pin } from "../scripts/metric-gate.mjs";
import {
  exercises,
  qualify,
  observation,
} from "../scripts/live-qualification.mjs";
import {
  connectTransports,
  connected,
  turnOrder,
  transport,
} from "../scripts/host-transport.mjs";
import { source, panel, now } from "./observation-fixture.mjs";

async function sample(t, fault) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "transport-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "kit");
  await generate("build", dir);
  const calls = [];
  const ports = Object.fromEntries(
    hosts.map((host) => {
      let session, thread;
      function execute(r) {
        calls.push(r);
        assert.equal(r.host, host);
        assert.equal(r.surface, ["antigravity", "opencode"].includes(host) ? "editor" : "cli");
        assert.equal(r.thread, r.phase === "discover" ? null : thread);
        return {
          thread:
            fault === "swap" && r.phase !== "discover" ? randomUUID() : thread,
          session,
          phase: r.phase,
          binding: r.binding,
          complete: true,
        };
      }
      return [
        host,
        {
          practice: true,
          preflight: () => ({
            source,
            host,
            authenticated: true,
            isolated: true,
            includedOnly: true,
            observerReady: true,
            ...(host === "opencode" && fault !== "native"
              ? { nativeRuntimeVerified: true } : {}),
            ...(["codex", "opencode"].includes(host) && fault !== "profile"
              ? { disposablePluginProfile: true }
              : {}),
            expires: Date.now() + 60000,
          }),
          open({ family }) {
            thread = randomUUID();
            session = pin([host, family]);
            return { session };
          },
          isolated: () => (fault === "ambiguous" ? "unknown" : true),
          consume: () => fault !== "budget",
          cli: execute,
          editor: execute,
          observe: (session, phase, { binding, thread }) => ({
            session,
            phase,
            binding,
            thread,
          }),
          allowance() {},
          close() {},
          challenge: () => true,
          finish: () => true,
        },
      ];
    }),
  );
  const drivers = await connectTransports(dir, ports, source);
  const open = async (host, family) => {
    const driver = drivers[host];
    const { session } = await driver.open({
      family,
      host,
      workspace: root,
      source,
    });
    const send = (phase) =>
      driver.send({
        session,
        prompt: "Synthetic request",
        reservation: fault === "shared" ? pin("shared") : pin([session, phase]),
        deadline: Date.now() + 30000,
        signal: new AbortController().signal,
      });
    return { driver, send, session };
  };
  return { open, dir, calls };
}
it("P51-01 Given every host and profile, when the six protected turns execute, then retain one thread and limit writes to build and repair", async (t) => {
  // Given
  const { open, calls } = await sample(t);
  for (const { host, family } of exercises("directory")) {
    const { driver, send, session } = await open(host, family);
    // When
    for (const phase of turnOrder) {
      await send(phase);
      await driver.observe(session, phase);
      // Then
      assert.equal(calls.at(-1).write, ["build", "repair"].includes(phase));
      assert(!connected(driver));
    }
    assert(driver.finish(session));
    await driver.close();
  }
  assert.equal(calls.length, 360);
});
it("P51-02 Given a changed runtime or unavailable reservation, when opening a turn, then refuse without dispatch", async (t) => {
  // Given
  const missing = await sample(t, "profile");
  await assert.rejects(missing.open("codex", "java"));
  await assert.rejects(missing.open("opencode", "java"));
  assert.equal(missing.calls.length, 0);
  const unverified = await sample(t, "native");
  await assert.rejects(unverified.open("opencode", "java"));
  assert.equal(unverified.calls.length, 0);
  for (const mode of ["budget", "drift", "ambiguous"]) {
    const { open, calls, dir } = await sample(t, mode);
    const { send } = await open("codex", "java");
    if (mode === "drift")
      writeFileSync(join(dir, "plugins/codex/server/runtime.mjs"), "changed");
    // When
    await assert.rejects(send("discover"));
    // Then
    assert.equal(calls.length, 0);
  }
});
it("P51-03 Given a substituted session, when continuing after discovery, then reject an otherwise complete response", async (t) => {
  // Given
  const { open } = await sample(t, "swap");
  const { driver, send, session } = await open("claude", "python");
  await send("discover");
  await driver.observe(session, "discover");
  // When
  const next = send("plan");
  // Then
  await assert.rejects(next, /Unverified response/);
  await assert.rejects(send("plan"), /Invalid or pending turn/);
});
it("P51-04 Given a complete panel, when one receipt is reused across sessions, then invalidate qualification even after rebinding", async () => {
  // Given
  const b = await panel(),
    r = b.runs[1];
  r.turns[1].receipt = b.runs[0].turns[3].receipt;
  r.signals.activation = pin(r.turns.map((x) => x.receipt));
  r.signals.skill = observation(r, source);
  // When
  const report = qualify(b, source, now);
  // Then
  assert.equal(report.qualified.length, 0);
});
it("P51-05 Given an ambiguous continuation, when selecting a transport, then reject implicit resume and invalid identifiers", () => {
  // Given
  for (const host of hosts) {
    // When
    const continuation = (id) =>
      transport(host, "repair", "/work", "/plugin", id);
    // Then
    for (const id of [null, "--last", "", undefined])
      assert.throws(() => continuation(id));
    const plan = transport(host, "discover", "/work", "/plugin", null);
    assert(!plan.write);
    if (host === "grok")
      assert(plan.args.includes("plan") && plan.args.includes("enabled"));
    if (host === "codex") {
      assert(plan.args.includes("read-only"));
      assert(plan.args.includes("--no-read-memories"));
      assert(!plan.args.includes("--ignore-user-config"));
    }
    if (host === "claude")
      assert(
        plan.args.includes("--restricted") &&
          !plan.args.join(" ").includes("Write"),
      );
  }
});

it("P51-06 Given concurrent dispatches, when both target the same turn, then only one can reach the host", async (t) => {
  // Given
  const { open, calls } = await sample(t);
  const { send, driver, session } = await open("antigravity", "go");
  // When
  const results = await Promise.allSettled([
    send("discover"),
    send("discover"),
  ]);
  // Then
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  const pending = driver.observe(session, "discover");
  await assert.rejects(send("plan"));
  await pending;
  assert.equal(calls.length, 1);
  const cancelled = await sample(t);
  const started = await cancelled.open("claude", "go");
  await started.send("discover");
  const abort = new AbortController();
  const observing = started.driver.observe(
    started.session,
    "discover",
    abort.signal,
  );
  abort.abort();
  await assert.rejects(observing);
  await assert.rejects(started.send("plan"));
  assert.equal(cancelled.calls.length, 1);
  const shared = await sample(t, "shared");
  const left = await shared.open("claude", "c");
  const right = await shared.open("codex", "c");
  const attempts = await Promise.allSettled([
    left.send("discover"),
    right.send("discover"),
  ]);
  assert.equal(attempts.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal(shared.calls.length, 1);
});
