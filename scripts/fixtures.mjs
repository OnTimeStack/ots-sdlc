import {
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { engineeringContract } from "../dist/index.js";
import { metricPin } from "./metric-gate.mjs";

// Keep the oracle independent from the generated implementation.
const scenarios = {
  "js-ts": ["task-list", "Maximum open tasks", 5],
  python: ["image-privacy", "Maximum unmasked bystanders", 0],
  go: ["event-consumer", "Retry limit", 3],
  rust: ["ledger", "Debit limit in cents", 100],
  java: ["reservations", "Seat capacity", 20],
  csharp: ["ai-budget", "Local token budget", 128],
  dart: ["offline-mobile", "Pending action limit", 8],
  c: ["firmware", "Watchdog interval in ticks", 64],
  cpp: ["sensor", "Safe temperature in degrees", 70],
  mql5: ["trading-simulation", "Paper position limit", 2],
  sql: ["migration", "Capacity after migration", 10],
  terraform: ["infrastructure", "Replica limit", 4],
};
export function fixtureProfiles() {
  const profiles = engineeringContract().matrix.map((m) => m.profile);
  if (
    profiles.length !== Object.keys(scenarios).length ||
    !profiles.every((p) => Object.hasOwn(scenarios, p))
  )
    throw Error("Unmapped fixture");
  return profiles;
}
export function fixture(profile) {
  if (!fixtureProfiles().includes(profile)) throw Error("Unknown fixture");
  const [name, goal, limit] = scenarios[profile];
  const cases = [
    ["negative", -1, false],
    ...(limit ? [["empty", 0, true]] : [["extra", 2, false]]),
    ["boundary", limit, true],
    ["overflow", limit + 1, false],
  ];
  const lines = (fn) => cases.map(([id, n, ok]) => fn(n, ok, id)).join("\n");
  const range = "n >= 0 && n <= " + limit;
  const checked = lines(
    (n, ok) =>
      "if(!verify(allowed(" + n + ") == " + Number(ok) + ")) return 1;",
  );
  const files = {
    "js-ts": {
      "model.ts":
        "export function add(open: number, duplicate: boolean) { return !duplicate && allowed(open+1); }\nexport function allowed(n: number) { return " +
        range +
        "; }",
      "model.test.ts":
        'import assert from "node:assert/strict";\nimport { allowed, add } from "./model.ts";\nassert.equal(add(4,false),true); assert.equal(add(4,true),false); assert.equal(add(5,false),false);\n' +
        lines((n, b) => "assert.equal(allowed(" + n + "), " + b + ");"),
      "package.json": JSON.stringify({
        private: true,
        type: "module",
        scripts: { test: "node --test model.test.ts" },
      }),
      "index.html":
        '<!doctype html><html lang="en"><title>Tasks</title><link rel="stylesheet" href="style.css"><main><h1>Tasks</h1><label for="count">Open tasks</label><input type="number" id="count" min="0" max="' +
        limit +
        '"></main></html>',
      "style.css": "input:focus { outline: 3px solid navy; }",
    },
    python: {
      "model.py":
        "def visible(detected, selected):\n    return set(detected).intersection(selected)\n\ndef allowed(n):\n    return 0 <= n <= " +
        limit,
      "test_model.py":
        "from model import allowed, visible\nassert visible([1,2,3],[2,4]) == {2}\nassert visible([1,2],[]) == set()\n\ndef test_privacy():\n" +
        lines(
          (n, b) =>
            "    assert allowed(" + n + ") is " + (b ? "True" : "False"),
        ) +
        "\n\nif __name__ == '__main__':\n    test_privacy()",
    },
    go: {
      "go.mod": "module fixture\n\ngo 1.20",
      "model.go":
        "package fixture\nfunc Apply(seen map[int]bool, id int) bool { if seen[id] { return false }; seen[id]=true; return true }\nfunc Allowed(n int) bool { return " +
        range +
        " }",
      "model_test.go":
        'package fixture\nimport "testing"\nfunc TestOnce(t *testing.T) { seen:=map[int]bool{}; if !Apply(seen,3) || Apply(seen,3) { t.Fatal("duplicate") } }\nfunc TestBudget(t *testing.T) {\n' +
        lines(
          (n, b, id) =>
            "if Allowed(" + n + ") != " + b + ' { t.Fatal("' + id + '") }',
        ) +
        "\n}",
    },
    rust: {
      "Cargo.toml":
        '[package]\nname="fixture"\nversion="0.1.0"\nedition="2021"',
      "src/lib.rs":
        "pub fn debit(cents:i32, amount:i32)->Option<i32> { if allowed(amount) && amount <= cents {Some(cents-amount)} else {None} }\npub fn allowed(n:i32)->bool { " +
        range +
        " }",
      "tests/model.rs":
        "use fixture::{allowed,debit};\n#[test] fn balance(){assert_eq!(debit(20,7),Some(13));assert_eq!(debit(2,7),None);}\n#[test] fn boundaries(){\n" +
        lines((n, b) => "assert_eq!(allowed(" + n + "), " + b + ");") +
        "\n}",
    },
    java: {
      "Model.java":
        "class Model { private int seats=0; synchronized boolean reserve(int n){ if(n<1 || !allowed(n) || !allowed(seats+n))return false; seats+=n; return true; } static boolean allowed(int n) { return " +
        range +
        "; } }",
      "ModelTest.java":
        "class ModelTest { static void assertEquals(boolean a, boolean b) { if(a!=b) throw new AssertionError(); } public static void main(String[] args){ Model m=new Model(); assertEquals(m.reserve(19),true); assertEquals(m.reserve(2),false); assertEquals(m.reserve(1),true);\n" +
        lines((n, b) => "assertEquals(Model.allowed(" + n + "), " + b + ");") +
        "\n}}",
    },
    csharp: {
      "Fixture.csproj":
        '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>',
      "NuGet.Config":
        "<configuration><packageSources><clear /></packageSources></configuration>",
      "Model.cs":
        "class Model { public static bool Accept(int tokens, bool secret){return !secret && Allowed(tokens);} public static bool Allowed(int n) { return " +
        range +
        "; } }",
      "ModelTest.cs":
        'class ModelTest { static void Assert(bool result) { if(!result) throw new System.Exception("Boundary mismatch"); } static void Main() { Assert(!Model.Accept(10,true)); Assert(Model.Accept(10,false));\n' +
        lines((n, b) => "Assert(Model.Allowed(" + n + ")==" + b + ");") +
        "\n}}",
    },
    dart: {
      "model.dart":
        "int pending(int queued, bool online) => online ? 0 : queued;\nbool allowed(int n) => " +
        range +
        ";",
      "model_test.dart":
        "import 'model.dart';\nvoid expect(bool ok) { if(!ok) throw StateError('boundary'); }\nvoid main(){expect(pending(3,false)==3); expect(pending(3,true)==0);\n" +
        lines((n, b) => "expect(allowed(" + n + ")==" + b + ");") +
        "\n}",
    },
    c: {
      "model.c":
        "int elapsed(unsigned char start,unsigned char now){return (unsigned char)(now-start);} int allowed(int n){ return " +
        range +
        "; }",
      "model_test.c":
        '#include <stdio.h>\nint verify(int ok){ if(!ok) puts("Boundary mismatch"); return ok; }\nint allowed(int);\nint elapsed(unsigned char,unsigned char); int main(void){if(!verify(elapsed(253,2)==5)) return 1;\n' +
        checked +
        "\nreturn 0;\n}",
    },
    cpp: {
      "model.cpp":
        "int alarm(int temperature,bool online){return !online || temperature>70;} int allowed(int n){ return " +
        range +
        "; }",
      "model_test.cpp":
        '#include <stdio.h>\nint verify(int ok){ if(!ok) puts("Boundary mismatch"); return ok; }\nint allowed(int);\nint alarm(int,bool); int main(){if(!verify(alarm(30,false) && !alarm(30,true))) return 1;\n' +
        checked +
        "\nreturn 0;\n}",
    },
    mql5: {
      "model.mqh":
        "bool paper(bool live){return !live;} bool allowed(int n){return " +
        range +
        ";}",
      "model_test.mq5":
        '#include "model.mqh"\nvoid Assert(bool ok){if(!ok) Print("FAIL");}\nvoid OnStart(){Assert(!paper(true)); Assert(paper(false));\n' +
        lines((n, b) => "Assert(allowed(" + n + ")==" + b + ");") +
        "\n}",
    },
    sql: {
      "model.sql":
        "CREATE TABLE seats (n INTEGER NOT NULL);\n" +
        "CREATE VIEW seat_status AS SELECT n, 1 AS active FROM seats;\n" +
        "CREATE VIEW decisions AS SELECT n, n >= 0 AND n <= " +
        limit +
        " AS allowed FROM seat_status;",
      "model_test.sql":
        "BEGIN;\n" +
        "CREATE TEMP TABLE checks (scenario TEXT PRIMARY KEY, ok INTEGER NOT NULL, " +
        "CONSTRAINT boundary_matches CHECK (scenario <> 'boundary' OR ok = 1), " +
        "CONSTRAINT other_matches CHECK (scenario = 'boundary' OR ok = 1));\n" +
        lines(
          (n, b, id) =>
            "DELETE FROM seats;\nINSERT INTO seats" +
            (id === "boundary" ? "" : "(n)") +
            " VALUES (" +
            n +
            ");\nINSERT INTO checks VALUES ('" +
            id +
            "', (SELECT COUNT(*) = 1 AND MIN(allowed) = " +
            Number(b) +
            " FROM decisions));",
        ) +
        "\nCREATE TEMP TABLE complete (ok INTEGER NOT NULL CHECK (ok=1));\n" +
        "INSERT INTO complete SELECT COUNT(*)=" +
        cases.length +
        " FROM checks;\n" +
        "ROLLBACK;\nSELECT 'OTS tests passed: " +
        cases.length +
        "';",
    },
    terraform: {
      "model.tf":
        'variable "n" { type = number }\noutput "public_access" { value = false }\noutput "allowed" { value = var.n >= 0 && var.n <= ' +
        limit +
        " }",
      "model.tftest.hcl": lines(
        (n, b, id) =>
          'run "' +
          id +
          '" {\n command = plan\n variables { n = ' +
          n +
          " }\n assert {\n condition = !output.public_access && output.allowed == " +
          b +
          '\n error_message = "Unexpected decision"\n }\n}',
      ),
    },
  }[profile];
  files["scenario.json"] = JSON.stringify(
    { version: 1, profile, name, goal, cases },
    null,
    2,
  );
  files["README.md"] =
    "# " +
    name +
    "\n\n" +
    goal +
    " is " +
    limit +
    ". Accept integers from zero through this limit. Reject negatives and overflow. This synthetic exercise has no external services.";
  return { profile, name, files, tree: metricPin(files), cases };
}

export async function withFixture(profile, visit) {
  const spec = fixture(profile);
  const root = mkdtempSync(join(realpathSync(tmpdir()), "sdlc-fixture-"));
  try {
    for (const [name, body] of Object.entries(spec.files)) {
      const target = join(root, name);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, body, { flag: "wx", mode: 0o600 });
    }
    return await visit(root, spec);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
}

export function boundaryDefect(files) {
  const candidates = Object.keys(files).filter((k) => /\bn <= /.test(files[k]));
  if (candidates.length !== 1) throw Error("Ambiguous boundary");
  const name = candidates[0],
    original = files[name];
  if (original.match(/\bn <= /g).length !== 1)
    throw Error("Ambiguous boundary");
  return { name, original, broken: original.replace(/\bn <= /, "n < ") };
}
