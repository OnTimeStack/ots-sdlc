// Match explicit static roots, never arbitrary directories named vendor.
export const staticAsset = /^(?:public|static)\/vendor\//;
export const appPage = /^(?:(?:public|static)\/)?[^/]+\.html?$/i;
export const directTest = /^(?:[\w.-]+-)?(?:test|spec)\.[cm]?[jt]sx?$/i;
export const testPath = /\.(test|spec)\.[^.]+$|(^|\/)(__tests__|tests?)\//i;

// Shared source discovery for documentation and architecture. Do not feed
// other languages into the TypeScript compiler.
export const portableSource =
  /\.(?:pyi?|go|rs|java|kt|kts|scala|groovy|dart|swift|m|mm|cs|fs|fsx|vb|php|rb|exs?|erl|hrl|lua|pl|pm|r|c|cc|cpp|cxx|h|hpp|zig|sol|vue|svelte|astro|sql|sh|bash|ps1|tf|bicep|clj|cljs|hs|jl|nim|gradle|proto|graphql|gql|elm|ml|v|d|cr|coffee|razor|cshtml|bat|zsh|psm1|cob|f90|pas|asm|gd|yml\.j2)$/i;
export const nativeTest =
  /(?:^|\/)(?:tests?|specs?|__tests__|androidTest|integration_test)\/|(?:^|\/)(?:test_|spec_)[^/]+$|(?:_test|_spec|\.tests?|\.spec|Tests?|Spec|IT)\.[^.]+$/;
export const buildFile =
  /(?:^|\/)(?:package\.json|pyproject\.toml|requirements\.txt|go\.mod|Cargo\.toml|pom\.xml|Dockerfile|pubspec\.yaml|Makefile|Gemfile|composer\.json|mix\.exs|Package\.swift|build\.gradle(?:\.kts)?|[^/]+\.(?:csproj|fsproj|vbproj)|CMakeLists\.txt|deno\.jsonc?)$/;
