# OTS SDLC

Use five Claude Code skills to turn a product request into acceptance criteria, guide an authorized change, challenge defects and assess delivery evidence. The status command describes the available workflows.

## Choose your scope

No folder binding is required. Mention a skill by name or invoke its command with a sanitized example. For project work, select the project in Claude Code and specify the permitted scope. Selecting a folder alone grants no permission to edit it. This plugin stores no project selection.

## Try a room booking example

These requests work with the synthetic facts in each prompt. No separate account or service is needed.

- `/ots-sdlc:ots-discover Two coordinators share one room. Define the smallest outcome and identify open questions. Exclude payments.`
- `/ots-sdlc:ots-plan Only one reservation is allowed per room and time. Give acceptance tests for duplicates and valid alternatives.`
- `/ots-sdlc:ots-implement Outline a failing test and a minimal fix for a function that always appends a booking. Show the example in chat only.`
- `/ots-sdlc:ots-review Two simultaneous requests both check availability before either saves. Identify the race and propose a regression test.`
- `/ots-sdlc:ots-deliver Tests passed but rollback is untested. Summarize the evidence and remaining release risks.`

## Permissions and data

This directory edition contains instructions only. It has no server, hooks, telemetry or automatic enforcement. It needs no additional software to explain a workflow. Claude processes the supplied context. Use synthetic or sanitized examples. Project edits and tests require a specific user request and the host's permissions. The plugin cannot approve work or release a product.

## Troubleshooting and support

Use `/ots-sdlc:status` to see the workflows. If a command is missing, check that OTS SDLC is enabled in the current Claude Code profile. If project access is unavailable, request a plan or review using a synthetic example in chat.

Contact OnTimeStack via [GitHub Issues](https://github.com/OnTimeStack/ots-sdlc/issues). Use [private reporting](https://github.com/OnTimeStack/ots-sdlc/security/advisories/new) for vulnerabilities. See the [privacy policy](https://github.com/OnTimeStack/ots-sdlc/blob/main/PRIVACY.md).

MIT licensed. Host usage charges may apply.
