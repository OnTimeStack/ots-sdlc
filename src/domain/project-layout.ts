// Product engineering profiles. Discovery suggestions never expand governance scope.
export const staticAsset = /^(?:public|static)\/vendor\//;
export const appPage = /^(?:(?:public|static)\/)?[^/]+\.x?html?$/i;
export const directTest = /^(?:[\w.-]+-)?(?:test|spec)\.[cm]?[jt]sx?$/i;
export const nodeTestEntry =
  /(?:^|\/)(?:test\/.+|(?:[\w.-]+[-.])?(?:test|spec)|test-[\w.-]+)\.[cm]?[jt]sx?$/i;
export const testPath = /\.(test|spec)\.[^.]+$|(^|\/)(__tests__|tests?)\//i;
export const nativeTest =
  /(?:^|\/)(?:tests?|specs?|__tests__|integration_test)\/|(?:^|\/)(?:test_|spec_)[^/]+$|(?:_test|_spec|\.tests?|\.spec|Tests?|Spec|IT)\.[^.]+$|\.tftest\.hcl$/;
export const buildFile =
  /(?:^|\/)(?:package\.json|pyproject\.toml|requirements\.txt|go\.mod|Cargo\.toml|pom\.xml|Dockerfile|pubspec\.yaml|Makefile|build\.gradle(?:\.kts)?|[^/]+\.(?:csproj|sln|slnx)|CMakeLists\.txt|platformio\.ini)$/;

export const stacks = {
  "js-ts": {
    extensions: "js mjs cjs jsx ts mts cts tsx vue",
    command:
      /^(?:(?:npm|pnpm|yarn)(?: run)? (?:test|verify|check)|node (?:.* )?--test|node (?:\.\/)?(?:[\w.-]+[-.])?(?:test|spec)\.[cm]?[jt]sx?|(?:npx )?(?:vitest|jest|playwright test))\b/,
  },
  python: {
    extensions: "py pyi",
    command:
      /^(?:uv run |poetry run )?(?:pytest|python3? -m (?:pytest|unittest))\b/,
  },
  go: { extensions: "go", command: /^go test\b/ },
  rust: { extensions: "rs", command: /^cargo (?:test|nextest run)\b/ },
  java: {
    extensions: "java",
    command: /^(?:\.\/)?(?:mvnw? (?:test|verify)|gradlew? (?:[\w:-]+:)?test)\b/,
  },
  csharp: {
    extensions: "cs",
    command: /^(?:dotnet test|vstest\.console(?:\.exe)?)\b/,
  },
  dart: { extensions: "dart", command: /^(?:fvm )?(?:flutter|dart) test\b/ },
  c: { extensions: "c h", command: /^ctest\b/ },
  cpp: {
    extensions: "cpp cc cxx hpp hh hxx ino",
    command: /^(?:ctest|pio test|platformio test)\b/,
  },
  mql5: {
    extensions: "mq5 mqh",
    command: /^(?:terminal(?:64)?(?:\.exe)? \/config:)/i,
  },
  sql: {
    extensions: "sql ddl dml",
    command: /^(?:pg_prove\b|sqitch verify\b|psql .*?-f |sqlite3 .*? < )/,
  },
  terraform: { extensions: "tf", command: /^(?:terraform|tofu) test\b/ },
};
export type Family = keyof typeof stacks;
const inventory = new Map<string, Family>();
for (const [id, rule] of Object.entries(stacks)) {
  for (const ext of rule.extensions.split(" "))
    inventory.set(ext, id as Family);
}
export function familyOf(path: string) {
  if (!/\.[^/.]+$/.test(path)) return;
  if (path.endsWith(".tftest.hcl")) return "terraform";
  return inventory.get(path.split(".").at(-1)!.toLowerCase());
}
export const presentation = /\.(?:x?html?|css|sass|scss|less)$/i;
export const portableSource = {
  test(path: string) {
    const family = familyOf(path);
    return family !== undefined && (family !== "js-ts" || /\.vue$/i.test(path));
  },
};
