import { it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { projectSkills } from "../scripts/project-skills.mjs";
it("P62-20 Given retired editor commands, when asked to configure a client, then refuse all legacy adapters", () => {
  // Given
  const old = ["zed", "zed-rehearsal"];
  // When
  const attempts = old.map((name) =>
    spawnSync(process.execPath, ["scripts/" + name + ".mjs", "settings"], {
      encoding: "utf8",
    }),
  );
  // Then
  for (const r of attempts) {
    assert.equal(r.status, 2);
    assert.equal(r.stdout, "");
  }
  for (const name of ["zed", "delta"])
    assert.throws(
      () => projectSkills(process.cwd(), false, name),
      /Unknown editor/,
    );
});
