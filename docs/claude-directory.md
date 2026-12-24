# OTS SDLC

Plan, implement and review a software change with five skills. Start with a product outcome, then use the resulting acceptance criteria to check the work.

## Try a room booking example

Once installed, ask Claude to scope a room booking feature for two coordinators. In Claude Code, try `/ots-sdlc:ots-discover` followed by your request. Keep payment processing out of scope. Ask for missing information before estimating cost.

- **ots-discover** identifies users, scope and unknowns.
- **ots-plan** turns requirements into observable tests.
- **ots-implement** guides work within the approved scope.
- **ots-review** challenges assumptions. Ask what happens if both coordinators book the same room at once.
- **ots-deliver** separates observed checks from pending release evidence.

## Permissions and data

This package supplies instructions and a status command. It bundles no MCP server, automatic hooks or background services. It does not fetch data or send telemetry on its own. Claude processes the context you provide and may use tools available in your session with their configured permissions. Use synthetic examples and remove secrets and personal data. Optional project generation requires a separately installed trusted OTS SDLC CLI. Guidance alone cannot authorize or enforce a release.

MIT licensed. Host usage charges may apply.

For a generated local catalog, register its directory first, then run `/plugin install ots-sdlc@ots-local` in Claude Code.

## Support

Contact OnTimeStack via [GitHub Issues](https://github.com/OnTimeStack/ots-sdlc/issues). Use [private reporting](https://github.com/OnTimeStack/ots-sdlc/security/advisories/new) for vulnerabilities.
