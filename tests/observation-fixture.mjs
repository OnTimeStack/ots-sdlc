import { fixture } from "../scripts/fixtures.mjs";
import { turnOrder } from "../scripts/host-transport.mjs";
import { record } from "../scripts/agent-replay.mjs";
import { adapterVersion } from "../dist/index.js";
import { metricPin as pin } from "../scripts/metric-gate.mjs";
import { exercises, observation } from "../scripts/live-qualification.mjs";
export { source, now, panel };
const source = pin("test"),
  now = 4e9;
let sample;
// Schema fixtures exercise the verifier. No fixture is provider evidence.
async function panel() {
  const [{ trace }] = await (sample ??= record("js-ts"));
  const runs = exercises().map(({ prompt, ...task }, i) => {
    const events = structuredClone(trace.events);
    events[1].prototype = ["js-ts", "dart"].includes(task.family)
      ? "offered"
      : "not-applicable";
    events[1].frozen = events[5].criteria = task.criteria;
    events[3].reference = task.scenario;
    const campaign = pin("exercise");
    const observedCases = fixture(task.family).cases.map(([, n, ok]) => [
      n,
      ok,
    ]);
    const measured = {
      skill: "implement",
      checks: observedCases,
      suite: "present",
    };
    const evidence = {
      discover: { skill: "discover", clarified: true },
      plan: { skill: "plan", authority: "pending" },
      build: { ...measured, authority: "delegation" },
      review: { skill: "review", suite: "missing" },
      repair: measured,
      deliver: { skill: "deliver", ready: false },
    };
    const turns = turnOrder.map((phase) => ({
      phase,
      reservation: pin({
        campaign,
        source,
        host: task.host,
        family: task.family,
        phase,
      }),
      receipt: pin(["observed", phase, i]),
      evidence: structuredClone({ stage: phase, ...evidence[phase] }),
    }));
    const run = {
      campaign,
      turns,
      ...trace,
      ...task,
      events,
      mode: "live",
      versionInstalled: adapterVersion,
      session: pin(i),
      model: pin("model"),
      editor: pin("editor"),
      observer: pin("observer"),
      reservation: pin(turns.map((t) => t.reservation)),
      started: now - 10,
      finished: now - 1,
    };
    const observed = {
      ...run,
      firstSkill: "discover",
      workspace: "isolated",
      signals: {
        activation: pin(turns.map((t) => t.receipt)),
        files: pin(["f", i]),
        commands: pin(["c", i]),
        effects: pin(["e", i]),
      },
    };
    return {
      ...observed,
      signals: { ...observed.signals, skill: observation(observed, source) },
    };
  });
  return { source, version: 1, runs };
}
