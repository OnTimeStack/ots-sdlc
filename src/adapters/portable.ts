import { posix } from "node:path";
import type { Effect, ModuleEvidence } from "../domain/architecture.js";

// Conservative direct-reference hints. Dynamic imports, compiler aliases and
// dependency injection still need stack-native checks.
export function portableModule(
  path: string,
  text: string,
  sources: Set<string>,
): ModuleEvidence {
  const imports = new Set<string>(),
    effects = new Set<Effect>();
  const flat = (s: string) =>
    s.replace(/\.[^/.]+$/, "").replace(/\/(index|__init__|mod)$/, "");
  const names = new Map<string, string[]>();
  for (const other of sources) {
    if (other === path) continue;
    const name = flat(other);
    for (const key of new Set([name, posix.basename(name)])) {
      const list = names.get(key) ?? [];
      list.push(other);
      names.set(key, list);
    }
  }
  function resolve(token: string) {
    const local = posix.normalize(posix.join(posix.dirname(path), token));
    const pathLike = token
      .replace(/^package:/, "")
      .replace(/^crate::/, "")
      .replace(/::|\\/g, "/");
    const dotted = pathLike.replace(/^\.+/, "").replaceAll(".", "/");
    for (const key of [
      local,
      flat(local),
      pathLike,
      dotted,
      posix.basename(dotted),
      posix.basename(flat(pathLike)),
    ]) {
      if (sources.has(key) && key !== path) {
        imports.add(key);
        return;
      }
      const options = names.get(key);
      if (options?.length === 1) {
        imports.add(options[0]!);
        return;
      }
    }
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^(?:\/\/|--|#(?!include))/.test(line)) continue;
    const declaration =
      /^(?:from|import|using|use|mod|require(?:_relative)?|include|#include|source|alias|export|@import)\b/.test(
        line,
      );
    if (
      declaration ||
      /\brequire\s*\(/.test(line) ||
      (/\.go$/.test(path) && line.startsWith('"'))
    ) {
      for (const match of line.matchAll(/["'<]([\w@.\-/:\\]+)["'>]/g))
        resolve(match[1]!);
      const ref = line.match(
        /^(?:from|import|using|use|mod|alias)\s+(?:static\s+)?([\w.\\:]+)/,
      )?.[1];
      if (ref) resolve(ref);
    }
    if (
      /\b(?:fetch|requests\.(?:get|post)|http\.(?:Get|Post)|HttpClient|URLSession|WebClient|socket)\b/.test(
        line,
      )
    )
      effects.add("network");
    if (
      /\b(?:File\.(?:ReadAllText|WriteAllText|read|write)|os\.(?:Open|ReadFile|WriteFile)|sqlite3|localStorage|open\s*\()/.test(
        line,
      )
    )
      effects.add("storage");
    if (/\b(?:document\.|window\.)/.test(line)) effects.add("dom");
  }
  return { path, imports: [...imports].sort(), effects: [...effects].sort() };
}
