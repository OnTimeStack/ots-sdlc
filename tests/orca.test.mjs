import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fixtureProfiles } from "../scripts/fixtures.mjs";
import { fingerprint as pin } from "../dist/adapters/store.js";
import {
  hosts,
  orcaPreview,
  openOrca,
  inspectOrca,
  orcaProbe,
} from "../dist/index.js";
const example = JSON.parse(readFileSync("examples/orca.json"));
const matrix = fixtureProfiles();
const request = "aaaabbbb-2222-4444-8888-333333333333";
function fixture(profiles = matrix, agent = "codex") {
  const x = structuredClone(example);
  const { policy: p, evidence } = x.batch;
  const pool = [agent, agent === "claude" ? "codex" : "claude"];
  p.pool.forEach((c, i) => (c.agent = evidence[i].agent = pool[i]));
  p.designs = profiles.map((profile) => ({
    ...p.designs[0],
    profile,
    benchmark: pin(profile),
  }));
  x.batch.evidence = p.designs.flatMap((d) =>
    evidence.map((e) => ({
      ...structuredClone(e),
      profile: d.profile,
      benchmark: d.benchmark,
      receipt: pin([d.profile, e.agent]),
    })),
  );
  return x;
}
function grant(x) {
  const { policy, evidence, specialist: s, binding } = orcaPreview(x, 150);
  return {
    binding,
    grant: {
      policy,
      evidence,
      agent: s.agent,
      level: s.level,
      expires: 170,
      consent: pin([binding, "consent"]),
      budget: pin([binding, "budget"]),
    },
  };
}
function registry() {
  const commands = Object.entries({
    status: [],
    "worktree show": ["worktree"],
    "agent installed": ["worktree"],
    "orchestration run-show": ["id"],
    "orchestration task-list": ["run", "from", "ready"],
    "orchestration worker-start": ["run", "from", "task", "worktree", "agent"],
    "orchestration worker-show": ["dispatch"],
    "orchestration worker-stop": ["dispatch"],
    "orchestration request-show": ["request"],
  }).map(([command, flags]) => ({
    command,
    path: command.split(" "),
    flags: [...flags, "json", "environment", "full"],
  }));
  return { commands, commandCount: commands.length, schemaVersion: 1 };
}
function sandbox(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "orca-check-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
function host(t, x = fixture(), root = sandbox(t)) {
  const a = x.target;
  const git = { head: a.commit, isBare: false, isMainWorktree: false };
  const row = {
    id: a.task,
    status: "ready",
    run_id: a.run,
    created_by_terminal_handle: a.coordinator,
    created_by_run_generation: a.generation,
    result: null,
    completed_at: null,
    spec: "Review the synthetic fixture.",
    task_title: "Review",
    display_name: "Review",
    parent_id: null,
    deps: "[]",
  };
  const data = {
    status: {
      target: { kind: "local" },
      runtime: {
        runtimeId: a.runtime,
        appVersion: a.version,
        state: "ready",
        reachable: true,
        connectionState: "connected",
        capabilities: [
          "orchestration.contract.v1",
          "orchestration.worker-stop-verdict.v1",
        ],
      },
    },
    "run-show": {
      run: {
        id: a.run,
        consumer_generation: a.generation,
        coordinator_handle: a.coordinator,
        legacy: 0,
      },
    },
    "task-list": {
      runId: a.run,
      legacyReadOnly: false,
      count: 1,
      tasks: [row],
    },
    worktree: {
      worktree: {
        ...git,
        git,
        hostId: "local",
        isArchived: false,
        repoId: a.repo,
        instanceId: a.worktree,
        identity: {
          key: "wt2:local:" + a.worktree,
          executionHostId: "local",
          instanceId: a.worktree,
        },
      },
    },
    agent: { agents: hosts.map((id) => ({ id })) },
    "worker-start": { synthetic: "running" },
    "worker-show": { synthetic: "running" },
    "worker-stop": { synthetic: "stopped" },
    "request-show": {
      requestId: request,
      method: "orchestration.workerStart",
      state: "completed",
      receipt: { synthetic: "running" },
    },
  };
  const calls = [];
  const cli = (args) => {
    if (args[0] === "agent-context") return registry();
    calls.push(args);
    const k = args[0] === "orchestration" ? args[1] : args[0];
    if (!data[k]) throw Error("unknown private outcome");
    return { ok: true, result: data[k] };
  };
  const authority = {
    now: () => 150,
    verify: ({ intent, target }) =>
      Object.isFrozen(intent) && Object.isFrozen(target),
    isolation: ({ intent, binding }) => ({
      profiles: x.batch.policy.designs.map((d) => d.profile),
      binding,
      level: intent.level,
    }),
    control: () => true,
    attest: (action, raw) => ({
      binding: action.binding,
      dispatch: "dispatch_synthetic",
      run: a.run,
      task: a.task,
      state: raw.synthetic,
      exitConfirmed: raw.synthetic === "stopped",
      receipt: pin([action, raw]),
    }),
  };
  const db = openOrca(root, cli, authority);
  t.after(() => db.close());
  return {
    db,
    cli,
    data,
    calls,
    authority,
    starts: () => calls.filter((c) => c[1] === "worker-start"),
  };
}
it("P63-01 Given every stack and specialist, when a local handoff passes all gates, then issue one exact supervised task without a prompt or shell", async (t) => {
  // Given
  for (const names of [...matrix.map((p) => [p]), matrix])
    for (const agent of hosts) {
      const x = fixture(names, agent),
        h = host(t, x),
        a = x.target;
      // When
      const result = await h.db.start(x, grant(x));
      // Then
      assert.equal(result.status, "running");
      assert(!result.authorized && !result.liveQualified);
      assert.deepEqual(h.starts(), [
        [
          "orchestration",
          "worker-start",
          "--environment",
          "local",
          "--from",
          a.coordinator,
          "--run",
          a.run,
          "--task",
          a.task,
          "--worktree",
          "identity:wt2:local:" + a.worktree,
          "--agent",
          agent,
          "--full",
          "--json",
        ],
      ]);
      assert(
        h.calls.every(
          (argv) => argv.includes("--environment") && argv.includes("local"),
        ),
      );
    }
});
it("P63-02 Given drift in any host observation, when preflighting, then retain one agent and never dispatch", async (t) => {
  // Given
  for (const alter of [
    (d) => (d.status.target.kind = "remote"),
    (d) => (d.status.runtime.runtimeId = request),
    (d) => d.status.runtime.capabilities.pop(),
    (d) => (d.status.runtime.appVersion = "other"),
    (d) => d["run-show"].run.consumer_generation++,
    (d) => (d["run-show"].run.coordinator_handle = "changed"),
    (d) => (d["task-list"].tasks[0].spec = "private"),
    (d) => (d["task-list"].tasks[0].task_title = "changed"),
    (d) => (d["task-list"].tasks[0].deps = '["extra"]'),
    (d) => (d["task-list"].tasks[0].status = "blocked"),
    (d) => (d.worktree.worktree.isMainWorktree = true),
    (d) => (d.worktree.worktree.hostId = "ssh"),
    (d) => (d.worktree.worktree.git.head = "moved"),
    (d) => (d.worktree.worktree.identity.key = "another"),
    (d) => (d.agent.agents = []),
  ]) {
    const x = fixture(),
      h = host(t, x);
    alter(h.data);
    // When
    const report = inspectOrca(x, h.cli, 150);
    await h.db.start(x, grant(x));
    // Then
    assert(!report.pass && !JSON.stringify(report).includes("private"));
    assert.equal(h.starts().length, 0);
  }
});
it("P63-03 Given stale grants or missing isolation, when attempting delegation, then block changed targets and profile omissions", async (t) => {
  // Given
  for (const edit of [
    (h, g, x) => x.target.generation++,
    (h, g) => (g.grant.expires = 150),
    (h, g) => (g.grant.consent = g.grant.budget),
    (h) => (h.authority.verify = () => false),
    (h) =>
      (h.authority.isolation = ({ binding }) => ({
        binding,
        level: "read-only",
        profiles: matrix.slice(1),
      })),
    (h) =>
      (h.authority.isolation = ({ binding }) => ({
        binding,
        level: "scoped-change",
        profiles: matrix,
      })),
    (h) => {
      let clock = 149;
      h.authority.now = () => (++clock === 152 ? 170 : clock);
    },
  ]) {
    const x = fixture(),
      h = host(t, x),
      g = grant(x);
    edit(h, g, x);
    // When
    const result = await h.db.start(x, g);
    // Then
    assert.notEqual(result.status, "running");
    assert.equal(h.starts().length, 0);
  }
});
it("P63-04 Given a lost receipt and a restarted host, when the exact request is reconciled, then recover without reissuing the start", async (t) => {
  // Given
  const root = sandbox(t),
    x = fixture(),
    first = host(t, x, root),
    g = grant(x);
  first.data["worker-start"] = null;
  // When
  const lost = await first.db.start(x, g);
  const second = host(t, x, root);
  await second.db.start(x, g);
  // Then
  assert.equal(lost.status, "reconcile");
  assert.equal(first.starts().length, 1);
  for (const state of ["absent", "pending", "completed"]) {
    second.data["request-show"].state = state;
    assert.equal(
      second.db.supervise(x, "reconcile", request).status,
      state === "completed" ? "running" : "reconcile",
    );
  }
  assert.equal(second.starts().length, 0);
  assert.equal(second.db.supervise(x, "reconcile", request).status, "hold");
});
it("P63-05 Given two assignments for a worktree, when racing across journals on one private root, then hold until confirmed exit", async (t) => {
  // Given
  const root = sandbox(t),
    a = fixture(),
    b = fixture();
  b.target.task = "task_other";
  b.batch.policy.run = pin("second");
  const one = host(t, a, root),
    other = host(t, b, root);
  // When
  const result = await Promise.all([
    one.db.start(a, grant(a)),
    other.db.start(b, grant(b)),
  ]);
  // Then
  assert.equal(result.filter((r) => r.status === "running").length, 1);
  assert.equal(other.starts().length, 0);
  one.data["worker-show"].synthetic = "succeeded";
  assert.equal(one.db.supervise(a, "inspect").status, "succeeded");
  await other.db.start(b, grant(b));
  assert.equal(other.starts().length, 0);
  assert.equal(one.db.supervise(a, "stop").status, "stopped");
  const attest = other.authority.attest;
  other.authority.attest = (...args) => ({
    ...attest(...args),
    dispatch: "dispatch_second",
  });
  assert.equal((await other.db.start(b, grant(b))).status, "running");
});
it("P63-06 Given an unconfirmed stop, when revoking a worker, then fence repeated mutations and inspect the specific dispatch", async (t) => {
  // Given
  const x = fixture(),
    h = host(t, x);
  await h.db.start(x, grant(x));
  h.authority.now = () => 500;
  h.authority.control = () => false;
  assert.equal(h.db.supervise(x, "stop").status, "hold");
  h.authority.control = () => true;
  const attest = h.authority.attest;
  h.authority.attest = (...args) => ({
    ...attest(...args),
    exitConfirmed: false,
  });
  // When
  const stop = h.db.supervise(x, "stop");
  // Then
  assert.equal(stop.status, "reconcile");
  assert.equal(h.db.supervise(x, "stop").status, "hold");
  assert.equal(h.calls.filter((c) => c[1] === "worker-stop").length, 1);
  h.authority.attest = attest;
  h.data["worker-show"].synthetic = "stopped";
  assert.equal(h.db.supervise(x, "inspect").status, "stopped");
  assert.equal(h.db.supervise(x, "inspect").status, "hold");
});
it("P63-07 Given evaluation uncertainty, when choosing a specialist, then preserve the single-agent policy and enforce progressive access", async (t) => {
  // Given
  for (const profiles of [...matrix.map((p) => [p]), matrix]) {
    const x = fixture(profiles),
      h = host(t, x),
      p = x.batch.policy;
    p.ceiling = p.capability = "scoped-change";
    assert.equal(orcaPreview(x, 150).specialist.level, "read-only");
    p.pool[0].trial = pin("trial");
    assert.equal(orcaPreview(x, 150).specialist.level, "scoped-change");
    const g = grant(x);
    // When
    x.batch.evidence[0].outcomes[1].pass = false;
    // Then
    assert.equal(orcaPreview(x, 150).reason, "tie");
    await h.db.start(x, g);
    x.batch.evidence.pop();
    assert.equal(orcaPreview(x, 150).reason, "incomplete-cohort");
    assert.equal(h.starts().length, 0);
    const y = fixture(profiles);
    y.batch.policy.host = "unrelated";
    assert(!orcaPreview(y, 150).binding);
  }
});
it("P63-08 Given an installed command catalog, when a required capability disappears or is ambiguous, then fail the offline probe without leaking data", () => {
  // Given
  const run = (mode, value) =>
    spawnSync(process.execPath, ["dist/cli.js", "orca", mode], {
      input: JSON.stringify(value),
      encoding: "utf8",
      env: {},
      timeout: 10000,
    });
  const r = registry();
  // When
  const ok = run("probe", r),
    expired = run("preview", example);
  // Then
  assert.equal(ok.status, 0);
  assert(!JSON.parse(ok.stdout).liveQualified);
  assert.equal(expired.status, 2);
  assert.equal(JSON.parse(expired.stdout).reason, "expired");
  for (const c of r.commands) {
    const bad = structuredClone(r);
    bad.commands.find((k) => k.command === c.command).flags = [];
    assert(!orcaProbe(bad).pass);
  }
  r.commands.push(r.commands[0]);
  r.commandCount++;
  assert.equal(run("probe", r).status, 2);
  assert.equal(run("start", example).status, 2);
  for (const raw of [
    { ...example, private: "private" },
    { ...example, target: { ...example.target, task: "--on" } },
  ]) {
    const out = run("preview", raw);
    assert.equal(out.status, 2);
    assert(!out.stderr.includes("private"));
  }
});
it("P63-09 Given untrusted worker output, when matching the receipt, then withhold success on a mismatch and never retry automatically", async (t) => {
  // Given
  for (const patch of [
    { run: "unknown" },
    { task: "other" },
    { binding: pin("other") },
    { exitConfirmed: true },
    { state: "stopped" },
    { raw: "private" },
  ]) {
    const x = fixture(),
      h = host(t, x),
      g = grant(x),
      attest = h.authority.attest;
    h.authority.attest = (...args) => ({ ...attest(...args), ...patch });
    // When
    const result = await h.db.start(x, g);
    // Then
    assert.equal(result.status, "reconcile");
    assert(!JSON.stringify(result).includes("private"));
    h.authority.now = () => 500;
    assert.equal((await h.db.start(x, g)).status, "reconcile");
    assert.equal(h.starts().length, 1);
  }
});
it("P63-10 Given a changed run or replayed authority, when a new task targets another checkout, then consume one reservation and one consent exactly once", async (t) => {
  // Given
  for (const shared of ["run", "budget", "consent"]) {
    const root = sandbox(t),
      a = fixture(),
      b = fixture();
    b.target.task = "task_other";
    b.target.worktree = request;
    if (shared !== "run") b.batch.policy.run = pin("other");
    const g = grant(a),
      next = grant(b);
    if (shared !== "run") next.grant[shared] = g.grant[shared];
    const first = host(t, a, root),
      second = host(t, b, root);
    // When
    await first.db.start(a, g);
    await second.db.start(b, next);
    // Then
    assert.equal(first.starts().length, 1);
    assert.equal(second.starts().length, 0);
  }
});
it("P63-11 Given a revoked approval after claiming, when a new task uses the same checkout, then keep the spent grant and release only the unused lease", async (t) => {
  // Given
  const root = sandbox(t),
    x = fixture(),
    first = host(t, x, root);
  let count = 0;
  first.authority.verify = () => ++count < 3;
  const next = fixture();
  next.target.task = "task_next";
  next.batch.policy.run = pin("different");
  const fresh = host(t, next, root);
  // When
  await first.db.start(x, grant(x));
  first.authority.verify = () => true;
  await first.db.start(x, grant(x));
  // Then
  assert.equal(first.starts().length, 0);
  assert.equal((await fresh.db.start(next, grant(next))).status, "running");
});
it("P63-12 Given a scoped trial and an unstable runtime, when inspecting every profile, then block runtime changes and accept only a separately fenced scope", async (t) => {
  // Given
  for (const name of matrix) {
    const x = fixture([name]),
      p = x.batch.policy;
    p.ceiling = p.capability = "scoped-change";
    p.pool[0].trial = pin("trial");
    const h = host(t, x);
    let reads = 0;
    // When
    const report = inspectOrca(
      x,
      (args) => {
        if (args[0] === "status" && ++reads === 2)
          h.data.status.runtime.runtimeId = request;
        return h.cli(args);
      },
      150,
    );
    // Then
    assert(!report.pass);
    h.data.status.runtime.runtimeId = x.target.runtime;
    const g = grant(x);
    assert.equal(g.grant.level, "scoped-change");
    assert.equal((await h.db.start(x, g)).status, "running");
    assert.equal(h.starts().length, 1);
  }
});
