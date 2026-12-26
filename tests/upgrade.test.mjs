import { it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { upgrade } from "../scripts/upgrade.mjs";
import { hosts } from "../dist/index.js";

function setup(t) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), "upgrade-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const data = new Map(),
    before = "1".repeat(64),
    after = "2".repeat(64);
  const changes = ["core", ...hosts].map((name) => {
    const target = join(root, name),
      stage = target + "-staged";
    mkdirSync(target);
    mkdirSync(stage);
    data.set(target, before);
    data.set(stage, after);
    return { target, stage, before, after };
  });
  const ports = {
    inventory: (p) => data.get(p),
    exchange(a, b) {
      const old = data.get(a);
      data.set(a, data.get(b));
      data.set(b, old);
    },
    verify: () => true,
  };
  return { changes, ports, data };
}
it("P53-01 Given the core and four hosts, when verification passes, then keep every original for rollback", (t) => {
  // Given
  const { changes, ports, data } = setup(t);
  // When
  const result = upgrade(changes, ports);
  // Then
  assert.equal(result, 5);
  for (const r of changes) {
    assert.equal(data.get(r.target), r.after);
    assert.equal(data.get(r.stage), r.before);
  }
});
it("P53-02 Given a customized host, when preparing an update, then preserve every installation", (t) => {
  // Given
  const { changes, ports, data } = setup(t);
  data.set(changes.at(-1).target, "custom");
  const old = new Map(data);
  // When
  assert.throws(() => upgrade(changes, ports), /drift/);
  // Then
  assert.deepEqual(data, old);
});
it("P53-03 Given failed verification, when rolling back, then restore all five inventories", (t) => {
  // Given
  const { changes, ports, data } = setup(t),
    old = new Map(data);
  // When
  assert.throws(
    () => upgrade(changes, { ...ports, verify: () => false }),
    /check failed/,
  );
  // Then
  assert.deepEqual(data, old);
});
it("P53-04 Given reused staging, when checking paths, then refuse the entire plan", (t) => {
  // Given
  const { changes, ports, data } = setup(t),
    old = new Map(data);
  changes[1].stage = changes[0].stage;
  // When
  assert.throws(() => upgrade(changes, ports), /Unsafe/);
  // Then
  assert.deepEqual(data, old);
});
it("P53-05 Given a failed fourth exchange, when recovering, then undo only completed exchanges", (t) => {
  // Given
  const { changes, ports, data } = setup(t),
    old = new Map(data);
  let count = 0;
  // When
  assert.throws(
    () =>
      upgrade(changes, {
        ...ports,
        exchange(a, b) {
          if (++count === 4) throw Error("busy");
          ports.exchange(a, b);
        },
      }),
    /busy/,
  );
  // Then
  assert.equal(count, 7);
  assert.deepEqual(data, old);
});
