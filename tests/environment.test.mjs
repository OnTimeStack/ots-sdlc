import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { checkDemo } from "../scripts/strategy-evidence.mjs";
import { strategyCases, driver } from "../scripts/strategy-probe.mjs";
import { environmentProbe } from "../scripts/container-probe.mjs";
import { fixture } from "../scripts/fixtures.mjs";
import { runtimeBinding, runtimeProfiles } from "../scripts/publication.mjs";
import { engineeringContract } from "../dist/index.js";
import { metricPin as pin } from "../scripts/metric-gate.mjs";
const source = pin("candidate");
function evidence() {
  return engineeringContract().matrix.map(({ profile, checks }) => {
    const phase = (id) => ({
      receipt: pin([profile, id]),
      observed: ["pass", "assertion", "pass"],
      ...(profile === "mql5"
        ? {
            runner: "strategy-tester",
            strategy: strategyCases().map((c) => ({
              source: c.source,
              offline: true,
              trading: false,
              compile: pin([id, c.stage, "build"]),
              run: pin([id, c.stage, "test"]),
              failures: c.expected,
            })),
          }
        : { runner: "fixture" }),
    });
    const row = {
      profile,
      fixture: fixture(profile).tree,
      native: phase("native"),
      environment: {
        image: pin(profile),
        build: pin([profile, "build"]),
        start: phase("start"),
        restart: phase("restart"),
      },
      controls: checks.map((id) => ({ id, receipt: pin([id, profile]) })),
    };
    return { ...row, binding: runtimeBinding(source, row) };
  });
}
it("P50-01 Given every official profile, when each execution detects a defect and recovers, then accept only the matching source", () => {
  // Given
  const rows = evidence();
  // When
  const valid = runtimeProfiles(rows, [], source);
  // Then
  assert(valid);
  assert(!runtimeProfiles(rows, [], pin("different")));
});
it("P50-02 Given a successful startup, when restart skips the mutation or copies evidence, then reject each profile", () => {
  // Given
  const rows = evidence();
  for (const [i] of rows.entries()) {
    // When
    const copy = structuredClone(rows);
    const r = copy[i];
    r.environment.restart = r.environment.start;
    r.binding = runtimeBinding(source, r);
    // Then
    assert(!runtimeProfiles(copy, [], source));
    r.environment.restart = pin("tool-only");
    assert(!runtimeProfiles(copy, [], source));
  }
});
it("P50-03 Given an offline strategy run, when compile evidence repeats or the defect survives, then refuse credit", () => {
  // Given
  const rows = evidence();
  for (const change of [
    (s) => (s[1].failures = 0),
    (s) => (s[0].run = s[2].run),
    (s) => (s[1].trading = true),
    (s) => (s[1].source = s[0].source),
  ]) {
    const copy = structuredClone(rows),
      r = copy.find((r) => r.profile === "mql5");
    // When
    change(r.native.strategy);
    r.binding = runtimeBinding(source, r);
    // Then
    assert(!runtimeProfiles(copy, [], source));
  }
});
it("P50-04 Given a mutable image or unverified fixture, when initiating a container, then refuse before contacting Docker", () => {
  // Given
  const invalid = ["latest", "--privileged", "sha256:" + pin("image")];
  // When
  for (const image of invalid) {
    // Then
    assert.throws(() =>
      environmentProbe("go", image, { structure: "UNKNOWN" }),
    );
  }
});
it("P50-05 Given the MQL5 probe, when the shared code passes, then withhold native execution credit", () => {
  // Given
  const args = ["scripts/probe-fixtures.mjs", "--native", "mql5"];
  // When
  const result = spawnSync(process.execPath, args, {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    encoding: "utf8",
    timeout: 45000,
  });
  // Then
  assert.equal(result.status, 1);
  const row = JSON.parse(result.stdout);
  assert.equal(row.portable.status, "PASS");
  assert.equal(row.runtime, "UNKNOWN");
  assert.equal(row.authorized, false);
});
it("P50-06 Given simulated terminal outputs, when rounds contain unrelated or stale records, then reject them", () => {
  // Given
  const args = ["-I", "-B", "tests/test_mql5.py"];
  // When
  const result = spawnSync(
    process.platform === "win32" ? "python" : "python3",
    args,
    {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      encoding: "utf8",
      timeout: 60000,
    },
  );
  // Then
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /Ran [1-9]\d* tests/);
});

