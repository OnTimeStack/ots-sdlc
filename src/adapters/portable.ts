import type { Node } from "web-tree-sitter";
import type { ModuleEvidence } from "../domain/architecture.js";
import { withSyntax, languageName } from "./native-parser.js";
import { resolver } from "./native-resolution.js";

// Only grammar-selected nodes can introduce dependencies. Never execute project tooling.
const ignored = /comment|^shebang$|^heredoc_body$/;
const literal =
  /^(?:.*string(?:_literal|_content|_lit)?|string_lit|quoted_literal|char_literal|raw_text|text|template_literal|system_lib_string)$/;
const importNodes = new Set([
  "import_declaration",
  "using_directive",
  "import_statement",
  "import_from_statement",
  "import_spec",
  "library_import",
  "library_export",
  "part_directive",
  "use_declaration",
  "preproc_include",
  "mod_item",
]);
function children(n: Node) {
  return n.namedChildren.filter((v): v is Node => !!v && !ignored.test(v.type));
}
function quoted(value: string) {
  return value.match(/^(?:['"`<])([^'"`>\r\n]+)['"`>]$/)?.[1];
}
function words(n: Node, depth = 0): string {
  if (depth > 128 || n.endIndex - n.startIndex > 16384) throw Error();
  if (ignored.test(n.type)) return " ";
  if (!n.childCount || literal.test(n.type)) return n.text;
  return n.children
    .map((c) => (c ? words(c, depth + 1) : ""))
    .join(" ")
    .replace(/\s*([.:/\\])\s*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}
export async function portableModule(
  path: string,
  text: string,
  sources: Set<string>,
  gaps: Set<string>,
  script: (code: string) => void,
) {
  const { add, effects, imports } = resolver(path, sources, gaps);
  const lang = languageName(path);
  let inline = false,
    assertions = 0;
  const tokens: string[] = [];
  const computed = () => gaps.add("computed-import");
  function dependency(n: Node) {
    const kind = n.type,
      parts = children(n);
    const field = (name: string) => n.childForFieldName(name)?.text;
    if (kind === "mod_item") {
      if (!n.childForFieldName("body")) add(field("name") ?? "", true);
      return;
    }
    if (lang === "python") {
      const names = n
        .childrenForFieldName("name")
        .filter(Boolean)
        .map((v) => v!.childForFieldName("name")?.text ?? v!.text);
      const from = field("module_name");
      if (from && !/^\.+$/.test(from)) add(from);
      else if (from && !names.length) computed();
      else for (const name of names) add((from ?? "") + name);
      if (!from && !names.length) computed();
      return;
    }
    if (kind === "import_spec" || kind === "preproc_include") {
      const spec =
        field("path") ??
        field("source") ??
        field("module") ??
        parts.at(-1)?.text ??
        "";
      const name = quoted(spec);
      if (name) add(name, kind === "preproc_include" && spec.startsWith('"'));
      else computed();
      return;
    }
    if (lang === "dart") {
      const uris = n.descendantsOfType("uri");
      if (!uris.length) computed();
      for (const uri of uris) {
        const name = quoted(uri!.text);
        if (name) add(name.replace(/^dart:/, "dart/"));
        else computed();
      }
      return;
    }
    const value = words(n)
      .replace(/^(?:global )?(?:import|using|open|use|include|require)\s+/i, "")
      .replace(/^(?:static|class|type|struct|func|enum)\s+/, "")
      .replace(/^[\w.]+\s*=\s*/, "")
      .replace(/\s+(?:as|hiding)\s+.*$/i, "")
      .replace(/;$/, "")
      .trim();
    if (value.includes("{")) {
      const [prefix, body] = value.split("{");
      if (!body || !prefix || value.includes("}", value.indexOf("}") + 1)) {
        computed();
        return;
      }
      for (const item of body.split("}")[0]!.split(",")) {
        const child = item.trim().split(/\s+/)[0];
        if (child) add(prefix.trim() + child);
      }
    } else add(value.replace(/(?:\.|::)\s*\*$/, "").trim());
  }
  function visit(n: Node, depth = 0) {
    if (depth > 192) throw Error();
    const kind = n.type;
    if (ignored.test(kind)) return;
    if (kind === "assert_statement" || kind === "assertion") assertions++;
    if (
      lang === "terraform" &&
      kind === "block" &&
      n.firstNamedChild?.text === "assert"
    )
      assertions++;
    if (kind === "raw_text" && n.parent?.type === "style_element") return;
    if (kind === "raw_text" && n.parent?.type === "script_element") {
      script(n.text);
      return;
    }
    if (kind === "script_element" && /\bsrc\s*=/.test(n.firstChild?.text ?? ""))
      gaps.add("unsupported-import");
    if (
      kind === "attribute_item" &&
      /^#\[\s*(?:tokio::)?test\s*\]/.test(n.text)
    )
      inline = true;
    if (
      lang === "terraform" &&
      kind === "block" &&
      /^(?:resource|data|provider)$/.test(n.firstNamedChild?.text ?? "")
    )
      effects.add("network");
    if (
      lang === "sql" &&
      kind === "object_reference" &&
      /^(?:relation|from|insert|truncate(?:_table)?|(?:create|drop|alter)_(?:table|view|index))$/.test(
        n.parent?.type ?? "",
      )
    ) {
      effects.add("storage");
      const target = n.childForFieldName("name")?.text ?? "";
      if (!n.parent?.type.startsWith("create_"))
        add(target.replace(/^"([^"]+)"$/, "$1"));
      return;
    }
    if (kind === "import_declaration" && lang === "go") {
      for (const c of children(n)) visit(c, depth + 1);
      return;
    }
    if (importNodes.has(kind)) {
      dependency(n);
      return;
    }
    if (
      kind === "attribute" &&
      lang === "terraform" &&
      n.firstNamedChild?.text === "source"
    ) {
      const spec = quoted(n.lastNamedChild?.text ?? "");
      if (spec && !spec.includes("${")) add(spec);
      else computed();
      return;
    }
    if (lang === "python" && kind === "call") {
      const name = n.childForFieldName("function")?.text;
      if (name === "__import__" || name === "importlib.import_module") {
        const spec = quoted(
          n.childForFieldName("arguments")?.firstNamedChild?.text ?? "",
        );
        if (spec && !spec.includes("${")) add(spec);
        else computed();
        return;
      }
    }
    if (literal.test(kind)) {
      for (const c of children(n))
        if (/interpolation|substitution/.test(c.type)) visit(c, depth + 1);
      return;
    }
    if (!n.childCount) {
      tokens.push(n.text);
      return;
    }
    for (const c of n.children) if (c) visit(c, depth + 1);
  }
  try {
    const gap = await withSyntax(path, text, visit);
    if (gap) gaps.add(gap);
  } catch {
    gaps.add("native-analysis-incomplete");
  }
  const code = tokens.join(" ").replace(/\s*([.:()])\s*/g, "$1");
  if (
    /\b(?:fetch|requests|httpx|aiohttp|urllib|HttpClient|WebClient|socket|WebSocket|HttpURLConnection|OkHttpClient|reqwest|WebRequest|WebRequestAsync|Dio|http\.(?:Get|Post|get|post)|TcpStream)\b/.test(
      code,
    )
  )
    effects.add("network");
  if (
    /\b(?:(?:File|FileStream|FileManager|Files|FileReader|FileWriter|FileInputStream|fopen|sqlite3|localStorage|sessionStorage|indexedDB|SharedPreferences|FileOpen|FileRead|FileWrite|readFile|writeFile)\b|open\(|os\.(?:Open|ReadFile|WriteFile)|std::fs|fs::|Path\()/.test(
      code,
    )
  )
    effects.add("storage");
  if (
    /\b(?:document|window|HTMLElement|BuildContext|Activity|QWidget)\b/.test(
      code,
    )
  )
    effects.add("dom");
  if (/\b(?:Canvas|QPainter|Graphics2D)\b/.test(code)) effects.add("canvas");
  if (
    /\b(?:VideoCapture|AudioContext|MediaPlayer|VideoPlayerController)\b/.test(
      code,
    )
  )
    effects.add("media");
  const module: ModuleEvidence = {
    path,
    imports: [...imports].sort(),
    effects: [...effects].sort(),
  };
  // Tokens omit comments and literal contents. This is a test signal, never a run receipt.
  assertions +=
    code.match(
      /\b(?:assert(?:[A-Z_]\w*)?|Assert(?:\.\w+)?|expect|verify|EXPECT_\w+|ASSERT_\w+|TEST_ASSERT\w*|REQUIRE|CHECK|require\.\w+|t\.(?:Fatalf?|Errorf?|FailNow)|ok|is|isnt|results_eq)\s*!?\s*\(/g,
    )?.length ?? 0;
  return { module, inline, assertions, substantive: assertions > 0 };
}
