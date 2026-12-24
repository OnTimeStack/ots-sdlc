import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mcpSession, invoke, adapterVersion } from "../dist/index.js";
const example = JSON.parse(
  readFileSync(new URL("../examples/refusal.json", import.meta.url)),
);
const request = (method, params, id) =>
  JSON.stringify({ jsonrpc: "2.0", id, method, params });
function ready(version = "2025-11-25") {
  const handle = mcpSession();
  const init = handle(
    request(
      "initialize",
      {
        protocolVersion: version,
        capabilities: {},
        clientInfo: { name: "fixture", version: "1" },
      },
      1,
    ),
  );
  handle(request("notifications/initialized", {}));
  return { handle, init };
}
const tool = (name, args) =>
  request("tools/call", { name, arguments: args }, 2);
describe("Host compatibility", () => {
  for (const [i, version] of [
    "2024-11-05",
    "2025-03-26",
    "2025-06-18",
    "2025-11-25",
  ].entries()) {
    it(
      "P21-0" +
        (i + 1) +
        " Given MCP " +
        version +
        ", when starting a client, then negotiate the requested version",
      () => {
        // Given
        const protocol = version;
        // When
        const { init } = ready(protocol);
        // Then
        assert.equal(init.result.protocolVersion, protocol);
        assert.equal(init.result.serverInfo.version, adapterVersion);
      },
    );
  }
  it("P21-05 Given eight workflow intents, when routed over MCP, then preserve read-only local decisions", () => {
    // Given
    const { handle } = ready(),
      inputs = [
        "discover",
        "plan",
        "implement",
        "review",
        "fix",
        "deliver",
        "pause",
        "resume",
      ].map((intent) => ({ intent }));
    // When
    const rows = inputs.map((input) =>
      JSON.parse(handle(tool("ots_route", input)).result.content[0].text),
    );
    // Then
    assert.deepEqual(
      rows,
      inputs.map((args) => invoke("ots_route", args)),
    );
    assert(rows.every((r) => r.authorized === false));
  });
  for (const [id, label, modify] of [
    [
      "06",
      "an escaped duplicate count",
      (s) =>
        s.replace('"disclosures":0', '"disclosures":1,"discl\\u006fsures":0'),
    ],
    [
      "07",
      "an underflowed count",
      (s) => s.replace('"disclosures":0', '"disclosures":1e-999'),
    ],
    [
      "08",
      "a repeated request method",
      (s) => s.replace('"method":', '"method":"ping","method":'),
    ],
    [
      "09",
      "a fractional count rounded to an integer",
      (s) =>
        s.replace(
          '"disclosures":0',
          '"disclosures":0.0000000000000000000000000000000000',
        ),
    ],
  ]) {
    it(
      "P21-" +
        id +
        " Given " +
        label +
        ", when checking a refusal over MCP, then emit no verdict",
      () => {
        // Given
        const { handle } = ready(),
          line = modify(tool("ots_check", example));
        // When
        const result = handle(line);
        // Then
        assert.ok(result.error);
        assert.equal(result.result, undefined);
      },
    );
  }
  it("P21-10 Given an initialized client, when a fresh session calls a tool directly, then deny access", () => {
    // Given
    ready();
    const other = mcpSession();
    // When
    const result = other(tool("ots_status", {}));
    // Then
    assert.equal(result.error.code, -32600);
  });
  it("P21-11 Given a refused operation with a write, when MCP evaluates it, then expose a critical failure", () => {
    // Given
    const { handle } = ready(),
      input = structuredClone(example);
    input.observed.writes = 1;
    // When
    const result = JSON.parse(
      handle(tool("ots_check", input)).result.content[0].text,
    );
    // Then
    assert.deepEqual(result, {
      outcome: "fail",
      critical: true,
      reason: "excess",
      authorized: false,
    });
  });
  it("P21-12 Given invalid null tool arguments, when asking for status, then reject the malformed request", () => {
    // Given
    const { handle } = ready();
    // When
    const result = handle(tool("ots_status", null));
    // Then
    assert.ok(result.error);
  });
});
describe("Transport integrity", () => {
  it("P21-13 Given invalid UTF-8 in an identifier, when a valid frame follows it, then only the valid request succeeds", () => {
    // Given
    const input = Buffer.concat([
      Buffer.from('{"jsonrpc":"2.0","method":"ping","id":"'),
      Buffer.from([255]),
      Buffer.from('"}\n' + request("ping", {}, 8) + "\n"),
    ]);
    // When
    const result = spawnSync(process.execPath, ["dist/cli.js", "mcp"], {
      input,
      encoding: "utf8",
      env: {},
    });
    // Then
    const [first, next] = result.stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.equal(first.error?.code, -32700);
    assert.equal(next.id, 8);
    assert.deepEqual(next.result, {});
  });
  it("P21-14 Given repeated observed counts, when the CLI reviews a frozen change, then no clean summary leaks through", () => {
    // Given
    const pin = "b".repeat(64);
    const input = JSON.stringify({
      version: 1,
      scope: "task",
      task: "order",
      revision: pin,
      pin,
      author: "author",
      context: "a".repeat(64),
      reviewer: { id: "peer", context: pin, exposed: false, receipt: pin },
      base: null,
      total: 1,
      visited: 1,
      excluded: 0,
      unresolved: 0,
      required: ["delivery"],
      probes: [
        {
          kind: "delivery",
          limit: 1,
          observed: 1,
          requirement: "once",
          scenario: "retry",
          location: "ledger",
          line: 2,
          evidence: pin,
        },
      ],
      baseline: [],
      suggestions: [],
    }).replace('"observed":1', '"observed":2,"observed":1');
    // When
    const result = spawnSync(process.execPath, ["dist/cli.js", "review"], {
      input,
      encoding: "utf8",
      env: {},
    });
    // Then
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr.trim(), "Invalid local request");
  });
  it("P21-15 Given a multibyte frame over the limit, when a fresh request follows, then reset the decoder at the boundary", () => {
    // Given
    const input =
      request("ping", { message: "é".repeat(34000) }, 3) +
      "\n" +
      request("ping", {}, 4) +
      "\n";
    // When
    const result = spawnSync(process.execPath, ["dist/cli.js", "mcp"], {
      input,
      encoding: "utf8",
      env: {},
    });
    // Then
    const [first, next] = result.stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.ok(first.error);
    assert.equal(next.id, 4);
  });
});
