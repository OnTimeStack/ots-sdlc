# Distribution guide

## OTS SDLC

**Short description**
Plan product work, review changes and check software delivery evidence using five shared skills.

**Who can use it**
Product teams and developers can start with a fictional scope, define acceptance criteria and examine failures before release. The free MIT-licensed core runs locally. A host subscription, model usage or CI runner may incur separate charges.

**Try these prompts after installing the skills**

```text
Discover a room booking product and identify missing acceptance criteria. Show the measured scope before asking for a price.
```

```text
Review this change for concurrency defects and missing tests. Separate evidence from hypotheses.
```

```text
Check whether this delivery can be reversed if double bookings increase. Identify missing signals.
```

## Channel capabilities

| Channel | Package for evaluation | Boundary |
| --- | --- | --- |
| GitHub | Source archive, compiled npm package and checksums | Authenticate each archive independently. Only use a reviewed immutable action revision |
| Claude Code | Claude directory ZIP or local catalog | Five skills. The local manual catalog also declares MCP |
| Codex | Desktop package with local MCP from the first submission | Confirm publisher identity and local MCP partner access before upload |
| Grok Build | Native plugin directory and catalog | Verify the isolated editor install and reviewed public repository link before submission |
| OpenCode | Project skills and native runtime from the core | Verify the installed server plugin separately from skill discovery |
| Antigravity | Antigravity directory ZIP or local folder | Five skills and a manual review rule. Confirm server connectivity separately |

The [mark](mark.svg) is the source artwork. The Claude package uses an equivalent [512 px PNG](mark.png). Validate that build with `claude plugin validate "$parent/catalog/plugins/claude" --profile directory --strict` before any upload. Its ring represents the delivery cycle and its check represents a verified observation. Keep the mark distinct from vendor endorsement. Verify display and contrast in each submission preview.

The Claude, Antigravity and Grok Build listing packages contain guidance only. The Codex desktop candidate includes an executable local MCP server. Never upload a generated manual profile, local paths, prompts, traces or company context. Use the [verification table](../README.md#harnesses-and-evals) for evidence. Avoid claims of live enforcement, guaranteed savings or unconfirmed listings.

## Roadmap and release criteria

| Stage | Evidence required |
| --- | --- |
| Private qualification | Independent decisions on the same source, packages and rights. Confirm reporting, ownership and recovery |
| Public beta | Clean root history, reviewed author metadata, CI on the exact revision, authenticated downloads and a verified support path |
| Stable | Beta observations, resolved blocking defects, fresh controls, tested upgrades and separately approved release |
| Marketplace | Per-channel eligibility, listing materials, live host tests, submission, approval and a clean public installation |

See [release controls](release.md), [privacy](../PRIVACY.md), [reporting](../SECURITY.md) and [license](../LICENSE).

## Build the listing candidates

Run these commands from a clean trusted source build after the [source setup](start.md#run-locally). The build requires the locked development dependencies, including esbuild. Use a new private destination.

```sh
parent="$(mktemp -d)"
parent="$(cd "$parent" && pwd -P)"
node scripts/marketplace.mjs build "$parent/catalog"
node scripts/marketplace.mjs check "$parent/catalog"
```

The checker rebuilds the server, compares every path and byte and probes trusted bytes in a fresh directory. It never launches a command from the proposed package. Package each child of `catalog/plugins` separately with hidden manifest directories included. Keep catalog files outside individual ZIPs. Compare each archive with the checked tree and independently authenticate its digest. Never mix these builds with the manual installation, a previous candidate or the advisory directory format checked by `inspectBundle`.

- [Codex desktop](https://developers.openai.com/plugins/deploy/desktop-only) includes a bundled stdio server and Zod license. Node 24.21.0 or later in the 24 series must be on a trusted PATH. Confirm the submitting organization has local MCP access. Follow the desktop portal instructions, including the local server even if the portal labels the entry Skills only. Never submit the advisory edition as a fallback. Confirm the private support route and identity before upload.
- [Grok Build](https://docs.grok.com/build/agents-window/reference/plugins) uses the native `.cursor-plugin/plugin.json` format. Keep `plugins/grok` and the matching `.cursor-plugin/marketplace.json` together for a repository catalog. The submission route requires an accessible reviewed repository. The checked-in Grok catalog is generated from the shared skills. The source verification rejects changes to its files that are absent from the generator. A local ZIP alone does not satisfy the repository requirement.
- Use [Claude directory management](https://claude.ai/directory/manage) and the [Antigravity marketplace guidance](https://antigravity.google/docs/marketplace/) for separate submissions after review.

Test in disposable profiles before installation. Confirm the expected plugin version, publisher, five roles and removal. On Codex also verify the server command, installed working directory, four read-only tools and removal of the registration. If a check fails, stop submission and restore the previous verified installation. A local check does not establish agent routing, publication or approval.
