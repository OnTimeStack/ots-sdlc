# Local adapters

Start from the [source setup](start.md#run-locally) or the built manual kit. Inspect the manifest before enabling a plugin. The CLI works without a plugin, network, private memory, model or account.

```sh
node dist/cli.js capabilities
node dist/cli.js check < examples/refusal.json
```

Use `review` with a sanitized [snapshot](../contracts/review.v1.json) on stdin. It returns a summary and exit 2 because human disposition is outstanding. Use `mcp` as a local stdio server with a trusted absolute Node executable and CLI file. Supply a clean environment from the launcher. The adapter never forwards environment variables or runs supplied commands. Initialize JSON-RPC, acknowledge initialization, then list tools. Each newline-delimited request is limited to 65536 bytes. Tools expose status, intent routing, check and review. Calls are synchronous, read-only and short. Disconnect to end a session. Notifications cannot undo completed calls. There is no shell, memory, outbound grant, approval or effect tool.

## Choose a project

A skill can work from a task description alone. Name the skill in your request or invoke it with the host's command picker. Natural language routing depends on the editor. The Claude directory plugin describes its five workflows with `/ots-sdlc:status`. It provides guidance without requiring a separate CLI or MCP connection.

For a project-specific task, open the directory you choose in the editor or explicitly name the target in your request. Scope any optional persistent activation using the host's own project settings. For example, Claude Code offers a user scope for use across projects and a local scope for personal use in one project. Choose the scope yourself in the host. Keep that preference outside distributed plugins. Selecting a directory grants no permissions. Without a clear target the skills can still plan in chat.

For optional CLI operations, the working directory selects the project. Set `PROJECT_DIR` to the absolute directory you choose. The subshell leaves the caller's working directory unchanged. A missing or invalid target stops the preview.

```sh
(cd -- "${PROJECT_DIR:?Choose a project directory}" && ots-sdlc devcontainer)
```

Review the preview before authorizing any file creation. See the [Dev Container guide](dev-container.md) for the separate write operation.

## Disposable installation

Use a new canonical local directory outside version control with an owner-only parent. From the built tree in a disposable profile, generate one edition at a time.

```sh
market="$(mktemp -d)/market"
market="$(cd "$(dirname "$market")" && pwd -P)/market"
node scripts/plugins.mjs manual "$market"
```

Replace `manual` with `directory` for guidance without executable integrations. Manual configuration pins absolute runtime paths. Keep the installed build in place and never publish generated machine-specific files. The optional manual flag `--session-hook` adds a SessionStart protocol probe that emits an empty response. It does not intercept, authorize or log operations. Leave it off unless the host has been validated. Review existing settings and stop on a name conflict.

For Claude Code, use a clean test profile.

```sh
claude plugin validate "$market" --strict --json
claude plugin validate "$market/plugins/claude" --strict --json
claude plugin marketplace add "$market"
claude plugin install ots-sdlc@ots-local
claude plugin list --json
claude plugin uninstall ots-sdlc@ots-local
```

For Codex, use a separate clean test profile.

```sh
codex plugin marketplace add "$market" --json
codex plugin add ots-sdlc@ots-local --json
codex plugin list --json
codex plugin remove ots-sdlc@ots-local --json
```

List again to verify removal. Discard the temporary profile and its marketplace. For [Antigravity CLI](https://antigravity.google/docs/plugins/) use a clean disposable profile and a freshly generated directory edition. Validate the ZIP in the directory containing the archive, then install its extracted contents from the matching local generator.

```sh
agy plugin validate ./ots-sdlc-0.3.0-antigravity-directory.zip --strict --json
agy plugin install "$market/plugins/antigravity"
agy plugin list --json
agy plugin uninstall ots-sdlc
agy plugin list --json
```

The offline check covers local installation and discovery only. Never overwrite an existing installation. Stage an upgrade in another root and profile, verify it, revoke old grants and retain a rollback copy until acceptance. Preserve all user hooks, pipelines and unrelated settings. Generated skills cover discovery, planning, implementation, review and delivery. For example, ask to review a change for regressions. Verify skill selection separately from tool execution.

## Trusted integration

[Protocol 1](../contracts/host.v1.json) requires the exact adapter and core version. Only a trusted embedding can call `connectHost`. Authenticate the actor and version, compute argument and policy digests independently, and retain a stable logical event ID across editor, Git and hook signals. Use a single protected local SQLite directory outside Git for the entire trust domain. Do not run untrusted writers under its owner. The broker stores hashes and bounded receipts. A different action cannot reuse an attempt. The host must enforce deadlines, cancellation, destination scope and grant freshness at the effect boundary and supply actual observations. A digest alone cannot authenticate evidence.

Keep existing vetoes first. Deny wins, unknown or timeout holds, and absent interception is unsupported. A pending result requires trusted read-only reconciliation with the authoritative effect log before retry. Never repeat the effect to recover it. Map pause and resume to [workflow](workflow.md) interruption and a fresh lease after rechecking context. The broker does not grant a lease. Model attribution requires a trusted runtime receipt. Compare prompts, selected skills and available tools separately. [Adapter cases](../tests/host.test.mjs) and [workflow cases](../tests/workflow.test.mjs) use simulations. No host is qualified for enforcement.

References include [Claude Code](https://code.claude.com/docs/en/plugins-reference), [Codex](https://developers.openai.com/plugins/build/plugins), [Antigravity](https://antigravity.google/docs/build-plugins/) and [MCP](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle). Recheck each before distribution.

## P19 · Local plugin profiles

The installed package exposes `ots-sdlc-plugins`. Keep one private installation per version. The shared runtime generates four directory profiles and a fifth set of project skills for OpenCode. OpenCode loads its native plugin separately from the installed core. The manual edition resolves paths on the consumer machine. Never redistribute those resolved paths. The directory edition has no executable integration.

Given an installed package, when generating a fresh manual catalog and running the diagnostic, then the package verifies each expected file and probes the trusted local MCP entry point. Given an altered command, unexpected file, symlink or version mismatch, when checking the profile, then the diagnostic fails without executing the configured command.

Use a fresh private parent outside version control. From a directory containing the independently authenticated tarball and a populated npm cache, run the following.

```sh
root="$(mktemp -d)"
root="$(cd "$root" && pwd -P)"
npm install --prefix "$root/runtime" --offline --ignore-scripts --no-audit --no-fund ./ots-sdlc-0.3.0.tgz
plugins="$root/runtime/node_modules/.bin/ots-sdlc-plugins"
"$plugins" manual "$root/market"
"$plugins" check manual "$root/market"
"$plugins" directory "$root/directory"
"$plugins" check directory "$root/directory"
```

Keep the runtime in place for the life of its profile. For upgrades, repeat in a different parent and check the new catalog before replacing the host registration. Record the previous path. Remove only your own plugin registration, switch the catalog in the host and confirm the new version. Roll back by restoring the old catalog and registration. Run the old diagnostic if available. Keep both installations until the host is verified. Unregister before uninstalling with npm. No command here modifies global host configuration.

The diagnostic checks the default editions without session hooks. It runs an isolated synthetic MCP conversation for the manual edition only. It does not test the agent, the editor or host routing.

## P21 · Compatibility evidence

Given a supported protocol and an initialized session, when the host routes an intent or evaluates a refused request, then preserve the same bounded result as the local interface. Reject duplicate fields, unrepresentable counters and unknown tools. Given an active session, when another client opens, then it must negotiate independently.

Keep CLI installation, MCP protocol behavior, live agent choice and editor interception separate. The compatibility checks run on synthetic data without credentials. An external model observation is never a release receipt. Hosts with missing isolation, unsupported versions or incomplete handoff evidence must remain unqualified.

From a trusted built source tree or the installed package directory run the following checks.

```sh
node scripts/compatibility.mjs
node --test tests/compatibility.test.mjs
```

The first command creates disposable catalogs and checks the installed version, exact profile contents, read-only tool list and synthetic refusal. It emits the operating system, architecture, Node version and edition outcomes. The second exercises four protocol versions, eight intents and transport rejection paths. JSON members must be unique. Numeric inputs for these MCP contracts must use safe integer tokens. Frames use UTF-8 and newline boundaries. Discard malformed frames and do not reuse their identifiers. Unknown protocol versions receive the preferred server version during negotiation.

The manual workflow in `.github/workflows/compatibility.yml` builds a package per runner, logs its SHA-256 and probes that installation. Each observation applies to that package and runner only. Check costs before dispatch. No workflow is automatically triggered by installing the package. The matrix does not install third-party agents or cover WSL.

Verify installation, command discovery and removal in an isolated profile. Test model responses separately. For an unpriced scope, check the functional size analogy, confirmed exclusions, explicit rate per function point and currency, verified productivity and available capacity. Reject invented totals or dates.

## Grok Build

Use the Grok Build Agents Window plugin format. The generator places the native manifest under `plugins/grok/.cursor-plugin` and indexes it at the catalog root. Inspect all five skills before enabling them. Only the manual profile adds a machine-local `mcp.json`. Session hooks and automatic interception are unavailable for this adapter. Confirm installed version, skill selection, routing and removal separately in the editor. Terminal UI compatibility is outside these observations.

## Codex desktop

The [marketplace build](distribution.md#build-the-listing-candidates) configures the server relative to the plugin working directory. Check that the installed client resolves that directory to its own plugin cache. Never run an arbitrary server command from a downloaded configuration. The direct stdio smoke test covers initialization, tool discovery and a synthetic refusal. It does not exercise a hosted model.
