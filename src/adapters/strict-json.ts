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