function connected() {
  const rows = evidence();
  const row = rows.find((r) => r.profile === "mql5");
  const hash = (data) => createHash("sha256").update(data).digest("hex");
  const settings = {
    mode: "supervised-connected-demo",
    agent: "127.0.0.1:3000",
    terminalSHA256: pin("terminal"),
    harnessSHA256: hash(readFileSync(driver)),
    symbol: "EURUSD",
    period: "H1",
    model: 2,
    startDate: "2024-06-01",
    endDate: "2024-06-07",
  };
  row.demo = {
    ...settings,
    supervision: pin("supervised"),
    account: "demo",
    connected: true,
    isolated: true,
    synchronized: true,
    proxy: false,
    visual: false,
    operatorConsent: true,
    paidServices: false,
    dllImports: false,
    optimization: false,
  };
  const observations = [];
  for (const phase of ["native", "start", "restart"]) {
    const step = phase === "native" ? row.native : row.environment[phase];
    step.strategy = strategyCases().map((c) => {
      const receipt = (key) => pin([phase, c.stage, key]);
      return {
        phase,
        stage: c.stage,
        source: c.source,
        failures: c.expected,
        compiledSource: hash(c.files["model_test.mq5"]),
        compilerLog: receipt("compiler"),
        binary: receipt("binary"),
        journal: receipt("journal"),
        report: receipt("report"),
        configSHA256: receipt("configuration"),
        ticks: 369,
        bars: 96,
        localAgent: true,
        cloud: false,
        remote: false,
        trading: false,
        offline: false,
        trades: 0,
        deals: 0,
      };
    });
    observations.push(...step.strategy);
  }
  row.binding = runtimeBinding(source, row);
  return {
    row,
    rows,
    summary: {
      ...settings,
      runner: "strategy-tester",
      fixture: row.fixture,
      authorized: false,
      publicationCredit: false,
      technicalResult: "PASS",
      offline: false,
      observations,
    },
  };
}

it("P50-07 Given a supervised demo, when all nine observations match, then accept local execution without granting publication", () => {
  // Given
  const { row, rows, summary } = connected();
  // When
  const result = checkDemo(summary);
  // Then
  assert.deepEqual(result, {
    technicalResult: "PASS",
    verifiedRuns: 9,
    offline: false,
    publicationCredit: false,
    authorized: false,
  });
  assert(runtimeProfiles(rows, [], source));
  assert(!runtimeProfiles(rows, [row.demo.supervision], source));
  assert(
    !runtimeProfiles(rows, [row.environment.start.strategy[1].journal], source),
  );
  row.demo.agent = "127.0.0.1:3001";
  assert(!runtimeProfiles(rows, [], source));
  row.binding = runtimeBinding(source, row);
  row.native.strategy[0].binary = pin("replaced");
  assert(!runtimeProfiles(rows, [], source));
});

it("P50-08 Given a recomputed binding, when a connected safeguard or receipt is invalid, then refuse the entire profile", () => {
  // Given
  const sample = connected();
  for (const change of [
    (r) => delete r.demo,
    (r) => delete r.demo.supervision,
    (r) => (r.demo.account = "real"),
    (r) => (r.demo.operatorConsent = false),
    (r) => (r.demo.isolated = false),
    (r) => (r.demo.connected = false),
    (r) => (r.demo.synchronized = false),
    (r) => (r.demo.proxy = true),
    (r) => (r.demo.visual = true),
    (r) => (r.demo.model = 0),
    (r) => (r.demo.period = "M1"),
    (r) => (r.demo.endDate = "2024-06-08"),
    (r) => (r.demo.symbol = "GBPUSD"),
    (r) => (r.demo.paidServices = true),
    (r) => (r.demo.dllImports = true),
    (r) => (r.demo.optimization = true),
    (r) => (r.demo.agent = "127.0.0.1:65536"),
    (r) => (r.demo.agent = "192.0.2.1:3000"),
    (r) => (r.demo.harnessSHA256 = pin("other")),
    (r) => (r.demo.supervision = r.native.receipt),
    (r) =>
      (r.environment.restart.strategy[1].report = r.native.strategy[0].binary),
    (r) => r.environment.start.strategy.reverse(),
    (r) => r.environment.restart.strategy.pop(),
    (r) => (r.environment.start.strategy[1].phase = "native"),
    (r) => (r.native.strategy[0].compiledSource = pin("not compiled")),
    (r) => (r.native.strategy[0].source = pin("other")),
    (r) => r.native.strategy[0].ticks++,
    (r) => (r.native.strategy[0].bars = 0),
    (r) => (r.native.strategy[0].localAgent = false),
    (r) => (r.native.strategy[0].cloud = true),
    (r) => (r.native.strategy[0].trading = true),
    (r) => (r.native.strategy[0].remote = true),
    (r) => (r.native.strategy[0].trades = 1),
    (r) => (r.native.strategy[0].deals = 1),
    (r) => (r.native.strategy[1].failures = 0),
    (r) => (r.environment.restart.strategy[2].offline = true),
    (r) => (r.environment.restart.strategy[2].extra = "untrusted"),
  ]) {
    const { row, rows } = structuredClone(sample);
    // When
    change(row);
    row.binding = runtimeBinding(source, row);
    // Then
    assert(!runtimeProfiles(rows, [], source), String(change));
  }
});
it("P50-09 Given a local summary, when evidence is incomplete or claims authorization, then withhold technical credit", () => {
  // Given
  const { summary } = connected();
  for (const change of [
    (r) => (r.publicationCredit = true),
    (r) => (r.authorized = true),
    (r) => (r.fixture = pin("foreign")),
    (r) => r.observations.pop(),
    (r) => (r.observations[1].journal = r.observations[0].journal),
    (r) => (r.observations[2].cloud = true),
    (r) => (r.observations[0].offline = true),
    (r) => (r.account = "real"),
  ]) {
    const copy = structuredClone(summary);
    // When
    change(copy);
    // Then
    assert.equal(checkDemo(copy).technicalResult, "FAIL");
  }
});
