import { it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { withProject } from "../scripts/project-rehearsal.mjs";
import { fixtureProfiles } from "../scripts/fixtures.mjs";

it("P55-01 Given a scoped setup grant on each official profile, when preparing twice, then generate the reviewed defaults once and preserve the candidate", async () => {
  // Given
  for (const p of fixtureProfiles())
    await withProject(
      p,
      ({ base, prepared, prepareDefault, local }) => {
        // When
        const next = prepareDefault();
        // Then
        assert.equal(next.pass, true);
        assert.equal(next.candidate, local.candidate);
        assert.equal(next.candidate, prepared.candidate);
        assert.deepEqual(next.artifacts.written, []);
        assert.equal(next.ci.written, 0);
        assert.equal(next.monitoring.questions.length, 7);
        assert.equal(next.externalAction, false);
        assert.match(
          readFileSync(join(base, "AGENTS.md"), "utf8"),
          /Eval-Driven Design/,
        );
        const guidance = readFileSync(join(base, "AGENTS.md"), "utf8");
        assert.match(guidance, /auto prepare.*specialists\.implementationReady/);
        assert.match(guidance, /Never start duplicate agents/);
        assert.match(next.evaluation.design, /^[a-f0-9]{64}$/);
      },
      "project-ci",
    );
});
it("P55-02 Given missing rules and silently changed expected behavior, when inspecting or preparing, then never repair against a stale evaluation design", async () => {
  // Given
  await withProject(
    "python",
    ({ base, inspect, prepareDefault, plan, target, verify }) => {
      const file = join(base, "RULES.md");
      unlinkSync(file);
      // When
      inspect();
      assert(!existsSync(file));
      writeFileSync(
        join(base, "PLAN.md"),
        plan.replace("return true", "return false"),
      );
      const result = prepareDefault();
      // Then
      assert(result.blockers.includes("evaluation-design-drift"));
      assert(!existsSync(file));
      writeFileSync(file, readFileSync(join(target, "RULES.md")));
      writeFileSync(join(base, "PLAN.md"), plan);
      writeFileSync(
        join(target, "PLAN.md"),
        plan.replace("return true", "return false"),
      );
      assert(verify().blockers.includes("acceptance-regression"));
    },
    "project-ci",
  );
});
it("P55-03 Given no durable grant, when preferences are selected, then never create files or activate services and reject unknown modes", async () => {
  // Given
  await withProject("go", ({ base, home, reference, prepareDefault }) => {
    const file = join(base, "GEMINI.md");
    unlinkSync(file);
    const save = (monitoring) =>
      writeFileSync(
        join(
          home,
          ".local/share/ots-sdlc/governance",
          reference.checkout + ".json",
        ),
        JSON.stringify({ ...reference, monitoring }),
      );
    // When
    save({
      kibana: "reuse",
      monitoringAgent: "prepare-only",
      beats: "provision",
    });
    const result = prepareDefault();
    // Then
    assert(!result.pass);
    assert.equal(result.monitoring.questions.length, 4);
    assert.equal(result.externalAction, false);
    assert(!existsSync(file));
    save({ kibana: "start" });
    assert.notEqual(prepareDefault().exit, 0);
    assert(!existsSync(file));
  });
});
