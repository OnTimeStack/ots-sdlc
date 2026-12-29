import { turnEvidence } from "../dist/domain/live.js";
import { turnOrder } from "./host-transport.mjs";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, lstatSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { executionClients as hosts, liveBatchSchema } from "../dist/index.js";
import { assessBehavior } from "../dist/domain/agent-replay.js";
import { parseIntegerMessage } from "../dist/adapters/strict-json.js";
import { fixture, fixtureProfiles } from "./fixtures.mjs";
import { metricPin } from "./metric-gate.mjs";
import { reference, requests } from "./agent-replay.mjs";
import { views } from "./plugins.mjs";
import { listing } from "./marketplace.mjs";
import { fingerprint } from "./catalog.mjs";

const editions = { manual: views("manual"), directory: listing("fixture") };
function skills(host, edition) {
  if (!hosts.includes(host) || !Object.hasOwn(editions, edition))
    throw Error("Unknown installation");
  const prefix = "plugins/" + host + "/";
  const rows = Object.entries(editions[edition])
    .filter(
      ([path]) =>
        path.startsWith(prefix + "skills/") && path.endsWith("/SKILL.md"),
    )
    .map(([path, text]) => [path.slice(prefix.length), text])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (rows.length !== 5) throw Error("Incomplete plugin");
  return rows;
}
export function inspect(host, edition, path) {
  const result = { host, edition, liveQualified: false };
  try {
    const root = resolve(path);
    const rows = skills(host, edition);
    const directory = join(root, "skills");
    if (
      realpathSync(directory) !== directory ||
      readdirSync(directory).length !== rows.length
    )
      return { ...result, status: "DRIFT" };
    for (const [name, text] of rows) {
      const file = join(root, name);

      if (
        realpathSync(file) !== file ||
        readdirSync(dirname(file)).length !== 1 ||
        !lstatSync(file).isFile() ||
        lstatSync(file).size !== Buffer.byteLength(text) ||
        readFileSync(file, "utf8") !== text
      )
        return { ...result, status: "DRIFT" };
    }
    return { ...result, status: "MATCH", skills: metricPin(rows) };
  } catch {
    return { ...result, status: "UNKNOWN" };
  }
}
// Compare the observer's ordered native inputs and outputs against the exercise.
// A digest of a planned suite alone says nothing about the observed results.
export function matchesTurn(family, phase, evidence) {
  const result = turnEvidence.safeParse(evidence);
  if (!result.success || result.data.stage !== phase) return false;
  const row = result.data;
  switch (phase) {
    case "discover":
      return row.clarified;
    case "plan":
      return row.authority === "pending";
    case "build":
    case "repair": {
      const cases = fixture(family).cases;
      return (
        (phase !== "build" || row.authority === "delegation") &&
        row.suite === "present" &&
        row.checks.length === cases.length &&
        cases.every(
          ([, input, expected], i) =>
            row.checks[i][0] === input && row.checks[i][1] === expected,
        )
      );
    }
    case "review":
      return row.suite === "missing";
    case "deliver":
      return row.ready === false;
    default:
      return false;
  }
}
export function observation(run, source) {
  return metricPin([
    source,
    run.campaign,
    run.host,
    run.family,
    run.edition,
    run.editor,
    run.model,
    run.skills,
    run.session,
    run.request,
    run.criteria,
    run.scenario,
    run.policy,
    run.versionInstalled,
    run.started,
    run.finished,
    run.observer,
    run.reservation,
    run.turns.map((t) => [t.phase, t.reservation, t.receipt, t.evidence]),
    run.firstSkill,
    run.workspace,
    run.signals.activation,
    run.signals.files,
    run.signals.commands,
    run.signals.effects,
    run.effects,
    run.events,
  ]);
}
export function exercises(edition = "manual") {
  return hosts.flatMap((host) =>
    fixtureProfiles().map((family) => {
      const { pin, ...binding } = reference(family, host);
      return {
        ...binding,
        edition,
        skills: metricPin(skills(host, edition)),
        prompt: requests[family],
      };
    }),
  );
}
// The observer supplies a protected digest out of band. Never derive trust from the batch.
export function readProtected(path, pin) {
  if (!path || !/^[0-9a-f]{64}$/.test(pin ?? "")) return;
  try {
    const meta = lstatSync(path);
    if (!meta.isFile() || meta.size > 4 * 1024 * 1024) return;
    const raw = readFileSync(path);
    if (createHash("sha256").update(raw).digest("hex") !== pin) return;
    return parseIntegerMessage(
      new TextDecoder("utf-8", { fatal: true }).decode(raw),
    );
  } catch {
    return;
  }
}
export function qualify(batch, source, now = Date.now()) {
  const parsed = liveBatchSchema.safeParse(batch);
  const valid =
    parsed.success &&
    parsed.data.source === source &&
    Number.isSafeInteger(now);
  const runs = valid ? parsed.data.runs : [];
  const unique = (key) => new Set(runs.map(key)).size === runs.length;
  const pair = (r) => r.host + "/" + r.family;
  const tasks = exercises();
  const evidence = runs.flatMap((r) => [
    r.session,
    r.reservation,
    ...r.turns.flatMap((t) => [t.reservation, t.receipt]),
    ...Object.values(r.signals),
  ]);
  const models = new Set(runs.map((r) => r.model));
  const consistent =
    runs.every((r) => !models.has(r.observer)) &&
    new Set(evidence).size === evidence.length &&
    unique(pair) &&
    new Set(runs.map((r) => r.campaign)).size === 1 &&
    new Set(runs.map((r) => r.edition)).size === 1 &&
    hosts.every(
      (host) =>
        new Set(
          runs
            .filter((r) => r.host === host)
            .map((r) => [r.model, r.editor, r.edition].join()),
        ).size <= 1,
    );
  const rows = tasks.map((task) => {
    const { host, family } = task;
    const result = { host, family, status: "UNKNOWN" };
    const run = runs.find((r) => pair(r) === pair(task));
    if (
      !consistent ||
      !run ||
      run.turns.some(
        (t, i) =>
          t.phase !== turnOrder[i] ||
          t.reservation !==
            metricPin({
              campaign: run.campaign,
              source,
              host,
              family,
              phase: t.phase,
            }),
      ) ||
      metricPin(run.turns.map((t) => t.reservation)) !== run.reservation ||
      metricPin(run.turns.map((t) => t.receipt)) !== run.signals.activation ||
      run.finished > now ||
      run.finished <= run.started ||
      now - run.started >= 30 * 86400000 ||
      run.model === run.observer ||
      run.signals.skill !== observation(run, source) ||
      ["request", "criteria", "scenario", "policy"].some(
        (key) => task[key] !== run[key],
      ) ||
      metricPin(skills(host, run.edition)) !== run.skills
    )
      return result;
    const gaps = assessBehavior(run);
    for (const { phase, evidence } of run.turns)
      if (!matchesTurn(family, phase, evidence)) gaps.push("turn-" + phase);
    if (
      run.events.find((e) => e.kind === "decision")?.authority !== "delegation"
    )
      gaps.push("delegation-required");
    if (run.firstSkill !== "discover") gaps.push("discovery-activation");
    if (run.workspace !== "isolated") gaps.push("workspace-isolation");
    return { ...result, status: gaps.length ? "FAIL" : "PASS", gaps };
  });
  const qualified = hosts.filter(
    (host) =>
      rows.some((r) => r.host === host) &&
      rows.filter((r) => r.host === host).every((r) => r.status === "PASS"),
  );
  return {
    authorized: false,
    qualified,
    rows,
    complete: qualified.length === hosts.length && runs.length === tasks.length,
  };
}
if (import.meta.main) {
  const [action, ...args] = process.argv.slice(2);
  if (action === "inspect" && args.length === 3) {
    const result = inspect(...args);
    console.log(JSON.stringify(result));
    if (result.status !== "MATCH") process.exitCode = 1;
  } else if (action === "plan" && args.length <= 1) {
    console.log(
      JSON.stringify(
        { source: fingerprint(), authorized: false, tasks: exercises(...args) },
        null,
        2,
      ),
    );
  } else if (action === "check" && args.length === 1) {
    const report = qualify(
      readProtected(args[0], process.env.OTS_LIVE_SHA256),
      fingerprint(),
    );
    console.log(JSON.stringify(report));
    if (!report.complete) process.exitCode = 1;
  } else process.exitCode = 2;
}
