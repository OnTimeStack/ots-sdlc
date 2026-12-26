# Public beta release

The public beta is distributed through GitHub. The [Claude Code plugin](install.md#install-in-claude-code) is also available through the Claude Directory. There is no supported npm registry installation. Use only a separately authenticated archive and checksum. A checksum delivered alongside an archive detects accidental changes but cannot establish who produced it.

## Editions

| Archive | Contents | How to use |
| --- | --- | --- |
| Source | Clean inputs without Git history or compiled files | Follow the [source setup](start.md#run-locally) with the pinned cache. |
| Core | npm tarball with compiled library, CLI, schemas, synthetic cases and guides | Install in a disposable empty project with verified local Zod 4.6.7, Marked 17.0.6 and TypeScript 5.9.3 tarballs. |
| Manual | Source plus prebuilt core and generator | Use the pinned offline install, then [generate locally](host.md). Do not publish resolved machine paths. |
| Directory | Separate host ZIPs with skills and descriptors | Inspect only. No hooks, runtime, automatic enforcement or local server. Use the generator for the self-hosted catalog. |

With the core and dependency tarballs in the current disposable directory, run the following from that directory.

```sh
npm install --offline --ignore-scripts --no-audit --no-fund ./zod-4.6.7.tgz ./typescript-5.9.3.tgz ./marked-17.0.6.tgz ./ots-sdlc-0.2.0-rc.10.tgz
node node_modules/ots-sdlc/dist/cli.js check < node_modules/ots-sdlc/examples/refusal.json
npm uninstall --offline --ignore-scripts --no-audit --no-fund ots-sdlc zod typescript marked
```

Use a clean directory with no prior dependencies. Remove only packages introduced by this rehearsal. For source or manual copies retire generated profiles first, then discard the isolated tree. Private evidence has a separate retention policy.

## Release decision

Use [candidate qualification and migration](cutover.md) for the final evidence after the beta assessment.

Verify an independent path and digest inventory, inspect raw members before extraction, scan contents and metadata, and reject links, duplicates, unsafe paths, extra files or unknown dependencies. Use `inspectBundle` on normalized unique regular files with a separately reviewed manifest. It compares bytes and enforces edition limits. It cannot classify private content or detect duplicate archive members after extraction. Rebuild without network, verify the exact case inventory, then run outcome, harness and review controls against the installed package. Check the full reachable history of every proposed public ref, including tags and inherited objects. A detached directory is insufficient proof of future repository history.

[Versioned reports](../contracts/release.v1.json) use `releaseReport` once per advertised capability. A trusted verifier must authenticate each receipt and its scope using independent evidence and a current clock. Supply a live monotonic integer getter for the authority clock during verification. A fixed timestamp is suitable only for a synchronous fixture. Bind artifact digest, core version, edition, host version, surface and capability. Inventory, rights, independent privacy review and packaged controls are mandatory. Each plugin also needs a live receipt. Simulated, stale, failed or conflicting evidence withholds qualification. The current release has no independent qualification. A passing technical assessment grants no external authority.

| Boundary | Required observation for the advertised path |
| --- | --- |
| G01 | Redaction before exposure, including replay |
| G02 | Approval, durable reservations and bounded retries |
| G03 | Protected paths and limited edits |
| G04 | Compatibility, migration safety and recovery |
| G05 | Test and evaluator integrity |
| G06 | Untrusted input isolation and outbound mediation |
| G07 | Requirement, change and review binding |
| G08 | Reversible promotion and independent health evidence |

Observe each boundary with a trusted monitor. A disabled effect requires proof that it cannot occur. Do not infer any preventive claim from a passing unit test. Keep existing controls in force. Check the stable release independently even after a qualified beta.

## Separate owner decisions

Record an independently reviewed receipt for each external action. Public Git visibility, free package distribution, vendor upload, submission, approval and actual publication are separate states. Recheck policies, developer eligibility, contact details, assets, permissions and exact bytes before upload. Never infer vendor approval. Keep the npm private flag until an authorized release process changes it.

- [Claude Code marketplace](https://code.claude.com/docs/en/plugins/create-marketplace) supports a catalog path. The [directory](https://claude.com/resources/articles/build-plugins-for-claude) has a separate intake.
- [Codex packaging](https://developers.openai.com/plugins/build/plugins) excludes hooks from the public directory. Decide before the [initial submission](https://developers.openai.com/plugins/deploy/submission) whether the listing needs MCP. A skills-only listing cannot currently add MCP later. [Local MCP](https://developers.openai.com/plugins/deploy/desktop-only) requires partner approval.
- [Antigravity](https://antigravity.google/docs/build-plugins/) passed local CLI validation of the directory edition. Editor behavior, review and listing are unverified.

On failure stop rollout, retain the previous known build, revoke affected permissions and follow [security reporting](../SECURITY.md). Suspend new downloads where possible, identify affected versions and communicate remediation through approved channels. Public disclosure cannot be undone.

## Independent review

Compare two isolated builds and verify each archive against a separately authenticated inventory before installation. The directory check requires exactly the host descriptor, README, license, five named skill headers, the status command for Claude or the manual rule for Antigravity as applicable. Content review is still required. Confirm license provenance for dependencies, examples, artwork and references.

Record separate QA, language, architecture, privacy, security and rights decisions with reviewer identity, date, evidence, unresolved issues and exact hashes in private storage. A missing decision or changed artifact keeps exposure on hold. Optional review of an individual work item does not grant release approval. The owner decides whether to proceed after independent review and the [reporting check](../SECURITY.md#before-opening-distribution).

## Store encoding

For the store fingerprint, hash the UTF-8 bytes of JavaScript `JSON.stringify(value)` with SHA-256 and use lowercase hexadecimal output. Keep the specified array order and the property order returned by the parser. Add no whitespace or trailing newline. See `src/adapters/store.ts` in the source archive or `dist/adapters/store.js` in the installed package. Authenticate the resulting digest separately.
