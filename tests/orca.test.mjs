import { it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as engine from "../dist/index.js";
it("P63-01 Given a retired orchestration command, when invoked with legacy arguments, then refuse dispatch", () => {
  // Given
  const commands = [["probe"], ["preview"], ["inspect", "unknown", "unknown"]];
  // When
  const results = commands.map((args) =>
    spawnSync(process.execPath, ["dist/cli.js", "orca", ...args], {
      encoding: "utf8",
    }),
  );
  // Then
  for (const result of results) assert.equal(result.status, 2);
});
it("P63-02 Given the current library, when reading its public API, then omit all retired orchestration bindings", () => {
  // Given
  const obsolete = [
    "orcaInput",
    "orcaProbe",
    "orcaSpecification",
    "orcaPreview",
    "inspectOrca",
    "openOrca",
  ];
  // When
  const retained = obsolete.filter((name) => Object.hasOwn(engine, name));
  // Then
  assert.deepEqual(retained, []);
});
