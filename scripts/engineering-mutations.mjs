import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { score, controlMutations } from "./control-mutations.mjs";
import { snapshot, withProject } from "./project-rehearsal.mjs";
import { fixtureProfiles } from "./fixtures.mjs";
import { boundaryDefect } from "./probe-fixtures.mjs";
import { nativeTest, testPath } from "../dist/domain/project-layout.js";

function removeAssertion(profile, text) {
  if (profile === "terraform") return text.slice(text.indexOf('run "empty"'));
  if (profile === "sql") return text.replace(" CHECK (ok=1)", "");
  const lines = text.split("\n");
  const index = lines.findIndex((line) =>
    /^(?:    assert allowed|assert\.equal\(allowed|assertEquals\(Model\.allowed|if Allowed|assert_eq!\(allowed|Assert\(Model\.Allowed|expect\(allowed|if\(!verify\(allowed|Assert\(allowed)/.test(
      line,
    ),
  );
  if (index === -1) throw Error("Missing assertion " + profile);
  lines.splice(index, 1);
  return lines.join("\n");
}
function clean(r) {
  return (
    r.exit === 0 &&
    r.pass === true &&
    r.authorized === false &&
    r.blockers.length === 0
  );
}
export function projectMutations(profile) {
  return withProject(profile, ({ target, tree, spec, verify, initial }) => {
    const test = Object.keys(spec.files).find(
      (p) => nativeTest.test(p) || testPath.test(p),
    );
    const source = boundaryDefect(spec.files).name;
    const rows = [
      ["devcontainer", ".devcontainer.json"],
      ["missing-architecture", "docs/architecture.json"],
      ["missing-workflow", ".github/workflows/ots-governance.yml"],
      ["documentation", source, () => boundaryDefect(spec.files).broken],
      ["assertion-regression", test, (t) => removeAssertion(profile, t)],
      [
        "missing-tests",
        test,
        () => (profile === "go" ? "package fixture\n" : "\n"),
      ],
      [
        "acceptance-regression",
        "PLAN.md",
        (t) => t.replace(/^- Given boundary.*$/m, ""),
      ],
    ];
    let baseline = initial;
    const results = [];
    for (const [id, name, change] of rows) {
      const file = join(target, name);
      const prior = readFileSync(file, "utf8");
      let observed;
      try {
        if (change) writeFileSync(file, change(prior));
        else unlinkSync(file);
        if (snapshot(target) === tree)
          throw Error("Ineffective mutation " + id);
        const r = verify();
        if (
          r.exit === 1 &&
          r.pass === false &&
          r.authorized === false &&
          r.blockers?.includes(id)
        )
          observed = id;
      } finally {
        writeFileSync(file, prior);
      }
      if (snapshot(target) !== tree) throw Error("Restoration failed");
      const after = verify();
      results.push(score(id, clean(baseline), observed, clean(after)));
      baseline = after;
    }
    return results;
  });
}
if (import.meta.main) {
  for (const profile of process.argv.length > 2
    ? process.argv.slice(2)
    : fixtureProfiles()) {
    const results = [
      ...(await projectMutations(profile)),
      ...controlMutations(profile),
    ];
    console.log(JSON.stringify({ profile, results, authorized: false }));
  }
}
