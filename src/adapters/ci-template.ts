export const workflow = `name: OTS SDLC governance
on:
  pull_request:
  merge_group:
  push:
    branches: ['**']
  workflow_dispatch:
permissions:
  contents: read
jobs:
  governance:
    name: \${{ (github.event_name == 'pull_request' || github.event_name == 'merge_group' || github.ref == format('refs/heads/{0}', github.event.repository.default_branch)) && 'OTS SDLC governance' || 'Non-default branch' }}
    if: github.event_name == 'pull_request' || github.event_name == 'merge_group' || github.ref == format('refs/heads/{0}', github.event.repository.default_branch)
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - name: Check out trusted policy
        uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with:
          ref: \${{ github.event.pull_request.base.sha || github.event.merge_group.base_sha || github.event.before || github.sha }}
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
      - name: Restore only locked verifier dependencies
        working-directory: policy/.github/ots-sdlc
        run: npm ci --ignore-scripts --no-audit --no-fund
      - name: Verify candidate without running its code
        working-directory: candidate
        run: node ../policy/.github/ots-sdlc/adapters/ci-runner.js
`;
export const manifest = {
  name: "ots-governance",
  private: true,
  type: "module",
  dependencies: { marked: "17.0.6", typescript: "5.9.3", zod: "4.6.7" },
};
export const lock = {
  name: "ots-governance",
  lockfileVersion: 3,
  requires: true,
  packages: {
    "": {
      name: "ots-governance",
      dependencies: { marked: "17.0.6", typescript: "5.9.3", zod: "4.6.7" },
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
