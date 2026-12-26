import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
// The trusted operator owns an offline terminal with trading disabled.
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fixture, boundaryDefect } from "./fixtures.mjs";
import { metricPin } from "./metric-gate.mjs";
export function strategyCases() {
  const spec = fixture("mql5");
  const { original, broken } = boundaryDefect(spec.files);
  const expert = spec.files["model_test.mq5"]
    .replace(
      'void Assert(bool ok){if(!ok) Print("FAIL");}',
      "int failures=0;\nvoid Assert(bool ok){if(!ok) failures++;}",
    )
    .replace("void OnStart()", "void OnTick(){}\ndouble OnTester()")
    .replace(
      /\}$/,
      'Print("OTS_FAILURES=",failures); return (double)failures;}',
    );
  if (
    !expert.includes("double OnTester()") ||
    !expert.includes("return (double)failures;") ||
    expert.includes('Print("FAIL")')
  )
    throw Error("Invalid template");
  return [original, broken, original].map((body, i) => {
    const files = { "model.mqh": body, "model_test.mq5": expert };
    return {
      stage: ["baseline", "mutant", "restored"][i],
      fixture: spec.tree,
      source: metricPin(files),
      expected: i === 1 ? 1 : 0,
      files,
    };
  });
}
export const driver = fileURLToPath(new URL("./mql5.py", import.meta.url));
export function portableReport(r) {
  if (r.state === "UNKNOWN") return { status: "UNKNOWN", reason: r.reason };
  if (r.state === "PASS") {
    const data = JSON.parse(r.stdout);
    if (
      data.status === "PASS" &&
      data.authorized === false &&
      data.requestsPerStage === 14 &&
      JSON.stringify(data.observed) === '["pass","assertion","pass"]'
    )
      return data;
  }
  if (r.state === "FAIL" && r.stdout?.includes('"missing-compiler"'))
    return { status: "UNKNOWN", reason: "missing-compiler" };
  return { status: "FAIL", reason: "portable-check" };
}
if (import.meta.main && process.argv[2]?.startsWith("--")) {
  const args = process.argv.slice(2);
  const local = args.length === 1 && args[0] === "--portable";
  if (
    !local &&
    !(args.length === 2 && args[0] === "--wine-prepare") &&
    !(
      args.length === 6 &&
      ["--offline-terminal", "--wine-script", "--wine-tester"].includes(args[0])
    )
  )
    throw Error("Invalid probe");
  const r = spawnSync(
    process.platform === "win32" ? "python" : "python3",
    ["-I", "-B", driver, ...(local ? [] : args)],
    {
      input: JSON.stringify(strategyCases()),
      encoding: "utf8",
      timeout: 1200000,
    },
  );
  if (r.error || r.signal || !r.stdout) {
    console.log(
      JSON.stringify({
        runtime: "UNKNOWN",
        reason: "python-unavailable-or-interrupted",
        authorized: false,
      }),
    );
    process.exitCode = 2;
  } else {
    process.stdout.write(r.stdout);
    process.exitCode = r.status;
  }
} else if (import.meta.main) {
  const root = resolve(process.argv[2]);
  if (dirname(root) !== realpathSync(dirname(root)))
    throw Error("Choose a physical parent");
  const cases = strategyCases();
  mkdirSync(root, { mode: 0o700 });
  for (const { stage, files } of cases) {
    mkdirSync(join(root, stage));
    for (const [name, text] of Object.entries(files))
      writeFileSync(join(root, stage, name), text, { flag: "wx" });
  }
  writeFileSync(
    join(root, "manifest.json"),
    JSON.stringify(
      cases.map(({ files, ...task }) => task),
      null,
      2,
    ),
    { flag: "wx" },
  );
}
