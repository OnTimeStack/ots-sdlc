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
| OpenCode | Native specialist plugin, model selection, shared skills and optional local MCP | [OpenCode setup](#opencode-compatibility) |

For independent review and browser collection, see the [private supervisor](supervisor.md). The supported clients are Codex, Claude Code, Antigravity, Grok Build and OpenCode.

## OpenCode compatibility

OpenCode uses five [project skills](https://opencode.ai/docs/skills/) under `.agents/skills`. Keep the [project instructions](https://opencode.ai/docs/instructions/) in AGENTS.md. Review personal, ancestor and nested instructions separately. Run these commands in the selected checkout with OTS_HOME set to the trusted package directory.

    node "$OTS_HOME/scripts/opencode.mjs" plan
    node "$OTS_HOME/scripts/opencode.mjs" install
    node "$OTS_HOME/scripts/opencode.mjs" check
    node "$OTS_HOME/scripts/opencode.mjs" check-head

Plan checks the selected root. Install adds only missing files and preserves existing customizations. Skip installation if the shared skills are current. The check requires the five exact skills and a nonempty AGENTS.md. It checks for conflicting role names, flat files and directory IDs under .agents, .claude and .opencode. Review unfamiliar metadata and links before continuing. Review local configuration separately when reviewConfiguration is true. Project configuration may add instructions, plugins, skill sources and commands. Check-head also compares the six required files, tracked skill Markdown and recognized project configuration files with local Git HEAD. Staged changes alone cannot establish checkout equivalence.

### Native plugin and optional local server

Choose the [MCP settings](https://opencode.ai/docs/mcp-servers/) for the installed major version. The first command prints an OpenCode 1.x fragment. The second prints the native OpenCode 2.6 fragment with plugins, agents and mcp.servers. Both contain private absolute paths. The probe checks the four advertised tools and runs a synthetic evaluation over local stdio. These commands leave the editor configuration untouched.

    node "$OTS_HOME/scripts/opencode.mjs" settings
    node "$OTS_HOME/scripts/opencode.mjs" settings-v2
    node "$OTS_HOME/scripts/opencode.mjs" probe

If desired, merge only the matching entry into a reviewed configuration. In an isolated profile and trusted synthetic project, check the five role sources and the ots-sdlc connection. On OpenCode 1.x, inspect `opencode --pure debug skill` and `opencode --pure mcp list`. On OpenCode 2.x use `opencode api skill.list --param 'location[directory]'="$PWD"` and `opencode api mcp.list --param 'location[directory]'="$PWD"` in the same session. Allow the local service to finish loading before checking. Keep diagnostic output private. The local checks establish installation and connectivity only. A governed task still needs the [independent supervisor](supervisor.md), current verification and all specialist evidence.

### Specialist model selection

On OpenCode 2.6.7, merge the generated `plugins` entry and `agents` map into a trusted local `opencode.json`. Preserve any existing settings and resolve name conflicts before enabling the [server plugin](https://opencode.ai/docs/build/plugins/). Use the absolute installed package path. Leave private paths out of Git. Keep MCP separately if needed. Reload the workspace and check both registries.

    opencode api plugin.list --param 'location[directory]'="$PWD"
    opencode api agent.list --param 'location[directory]'="$PWD"

Look for an active `ots-sdlc` server and 25 subagents spanning discovery, planning and review. For example, delegate a sanitized documentation check to `@ots-review-documentation`. The specialist receives a narrow brief with tool permissions denied. The plugin handles model resolution when OpenCode invokes a specialist. Routing alone does not initiate inference. An explicitly granted [native exercise](supervisor.md#native-opencode-sessions) can create and prompt specialist sessions, consuming provider quota and retaining [local state](continuity.md). Check the budget, provider and retention policy first. The plugin cannot sign supervisor evidence. Version 1 keeps the skills and MCP integration. Remove the generated agents and plugin entry to disable the native integration.

Use `ots_model_plan` with the agent, provider and current model IDs to preview a decision. For example, pass `{"agent":"ots-review-documentation","provider":"lab","current":"large"}`. The tool summarizes every provider in the current OpenCode catalog before showing up to twelve same-provider choices and estimated USD per request. The catalog preference ranks comparable results across providers. It is advisory and can include models outside the current privacy tier. The separate request decision applies the original provider and its authorization boundaries. It reads catalog metadata without retaining prompts or emitting provider settings. Enabled, active chat models must have tools, text input and output, enough context and any required image capability. Availability in the catalog does not establish a working connection. The experimental request resolver keeps the provider and session default intact. A model set on the agent or a nondefault variant keeps the explicit selection.

Use `ots_model_catalog` with `{"agent":"ots-review-documentation","provider":"*","offset":0}` for the first 20 entries. Follow `next` until null or substitute one provider ID to filter. A qualified ID includes the provider, even for aliases beginning with `~`. A model exposed through two accounts has separate catalog entries, rates and limits. Providers are discovered at runtime. The tool distinguishes inactive, duplicate, incompatible, missing tool and unknown output cases. If the host reports a zero output limit, a private `limits` map may supply a verified positive `output` and UTC `verifiedAt` per qualified ID for 30 days. Refresh that evidence when an alias changes.

#### Public quality evidence

Quality comes exclusively from [public tables](../plugins/opencode/benchmarks.js). A result estimates performance on a published task. It cannot certify an accessibility audit, a deployment, a specific provider, a confidential variant or a reasoning setting. The plugin does not run evaluations, accept private grades, exchange data with OTS Benchmark or send usage reports. The normalized comparison groups separate collection from selection.

| Task or specialist | Public metric |
| --- | --- |
| Product, documentation and internationalization | LiveBench research |
| Architecture and technology | LiveBench reasoning |
| Engineering, QA and security | LiveBench coding |
| UX and accessibility | LiveBench browser interaction |
| Design system | LiveBench design (document design) |
| Integration and agent guidance | LiveBench long_agentic |
| Platform | Terminal-Bench terminal, falling back to LiveBench long_agentic if the table is unavailable |
| Issue repair | SWE-bench bugfix, also used for default coding roles if the coding table is unavailable |
| Data analysis | LiveBench data_analysis |

These are role defaults. Override the metric with `benchmark` in an agent or session profile for a specific task. An explicit metric never falls back. Use the specialist session ID. The resolver does not inspect prompts.

- [LiveBench 20261216](https://livebench.ai/data/20261216/table.csv) by LiveBench, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The adapter selects columns and maps identifiers, retaining the published scores. See [run notes](https://livebench.ai/data/20261216/notes.json) for reasoning settings and exceptions.
- [Terminal-Bench 4.1](https://www.tbench.ai/?version=4.1) uses accuracy at maximum effort. Compare Codex and Claude Code runs in separate groups. A terminal score includes the evaluation agent. The default group is `Claude Code max`, which covers confidential models. Set `terminalAgent` to `Codex max` to select the other group.
- [SWE-bench Verified](https://www.swebench.com/) uses percent resolved from the [public results](https://raw.githubusercontent.com/SWE-bench/swe-bench.github.io/master/data/leaderboards.json) with mini-SWE-agent 2.0.0 at high effort with one attempt.

Inspect `benchmark` in the catalog summary for source URL, release, metric, evaluation setting, retrieval time and SHA-256. Each scored entry shows its published model ID. Only [reviewed mappings](../plugins/opencode/identities.js) receive a score. Different access tiers may share base model evidence. Unknown names and remapped aliases remain unscored. Never average across tables or assign zero for missing data. An unscored session default can still initiate a scored specialist. The task determines the comparison group independently of the session model.

The parent session keeps its host model. It can request specialists. The OpenCode plugin applies the routing policy when requests arrive. The independent supervisor checks execution evidence separately. Changing the default model is unnecessary.

In `ots_model_plan`, `recommended` identifies the same-provider preference before authorization. The selector ranks the permitted, scored destinations separately. Inspect `selected` for the actual same-provider choice and `executable` for the number of options. A stronger candidate without a grant cannot veto a permitted alternative. An unscored default never enters the ranking. With no suitable destination, `blocked` is true and the plugin stops the automatic specialist HTTP request. Explicit model pins remain in effect. Hosts without the native HTTP hook cannot establish this transport guarantee.

Use a regular owner-only file at `~/.config/ots-sdlc/opencode-models.json` with mode 0600. For example, this profile requests public updates and selects issue repair for QA.

```json
{
  "version": 1,
  "publicRefresh": true,
  "agents": {
    "ots-review-qa": { "benchmark": "bugfix", "input": 16000, "output": 4000 }
  }
}
```

On plugin initialization, `publicRefresh` allows anonymous downloads from the three fixed URLs when the last successful fetch is at least one day old. To populate the cache manually from the package root, run `node plugins/opencode/refresh.js`. Public requests contain no prompts, catalog IDs, account data or credentials. Cache files live in `~/.local/share/ots-sdlc/public-benchmarks`. Each source fails independently. A failed update retains the previous valid copy for up to 30 days from retrieval. Retrieval does not change the release date. New releases and model mappings require review.

The [selector](../plugins/opencode/router.js) ranks published scores on one published 0–100 scale per decision. Ordinary tasks allow a two-point margin from the best. Security, architecture, platform, integration and tasks marked `critical` allow exact ties only. These margins are routing policy. Default input and output estimates are 16000 and 4000 tokens, doubled for critical tasks. A session profile can set estimates, require images with `vision` or raise the risk level.

For comparable results, multiply each token estimate by the corresponding catalog rate per million and add both costs. For context tiers the estimate uses the highest applicable rate pair through the combined token bound. The catalog also lists cache rates where available. Unknown or zero-total estimates disable the price tie breaker. For example, OpenAI or Claude Agent connections with empty price lists show account pricing. Use the actual [OpenCode provider](https://opencode.ai/docs/providers/) agreement and remaining allowance. Neither a subscription nor a zero list price proves that another request is covered. These estimates exclude caching, retries and account discounts. Metered models normally receive recommendations only. A private OpenRouter profile can select a less expensive confidential model for an existing authorized request under the conditions below. Keep the existing cost authorization and reservation process for every paid execution.

Omit `portfolio`, `delegation`, `unmetered`, `teeRouting` and `freeRouting` for advice only. Use the unmetered list exclusively for a trusted, independently verified local service without charges, quotas or forwarding. Both model IDs must match the local OpenAI-compatible adapter, its exact loopback endpoint and the owner's list, verified within 30 days. The target must preserve modalities and capacity. A local address alone cannot prove that a server has no upstream charges. Use only reviewed provider settings and plugins. The resolver preserves billing permissions and the main session model.

#### Cross-provider delegation

For a new native subagent, the plugin can apply a provider change before OpenCode creates the child. It respects the parent model, agent pins, explicit tool models, nondefault variants, existing sessions and native permissions. Conflicting concurrent pins block automatic resolution. Free sessions stay in their original tier. Confidential sessions stay in that tier unless the owner explicitly allows workspace delegation as described below. The parent session profile controls the initial delegation. The child profile governs later same-provider resolution.

Only configure `delegation` in the private owner file. It requires the exact absolute workspace `directory`, a UTC `verifiedAt` within 30 days and a `routes` array. Each route binds a specialist `agent`, qualified `from` and `to` IDs, destination adapter `package`, exact `endpoint` and catalog `input` and `output` rates per million tokens. Use null for absent account rates and the catalog's full normalized `rates` array for context tiers. A null endpoint is accepted only for supported built-in account adapters. The destination must preserve capacity and modalities. Grant only routes approved for the data involved. Require a public task score for each automatic destination. Use `billing` set to `unmetered` only for an independently verified local loopback destination.

Leave metered routes disabled unless an external controller already reserves and enforces the entire child session, including retries, restarts and additional calls. The plugin cannot enforce a provider budget. Only that controller should issue a `reserved` billing route with the parent `sessionID`, unique `reservationID` of 16 to 96 alphanumeric characters, underscores or hyphens, `funding` of `included` or `cash`, `enforced` set to true, reserved `inputTokens` and `outputTokens` and a UTC `expiresAt` within 15 minutes. It must verify usage, pricing, privacy and any required spending approval first. The plugin claims each reservation once under `~/.local/share/ots-sdlc/delegations` before native permission checks. A denied or failed call does not release the claim. Reconcile it externally. Without a valid grant and claim, selection remains within the original provider.

#### Subscription routing in OpenCode

An optional private `portfolio` opens the approved workspace to other providers for new specialist briefs. It requires the exact absolute `directory`, a UTC `verifiedAt` within 30 days, the qualified parent `from`, `privacy` set to `workspace`, a `providers` array and per-provider `models` arrays for native subscriptions. Enroll roles under `agents`. A role or session with `privacy` set to `confidential` keeps the original boundary. A TEE parent does not give other providers TEE protection. Send only sanitized text approved for the target accounts.

The plugin considers the full native catalog. It compares the original authorized route, included subscriptions and other destinations with valid delegation grants on the same public task metric. It needs no parent score. A new destination needs room for the requested output and at least 120 percent of the estimated input. Included allowance has zero incremental cash cost within the quality band. Unknown prices do not qualify as free. Inspect `portfolio.selected` in `ots_model_plan` for a preview without a claim. Availability can change before dispatch.

The optional macOS controller is an owner-installed copy of `plugins/opencode/allowance.py` under `~/.local/share/ots-sdlc/subscriptions`. Pin its SHA-256 digest in `controllerHash`. Use owner-only permissions for the directory and files. Provision `settings.json` with the matching directory, approved models and SHA-256 account email digests under `accounts`. A private lock, usage cache and persistent ledger are required. Reconcile existing reservations before enabling it. Never reset the ledger to recover capacity.

The controller verifies the native OpenCode login, Codex account and model list or Claude subscription, included usage windows and disabled extra credits. This adapter expects the macOS desktop CLIs and an English Claude usage display with the Sao Paulo time zone. It rechecks identity and can reuse a quota reading for 25 seconds. Missing evidence excludes the account. The local estimate reserves five percentage points for Codex or ten for Claude per started 20,000 input plus output tokens, up to 40,000 total. It adds outstanding reservations to reported use and retains a five-point margin in each window. These estimates are conservative local policy. They cannot predict exact provider consumption or prevent concurrent use outside this controller.

Claims are serialized before dispatch and retained on failure. A failed claim triggers a new choice among remaining providers. Automatic subscription children get one text request with tools and retries disabled. The plugin checks context and sets an output bound before dispatch. The Claude adapter runs outside OpenCode HTTP hooks, so enforcement also depends on the native account having overage disabled. Any additional paid route still requires its own authorization. No fallback grants new spending permission.

#### OpenRouter routing

Keep the private profile outside the checkout. Grant routing only for the exact absolute workspace directory.

For an existing paid request, the optional `teeRouting` object contains `directory`, `verifiedAt` in UTC, the exact `source` model ID and `rates` mapping each permitted model ID to its input and output USD prices per million tokens. Use the IDs without the provider prefix in this object. Both models must use OpenRouter's native adapter, the official endpoint and the `:tee` suffix. A change preserves input modalities and capacity, requires matching prices and cannot increase either token rate. The plugin caps the request at the destination rates, preserves stricter limits and disables fallback. It never starts a paid request or grants a budget. Token volume, cache use and total spend can differ. User action and host authorization for inference remain separate from selection.

The optional `freeRouting` object contains `directory`, `verifiedAt`, an explicit `models` list of OpenRouter IDs ending in `:free`, `dailyLimit` for requests and positive `input` and `output` bounds. Only matching free sessions can switch between those models. Use text-only briefs. Each enrolled specialist request must pass live catalog and account quota checks, including retries. The adapter uses the request credential only at the same official origin to read the key quota. It applies zero price ceilings and disables provider fallback. It conservatively bounds serialized input by bytes, checks the requested output and blocks media and paid extensions. The private UTC journal under `~/.local/share/ots-sdlc/free-routing` counts reservations even if a request fails. It never records prompts, credentials or response content. A stale lock, corrupt journal or unavailable quota blocks the request. Reconcile reservations against the account before manual recovery. Check [provider limits](https://openrouter.ai/docs/api/reference/limits) and [routing settings](https://openrouter.ai/docs/guides/routing/provider-selection) before enabling a profile.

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
