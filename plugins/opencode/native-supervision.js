// Re-read host records outside the model and outside the plugin runtime.
// This diagnostic observer cannot issue the independent operator's signature.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { readFileSync, realpathSync } from "node:fs";
import { digest } from "./lifecycle.js";
import {
  inspection,
  matchProject,
  requireFact as check,
} from "./native-workflow.js";
const file = fileURLToPath(import.meta.url);
export async function supervise(config, directory, live, stage, jobs) {
  const input = JSON.stringify({
    directory,
    checkout: live.checkout,
    revision: live.candidate,
    stage,
    grant: digest(config),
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
  const { directory, checkout, revision, stage, grant, jobs } =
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
  const pass = stage === "pre-integration"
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
    }),
  );
}
if (process.argv[1] === file)
  run().catch(() => {
    process.exitCode = 1;
  });
