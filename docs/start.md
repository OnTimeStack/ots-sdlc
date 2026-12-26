# Your first booking project

A coordinator needs to reserve a community room. Two people can see the same available slot. Only one may receive a confirmation. The [sample brief](../examples/discovery.json) and [function inventory](../examples/sizing.json) use fictional organizations. You can follow this walkthrough without an account, an agent or private context.

## Run locally

This optional setup is for contributors and CLI users. The plugin skills work without it. From a clean source checkout, use Git, Node 24.21.0 and npm 11.19.0 or open the [contributor Dev Container](dev-container.md).

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
```

## Project layout

| Location | Responsibility |
| --- | --- |
| `src/domain/` | Decision rules, evidence and schemas |
| `src/application/` | Workflows and use cases |
| `src/adapters/` | Local storage, project inspection and host integrations |
| `src/cli.ts` and `src/index.ts` | Command line and public library entry points |
| `scripts/` and `plugins/` | Build checks, packaging and generated editor guidance |
| `contracts/`, `examples/` and `tests/` | Versioned interfaces, synthetic inputs and executable checks |

## Try the core

From the built source or the installed package directory, run the tour and individual examples.

```sh
node scripts/tour.mjs
node dist/cli.js measure < examples/sizing.json
node dist/cli.js check < examples/refusal.json
```

## Verify the source checkout

With development dependencies installed, use Python 3.9+ and Clang or GCC with C++17 headers. To check the [hybrid MQL5 fixture](conformance.md#hybrid-mql5-probe) separately, run the standard library tests from the built checkout.

```sh
python3 -m unittest discover -s tests -p test_mql5.py
```

Run the full suite, including the Python tests, before delivery.

```sh
npm run verify
```

The tour calls the actual CLI in child processes. It changes synthetic inputs in memory. A successful tour exits zero after verifying all expected outcomes, including the negative cases.

| Observation | Check exit | What to do |
| --- | --- | --- |
| Budget refusal with no effect | 0 | Keep the matching observation |
| Refusal with an unexpected reservation | 1 | Block promotion and investigate where the resource was reserved |
| Evidence belongs to another revision | 2 | Collect a fresh observation against the current plan |

A budget reservation in this check is a resource commitment. It is distinct from a customer's room reservation. For a booking-specific failure, try the [interactive room example](../examples/journey.html) locally. The [review guide](review.md) explains how to separate a reproduced defect from an assumption.

## From discovery to delivery

1. **Discover.** Ask who can reserve a room, how a conflict is handled and what counts as a confirmation. Track the share of requests completed without staff help. Track double bookings separately so a conversion improvement cannot hide a safety failure.
2. **Design.** Link the existing component catalog first. For a compatible web stack, propose Storybook if none exists. Use an on-device catalog for native components or Widgetbook for Flutter when appropriate. Capture available, pending, confirmed and conflict states. Include keyboard navigation and screen reader feedback.
3. **Measure.** The reviewed input, inquiry and logical data total 13 FP. Reminders remain outside scope. A function point measures functional size as a square metre measures area. Ask the supplier for the price per point and currency after showing the count. Leave the proposal unpriced if the supplier defers. Revisit the rate on request. Use historical team effort per point and capacity for timing.
4. **Propose.** Use [discovery drafts](discovery.md) with the supplier's approved name, mark and color. Keep margins and private notes separate from customer fields. Revisit price and approval after a change to scope. Generating a document does not send it.
5. **Plan and implement.** Given two requests for one slot, when both try to confirm, then exactly one booking persists. Test the losing request and a retry after a lost response. Bind the test and permitted paths to this revision.
6. **Review.** Challenge an apparently successful response with a failed write. Capture the observed persisted count. Report a reproducible finding separately from alternative designs. A signed task skip leaves these checks in place.
7. **Deliver.** Require native tests, separate CI evidence and a recovery plan. A local pass cannot approve a release. Recheck the booking metric and safety signal after any separately authorized rollout.

## Adopt in an existing repository

Start in a disposable copy with synthetic inputs. Record the existing test commands and hooks. Run the [runtime diagnostic](host.md#p21--compatibility-evidence) before enrolling an editor. Review inherited failures separately from the proposed change. Keep native verification and existing hooks active. Keep company context in a separate private location using the [context guide](context.md). The optional [signed change verifier](ci.md) needs a trusted signer.

## Troubleshooting

| Symptom | Next check |
| --- | --- |
| Missing dist files | Build from source, or use the compiled package |
| Offline installation reports a missing cache entry | Obtain the locked dependencies from a trusted source on a connected machine |
| Exit 2 from check | Check for invalid JSON, stale bindings or incomplete observations. Invalid input produces no verdict |
| Plugin visible but tools missing | Check the edition. Manual profiles configure a local MCP server. The Codex desktop listing candidate bundles one. Guidance-only packages have no server. Verify the runtime path, restart the host and inspect its tool list |
| Conflicting plugin name | Keep the existing registration. Test in a fresh host profile |
| Unable to verify a signed change | Check full ancestry, repository ID, verified key, task pairs and inventory. Keep the check blocked |

## Remove or roll back

The source tour does not register a host. Discard its disposable directory when finished. For npm installations follow [removal instructions](release.md). For a manual profile unregister the plugin first and keep the previous version available until its replacement is verified. Never delete a private context store during plugin cleanup.
