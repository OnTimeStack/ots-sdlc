# Install and try OTS SDLC

The Claude Directory plugin provides five skills for guided work in your editor. It includes no MCP server or automatic checks. You can try the [discovery step](../README.md#1-discover) without opening a project, building the core or starting a server. To use the school example directly, open [Media Mask](https://ontimestack.github.io/media-mask/) with synthetic media.

## Install in Claude Code

Open [OTS SDLC in the official Claude Directory](https://claude.ai/customize/plugins/id/1d506b6e-a46a-4011-85bc-e9aaf44c185a%40anthropic-plugin-directory?via=directory) and select **Add**, or run this in your terminal with Claude Code installed:

```sh
claude plugin install ots-sdlc@anthropic-plugin-directory
```

Run `claude plugin list` to confirm that `ots-sdlc@anthropic-plugin-directory` is enabled. If the plugin is missing from your local catalog, run `claude plugin marketplace update anthropic-plugin-directory` and retry the install.

Start a new session. This command describes the five skills. It does not verify permissions or test a server.

```text
/ots-sdlc:status
```

### Claude plugin support and privacy

See the [plugin guide](../plugins/claude/README.md) for examples and permissions. Contact OnTimeStack through [GitHub Issues](https://github.com/OnTimeStack/ots-sdlc/issues) for public support. Report vulnerabilities through [private reporting](https://github.com/OnTimeStack/ots-sdlc/security/advisories/new). Read the [privacy policy](https://github.com/OnTimeStack/ots-sdlc/blob/main/PRIVACY.md) before sharing project data.

## Try your first request

Try this planning prompt based on the Media Mask case. The reply will vary.

```text
We need to show a parent a photo of a school incident. Only children
approved by the school should be visible. What should we try first?
Ask one question at a time.
Do not create files or run tools yet.
```

Look for a question about the audience or who may appear. If the editor misses the skill, mention OTS SDLC or choose `ots-discover` in the skill picker. [Continue the walkthrough](../README.md#1-discover).

For work on real code, [choose a project](host.md#choose-a-project) and specify the permitted changes. Keep [private context](context.md) outside the public repository. Your editor may send context to its provider.

## Other editors

For local testing, use a disposable profile. The [listing candidates](distribution.md#build-the-listing-candidates) use the same five skills. A local build does not establish marketplace availability.

| Editor | Package | Local guide |
| --- | --- | --- |
| Codex | Desktop candidate with a bundled local MCP server | [Desktop setup](host.md#codex-desktop) |
| Antigravity | Guidance and a manual review rule | [Isolated installation](host.md#disposable-installation) |
| Grok Build | Guidance in a native plugin | [Plugin setup](host.md#grok-build) |
| Zed | Project skills, optional MCP and ACP forwarding checks | [Zed setup](#zed-compatibility) |
| Delta | Shared project skills and local Git checks | [Delta setup](#delta-compatibility) |

For optional supervised delegation, see [Orca setup and local checks](orca.md). Orca runs a selected specialist under host controls. It does not add a fifth marketplace package.

## Zed compatibility

Use the [native Zed Agent](https://zed.dev/docs/ai/agents) with five project skills and optional local MCP. External agents use their own configuration and may receive MCP servers over ACP. This project integration is separate from the four marketplace packages and the live agent qualification matrix.

### Native agent

Start from the selected project with a trusted, built core. Set OTS_HOME to its absolute installation directory. Keep that directory outside untrusted project contents. The following commands inspect the project, install missing skills with explicit permission and verify the resulting files.

```sh
node "$OTS_HOME/scripts/zed.mjs" plan
node "$OTS_HOME/scripts/zed.mjs" install
node "$OTS_HOME/scripts/zed.mjs" check
```

Each [skill](https://zed.dev/docs/ai/skills) occupies a direct child of .agents/skills. The installer shares the role definitions with other clients, refuses linked directories and preserves customized files. Review conflicts manually. For skills-only use, inspect skillsReady. Missing project instructions keep the combined check at exit 2. The [Zed instruction order](https://zed.dev/docs/ai/instructions) can give a rules file or AGENT.md priority over AGENTS.md. Resolve the reported shadowing with the owner. The check only verifies local layout and precedence. Keep the engineering setup and CI checks in place.

After reviewing and trusting the project, verify the five roles in the skills picker. Try the planning request above in a new Zed Agent thread. In a Dev Container, run setup where the agent can reach the selected project and runtime.

### Optional tools and external agents

```sh
node "$OTS_HOME/scripts/zed.mjs" settings
node "$OTS_HOME/scripts/zed.mjs" probe
```

The first command prints a [Zed context server fragment](https://zed.dev/docs/ai/mcp) with absolute local paths. Keep it private. Merge only the reviewed entry into user settings if desired. Neither command changes settings. The probe launches this package's own stdio server, checks the read-only tools and exercises a synthetic evaluation. Check the server indicator and the four tools inside the editor separately.

Zed owns the [external ACP session](https://zed.dev/docs/ai/external-agents). Choose a supported external agent and verify the agent's own instructions and permissions. Use a single MCP registration. A forwarded server and a second registration inside the same agent can duplicate tools. Missing or ambiguous forwarding leaves tool compatibility unverified. Continue with skills only if the agent actually loaded them.

```sh
node "$OTS_HOME/scripts/zed.mjs" acp-example | node "$OTS_HOME/scripts/zed.mjs" acp-check
```

This is an offline contract rehearsal. For a real check supply a locally minimized observation of negotiated protocol version 1, the [session creation request](https://agentclientprotocol.com/protocol/session-setup) projected to the current project and this server, the observed OTS tool names and whether another native registration exists. Strip unrelated servers, prompts, credentials, session IDs and private metadata. No agent is launched or authenticated. Verify actual behavior separately. Never commit the example output or treat a passing projection as live evidence.

### Verify the Zed integration without a model

Use one reviewed synthetic project in a disposable Zed profile. After the local skill check passes, run this from that project.

    node "$OTS_HOME/scripts/zed-rehearsal.mjs" settings

Use the printed fragment only in that temporary profile. It includes absolute paths and a local ACP test peer. Restart the profile if needed. Do not replace personal settings or enable additional servers for this test.

1. In the native agent composer type `/ots` without submitting. Confirm all five project skills and the correct project rules. In Profiles → Write → Configure MCP Tools check that ots_status, ots_route, ots_review and ots_check appear once under ots-sdlc.
2. From the new thread menu select **OTS local verification** twice in separate threads. Each must independently report success without a prompt. The peer checks the selected directory, skill files, instruction precedence and exact forwarded server, then probes the trusted local package with synthetic data. It rejects other commands, prompts, duplicate registrations and changed settings. A blank thread or startup error is a failed check.
3. Close the temporary profile. Keep only the observed versions, counts and outcomes in a private report. This verifies the editor connection. Model behavior, provider permissions and release approval require separate evidence.

## Delta compatibility

Delta and Zed use the same five [project skills](https://delta.dev/docs/agents/skills) across every supported stack. Delta can use the guidance without a marketplace plugin. Keep the core, tests and CI in the project workflow. A skill alone cannot enforce policy.

Start in a reviewed local checkout **before** connecting it to Delta. Keep private context outside the checkout. Review sync, permissions, dependencies, project scripts and linked files with the owner before attaching a project. Get separate approval for any upload, runner or remote service. These commands never open Delta, sync, stage, commit or start scripts. Set OTS_HOME to the trusted RC12 package directory.

    node "$OTS_HOME/scripts/delta.mjs" plan
    node "$OTS_HOME/scripts/delta.mjs" install
    node "$OTS_HOME/scripts/delta.mjs" check
    node "$OTS_HOME/scripts/delta.mjs" check-head

- Plan inspects local files. Install writes only missing skills under .agents/skills after checking for conflicts. Skip installation if Zed already prepared them. Both preserve custom files. Review unrecognized metadata manually. Only simple, unambiguous skill names are accepted.
- Check verifies the local skill content and active root AGENTS.md. A nonempty AGENT.md wins in Delta. Review personal and [folder rules](https://delta.dev/docs/configuration/settings) separately. A nested skill or a [Delta override](https://delta.dev/docs/configuration/project-setup) can shadow a shared role by its declared name. Check reviewWorkspaceHooks for prepare, setup or linked files. Inspect their contents separately.
- Check-head also requires the six files to match the current local Git commit. Staging alone is insufficient. Changes to tracked setup hooks or linked-file lists also require review. Ignored or missing skills cannot establish checkout equivalence. Git with offline tree inspection is required. An unavailable check exits 2. Recheck in the actual target checkout after an authorized commit. This does not prove synchronization, hook safety or agent behavior.

After approved setup, inspect the Skills list in a new thread and verify the project source of each role. [Delta MCP](https://delta.dev/docs/agents/mcp) requires a remote HTTPS endpoint. Local stdio forwarding is unavailable. This adapter provisions no endpoint and never exposes your local server. Continue with project skills and the trusted local CLI. Keep any future remote integration subject to separate data and access review.

## Optional MCP tools

**When do I need MCP?** Only when you want a compatible editor to call the local OTS SDLC tools through the Model Context Protocol (MCP). For example, the assistant can discuss a privacy test in chat. With MCP it can also send sanitized test counts to the core and return a repeatable verdict.

Each user runs the server locally through a compatible plugin or [manual profile](host.md#p19--local-plugin-profiles). The publisher does not host it. Request the tool explicitly and supply only sanitized evidence. Developers can also evaluate effect counts through the [CLI](start.md#run-locally) without MCP.

| When | Tool | What it returns |
| --- | --- | --- |
| Setup | `ots_status` | Version, capabilities and limits |
| Discovery or planning | `ots_route` | A workflow name for an intent, such as `plan` → `specification`. No task starts. |
| Review | `ots_review` | Coverage, defect areas and hypothesis count for a [supplied snapshot](../contracts/review.v1.json). No repository scan. |
| Delivery | `ots_check` | An [evaluation](../README.md#harnesses-and-evals) of expected and independently observed effects. No release approval. |

The tools cannot run shell commands, access private memory or write files. Your editor controls project access and execution.

## Further setup

A trusted host can verify [signed changes](ci.md). Signed tasks default to independent human review. A signed waiver applies to one task and preserves technical checks.

## Remove the Claude Code plugin

For a user-scope installation from the official directory, run the following in your terminal. The first command preserves local plugin data. Confirm the plugin is absent from the list, then start a new session.

```sh
claude plugin uninstall ots-sdlc@anthropic-plugin-directory --keep-data
claude plugin list
```

For a project or local installation, specify the original scope with `--scope project` or `--scope local` when uninstalling. For a disposable catalog, follow the [local profile instructions](host.md#disposable-installation).

[Troubleshooting](start.md#troubleshooting) · [Core package removal](release.md#editions) · [Offline CLI tour](start.md#run-locally)
