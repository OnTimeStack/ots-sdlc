import { preparedFixture } from "../tests/specialist-fixture.mjs";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { withFixture } from "./fixtures.mjs";
import { metricPin } from "./metric-gate.mjs";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const modules = dirname(
  dirname(fileURLToPath(import.meta.resolve("typescript/package.json"))),
);
const commands = {
  "js-ts": "node --test model.test.ts",
  python: "python3 -m pytest",
  go: "go test ./...",
  rust: "cargo test",
  dart: "dart test",
  java: "mvn test",
  csharp: "dotnet test",
  c: "ctest",
  cpp: "ctest",
  sql: "sqlite3 -batch -bail :memory: -cmd '.read model.sql' < model_test.sql",
  terraform: "terraform test",
  mql5: "terminal64.exe /config:tester.ini",
};
function write(path, data) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, typeof data === "string" ? data : JSON.stringify(data), {
    mode: 0o600,
  });
}

export function snapshot(root) {
  const rows = [];
  function walk(dir) {
    for (const item of readdirSync(join(root, dir), {
      withFileTypes: true,
    }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = dir + item.name;
      if (item.isDirectory()) walk(path + "/");
      else if (item.isFile())
        rows.push([path, metricPin(readFileSync(join(root, path), "utf8"))]);
      else throw Error("Unexpected fixture entry");
    }
  }
  walk("");
  return metricPin(rows);
}
export async function withProject(profile, visit, setup) {
  return withFixture(profile, async (base, spec) => {
    const home = mkdtempSync(join(realpathSync(tmpdir()), "sdlc-rehearsal-"));
    const target = join(home, "candidate");
    try {
      const run = (cwd, ...args) => {
        const result = spawnSync(process.execPath, args, {
          cwd,
          env: { HOME: home, USERPROFILE: home },
          encoding: "utf8",
          timeout: 30000,
          maxBuffer: 2097152,
        });
        if (result.error || result.signal || result.status === null)
          throw Error("Interrupted verification");
        return { ...JSON.parse(result.stdout), exit: result.status };
      };
      const add = (file, data) => write(join(base, file), data);
      const plan =
        "# Acceptance\n\n## Automated tests\n" +
        spec.cases
          .map(
            ([id, n, ok]) =>
              "- Given " +
              id +
              ", when checking " +
              n +
              ", then return " +
              ok +
              ".",
          )
          .join("\n") +
        "\n## Manual browser checks\nCheck keyboard navigation where applicable.\n";
      add("PLAN.md", plan);
      if (profile === "mql5") add("tester.ini", "[Tester]\n");
      add(
        "README.md",
        spec.files["README.md"] +
          " See [Acceptance](PLAN.md).\n\n## Local use\n    cat scenario.json\n\n" +
          (profile === "js-ts"
            ? "Open http://localhost:8000/index.html.\n"
            : "") +
          "## Architecture\n\n```mermaid\nflowchart LR\n Input-->Policy\n```\n## Layout\nThe model implements the boundary policy.\n## Tests\n" +
          (profile === "sql"
            ? "Run from the sample directory with SQLite. The schema loads before the checks. Both positional and named inserts still target seats(n). Read the active flag from seat_status. The migration adds views only.\n\n    "
            : "The following framework command requires a configured " +
              profile +
              " harness. The small sample uses the built engine from its root instead. Run node scripts/probe-fixtures.mjs --native " +
              profile +
              ". For MQL5, the portable result leaves native execution pending until separately supervised.\n\n    ") +
          commands[profile] +
          "\n",
      );
      const { exit, ...draft } = run(base, cli, "auto", "draft");
      if (exit !== 0) throw Error("Draft rejected " + profile);
      const adr = {
        ...draft.architecture,
        status: "accepted",
        decision: "modular",
        owner: "synthetic-owner",
        rationale: "Keep the fixture policy isolated.",
        consequences: "Verify each dependency when the model changes.",
      };
      const reference = {
        ...draft,
        setup,
        architecture: adr,
        patterns: "A direct policy avoids an unnecessary factory.",
        selection: { by: "delegation", reference: metricPin(spec.tree) },
      };
      write(
        join(
          home,
          ".local/share/ots-sdlc/governance",
          draft.checkout + ".json",
        ),
        reference,
      );
      const prepareDefault = () => run(base, cli, "auto", "prepare");
      const generated = setup
        ? prepareDefault()
        : run(base, cli, "auto", "prepare", "--write", "--ci");
      if (
        generated.pass ||
        generated.blockers.join() !== "specialist-preparation-required"
      )
        throw Error(
          "Expected a specialist hold after setup " +
            JSON.stringify(generated.blockers),
        );
      reference.specialists = preparedFixture(generated).record;
      write(
        join(
          home,
          ".local/share/ots-sdlc/governance",
          draft.checkout + ".json",
        ),
        reference,
      );
      const prepared = prepareDefault();
      if (
        !prepared.specialists?.implementationReady ||
        prepared.candidate !== generated.candidate
      )
        throw Error("Missing preparation proof");
      if (
        prepared.devcontainer?.status !== "generated" ||
        generated.artifacts?.written.length !== 7 ||
        !prepared.ci?.pass
      )
        throw Error(
          "Incomplete generated artifacts " +
            profile +
            " " +
            JSON.stringify(prepared.blockers),
        );
      if (!prepared.pass)
        throw Error(
          "Preparation failed " +
            JSON.stringify([profile, prepared.blockers, prepared.devcontainer]),
        );
      const ci = run(base, cli, "ci");
      if (ci.exit !== 0 || !ci.pass)
        throw Error("CI generation failed " + profile);
      const local = run(base, cli, "auto", "finish");
      const policy = join(base, ".github/ots-sdlc");
      cpSync(base, target, { recursive: true });
      symlinkSync(modules, join(policy, "node_modules"), "junction");
      const verify = () => run(target, join(policy, "adapters/ci-runner.js"));
      const initial = verify();
      if (
        !initial.pass ||
        initial.exit !== 0 ||
        local.authorized !== false ||
        local.pass !== false ||
        !local.ci?.pass ||
        !local.registered ||
        !local.devcontainer?.pass ||
        local.families?.join() !== profile ||
        local.blockers.slice().sort().join() !==
          "current-verification-required,required-check-unverified,specialist-review-required"
      )
        throw Error(
          JSON.stringify({
            profile,
            initial,
            blockers: local.blockers,
            docs: local.documentation?.findings,
            env: local.devcontainer?.status,
          }),
        );
      return await visit({
        runCLI: (root, ...args) => run(root, cli, ...args),
        target,
        architecture: (root) => run(root, cli, "architecture"),
        documentation: () => run(target, cli, "documentation"),
        testCommand: commands[profile],
        selection: reference.selection,
        finish: () => run(base, cli, "auto", "finish"),
        base,
        prepare: () => run(base, cli, "auto", "prepare", "--write", "--ci"),
        prepareDefault,
        prepared,
        reference,
        inspect: () => run(base, cli, "auto"),
        home,
        spec,
        tree: snapshot(target),
        verify,
        local,
        initial,
        plan,
        adr,
      });
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
}
