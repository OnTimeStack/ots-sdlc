// Public reproductions use synthetic inputs only. Never read the incident store here.
import { mkdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { join, dirname } from "node:path";
import { evaluateArchitecture, proposeArchitecture } from "../dist/index.js";
import { fixtureProfiles } from "./fixtures.mjs";
import { snapshot, withProject } from "./project-rehearsal.mjs";

export const regressions = Object.freeze([
  "new-cycle",
  "unlinked-spec",
  "missing-stack-test-command",
  "devcontainer",
]);

// Parse two real source files per profile. A comment mentioning the same edge
// must remain harmless. No project code is executed.
function source(profile, name, other) {
  const [path, edge, prefix = "", comment = "//"] = {
    "js-ts": [name + ".ts", 'import "./' + other + '.ts";'],
    python: [name + ".py", "from ." + other + " import value", "", "#"],
    java: [name + ".java", "import demo." + other + ";"],
    csharp: [name + ".cs", "using Demo." + other + ";"],
    go: [
      name + "/main.go",
      'import "demo/' + other + '"',
      "package " + name + "\n",
    ],
    rust: [name + ".rs", "use crate::" + other + "::value;"],
    dart: [name + ".dart", "import '" + other + ".dart';"],
    c: [name + ".h", '#include "' + other + '.h"'],
    cpp: [name + ".hpp", '#include "' + other + '.hpp"'],
    mql5: [name + ".mqh", '#include "' + other + '.mqh"'],
    sql: [name + ".sql", "SELECT * FROM " + other + ";", "", "--"],
    terraform: [
      name + "/main.tf",
      'module "' + other + '" { source = "../' + other + '" }',
      "",
      "#",
    ],
  }[profile];
  return {
    path,
    body: prefix + edge + "\n",
    clean: prefix + "\n",
    neighbor: prefix + comment + " " + edge + "\n",
  };
}
function cyclicDependency(profile, root, scan) {
  mkdirSync(root, { mode: 0o700 });
  const a = source(profile, "editor", "renderer"),
    b = source(profile, "renderer", "editor");
  for (const f of [a, b])
    mkdirSync(dirname(join(root, f.path)), { recursive: true });
  writeFileSync(join(root, a.path), a.body);
  function read(body) {
    writeFileSync(join(root, b.path), body);
    const result = scan(root);
    if (
      result.exit !== 0 ||
      result.gaps.length ||
      result.modules.length !== 2 ||
      result.families.join() !== profile ||
      !result.modules.some(
        (m) => m.path === a.path && m.imports.includes(b.path),
      )
    )
      throw Error("Incomplete cycle scan " + profile);
    return result.modules;
  }
  const reference = {
    ...proposeArchitecture(read(b.clean)),
    status: "accepted",
    decision: "modular",
    owner: "fixture",
    rationale: "Keep dependencies explicit",
    consequences: "Review new edges",
  };
  const evaluate = (body) => evaluateArchitecture(read(body), reference);
  const broken = evaluate(b.body);
  return {
    id: "new-cycle",
    reproduced:
      broken.verdict === "fail" &&
      broken.findings.some((f) => f.rule === "new-cycle"),
    corrected: evaluate(b.clean).verdict === "pass",
    neighbor: evaluate(b.neighbor).verdict === "pass",
  };
}
function clean(r) {
  return (
    r.exit === 0 &&
    r.pass === true &&
    r.authorized === false &&
    r.blockers?.length === 0
  );
}
function candidate(p, id, edit) {
  const guide = join(p.target, "README.md"),
    container = join(p.target, ".devcontainer.json");
  const text = readFileSync(guide, "utf8"),
    recipe = readFileSync(container);
  const docs = id !== "devcontainer";
  const changed = docs ? guide : container;
  if (snapshot(p.target) !== p.tree || !clean(p.initial))
    throw Error("Unclean regression baseline");
  let reproduced, neighbor;
  try {
    if (docs) writeFileSync(guide, edit(text));
    else unlinkSync(container);
    if (snapshot(p.target) === p.tree) throw Error("Ineffective regression");
    const failure = p.verify();
    const finding = docs ? p.documentation() : null;
    reproduced =
      failure.exit === 1 &&
      failure.pass === false &&
      failure.authorized === false &&
      failure.blockers.includes(docs ? "documentation" : id) &&
      (!docs ||
        (finding.exit === 1 && finding.findings.some((f) => f.rule === id)));
  } finally {
    writeFileSync(changed, docs ? text : recipe);
  }
  const corrected = snapshot(p.target) === p.tree && clean(p.verify());
  try {
    const healthy =
      id === "unlinked-spec"
        ? text.replace("[Acceptance]", "[Acceptance criteria]")
        : id === "missing-stack-test-command"
          ? text.replace(p.testCommand, "$ " + p.testCommand)
          : text + "\nThe example uses local synthetic inputs.\n";
    writeFileSync(guide, healthy);
    neighbor = snapshot(p.target) !== p.tree && clean(p.verify());
  } finally {
    writeFileSync(guide, text);
  }
  if (snapshot(p.target) !== p.tree) throw Error("Unrestored regression");
  return { id, reproduced, corrected, neighbor };
}
export function passed(row) {
  return (
    regressions.includes(row.id) &&
    row.reproduced === true &&
    row.corrected === true &&
    row.neighbor === true
  );
}
export function learn(profile) {
  return withProject(profile, (p) => {
    const rows = [
      cyclicDependency(profile, join(p.home, "cycle"), p.architecture),
      candidate(p, "unlinked-spec", (s) =>
        s.replace("[Acceptance](PLAN.md)", "Acceptance"),
      ),
      candidate(p, "missing-stack-test-command", (s) =>
        s.replace(p.testCommand, "make test"),
      ),
      candidate(p, "devcontainer"),
    ];
    return { profile, rows, authorized: false };
  });
}
if (import.meta.main) {
  const args = process.argv.slice(2);
  if (
    new Set(args).size !== args.length ||
    args.some((p) => !fixtureProfiles().includes(p))
  )
    process.exitCode = 2;
  else
    for (const profile of args.length ? args : fixtureProfiles()) {
      const result = await learn(profile);
      console.log(JSON.stringify(result));
      if (!result.rows.every(passed)) process.exitCode = 1;
    }
}
