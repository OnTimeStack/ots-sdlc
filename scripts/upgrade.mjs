import { realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";

// Trusted installer supplies full inventories and a synchronous atomic exchange.
// Successful exchanges retain originals at the staging paths for recovery.
export function upgrade(changes, { inventory, exchange, verify }) {
  const paths = [];
  const nested = (a, b) => {
    const rel = relative(a, b);
    return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep);
  };
  const matches = (path, digest) => {
    if (!/^[a-f0-9]{64}$/.test(digest) || inventory(path) !== digest)
      throw Error("Installation drift");
  };
  if (!changes.length) throw Error("Empty upgrade");
  const plan = changes.map(({ target, stage, before, after }) => {
    for (const path of [target, stage]) {
      if (
        !isAbsolute(path) ||
        realpathSync(path) !== path ||
        paths.some((p) => nested(p, path) || nested(path, p))
      )
        throw Error("Unsafe upgrade path");
      paths.push(path);
    }
    if (statSync(target).dev !== statSync(stage).dev)
      throw Error("Different devices");
    matches(target, before);
    matches(stage, after);
    return { target, stage, before, after };
  });
  const done = [];
  try {
    for (const row of plan) {
      const { target, stage, before, after } = row;
      matches(target, before);
      matches(stage, after);
      if (before === after) continue;
      exchange(target, stage);
      done.push(row);
      matches(stage, before);
      matches(target, after);
    }
    if (verify() !== true) throw Error("Installation check failed");
    for (const { target, stage, before, after } of plan) {
      matches(target, after);
      matches(stage, before);
    }
    return done.length;
  } catch (error) {
    const failures = [];
    for (const { target, stage, before } of done.reverse()) {
      try {
        exchange(target, stage);
        matches(target, before);
      } catch (e) {
        failures.push(e);
      }
    }
    if (failures.length)
      throw new AggregateError(
        [error, ...failures],
        "Recovery requires inspection",
      );
    throw error;
  }
}
