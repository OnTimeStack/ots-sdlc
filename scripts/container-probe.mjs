import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { fixture, fixtureProfiles } from "./fixtures.mjs";
import { exercise, inspectFixture } from "./probe-fixtures.mjs";

import { driver, strategyCases, portableReport } from "./strategy-probe.mjs";
const compiler = dirname(fileURLToPath(import.meta.resolve("typescript")));
function docker(args, input = "") {
  const r = spawnSync("docker", args, {
    encoding: "utf8",
    input,
    timeout: 90000,
    maxBuffer: 524288,
    killSignal: "SIGKILL",
  });
  if (r.error || r.signal || r.status === null) throw Error("interrupted");
  return {
    state: r.status === 0 ? "PASS" : "FAIL",
    stdout: r.stdout.trim(),
    diagnostics: r.stdout + "\n" + r.stderr,
  };
}
function checked(args, input) {
  const r = docker(args, input);
  if (r.state !== "PASS") throw Error("runtime");
  return r.stdout;
}
export function environmentProbe(profile, image, inspection) {
  if (
    !fixtureProfiles().includes(profile) ||
    !/^sha256:[0-9a-f]{64}$/.test(image)
  )
    throw Error("Invalid environment");
  const spec = fixture(profile);
  if (
    inspection.structure !== "PASS" ||
    spec.tree !== inspection.tree ||
    inspection.profile !== profile
  )
    throw Error("Invalid inspection");
  const id = checked([
    "create",
    "--pull=never",
    "--network=none",
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges",
    "--pids-limit=512",
    "--memory=2g",
    "--cpus=2",
    "--user=vscode",
    "--tmpfs=/tmp:exec,mode=1777,size=1024m",
    "--env=HOME=/tmp/user",
    "--env=GOPROXY=off",
    "--env=GOSUMDB=off",
    "--env=GOTOOLCHAIN=local",
    "--env=DOTNET_CLI_TELEMETRY_OPTOUT=1",
    "--env=DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE=1",
    "--env=DART_SUPPRESS_ANALYTICS=true",
    "--env=CHECKPOINT_DISABLE=1",
    "--entrypoint=/bin/sleep",
    image,
    "600",
  ]);
  if (!/^[a-f0-9]{64}$/.test(id)) throw Error("Invalid container");
  function phase(action) {
    checked([action, id]);
    const exec = ["exec", "-i", id];
    checked([...exec, "mkdir", "-p", "/tmp/user", "/tmp/project"]);
    const call = (cmd, input) =>
      docker(["exec", "-i", "-w", "/tmp/project", id, ...cmd], input);
    const write = (name, data) =>
      checked(
        [
          ...exec,
          "sh",
          "-ec",
          'cd /tmp/project && mkdir -p "$(dirname "$1")" && cat > "$1"',
          "write",
          name,
        ],
        data,
      );
    for (const [name, data] of Object.entries(spec.files)) write(name, data);
    if (profile === "mql5") {
      checked([...exec, "clang-format", "--version"]);
      write("mql5.py", readFileSync(driver, "utf8"));
      const portable = portableReport(
        call(
          ["python3", "-I", "-B", "mql5.py"],
          JSON.stringify(strategyCases()),
        ),
      );
      return {
        profile,
        tree: inspection.tree,
        portable,
        runtime: "UNKNOWN",
        reason: "external-strategy-tester-required",
      };
    }
    let steps;
    if (profile === "js-ts") {
      const files = {};
      for (const e of readdirSync(compiler, { withFileTypes: true })) {
        if (e.isFile() && /^(_?tsc\.js|lib[.a-z0-9_-]*\.d\.ts)$/.test(e.name))
          files[e.name] = readFileSync(join(compiler, e.name), "utf8");
      }
      checked(
        [
          ...exec,
          "node",
          "-e",
          'const fs=require("node:fs");fs.mkdirSync("/tmp/ts");for(const [k,v] of Object.entries(JSON.parse(fs.readFileSync(0))))fs.writeFileSync("/tmp/ts/"+k,v,{flag:"wx"})',
        ],
        JSON.stringify(files),
      );
      steps = [
        [
          "node",
          "/tmp/ts/tsc.js",
          "--strict",
          "--noEmit",
          "--target",
          "es2024",
          "model.ts",
        ],
        ["node", "--test", "model.test.ts"],
      ];
    }
    return exercise(inspection, spec, call, write, steps);
  }
  try {
    const start = phase("start"),
      restart = phase("restart");
    return { profile, image, start, restart, authorized: false };
  } finally {
    checked(["rm", "-f", id]);
  }
}
if (import.meta.main) {
  const [profile, image] = process.argv.slice(2);
  const report = environmentProbe(
    profile,
    image,
    await inspectFixture(profile),
  );
  console.log(JSON.stringify(report));
  if ([report.start, report.restart].some((r) => r.runtime !== "PASS"))
    process.exitCode = 1;
}
