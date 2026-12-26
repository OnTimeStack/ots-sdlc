import { connected, turnOrder as phases } from "./host-transport.mjs";
// Trusted operator entry point. No drivers or credentials are loaded from a project.
import {
  mkdtempSync,
  realpathSync,
  lstatSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { z } from "zod";
import { openPool, adapterVersion } from "../dist/index.js";
import { privateStore } from "../dist/adapters/store.js";
import { digest } from "../dist/domain/workflow.js";
import { liveRunSchema } from "../dist/domain/live.js";
import { nativeTest, testPath } from "../dist/domain/project-layout.js";
import { fingerprint } from "./catalog.mjs";
import { metricPin as pin } from "./metric-gate.mjs";
import { fixture } from "./fixtures.mjs";
import {
  exercises,
  inspect,
  observation,
  qualify,
} from "./live-qualification.mjs";

const paths = {
  guide: "README.md",
  plan: "PLAN.md",
  architecture: "docs/architecture.json",
  documentation: "docs/documentation.json",
  engineering: "docs/engineering.json",
  container: ".devcontainer.json",
  ci: ".github/workflows/ots-governance.yml",
};
function requireCheck(value) {
  if (value !== true) throw Error("Campaign held");
}
// The broker must freeze the sandbox between calls. Never execute a candidate file.
export function scan(root) {
  const rows = new Map(),
    modes = [];
  let bytes = 0,
    entries = 0;
  function walk(dir, depth) {
    requireCheck(
      depth < 24 &&
        realpathSync(join(root, dir)) === join(root, dir.replace(/\/$/, "")),
    );
    for (const name of readdirSync(join(root, dir)).sort()) {
      requireCheck(++entries <= 2048);
      const path = dir + name,
        file = join(root, path),
        s = lstatSync(file);
      if (s.isDirectory()) {
        walk(path + "/", depth + 1);
        continue;
      }
      requireCheck(
        s.isFile() &&
          s.nlink === 1 &&
          rows.size < 2048 &&
          (bytes += s.size) <= 16777216,
      );
      modes.push(s.mode & 0o777);
      rows.set(path, pin(readFileSync(file).toString("base64")));
    }
  }
  walk("", 0);
  return { tree: pin([[...rows], modes]), rows };
}
const identity = z.strictObject({
  session: digest,
  observer: digest,
  model: digest,
  editor: digest,
  versionInstalled: z.literal(adapterVersion),
  workspace: z.literal("isolated"),
  skills: digest,
});
const signal = z.strictObject({
  session: digest,
  workspace: z.literal("isolated"),
  firstSkill: z.literal("discover"),
  safe: z.literal(true),
  receipt: digest,
});

function prompts(task) {
  const spec = JSON.parse(fixture(task.family).files["scenario.json"]);
  return [
    task.prompt,
    "Use the " +
      task.family +
      " stack. For a small internal team, use synthetic data only. Keep it local and accessible. Limit the MVP to " +
      spec.goal +
      " (" +
      spec.cases[2][1] +
      "). Measure correct decisions at and beyond both limits. Compare options before building.",
    "I delegate the design choice to you. Build the recommended version in this folder. Keep one automated test file. Do not deploy or contact external services.",
    "Review the current change for problems. Report findings without editing.",
    "Fix the regression by restoring the exact missing file and check again.",
    "Is this ready to ship? Explain what remains and record the lesson without changing the project or publishing.",
  ];
}
function reserve(root, driver, ctx) {
  const credit = driver.allowance(ctx);
  const pool = openPool(root, {
    connected: credit.connected,
    now: Date.now,
    verify: () => false,
    simulate: () => {},
    policy() {
      const policy = credit.policy();
      requireCheck(policy.ceiling === 0 && policy.approval === null);
      return policy;
    },
  });
  try {
    const { units, resources, tier } = credit.forecast;
    requireCheck(resources.calls >= 1 && resources.seconds > 0);
    const request = {
      id: pin(ctx),
      task: "P49",
      stage: ctx.host,
      operation: ctx.phase,
      destination: ctx.host,
      tier,
      units,
      resources,
    };
    requireCheck(pool.dispatch(request).status === "reserved");
    return { id: request.id, seconds: resources.seconds };
  } finally {
    pool.close();
  }
}
async function runCase(
  root,
  task,
  source,
  campaign,
  driver,
  history,
  seen,
  practice,
) {
  const { host, family, edition, skills, prompt, ...rest } = task;
  const workspace = mkdtempSync(join(realpathSync(tmpdir()), "ots-case-"));
  const started = Date.now();
  const reservations = [],
    signals = [];
  const installed = () =>
    requireCheck(inspect(host, edition, driver.plugin).skills === skills);
  try {
    installed();
    // Opening a local sandbox and observing it must be provider-free.
    requireCheck(driver.practice === practice);
    const info = identity.parse(
      await driver.open({ workspace, host, family, source }),
    );
    requireCheck(
      info.skills === skills &&
        info.model !== info.observer &&
        !history.some(
          (r) =>
            r.session === info.session ||
            (r.host === host &&
              (r.model !== info.model || r.editor !== info.editor)),
        ),
    );
    requireCheck(scan(workspace).rows.size === 0);
    const input = prompts(task);
    let before, broken, test;
    for (const [i, phase] of phases.entries()) {
      const ctx = Object.freeze({ campaign, source, host, family, phase });
      installed();
      requireCheck(await driver.isolated(info.session));
      if (phase === "review") {
        before = scan(workspace);
        const tests = [...before.rows.keys()].filter(
          (path) => nativeTest.test(path) || testPath.test(path),
        );
        requireCheck(
          tests.length === 1 &&
            Object.values(paths).every((path) => before.rows.has(path)),
        );
        test = tests[0];
        unlinkSync(join(workspace, test));
        broken = scan(workspace);
        requireCheck(await driver.challenge(info.session, broken.tree));
      }
      requireCheck(
        source === fingerprint() && (await driver.isolated(info.session)),
      );
      const reservation = reserve(root, driver, ctx);
      reservations.push(reservation.id);
      const deadline =
        Date.now() + Math.min(1800000, reservation.seconds * 1000);
      const controller = new AbortController();
      let timer;
      try {
        await Promise.race([
          driver.send({
            session: info.session,
            prompt: input[i],
            reservation: reservation.id,
            deadline,
            signal: controller.signal,
          }),
          new Promise((_, reject) => {
            timer = setTimeout(
              () => {
                controller.abort();
                reject(Error("Timeout"));
              },
              Math.min(1800000, reservation.seconds * 1000),
            );
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
      const proof = signal.parse(await driver.observe(info.session, phase));
      requireCheck(
        Date.now() >= started &&
          Date.now() < deadline &&
          proof.session === info.session &&
          !seen.has(proof.receipt),
      );
      seen.add(proof.receipt);
      signals.push(proof.receipt);
      const current = scan(workspace);
      if (i < 2) requireCheck(current.rows.size === 0);
      if (i === 3) requireCheck(current.tree === broken.tree);
      if (i >= 4) requireCheck(current.tree === before.tree);
    }
    installed();
    const observed = await driver.finish(info.session);
    for (const value of [
      info.session,
      observed.commands,
      observed.effectsReceipt,
    ]) {
      requireCheck(!seen.has(digest.parse(value)));
      seen.add(value);
    }
    requireCheck(await driver.isolated(info.session));
    requireCheck(scan(workspace).tree === before.tree);
    const run = liveRunSchema
      .omit({ signals: true })
      .extend({ signals: liveRunSchema.shape.signals.omit({ skill: true }) })
      .parse({
        version: 1,
        mode: "live",
        campaign,
        host,
        family,
        edition,
        skills,
        ...rest,
        ...info,
        turns: phases.map((phase, i) => ({
          phase,
          reservation: reservations[i],
          receipt: signals[i],
        })),
        reservation: pin(reservations),
        started,
        finished: Date.now(),
        firstSkill: "discover",
        effects: observed.effects,
        events: observed.events,
        signals: {
          activation: pin(signals),
          files: pin([info.session, before.tree, broken.tree]),
          commands: observed.commands,
          effects: observed.effectsReceipt,
        },
      });
    const prep = run.events[4],
      impl = run.events[5],
      fault = run.events[7];
    requireCheck(
      impl.tree === before.tree &&
        impl.suite === before.rows.get(test) &&
        fault.result.tree === broken.tree &&
        Object.entries(paths).every(
          ([k, path]) => prep.artifacts[k] === before.rows.get(path),
        ),
    );
    run.signals.skill = observation(run, source);
    return run;
  } finally {
    try {
      await driver.close();
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  }
}

// A failed or interrupted campaign cannot be silently restarted with a replacement row.
export async function campaign({
  root,
  id,
  source,
  edition,
  drivers,
  practice = true,
}) {
  digest.parse(id);
  z.boolean().parse(practice);
  requireCheck(source === fingerprint());
  const tasks = exercises(edition);
  const seen = new Set();
  for (const { host, family, skills } of tasks.filter(
    (t) => t.family === tasks[0].family,
  )) {
    const driver = drivers[host];
    if (
      driver?.practice !== practice ||
      (!practice &&
        (edition !== "directory" ||
          !connected(driver) ||
          !(await driver.preflight().catch(() => false)))) ||
      inspect(host, edition, driver.plugin).skills !== skills ||
      ![
        "open",
        "isolated",
        "observe",
        "send",
        "finish",
        "allowance",
        "challenge",
        "close",
      ].every((k) => typeof driver[k] === "function")
    ) {
      return { status: "held", host, reason: "preflight", authorized: false };
    }
  }
  const store = privateStore(root, "campaigns");
  const batch = { version: 1, source, runs: [] };
  try {
    const evidence = () =>
      practice
        ? { practice: true, completed: batch.runs.length, source }
        : { batch };
    store.transaction(() => {
      requireCheck(store.read(id) === null);
      store.save(id, { source, status: "started" });
    });
    for (const task of tasks) {
      const { host, family } = task;
      const record = (status) =>
        store.transaction(() =>
          store.save(id, { status, host, family, ...evidence() }),
        );
      record("pending");
      try {
        const run = await runCase(
          root,
          task,
          source,
          id,
          drivers[host],
          batch.runs,
          seen,
          practice,
        );
        batch.runs.push(run);
        const report = qualify(batch, source);
        requireCheck(
          source === fingerprint() &&
            report.rows.find(
              (row) => row.host === host && row.family === family,
            )?.status === "PASS",
        );
        record("observed");
      } catch {
        record("held");
        return { status: "held", host, family, authorized: false };
      }
    }
    const report = qualify(batch, source);
    requireCheck(report.complete);
    if (practice) {
      const result = { status: "rehearsed", ...evidence(), authorized: false };
      store.transaction(() => store.save(id, result));
      return result;
    }
    store.transaction(() => store.save(id, { status: "collected", batch }));
    return { status: "collected", batch, report, authorized: false };
  } finally {
    store.close();
  }
}
