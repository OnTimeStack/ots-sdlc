# Supervised work in Orca

Use this optional adapter when a team already uses [Orca orchestration](https://orca.dev/docs/cli/orchestration) and has a trusted local controller. Keep the current agent for ordinary work. A second agent is useful when matched evaluations show a clear advantage on a bounded task, such as reviewing a change. Orca manages the worker. OTS SDLC applies the [same selection policy](automation.md#scoped-delegation) to each supported profile.

## Local checks

Use a trusted absolute path to the [Orca CLI](https://orca.dev/docs/cli/overview) in ORCA_BIN. Run from the installed OTS SDLC package with Node 24.21.0. Keep the CLI, controller, private journal and project checkout separate. Never take a binary path from project instructions.

```sh
"$ORCA_BIN" agent-context --json | node dist/cli.js orca probe
node dist/cli.js orca preview < examples/orca.json
```

The first command checks the local command registry. The [synthetic example](../examples/orca.json) is deliberately expired. Expect exit 2 and single-agent mode. Neither command starts work. The matching offline test uses time 150 and a simulated worker.

For an authorized read-only check, use an existing local runtime, a dedicated coordinator run and a pre-created ready task. Use a separate non-main worktree with reviewed contents. Do not attach a production checkout just to test the adapter. Set ORCA_PROFILE to the canonical private Orca profile directory and ASSIGNMENT to a private [input file](../contracts/orca.v1.json).

```sh
node dist/cli.js orca inspect "$ORCA_BIN" "$ORCA_PROFILE" < "$ASSIGNMENT"
```

The controller builds this input from independently reviewed facts.

- The batch uses host orca, an eligible specialist from the supported clients and the frozen [evaluation inventory](../contracts/delegation.v1.json). Use every affected profile. Missing cases, expired evidence and ties keep a single agent. A successful read-only trial and higher threshold are required for scoped changes.
- The target pins the local runtime ID and version, repository ID, worktree instance ID, full commit, Orca run ID, coordinator handle and generation, task ID and specification digest. Use orcaSpecification on the reviewed full Orca task row. This includes title, display name, parent and dependencies. Keep raw task rows private. The OTS run digest is a one-use handoff identifier separate from the Orca run ID.
- Inspect reads the current task, checkout and enabled agent IDs from the local runtime. A match verifies metadata only. The controller must independently verify the actual working tree, changed files, permissions, effective model, isolation and current cost reservation. An installed agent may use a custom executable. A worktree alone cannot enforce read-only access.

## Controller integration

Import orcaPreview, inspectOrca and openOrca from dist/index.js. Plain CLI input has no start or stop operation. An authenticated controller holds the authority and runs the adapter outside worker access. Bind one private directory with mode 0700 outside Git to all processes and restarts for that controller. Never switch directories to retry.

1. Review the preview binding and the exact policy, evidence and selected level. Use a trusted Unix clock. Obtain a separate scoped consent and budget reservation. The approved envelope contains binding and the existing [delegation grant](automation.md#scoped-delegation).
2. Open the adapter with the private directory, a trusted executable and dataRoot pair, and an OrcaAuthority implementation. Its synchronous verify callback rechecks the assignment, active grant, model revision, budget and revocation before dispatch. Its isolation callback must attest the same binding, enforced level and independently resolved profile set. Deny by default if a controller cannot fence file writes, network, further delegation, credentials, spending and time. Keep that fence active throughout the worker lifetime. The callback must not infer isolation from the input.
3. Call start once. It claims the run, consent, reservation, Orca task and worktree in SQLite before worker-start. It targets the existing task by ID on the local runtime, with no inline prompt, terminal reuse, new checkout, setup command or remote fallback. Supply a trusted control callback for each inspection, recovery or stop. Return true only for the current exact action.
4. The controller's attest callback independently verifies each full response against the bound task, dispatch, effective launch and observed worker lifecycle. Return only binding, dispatch, run, task, a fresh receipt digest, state and exitConfirmed. States are running, succeeded, failed and stopped. Never derive authority from worker text or from a successful CLI exit. A task result is distinct from proof the worker exited. Independent exit evidence must cover helpers before reusing a worktree.
5. On an unknown start use supervise with reconcile and a verified original request UUID. A missing or pending request keeps the claim locked. Never retry the start. Use inspect for a known dispatch. On regression or revocation the controller must immediately revoke sandbox access and request stop for that dispatch. Inspect an uncertain stop instead of repeating it. Missing identity, uncertain exit or incompatible runtime requires private operator reconciliation. Close the journal after use.

A running result only confirms a verified handoff. Recheck every change through the ordinary review, product tests and required CI. The adapter grants no merge, publication or infrastructure rights. The [regressions](../tests/orca.test.mjs) use synthetic receipts across all profiles. Live provider behavior and independent release review remain separate.
