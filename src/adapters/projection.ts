import { parseIntegerMessage } from "./strict-json.js";
export { parseIntegerMessage };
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
