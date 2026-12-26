import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { Parser, Language, type Node } from "web-tree-sitter";
import { familyOf } from "../domain/project-layout.js";

export function languageName(path: string) {
  const ext = path.split(".").at(-1)!.toLowerCase();
  if (ext === "vue") return "vue";
  if (/^(?:x?html?)$/.test(ext)) return "html";
  if (ext === "css") return ext;
  const family = familyOf(path);
  if (family === "mql5") return "cpp";
  return family;
}
const languages = new Map<string, Language>();
let init: Promise<void> | undefined;
async function parserFor(path: string) {
  const name = languageName(path);
  if (!name || name === "js-ts") return;
  await (init ??= Parser.init());
  let language = languages.get(name);
  if (!language) {
    const url = import.meta.resolve(
      "@lumis-sh/wasm-" + name + "/tree-sitter-" + name + ".wasm",
    );
    language = await Language.load(fileURLToPath(url));
    languages.set(name, language);
  }
  const parser = new Parser();
  parser.setLanguage(language);
  return parser;
}
export async function withSyntax(
  path: string,
  text: string,
  visit: (node: Node) => void,
) {
  const syntax = path.split(".").at(-1)!.toLowerCase();
  if (["sass", "less", "scss"].includes(syntax)) {
    try {
      createRequire(import.meta.url)("gonzales-pe").parse(text, { syntax });
      return;
    } catch {
      return "invalid-syntax";
    }
  }
  const parser = await parserFor(path);
  if (!parser) return "missing-grammar";
  try {
    const until = performance.now() + 2500;
    const tree = parser.parse(text, null, {
      progressCallback: () => performance.now() > until,
    });
    if (!tree) return "parser-timeout";
    try {
      const root = tree.rootNode;
      if (root.hasError) return "invalid-syntax";
      if (root.descendantCount > 150000) return "syntax-budget";
      visit(root);
    } finally {
      tree.delete();
    }
  } finally {
    parser.delete();
  }
}
