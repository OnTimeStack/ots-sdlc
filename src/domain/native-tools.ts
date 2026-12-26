import type { Family } from "./project-layout.js";

// Identifiers of trusted collectors, never commands to execute in a checkout.
function tools(
  build: string,
  test: string,
  coverage: string,
  mutation: string,
) {
  return { build, test, coverage, mutation };
}
export const nativeTools = {
  "js-ts": tools("tsc", "node-test", "v8", "stryker"),
  python: tools("py-compile", "pytest", "coverage-py", "mutmut"),
  java: tools("javac", "junit", "jacoco", "pit"),
  csharp: tools("dotnet-build", "xunit", "coverlet", "stryker-net"),
  go: tools("go-build", "go-test", "go-cover", "go-mutesting"),
  rust: tools("cargo-check", "cargo-test", "llvm-cov", "cargo-mutants"),
  dart: tools("dart-analyze", "flutter-test", "lcov", "seeded-defects"),
  c: tools("clang", "ctest", "llvm-cov", "mull"),
  cpp: tools("clang++", "ctest", "llvm-cov", "mull"),
  mql5: tools(
    "metaeditor",
    "strategy-tester",
    "scenario-coverage",
    "seeded-defects",
  ),
  sql: tools("sqlite-prepare", "sqlite", "scenario-coverage", "seeded-defects"),
  terraform: tools(
    "terraform-validate",
    "terraform-test",
    "scenario-coverage",
    "seeded-defects",
  ),
} satisfies Record<Family, ReturnType<typeof tools>>;
