export const workflow = `name: Project governance
on:
  pull_request:
    types: [opened, synchronize, reopened, edited, ready_for_review]
  merge_group:
  push:
    branches: ['**']
  workflow_dispatch:
permissions:
  contents: read
jobs:
  inspection:
    name: Architecture and documentation
    permissions:
      contents: read
      checks: read
    outputs:
      mode: \${{ steps.native.outputs.mode }}
      jobs: \${{ steps.native.outputs.jobs }}
    if: github.event_name == 'pull_request' || github.event_name == 'merge_group' || github.ref == format('refs/heads/{0}', github.event.repository.default_branch)
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - name: Validate the optional transition pins
        env:
          FROM: \${{ vars.OTS_POLICY_FROM_SHA }}
          TO: \${{ vars.OTS_POLICY_TO_SHA }}
        run: |
          if [[ -n "$FROM$TO" ]]; then
            [[ "$FROM" =~ ^[a-f0-9]{40}$ && "$TO" =~ ^[a-f0-9]{40}$ && "$FROM" != "$TO" && "$TO" != "$GITHUB_SHA" ]]
          fi
      - name: Check out trusted policy
        uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with:
          ref: \${{ vars.OTS_POLICY_FROM_SHA && vars.OTS_POLICY_FROM_SHA == (github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before) && vars.OTS_POLICY_TO_SHA || github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before || github.sha }}
          path: policy
          persist-credentials: false
      - name: Check out proposed tree
        uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with:
          ref: \${{ github.sha }}
          path: candidate
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020
        with:
          node-version: '24.21.0'
      - name: Restore only locked verifier dependencies
        working-directory: policy/.github/ots-sdlc
        run: npm ci --ignore-scripts --no-audit --no-fund
      - name: Verify candidate without running its code
        id: inventory
        working-directory: candidate
        run: node ../policy/.github/ots-sdlc/adapters/ci-runner.js --inventory
      - name: Require independently observed specialists on the exact revision
        env:
          OTS_SPECIALIST_KEY: \${{ vars.OTS_SPECIALIST_KEY }}
          OTS_SPECIALIST_BINDING: \${{ vars.OTS_SPECIALIST_BINDING }}
          OTS_SPECIALIST_PROOF: \${{ vars.OTS_SPECIALIST_PROOF }}
          OTS_BASE: \${{ github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before || github.sha }}
        run: node policy/.github/ots-sdlc/adapters/specialist-proof.js
      - name: Validate the governance mode and protected test evidence
        id: native
        env:
          GH_TOKEN: \${{ github.token }}
          OTS_GOVERNANCE_MODE: \${{ vars.OTS_GOVERNANCE_MODE }}
          OTS_MQL5_SUPERVISOR_KEY: \${{ vars.OTS_MQL5_SUPERVISOR_KEY }}
          OTS_MQL5_OBSERVATION: \${{ vars.OTS_MQL5_OBSERVATION }}
          OTS_QUALITY_APP: \${{ vars.OTS_QUALITY_APP }}
          OTS_TEST_INVENTORY: \${{ steps.inventory.outputs.inventory }}
          OTS_STANDALONE_PROFILES: \${{ vars.OTS_STANDALONE_PROFILES }}
          OTS_TEST_FLOORS: \${{ vars.OTS_TEST_FLOORS }}
          OTS_NATIVE_APPS: \${{ vars.OTS_NATIVE_APPS }}
        run: node policy/.github/ots-sdlc/product-tests.mjs --inspect
      - name: Validate PR commits and generate changelog
        if: github.event_name == 'pull_request'
        working-directory: candidate
        env:
          BASE: \${{ github.event.pull_request.base.sha }}
          HEAD_COMMIT: \${{ github.event.pull_request.head.sha }}
          OTS_PR_TITLE: \${{ github.event.pull_request.title }}
          OTS_AUTHOR_IDS: \${{ vars.OTS_AUTHOR_IDS }}
        run: node ../policy/.github/ots-sdlc/delivery.mjs "$BASE" "$HEAD_COMMIT" --summary
  product:
    name: Native product tests (\${{ matrix.profile }})
    needs: inspection
    strategy:
      fail-fast: false
      matrix:
        include: \${{ fromJSON(needs.inspection.outputs.jobs) }}
    permissions:
      contents: read
    runs-on: ubuntu-latest
    timeout-minutes: 12
    steps:
      - name: Check out trusted policy
        uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with:
          ref: \${{ vars.OTS_POLICY_FROM_SHA && vars.OTS_POLICY_FROM_SHA == (github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before) && vars.OTS_POLICY_TO_SHA || github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before || github.sha }}
          path: policy
          persist-credentials: false
      - name: Check out proposed tree
        uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with:
          ref: \${{ github.sha }}
          path: candidate
          persist-credentials: false
      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020
        with:
          node-version: '24.21.0'
      - name: Run project tests on a separate hosted worker
        working-directory: candidate
        env:
          OTS_SUITE_PINS: \${{ vars.OTS_SUITE_PINS }}
          OTS_PRODUCT_JOB: \${{ toJSON(matrix) }}
        run: node ../policy/.github/ots-sdlc/product-tests.mjs
  standard:
    name: Quality and security (\${{ matrix.profile }})
    needs: inspection
    if: needs.inspection.outputs.mode == 'standard'
    strategy:
      fail-fast: false
      matrix:
        include: \${{ fromJSON(needs.inspection.outputs.jobs) }}
    permissions:
      contents: read
    runs-on: ubuntu-latest
    timeout-minutes: 12
    steps:
      - name: Check out reviewed measurement adapters
        uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with:
          ref: \${{ vars.OTS_POLICY_FROM_SHA && vars.OTS_POLICY_FROM_SHA == (github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before) && vars.OTS_POLICY_TO_SHA || github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before || vars.OTS_STANDARD_BASE_SHA }}
          path: policy
          persist-credentials: false
      - name: Check out exact candidate
        uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with:
          ref: \${{ github.sha }}
          path: candidate
          persist-credentials: false
      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020
        with:
          node-version: '24.21.0'
          package-manager-cache: false
      - name: Enforce base limits for this profile
        env:
          OTS_BASE_SHA: \${{ vars.OTS_POLICY_FROM_SHA && vars.OTS_POLICY_FROM_SHA == (github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before) && vars.OTS_POLICY_TO_SHA || github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before || vars.OTS_STANDARD_BASE_SHA }}
          OTS_PRODUCT_JOB: \${{ toJSON(matrix) }}
        run: node policy/.github/ots-sdlc/standard.mjs
  governance:
    name: \${{ (github.event_name == 'pull_request' || github.event_name == 'merge_group' || github.ref == format('refs/heads/{0}', github.event.repository.default_branch)) && 'OTS SDLC governance' || 'Non-default branch' }}
    needs: [inspection, product, standard]
    if: always() && (github.event_name == 'pull_request' || github.event_name == 'merge_group' || github.ref == format('refs/heads/{0}', github.event.repository.default_branch))
    runs-on: ubuntu-latest
    timeout-minutes: 6
    steps:
      - name: Require all inspections and the selected evidence route
        env:
          INSPECTION: \${{ needs.inspection.result }}
          MODE: \${{ needs.inspection.outputs.mode }}
          STANDARD: \${{ needs.standard.result }}
          PRODUCT: \${{ needs.product.result }}
        run: |
          set -eu
          test "$INSPECTION" = success
          test "$PRODUCT" = success
          case "$MODE/$STANDARD" in
            standard/success|hardened/skipped) ;;
            *) exit 1 ;;
          esac
      - name: Check out trusted policy
        if: success() && github.event_name == 'push' && github.event.before != '0000000000000000000000000000000000000000'
        uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with:
          ref: \${{ vars.OTS_POLICY_FROM_SHA && vars.OTS_POLICY_FROM_SHA == (github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before) && vars.OTS_POLICY_TO_SHA || github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before || github.sha }}
          path: policy
          persist-credentials: false
      - name: Check out proposed tree
        if: success() && github.event_name == 'push' && github.event.before != '0000000000000000000000000000000000000000'
        uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with:
          ref: \${{ github.sha }}
          path: candidate
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020
        if: success() && github.event_name == 'push' && github.event.before != '0000000000000000000000000000000000000000'
        with:
          node-version: '24.21.0'
      - name: Prepare merged notes and the learning checklist
        if: success() && github.event_name == 'push' && github.event.before != '0000000000000000000000000000000000000000'
        working-directory: candidate
        env:
          BASE: \${{ github.event.before }}
          HEAD_COMMIT: \${{ github.sha }}
          OTS_AUTHOR_IDS: \${{ vars.OTS_AUTHOR_IDS }}
        run: node ../policy/.github/ots-sdlc/delivery.mjs "$BASE" "$HEAD_COMMIT" --after-merge
      - name: Preserve merged changelog and documentation handoff
        if: success() && github.event_name == 'push' && github.event.before != '0000000000000000000000000000000000000000'
        uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9
        with:
          name: ots-delivery-\${{ github.sha }}-\${{ github.run_attempt }}
          path: \${{ runner.temp }}/ots-delivery/
          if-no-files-found: error
          retention-days: 7
`;
export const manifest = {
  name: "ots-governance",
  private: true,
  type: "module",
  dependencies: {
    "@lumis-sh/wasm-c": "0.26.5",
    "@lumis-sh/wasm-cpp": "0.26.4",
    "@lumis-sh/wasm-csharp": "0.26.8",
    "@lumis-sh/wasm-css": "0.26.6",
    "@lumis-sh/wasm-dart": "0.26.8",
    "@lumis-sh/wasm-go": "0.26.6",
    "@lumis-sh/wasm-html": "0.26.7",
    "@lumis-sh/wasm-java": "0.26.5",
    "@lumis-sh/wasm-python": "0.26.7",
    "@lumis-sh/wasm-rust": "0.26.7",
    "@lumis-sh/wasm-sql": "0.26.8",
    "@lumis-sh/wasm-terraform": "0.26.5",
    "@lumis-sh/wasm-vue": "0.26.5",
    "gonzales-pe": "4.3.0",
    marked: "17.0.6",
    typescript: "5.9.3",
    "web-tree-sitter": "0.27.3",
    zod: "4.6.7",
  },
};
export const lock = {
  name: "ots-governance",
  lockfileVersion: 3,
  requires: true,
  packages: {
    "": {
      name: "ots-governance",
      dependencies: {
        "@lumis-sh/wasm-c": "0.26.5",
        "@lumis-sh/wasm-cpp": "0.26.4",
        "@lumis-sh/wasm-csharp": "0.26.8",
        "@lumis-sh/wasm-css": "0.26.6",
        "@lumis-sh/wasm-dart": "0.26.8",
        "@lumis-sh/wasm-go": "0.26.6",
        "@lumis-sh/wasm-html": "0.26.7",
        "@lumis-sh/wasm-java": "0.26.5",
        "@lumis-sh/wasm-python": "0.26.7",
        "@lumis-sh/wasm-rust": "0.26.7",
        "@lumis-sh/wasm-sql": "0.26.8",
        "@lumis-sh/wasm-terraform": "0.26.5",
        "@lumis-sh/wasm-vue": "0.26.5",
        "gonzales-pe": "4.3.0",
        marked: "17.0.6",
        typescript: "5.9.3",
        "web-tree-sitter": "0.27.3",
        zod: "4.6.7",
      },
    },
    "node_modules/@lumis-sh/wasm-c": {
      version: "0.26.5",
      resolved:
        "https://registry.npmjs.org/@lumis-sh/wasm-c/-/wasm-c-0.26.5.tgz",
      integrity:
        "sha512-uspNeFyqZsj4TPx+wSpC7XW8YPXVVkcV5F2ZzL8kVxINRO6rVHIcqXw6linpmLLOKDYSfK3tiLG00F2hBDYpQA==",
      license: "MIT",
      peerDependencies: { "@lumis-sh/lumis": ">=0.9.0" },
      peerDependenciesMeta: { "@lumis-sh/lumis": { optional: true } },
    },
    "node_modules/@lumis-sh/wasm-cpp": {
      version: "0.26.4",
      resolved:
        "https://registry.npmjs.org/@lumis-sh/wasm-cpp/-/wasm-cpp-0.26.4.tgz",
      integrity:
        "sha512-TSUmApKkdI1fToWqSpdLGS8IOtMqqq+v/HXqrhD62hXeZbGBiY2zJ1cLV/+NHwccpX5KZ1lQcYVripotlY99Vg==",
      license: "MIT",
      peerDependencies: { "@lumis-sh/lumis": ">=0.9.0" },
      peerDependenciesMeta: { "@lumis-sh/lumis": { optional: true } },
    },
    "node_modules/@lumis-sh/wasm-csharp": {
      version: "0.26.8",
      resolved:
        "https://registry.npmjs.org/@lumis-sh/wasm-csharp/-/wasm-csharp-0.26.8.tgz",
      integrity:
        "sha512-ssjdIhKUmtbkE3sWESMJJO4MYUp6dvN46h9+f8dOa6SqKoYZuh4Vl+IFSdunKOVbWpwggVu+x2NVJPzvUUuRzQ==",
      license: "MIT",
      peerDependencies: { "@lumis-sh/lumis": ">=0.9.0" },
      peerDependenciesMeta: { "@lumis-sh/lumis": { optional: true } },
    },
    "node_modules/@lumis-sh/wasm-css": {
      version: "0.26.6",
      resolved:
        "https://registry.npmjs.org/@lumis-sh/wasm-css/-/wasm-css-0.26.6.tgz",
      integrity:
        "sha512-SjtON6QnUJC4gX5MOVP2uMOgK8DE8fRgXDK1ImVsTwewOOnBbq2/0KtGBl0gT4+k+65BsR3i+X5za9B5tvXlqQ==",
      license: "MIT",
      peerDependencies: { "@lumis-sh/lumis": ">=0.9.0" },
      peerDependenciesMeta: { "@lumis-sh/lumis": { optional: true } },
    },
    "node_modules/@lumis-sh/wasm-dart": {
      version: "0.26.8",
      resolved:
        "https://registry.npmjs.org/@lumis-sh/wasm-dart/-/wasm-dart-0.26.8.tgz",
      integrity:
        "sha512-crdpa0dXeP3y4s4oxclXhSnkpzFww28TxjmwAdMMSTiQ/QVb5QCFEWa2BEU1ft5QduWhpczc/PPJ8daxK5EaSw==",
      license: "MIT",
      peerDependencies: { "@lumis-sh/lumis": ">=0.9.0" },
      peerDependenciesMeta: { "@lumis-sh/lumis": { optional: true } },
    },
    "node_modules/@lumis-sh/wasm-go": {
      version: "0.26.6",
      resolved:
        "https://registry.npmjs.org/@lumis-sh/wasm-go/-/wasm-go-0.26.6.tgz",
      integrity:
        "sha512-9NDiEXQAeCb0kL93EjpqY+TuUFQbadR0GDOPQ73C6CNXMXbXMAtjeqA3YDqazDRmQVlstGuTb0rrOmh8q7Glmw==",
      license: "MIT",
      peerDependencies: { "@lumis-sh/lumis": ">=0.9.0" },
      peerDependenciesMeta: { "@lumis-sh/lumis": { optional: true } },
    },
    "node_modules/@lumis-sh/wasm-html": {
      version: "0.26.7",
      resolved:
        "https://registry.npmjs.org/@lumis-sh/wasm-html/-/wasm-html-0.26.7.tgz",
      integrity:
        "sha512-Qhk8Psq/tHGehvt+H4jgDWZAoNIrzt0DKfBXJaXI8nTHl3kHRWHdsrtldxiufsMD+CJKrfdr9gJfUsXErbFtBw==",
      license: "MIT",
      peerDependencies: { "@lumis-sh/lumis": ">=0.9.0" },
      peerDependenciesMeta: { "@lumis-sh/lumis": { optional: true } },
    },
    "node_modules/@lumis-sh/wasm-java": {
      version: "0.26.5",
      resolved:
        "https://registry.npmjs.org/@lumis-sh/wasm-java/-/wasm-java-0.26.5.tgz",
      integrity:
        "sha512-aZvC82UsHtKxc1qWJg0S4XlBcJKitret/Dlb99oEX7v4jYvjSy919QO9chpwRQAC7I9B4VI+dBokIkEQJdAwag==",
      license: "MIT",
      peerDependencies: { "@lumis-sh/lumis": ">=0.9.0" },
      peerDependenciesMeta: { "@lumis-sh/lumis": { optional: true } },
    },
    "node_modules/@lumis-sh/wasm-python": {
      version: "0.26.7",
      resolved:
        "https://registry.npmjs.org/@lumis-sh/wasm-python/-/wasm-python-0.26.7.tgz",
      integrity:
        "sha512-GTpIhy6xrKpIfduy+KeGkF14LwB4GZIXLfxayGVw3xnzO4LfT9z0PayS/g+4XIVFxrQ8nX/D3EFovlrM+X1etg==",
      license: "MIT",
      peerDependencies: { "@lumis-sh/lumis": ">=0.9.0" },
      peerDependenciesMeta: { "@lumis-sh/lumis": { optional: true } },
    },
    "node_modules/@lumis-sh/wasm-rust": {
      version: "0.26.7",
      resolved:
        "https://registry.npmjs.org/@lumis-sh/wasm-rust/-/wasm-rust-0.26.7.tgz",
      integrity:
        "sha512-zuV3WtKUoE9ISKL/FsskopJSr7NP+4XsCffuh8BCym6d9uImjabj9aNEKbWPQF53nkCI66hFV4O7reBNJlufcQ==",
      license: "MIT",
      peerDependencies: { "@lumis-sh/lumis": ">=0.9.0" },
      peerDependenciesMeta: { "@lumis-sh/lumis": { optional: true } },
    },
    "node_modules/@lumis-sh/wasm-sql": {
      version: "0.26.8",
      resolved:
        "https://registry.npmjs.org/@lumis-sh/wasm-sql/-/wasm-sql-0.26.8.tgz",
      integrity:
        "sha512-h/buz7dkqIxFGdTnpwnAbAMai2tKo27dO629zf8YHe0HTsh10noGqaiz6sdMCgZ05Tqd6JU4kBoFRyE5PPJNFg==",
      license: "MIT",
      peerDependencies: { "@lumis-sh/lumis": ">=0.9.0" },
      peerDependenciesMeta: { "@lumis-sh/lumis": { optional: true } },
    },
    "node_modules/@lumis-sh/wasm-terraform": {
      version: "0.26.5",
      resolved:
        "https://registry.npmjs.org/@lumis-sh/wasm-terraform/-/wasm-terraform-0.26.5.tgz",
      integrity:
        "sha512-63pspPQTolEcdUq6dye5no7kwRUX4lrFu+6gI0bq7GEn8JqPDgAm8nM4G4lwE/MgYH0oX1Tsmx8v5j8OLNcb1g==",
      license: "MIT",
      peerDependencies: { "@lumis-sh/lumis": ">=0.9.0" },
      peerDependenciesMeta: { "@lumis-sh/lumis": { optional: true } },
    },
    "node_modules/@lumis-sh/wasm-vue": {
      version: "0.26.5",
      resolved:
        "https://registry.npmjs.org/@lumis-sh/wasm-vue/-/wasm-vue-0.26.5.tgz",
      integrity:
        "sha512-R3f1KM+iUkP5FH8q1KKb0f5/d47Ciu8voKPP+uFpLNzqmzvL31eftdkfKAk1k3OcTFeXIYwRHVR9yVk7Vp4AXw==",
      license: "MIT",
      peerDependencies: { "@lumis-sh/lumis": ">=0.9.0" },
      peerDependenciesMeta: { "@lumis-sh/lumis": { optional: true } },
    },
    "node_modules/gonzales-pe": {
      version: "4.3.0",
      resolved:
        "https://registry.npmjs.org/gonzales-pe/-/gonzales-pe-4.3.0.tgz",
      integrity:
        "sha512-otgSPpUmdWJ43VXyiNgEYE4luzHCL2pz4wQ0OnDluC6Eg4Ko3Vexy/SrSynglw/eR+OhkzmqFCZa/OFa/RgAOQ==",
      license: "MIT",
      dependencies: { minimist: "^1.2.5" },
      bin: { gonzales: "bin/gonzales.js" },
      engines: { node: ">=0.6.0" },
    },
    "node_modules/minimist": {
      version: "1.2.8",
      resolved: "https://registry.npmjs.org/minimist/-/minimist-1.2.8.tgz",
      integrity:
        "sha512-2yyAR8qBkN3YuheJanUpWC5U3bb5osDywNB8RzDVlDwDHbocAJveqqj1u8+SVD7jkWT4yvsHCpWqqWqAxb0zCA==",
      license: "MIT",
      funding: { url: "https://github.com/sponsors/ljharb" },
    },
    "node_modules/marked": {
      version: "17.0.6",
      resolved: "https://registry.npmjs.org/marked/-/marked-17.0.6.tgz",
      integrity:
        "sha512-gB0gkNafnonOw0obSTEGZTT86IuhILt2Wfx0mWH/1Au83kybTayroZ/V6nS25mN7u8ASy+5fMhgB3XPNrOZdmA==",
      license: "MIT",
      bin: { marked: "bin/marked.js" },
      engines: { node: ">= 20" },
    },
    "node_modules/typescript": {
      version: "5.9.3",
      resolved: "https://registry.npmjs.org/typescript/-/typescript-5.9.3.tgz",
      integrity:
        "sha512-jl1vZzPDinLr9eUt3J/t7V6FgNEw9QjvBPdysz9KfQDD41fQrC2Y4vKQdiaUpFT4bXlb1RHhLpp8wtm6M5TgSw==",
      license: "Apache-2.0",
      bin: { tsc: "bin/tsc", tsserver: "bin/tsserver" },
      engines: { node: ">=14.17" },
    },
    "node_modules/web-tree-sitter": {
      version: "0.27.3",
      resolved:
        "https://registry.npmjs.org/web-tree-sitter/-/web-tree-sitter-0.27.3.tgz",
      integrity:
        "sha512-SBd9kag4k16bwomKQ/vMEEAZGsgJkIGaDErvOrCPgRM9W1pPe5C3YOnmQnvEWovAEGEVccm+qgdt3rWkD8Q0pA==",
      license: "MIT",
    },
    "node_modules/zod": {
      version: "4.6.7",
      resolved: "https://registry.npmjs.org/zod/-/zod-4.6.7.tgz",
      integrity:
        "sha512-g8W2D2kU6a8untc053fX1uVBKzM7yqAxW/3zwk83+6RyF2+SKOuV+c0wBDhUwzV1PaGapmZH+rmcUzPf+3CGwg==",
      license: "MIT",
      funding: { url: "https://github.com/sponsors/colinhacks" },
    },
  },
};
