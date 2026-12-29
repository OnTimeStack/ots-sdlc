# Client evidence for local diagnostics

A greenfield diagnostic can compare specialist coverage across clients with
[`phaseGate(client, phase, revision, records)`](../plugins/opencode/client-contract.js).
The same pure ES module checks one phase of one candidate. A passing result
means the supplied records cover that phase. Every result includes
`authorized: false`. The function cannot authenticate a host, execute a job,
evaluate a finding or grant permission.

## Adapter boundaries

| Client      | ID            | Source of evidence                                                                                                                                                                                      |
| ----------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OpenCode    | `opencode`    | In a granted local exercise the [native plugin](../plugins/opencode/native-dispatch.js) invokes a [separate process](../plugins/opencode/native-supervision.js) to re-read sessions and check coverage. |
| Codex       | `codex`       | The desktop plugin provides skills and optional local MCP. A host must supply observations separately.                                                                                                  |
| Claude Code | `claude`      | The directory plugin provides guidance and a status command. The manual edition can add local MCP.                                                                                                      |
| Antigravity | `antigravity` | The plugin provides skills and a manual review rule. The manual edition can add local MCP.                                                                                                              |
| Grok Build  | `grok`        | The Agents Window plugin provides skills and optional local MCP. The adapter has no session hook.                                                                                                       |

See [adapter setup](host.md) and [OpenCode setup](install.md#opencode-compatibility).
An installed plugin, a session start event or a successful MCP probe supplies
no specialist observation. The other four adapters need an independent host
to collect records. Accepting a client ID does not qualify that client.

## Host integration

1. Pin the client, task, checkout, revision and expected assignments outside
   the model. Use separate read-only sessions. Before collecting a record,
   match the actual session, assigned model, brief and successful completion.
   An unknown outcome, a truncated response or a failed session blocks the
   phase. Never infer observation from claims in a report.
2. Pass only the eight fields below for each completed assignment. Keep raw
   prompts, answers and host credentials out of the diagnostic. Use one
   clock for all sessions and preserve the original timestamps.
3. Stop on `pass: false`. Check discovery and planning separately on the
   selected base. After a local verification run, collect review on the exact
   candidate. Start integration only once all ten reports are available.
   After a repair, repeat verification and the entire review on the new
   candidate. The host owns ordering and session isolation across phases.

| Field                  | Required value                                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| `agent`                | One exact `ots-<phase>-<role>` from the [lifecycle](../plugins/opencode/lifecycle.js).                        |
| `sessionID`            | A distinct host session identifier without spaces or control characters.                                      |
| `model`                | The observed model identifier without spaces or control characters. Separate sessions may use the same model. |
| `revision`             | The requested revision as 64 lowercase hexadecimal characters.                                                |
| `started`, `completed` | Nonnegative integer milliseconds with completion strictly after start.                                        |
| `observed`             | The boolean `true` from the collecting host.                                                                  |
| `digest`               | A distinct 64-character lowercase hexadecimal digest of the observed response.                                |

Discovery and planning each require all seven roles. Review requires ten
specialists and one integration session. For example, if the last specialist
finishes at 240 ms, an integration start at 239 or 240 ms fails even when
integration is the last record in the array. At 241 ms it passes the ordering
check. Array order carries no authority.

The [synthetic tests](../tests/client-contract.test.mjs) exercise these
boundaries without invoking any client. Supplied fields can be fabricated.
The diagnostic cannot prove freshness, digest provenance, isolation or
the quality of the work. For governed tasks, use the
[private supervisor](supervisor.md) and trusted CLI. Leave dispatch to the
supervisor when supervised. Preserve implementation, review, budget and
release controls independently.
