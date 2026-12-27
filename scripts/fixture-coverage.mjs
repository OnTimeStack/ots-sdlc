// Fixed, disposable templates only. Never execute customer code or consume an old report.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, copyFileSync } from "node:fs";
import { join, isAbsolute } from "node:path";
import { withFixture } from "./fixtures.mjs";
const totals = {
  c: 2,
  cpp: 2,
  csharp: 1,
  dart: 2,
  go: 5,
  java: 1,
  "js-ts": 2,
  mql5: 4,
  python: 4,
  rust: 2,
  sql: 4,
  terraform: 4,
};
export function coverageScope(profile) {
  return {
    unit: ["mql5", "terraform", "sql"].includes(profile)
      ? "scenarios"
      : profile === "go"
        ? "statements"
        : "lines",
    units: totals[profile],
  };
}
function tool(name) {
  const path = process.env[name];
  if (!path || !isAbsolute(path)) throw Error("Missing " + name);
  return path;
}
export function coverage(profile) {
  return withFixture(profile, (cwd, spec) => {
    const { PATH, SDLC_SDK_PATH, DOTNET_ROOT, PUB_CACHE } = process.env;
    const env = {
      PATH: [SDLC_SDK_PATH, PATH].filter(Boolean).join(":"),
      HOME: cwd,
      DOTNET_ROOT,
      PUB_CACHE,
      LANG: "C",
      GOPROXY: "off",
      GOSUMDB: "off",
      GOTOOLCHAIN: "local",
      CARGO_NET_OFFLINE: "true",
      DOTNET_CLI_TELEMETRY_OPTOUT: "1",
      DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE: "1",
      DOTNET_SKIP_FIRST_TIME_EXPERIENCE: "1",
      DART_SUPPRESS_ANALYTICS: "true",
      CHECKPOINT_DISABLE: "1",
    };
    const run = (command, ...args) =>
      execFileSync(command, args, {
        cwd,
        encoding: "utf8",
        env,
        timeout: 60000,
        killSignal: "SIGKILL",
        stdio: ["ignore", "pipe", "pipe"],
      });
    const read = (file) => readFileSync(join(cwd, file), "utf8");
    switch (profile) {
      case "c":
      case "cpp": {
        const src = "model." + profile;
        run(
          profile === "c" ? "clang" : "clang++",
          "-fprofile-instr-generate",
          "-fcoverage-mapping",
          src,
          "model_test." + profile,
          "-o",
          "probe",
        );
        run("./probe");
        run(
          "xcrun",
          "llvm-profdata",
          "merge",
          "-sparse",
          "default.profraw",
          "-o",
          "probe.profdata",
        );
        const { count, covered } = JSON.parse(
          run(
            "xcrun",
            "llvm-cov",
            "export",
            "./probe",
            "-instr-profile",
            join(cwd, "probe.profdata"),
            src,
          ),
        ).data[0].totals.lines;
        return { hit: covered, total: count };
      }
      case "js-ts": {
        const output = run(
          process.execPath,
          "--test",
          "--experimental-test-coverage",
          "--test-coverage-include=model.ts",
          "model.test.ts",
        );
        const pct = Number(output.match(/model\.ts\s*\|\s*([\d.]+)/)?.[1]);
        const total = spec.files["model.ts"].split("\n").length;
        return { hit: Math.round((pct * total) / 100), total };
      }
      case "python": {
        const python = tool("OTS_COVERAGE_PYTHON");
        run(
          python,
          "-s",
          "-m",
          "coverage",
          "run",
          "--include=model.py",
          "test_model.py",
        );
        run(python, "-s", "-m", "coverage", "json", "-o", "result.json");
        const s = JSON.parse(read("result.json")).files["model.py"].summary;
        return { hit: s.covered_lines, total: s.num_statements };
      }
      case "go": {
        run("go", "test", "-count=1", "-coverprofile=result", "./...");
        const rows = read("result").trim().split("\n").slice(1);
        let hit = 0,
          total = 0;
        for (const line of rows) {
          const [, units, seen] = line.match(
            /^fixture\/model\.go:[\d.,]+ (\d+) (\d+)$/,
          );
          total += Number(units);
          if (Number(seen) > 0) hit += Number(units);
        }
        return { hit, total };
      }
      case "java": {
        run("javac", "-g", "Model.java", "ModelTest.java");
        run(
          "java",
          "-javaagent:" + tool("OTS_JACOCO_AGENT"),
          "-ea",
          "ModelTest",
        );
        run(
          "java",
          "-jar",
          tool("OTS_JACOCO_CLI"),
          "report",
          "jacoco.exec",
          "--classfiles",
          "Model.class",
          "--csv",
          "report.csv",
        );
        const row = read("report.csv").trim().split("\n")[1].split(",");
        if (row[2] !== "Model") throw Error();
        return { hit: Number(row[8]), total: Number(row[7]) + Number(row[8]) };
      }
      case "rust": {
        const bin = tool("OTS_RUST_LLVM");
        env.RUSTFLAGS = "-C instrument-coverage";
        env.LLVM_PROFILE_FILE = "case-%p.profraw";
        const outputs = run(
          "cargo",
          "test",
          "--offline",
          "--test",
          "model",
          "--message-format=json",
        )
          .split("\n")
          .filter((line) => line.startsWith("{"))
          .map((line) => JSON.parse(line));
        run(
          join(bin, "llvm-profdata"),
          "merge",
          "-sparse",
          ...readdirSync(cwd).filter((f) => f.endsWith(".profraw")),
          "-o",
          "case.profdata",
        );
        const found = outputs
          .filter(
            (e) =>
              e.reason === "compiler-artifact" &&
              e.target.name === "model" &&
              e.executable,
          )
          .map((e) => e.executable);
        if (found.length !== 1) throw Error();
        const lines = JSON.parse(
          run(
            join(bin, "llvm-cov"),
            "export",
            found[0],
            "-summary-only",
            "-instr-profile",
            join(cwd, "case.profdata"),
            "src/lib.rs",
          ),
        ).data[0].totals.lines;
        return { hit: lines.covered, total: lines.count };
      }
      case "csharp": {
        run(
          "dotnet",
          "build",
          "--configfile",
          "NuGet.Config",
          "-p:UseSharedCompilation=false",
          "--disable-build-servers",
        );
        const path = join("bin", "Debug", "net8.0", "Fixture.dll");
        run(
          tool("OTS_COVERLET"),
          path,
          "--target",
          join(tool("DOTNET_ROOT"), "dotnet"),
          "--targetargs",
          path,
          "--include-test-assembly",
          "--exclude-by-file",
          "**/ModelTest.cs",
          "--format",
          "json",
          "--output",
          "result.json",
        );
        const model = JSON.parse(read("result.json"))["Fixture.dll"][
          join(cwd, "Model.cs")
        ].Model;
        const rows = Object.values(model).flatMap((x) =>
          Object.entries(x.Lines),
        );
        if (!rows.length || !rows.every(([line]) => line === "1"))
          throw Error();
        return { hit: Number(rows.every(([, n]) => n > 0)), total: 1 };
      }
      case "dart": {
        // The reviewed, locked coverage package must already be cached.
        for (const name of ["pubspec.yaml", "pubspec.lock"])
          copyFileSync(join(tool("OTS_DART_COVERAGE"), name), join(cwd, name));
        run("dart", "pub", "get", "--offline", "--enforce-lockfile");
        const capture = [
          "import subprocess as sp,time,pathlib,json",
          "f=pathlib.Path('vm.json')",
          "v=sp.Popen(['dart','--enable-vm-service=0/127.0.0.1','--no-dds','--pause-isolates-on-exit','--write-service-info=vm.json','model_test.dart'],stdout=sp.DEVNULL,stderr=sp.DEVNULL)",
          "try:",
          " for _ in range(100):",
          "  if f.exists() and f.stat().st_size:break",
          "  time.sleep(.1)",
          " uri=json.loads(f.read_text())['uri']",
          " if not uri.startswith('http://127.0.0.1:'):raise ValueError()",
          " sp.run(['dart','run','coverage:collect_coverage','--uri='+uri,'--wait-paused','--resume-isolates','--out=probe.json'],check=True,timeout=20,stdout=sp.DEVNULL,stderr=sp.DEVNULL)",
          " if v.wait(timeout=8):raise ValueError()",
          "finally:",
          " if v.poll()==None:v.kill();v.wait()",
        ];
        run("python3", "-I", "-B", "-c", capture.join("\n"));
        run(
          "dart",
          "run",
          "coverage:format_coverage",
          "--lcov",
          "-i",
          "probe.json",
          "-o",
          "lcov.info",
        );
        const report = read("lcov.info")
          .split("end_of_record")
          .find((x) =>
            x.trimStart().startsWith("SF:" + join(cwd, "model.dart") + "\n"),
          );
        return {
          hit: Number(report.match(/^LH:(\d+)$/m)[1]),
          total: Number(report.match(/^LF:(\d+)$/m)[1]),
        };
      }
      case "sql":
      case "terraform": {
        const output =
          profile === "sql"
            ? run(
                "sqlite3",
                "-batch",
                "-bail",
                ":memory:",
                ".read model.sql",
                ".read model_test.sql",
              )
            : run("terraform", "test", "-no-color");
        if (
          profile === "sql"
            ? output.trim() !== "OTS tests passed: 4"
            : !/^Success! 4 passed, 0 failed\./m.test(output)
        )
          throw Error("Incomplete suite");
        return { hit: 4, total: 4 };
      }
      default:
        throw Error("Supervised execution required");
    }
  });
}
