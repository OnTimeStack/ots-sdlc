import { createHash } from "node:crypto";
import {
  harnessSchema,
  obligations,
  isolation,
  fact,
  type Protocol,
} from "../domain/harness.js";
import { assess } from "../application/harness.js";
import { physical, staged } from "./workflow.js";
import {
  readFileSync,
  writeFileSync,
  lstatSync,
  unlinkSync,
  renameSync,
} from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
export function binding(value: Protocol) {
  const normalized = harnessSchema.parse(value);
  for (const gates of [normalized.base, normalized.extra]) {
    gates.sort((left, right) => {
      const a = JSON.stringify(left),
        b = JSON.stringify(right);
      return a < b ? -1 : a > b ? 1 : 0;
    });
  }
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}
export function evaluate(input: Omit<Parameters<typeof assess>[0], "pin">) {
  return assess({ ...input, pin: binding(input.protocol) });
}
// Local isolated worktree only. The broker must hold the exclusive workspace lease.
export function formatJson(root: string, path: string, approvedDigest: string) {
  if (
    !path.endsWith(".json") ||
    !physical(root, path) ||
    staged(root).some((item) => item.path === path)
  )
    return "held";
  const file = join(root, path);
  const raw = readFileSync(file);
  if (
    raw.length > 524288 ||
    createHash("sha256").update(raw).digest("hex") !== approvedDigest
  )
    return "held";
  const before = new TextDecoder("utf8", { fatal: true }).decode(raw);
  const format = (s: string) => JSON.stringify(JSON.parse(s), null, 2) + "\n";
  const compact = (s: string) =>
    s.replace(/"(?:[^"\\]|\\.)*"|\s+/g, (token) =>
      token.startsWith('"') ? token : "",
    );
  const after = format(before);
  if (compact(before) !== compact(after) || format(after) !== after)
    return "held";
  if (before === after) return "unchanged";
  const tmp = file + "." + randomUUID();
  writeFileSync(tmp, after, { flag: "wx", mode: lstatSync(file).mode & 0o777 });
  try {
    if (
      !physical(root, path) ||
      !readFileSync(file).equals(raw) ||
      staged(root).some((item) => item.path === path)
    )
      return "held";
    renameSync(tmp, file);
    return "formatted";
  } finally {
    if (lstatSync(tmp, { throwIfNoEntry: false })) unlinkSync(tmp);
  }
}

// Re-run only missing objective criteria under fresh authorization. Never overwrite a failure.
export function recheck(
  input: Parameters<typeof evaluate>[0],
  capabilities: unknown,
  collect: (id: string, pin: string) => unknown,
) {
  const original = input;
  input = {
    ...input,
    protocol: harnessSchema.parse(input.protocol),
    facts: input.facts.map((raw) => fact.safeParse(raw).data ?? null),
  };
  const prior = evaluate(input);
  if (
    prior.decision !== "hold" ||
    !isolation(capabilities) ||
    input.now >= input.protocol.expires
  )
    return prior;
  const pin = binding(input.protocol);
  const fresh: unknown[] = [];
  const current = () =>
    isolation(capabilities) &&
    binding(original.protocol) === pin &&
    Number.isSafeInteger(original.now) &&
    original.now >= input.now &&
    original.now < input.protocol.expires;
  if (
    prior.missing.some((id) =>
      ["invalid", "conflicting-rules", "empty", "expired"].includes(id),
    )
  )
    return prior;
  const required = obligations(input.protocol);
  for (const gate of required) {
    if (
      !gate.required ||
      gate.method !== "objective" ||
      !prior.missing.includes(gate.id)
    )
      continue;
    if (
      input.facts.some((raw) => {
        const row = fact.safeParse(raw);
        return (
          row.success &&
          row.data.binding === pin &&
          row.data.id === gate.id &&
          row.data.observer === gate.observer
        );
      })
    )
      continue;
    try {
      if (!current()) return prior;
      const result = fact.safeParse(collect(gate.id, pin));
      if (
        !result.success ||
        result.data.binding !== pin ||
        result.data.id !== gate.id ||
        result.data.observer !== gate.observer
      )
        return prior;
      fresh.push(result.data);
    } catch {
      return prior;
    }
    break;
  }
  if (!fresh.length) return prior;
  const result = evaluate({ ...input, facts: [...input.facts, ...fresh] });
  if (result.decision === "block") return result;
  try {
    return current() ? result : prior;
  } catch {
    return prior;
  }
}
