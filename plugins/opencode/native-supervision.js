// Re-read host records outside the model and outside the plugin runtime.
// This diagnostic observer cannot issue the independent operator's signature.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fundingRecords, reconcileDebit } from "./native-budget.js";
import { digest } from "./lifecycle.js";
import {
  inspection,
  journal,
  matchProject,
  requireFact as check,
} from "./native-workflow.js";
const file = fileURLToPath(import.meta.url);
export async function supervise(config, directory, live, stage, jobs, parent) {
  const input = JSON.stringify({
    directory,
    checkout: live.checkout,
    revision: live.candidate,
    stage,
    grant: digest(config),
    parent,
    jobs: jobs.map(
      ({ agent, provider, model, sessionID, promptID, context, receipt }) => ({
        agent,
        provider,
        model,
        sessionID,
        promptID,
        context,
        receipt: { id: receipt.id, digest: receipt.digest },
      }),
    ),
  });
  check(
    realpathSync(file) === file &&
      !file.startsWith(config.directory + "/") &&
      input.length < 32768,
    "trusted observer required",
  );
  const proc = promisify(execFile)(config.node, [file], {
    cwd: homedir(),
    env: { HOME: homedir(), PATH: "/usr/bin:/bin" },
    timeout: 90000,
    maxBuffer: 131072,
  });
  proc.child.stdin.on("error", () => {});
  proc.child.stdin.end(input);
  const { stdout } = await proc;
  const result = JSON.parse(stdout);
  check(
    result.pass === true &&
      result.authorized === false &&
      result.request === digest(input) &&
      result.records?.length === jobs.length,
    "observer did not verify the batch",
  );
  return result;
}
async function run() {
  const input = readFileSync(0, "utf8");
  const { directory, checkout, revision, stage, grant, jobs, parent } =
    JSON.parse(input);
  const { readPolicy } = await import("./adapter.js");
  const { phaseGate, integrationGate } = await import("./client-contract.js");
  const { observe } = await import("./native-observer.js");
  const config = readPolicy()?.native;
  check(
    config &&
      Date.now() < config.expires &&
      digest(config) === grant &&
      matchProject(config, directory)?.synthetic &&
      jobs.length > 0 &&
      jobs.length <= 11,
    "unbound observation",
  );
  const current = () => {
    const live = inspection(config, directory);
    check(
      Date.now() < config.expires &&
        live.candidate === revision &&
        live.checkout === checkout &&
        !live.supervised &&
        live.registered === false &&
        digest(readPolicy()?.native) === grant,
      "scope drift",
    );
  };
  current();
  const records = [];
  for (let i = 0; i < jobs.length; i += 3) {
    const batch = await Promise.all(
      jobs.slice(i, i + 3).map((job) => observe(directory, job)),
    );
    for (const record of batch) records.push({ ...record, revision });
  }
  current();
  const { state } = journal(
    join(homedir(), ".local/share/ots-sdlc/native-sessions"),
    {
      sessionID: parent,
      directory,
    },
  );
  check(state.checkout === checkout, "wrong parent checkout");
  const funding = verifyFunding(
    state,
    records,
    fundingRecords(config, new Set(jobs.map((j) => j.provider))),
    stage === "pre-integration" ? "review" : stage,
  );
  const pass =
    stage === "pre-integration"
      ? integrationGate("opencode", revision, records).pass
      : ["discovery", "planning", "review"].includes(stage)
        ? phaseGate("opencode", stage, revision, records).pass
        : records.length === 1 && records[0].observed === true;
  check(pass, "missing observed phase");
  process.stdout.write(
    JSON.stringify({
      stage,
      checkout,
      revision,
      pass,
      authorized: false,
      request: digest(input),
      records,
      funding,
    }),
  );
}
if (process.argv[1] === file)
  run().catch(() => {
    process.exitCode = 1;
  });

// Re-read the durable parent journal. Never accept a debit supplied in the
// launcher's job list. A retry has its own assignment and transport.
export function verifyFunding(state, records, { paid, subscriptions }, stage) {
  const seen = new Set();
  return records.map((record) => {
    const { sessionID, agent, model, started, completed } = record;
    const events = state.events.filter((e) => e.sessionID === sessionID);
    const assignments = events.filter((e) => e.type === "assigned");
    const sent = events.filter((e) => e.type === "transport");
    check(
      assignments.length === 1 && sent.length === 1,
      "missing or duplicate transport",
    );
    const [assignment] = assignments,
      [transport] = sent;
    const job = state.jobs[assignment.id];
    check(
      typeof stage === "string" &&
        assignment.stage === stage &&
        /^[0-9a-f]{64}$/.test(record.revision) &&
        assignment.revision === record.revision &&
        job?.sessionID === sessionID &&
        (job.provider !== "openai" ||
          job.choice.subscriptionClaim ===
            digest([state.key.sessionID, assignment.id, model])) &&
        job.status === "observed" &&
        job.receipt.digest === record.digest &&
        job.choice.preview === false &&
        assignment.agent === agent &&
        job.agent === agent &&
        assignment.selected === job.model &&
        job.choice.selected === model &&
        transport.claim === digest([assignment.id, sessionID]) &&
        started <= assignment.at &&
        assignment.at <= transport.at &&
        transport.at <= completed,
      "unbound transport",
    );
    const debit = reconcileDebit(job, transport, paid, subscriptions);
    check(
      debit &&
        !seen.has(debit.claim) &&
        state.events.filter(
          (e) =>
            e.type === "transport" &&
            (e.subscriptionClaim ?? e.claim) === debit.claim,
        ).length === 1,
      "missing or reused debit",
    );
    seen.add(debit.claim);
    return debit;
  });
}
