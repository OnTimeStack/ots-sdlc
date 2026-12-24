import { diagnostic, request, type Result } from "../domain/evaluation.js";
import { check } from "../application/check.js";
export const maxBytes = 16384;
export function receive(
  parts: Iterable<string>,
  sink: (result: Result) => void,
) {
  try {
    let data = "";
    for (const part of parts) {
      if (typeof part !== "string" || data.length + part.length > maxBytes)
        return false;
      data += part;
    }
    if (Buffer.byteLength(data) > maxBytes) return false;
    const parsed = request.safeParse(parseIntegerMessage(data));
    if (!parsed.success) return false;
    sink(check(parsed.data));
    return true;
  } catch {
    return false;
  }
}
export function emit(
  input: unknown,
  enqueue: (event: Pick<Result, "outcome" | "reason">) => void,
) {
  try {
    const projected = diagnostic.parse(input);
    enqueue(projected);
    return true;
  } catch {
    return false;
  }
}

// Parse first so the lexical pass sees valid JSON only. Count object members
// before schema projection discards aliases. Array positions are not members.
export function parseIntegerMessage(data: string, signed = false): unknown {
  const value: unknown = JSON.parse(data);
  let members = 0;
  for (const [token] of data.matchAll(/"(?:[^"\\]|\\.)*"|:|[-\d][\d.eE+-]*/g)) {
    if (token === ":") members++;
    else if (
      !token.startsWith('"') &&
      (!/^(?:0|-?[1-9]\d*)$/.test(token) ||
        (!signed && token.startsWith("-")) ||
        !Number.isSafeInteger(Number(token)))
    )
      throw Error("Invalid integer");
  }
  const queue: unknown[] = [value];
  while (queue.length) {
    const item = queue.pop();
    if (!item || typeof item !== "object") continue;
    if (!Array.isArray(item)) members -= Object.keys(item).length;
    for (const child of Object.values(item)) queue.push(child);
  }
  if (members !== 0) throw Error("Ambiguous object");
  return value;
}
