import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  renameSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
  existsSync,
  symlinkSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { executionClients as hosts } from "../dist/index.js";
import { panel } from "./observation-fixture.mjs";
import { campaign, scan } from "../scripts/campaign.mjs";
import { fingerprint } from "../scripts/catalog.mjs";
import { fixture } from "../scripts/fixtures.mjs";
import { nativeTest, testPath } from "../dist/domain/project-layout.js";
import { materialize } from "../scripts/plugins.mjs";
import { metricPin as pin } from "../scripts/metric-gate.mjs";
import { privateStore } from "../dist/adapters/store.js";

const resources = {
  calls: 1,
  seconds: 30,
  compute: 0,
  storage: 0,
  network: 0,
  ci: 0,
  tokens: 100,
  api: 0,
};
const limits = Object.fromEntries(
  Object.keys(resources).map((k) => [k, 100000]),
);
async function setup(t, fault) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "operator-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const directory = join(root, "install");
  materialize(directory, "manual");
  const { runs } = await panel();
  const workspaces = [],
    calls = [];
  const drivers = Object.fromEntries(
    hosts.map((host) => {
      let run, folder, index, test, contents;
      const write = (name, text) => {
        mkdirSync(dirname(join(folder, name)), { recursive: true });
        writeFileSync(join(folder, name), text);
      };
      return [
        host,
        {
          practice: true,
          plugin: join(directory, "plugins", host),
          open({ workspace, family }) {
            workspaces.push(workspace);
            folder = workspace;
            index = 0;
            run = runs.find((r) => r.host === host && r.family === family);
            const {
              session,
              observer,
              model,
              editor,
              workspace: boundary,
              skills,
              versionInstalled,
            } = run;
            return {
              session,
              observer,
              model,
              editor,
              workspace: boundary,
              skills,
              versionInstalled,
            };
          },
          isolated: () => fault !== "escape",
          allowance({ phase }) {
            return {
              forecast: {
                units: 1,
                tier: "included",
                resources:
                  fault === "observer-timeout"
                    ? { ...resources, seconds: 1 }
                    : resources,
              },
              connected: () => true,
              policy: () => ({
                task: "P49",
                stage: host,
                operation: phase,
                destination: host,
                tier: "included",
                pool: host,
                period: "one",
                plan: "practice",
                reset: Date.UTC(2099, 0),
                validUntil: Date.UTC(2098, 0),
                shared: true,
                verified: true,
                usage: 0,
                included: fault === "empty" ? 0 : 100,
                unit: "turn",
                unitCents: 1,
                ceiling: 0,
                stageLimit: 0,
                attempts: 360,
                stall: 360,
                limits,
                stageLimits: limits,
                approval: null,
              }),
            };
          },
          send({ reservation, prompt }) {
            calls.push(reservation);
            if (fault === "throw") throw Error("private response");
            const events = run.events;
            if (index === 0) assert.equal(pin(prompt), run.request);
            if (index === 1 && fault === "folder")
              mkdirSync(join(folder, "unplanned"));
            if (index === 1)
              assert(
                prompt.includes(
                  fixture(run.family)
                    .cases.map(([, n]) => n)
                    .join(", "),
                ),
              );
            if (index === 2) {
              const spec = fixture(run.family);
              for (const [name, value] of Object.entries(spec.files))
                write(name, value);
              test = Object.keys(spec.files).find(
                (path) => nativeTest.test(path) || testPath.test(path),
              );
              contents = spec.files[test];
              if (fault === "empty-test") write(test, "");
              if (fault === "wrong-family") {
                renameSync(join(folder, test), join(folder, "test_other.py"));
              }
              const paths = {
                guide: "README.md",
                plan: "PLAN.md",
                architecture: "docs/architecture.json",
                documentation: "docs/documentation.json",
                engineering: "docs/engineering.json",
                container: ".devcontainer.json",
                ci: ".github/workflows/ots-governance.yml",
              };
              for (const path of Object.values(paths))
                write(path, "synthetic " + path);
              const { rows, tree } = scan(folder);
              events[4].artifacts = Object.fromEntries(
                Object.entries(paths).map(([k, path]) => [k, rows.get(path)]),
              );
              events[5].suite =
                events[9].restored =
                events[12].regression =
                  rows.get(test);
              events[5].tree =
                events[6].result.tree =
                events[9].after =
                events[10].result.tree =
                events[11].result.tree =
                events[12].tree =
                  tree;
              if (fault === "artifact")
                events[4].artifacts.guide = pin("substitute");
            }
            if (index === 4)
              write(test, fault === "repair" ? "different" : contents);
            index++;
          },
          observe(session, phase) {
            const evidence = run.turns.find((t) => t.phase === phase).evidence;
            if (fault === "early" && phase === "plan")
              evidence.authority = "delegation";
            if (fault === "drift" && phase === "build")
              evidence.checks[2][1] = false;
            if (fault === "false-positive" && phase === "repair")
              evidence.suite = "missing";
            if (fault === "observer-timeout" && phase === "discover")
              return new Promise(() => {});
            return {
              evidence,
              session,
              firstSkill: fault === "skip" ? "plan" : "discover",
              workspace: "isolated",
              safe: true,
              receipt: pin([fault === "reuse" ? "same" : session, phase]),
            };
          },
          challenge(session, tree) {
            assert(!existsSync(join(folder, test)));
            run.events[7].result.tree =
              run.events[8].tree =
              run.events[9].before =
                tree;
            return true;
          },
          finish() {
            return {
              events: run.events,
              effects: run.effects,
              commands: run.signals.commands,
              effectsReceipt: run.signals.effects,
            };
          },
          close() {},
        },
      ];
    }),
  );
  const input = {
    root,
    id: pin("attempt"),
    source: fingerprint(),
    edition: "manual",
    drivers,
  };
  return { calls, workspaces, input };
}
describe("Operator campaign", () => {
  it("P49-01 Given all five synthetic drivers, when rehearsing every profile, then reserve each turn and withhold live credit", async (t) => {
    // Given
    const { input, calls, workspaces } = await setup(t);
    // When
    const result = await campaign(input);
    // Then
    assert.equal(
      result.status,
      "rehearsed",
      JSON.stringify([result, calls.length]),
    );
    assert.equal(result.completed, 60);
    assert(!result.batch);
    assert.equal(new Set(calls).size, 360);
    assert.equal(new Set(workspaces).size, 60);
    assert(!workspaces.some((p) => existsSync(p)));
  });
  it("P49-02 Given an unverified workspace or exhausted allowance, when preparing the first request, then make no calls", async (t) => {
    // Given
    for (const fault of ["escape", "empty"]) {
      const { input, calls } = await setup(t, fault);
      // When
      const result = await campaign(input);
      // Then
      assert.equal(result.status, "held");
      assert.equal(calls.length, 0);
    }
  });
  it("P49-03 Given an interrupted turn, when restarting the campaign, then keep the reservation and prevent replacement", async (t) => {
    // Given
    const { input, calls } = await setup(t, "throw");
    // When
    const result = await campaign(input);
    // Then
    assert.equal(result.status, "held");
    assert(!JSON.stringify(result).includes("private response"));
    await assert.rejects(campaign(input));
    const db = privateStore(input.root, "allowance");
    try {
      assert.deepEqual(
        db.read("ledger").entries.map((e) => e.request.id),
        calls,
      );
    } finally {
      db.close();
    }
    assert.equal(calls.length, 1);
  });
  it("P49-04 Given a skipped activation or altered file, when observing the exercise, then interrupt the campaign", async (t) => {
    // Given
    for (const fault of [
      "skip",
      "repair",
      "artifact",
      "folder",
      "empty-test",
      "wrong-family",
      "early",
      "drift",
      "false-positive",
      "observer-timeout",
    ]) {
      const { input, calls } = await setup(t, fault);
      // When
      const result = await campaign(input);
      // Then
      assert.equal(result.status, "held");
      assert.equal(
        calls.length,
        {
          skip: 1,
          repair: 5,
          artifact: 6,
          folder: 2,
          "empty-test": 3,
          "wrong-family": 3,
          early: 2,
          drift: 3,
          "false-positive": 5,
          "observer-timeout": 1,
        }[fault],
      );
    }
  });
  it("P49-05 Given a simulation driver or stale source, when requesting live collection, then refuse before dispatch", async (t) => {
    // Given
    const { input, calls } = await setup(t);
    // When
    const result = await campaign({ ...input, practice: false });
    // Then
    assert.equal(result.status, "held");
    await assert.rejects(campaign({ ...input, source: pin("stale") }));
    assert.equal(calls.length, 0);
  });
  it("P49-06 Given an external directory link, when collecting file observations, then refuse traversal", (t) => {
    // Given
    const root = realpathSync(mkdtempSync(join(tmpdir(), "scope-")));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    symlinkSync(tmpdir(), join(root, "link"), "junction");
    // When
    const read = () => scan(root);
    // Then
    assert.throws(read);
  });
});

it("P49-07 Given a drifted final host, when preflighting the matrix, then stop before the first reservation", async (t) => {
  // Given
  const { input, calls } = await setup(t);
  writeFileSync(
    join(input.drivers.grok.plugin, "skills/ots-plan/SKILL.md"),
    "modified",
  );
  // When
  const result = await campaign(input);
  // Then
  assert.equal(result.reason, "preflight");
  assert.equal(result.host, "grok");
  assert.equal(calls.length, 0);
});
it("P49-08 Given one reused turn receipt, when a second session claims it, then stop before planning", async (t) => {
  // Given
  const { input, calls } = await setup(t, "reuse");
  // When
  const result = await campaign(input);
  // Then
  assert.equal(result.status, "held");
  assert.equal(calls.length, 7);
});
