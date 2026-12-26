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
