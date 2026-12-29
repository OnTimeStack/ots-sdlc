# Private context for trusted local applications

The CLI runs without a profile. It never searches the checkout for private files. The optional TypeScript API is for a separate trusted process on a POSIX host with Node 24.21. A project, model, generated file or plugin must never supply the actor, clock, current policy digest, usage or isolation decision. A package running under the same account as arbitrary code cannot isolate itself. If the host cannot enforce separation, keep private files unmounted and run the generic CLI in a fresh session.

## Storage

Give each organization its own state and authority. Use four disjoint canonical directories. The core must also stay separate from private files. Use owner-only directories (0700) and files (0600), with no aliases or shared writable ancestors.

| Root | Contents | Who controls it |
| --- | --- | --- |
| checkout | The project being served | A trusted host binds an authenticated actor to this physical root. |
| context | context.json | A data owner maintains this locally or synchronizes a separate private repository outside the engine. Review changes before use. Apply private permissions after checkout. |
| authority | policy.json | An administrator writes it outside Git. Obtain the current digest through an independent trusted channel. |
| state | memory.sqlite | The local service owns a per-organization index outside Git. Keep credentials, ledgers and signing material separate. |

The [sample](../examples/context.json) and [document schema](../contracts/context.v1.json) describe version 1. The runtime schemas also enforce bounds and refinements. Files must be UTF-8 JSON under the 512 KiB limit. Treat all record values as untrusted facts. No extensions or permissions can be declared there. Use opaque stable IDs. List sources before derivatives. A summary needs sources. Each source must share the scope, remain valid and have its own grant. Store no secrets or personal data. Text checks are partial. Review data before import.

## Enrollment and reads

The executable setup in [the fixture](../tests/context.test.mjs) uses synthetic identities and a simulated authority. Never reuse those assertions for live data. The host should perform these steps.

1. Validate a context document with `contextSchema`. Use `identify` for the context origin and each authenticated checkout. It binds path, device and inode. A new clone requires explicit enrollment. Never infer ownership from a remote or a project name.
2. Validate the external policy with `registrySchema`. Include version 1, organization, manager, epoch, expiry, origin, identities, grants, caps, revoked IDs, contaminated sessions and the SHA-256 hex digest of the exact document bytes as `sourceDigest`. Use Unix seconds. Pin the exact policy bytes independently. Merely hashing a local file during a read cannot establish freshness.
3. Pass `connect` the four roots, authenticated actor and a synchronous `current` function. It supplies a fresh policy digest or null, process isolation, retention evidence and measured usage. Opening can throw. Treat errors and a held status as no permission. Close the handle in a finally block. If current evidence is unavailable, `mode(true, false)` holds restricted work and `mode(false, false)` selects a separate generic session.
4. The manager calls `preview()` and compares the private source diff and exact digest with the proposed counts, revision, generation and epoch. Counts describe membership. A changed value can leave them unchanged. Preview can record revocations, purge stale entries and advance the security watermark. Only submit the reviewed object to `promote(reviewed)` after an external review. The library compares the draft again inside a write transaction. It does not collect signatures.
5. A reader calls `get` with an exact producer, contract, product, project, task, purpose, record and destination. Matching positive grants intersect and explicit denial wins. Local access returns only that entry's kind and value. Export and provider access return status and kind only. Provider use also requires verified retention. No network transport is included. A private rate is local-only and cannot feed derivatives. No price or estimate is chosen automatically.

All caps in a policy apply together. Supply one usage row per cap with the same scope, resource, window, unit, currency and maximum, plus integer used and requested counts. Monetary units are minor units with a currency. Use null currency for calls, seconds or tokens. Missing dimensions hold access. This check neither reserves resources nor authorizes spending.

## Updates and recovery

Write a new source with a strictly increasing revision, advance the policy epoch for every authority change, then switch the trusted digest. Use atomic replacement for each file. Mismatched versions hold reads. A stale preview requires another review. Keep revocations cumulative across devices, including session contamination. Retire affected IDs permanently. Revoke access before disconnecting a device.

The SQLite index stores IDs, digests, revisions and control metadata. Version 1 upgrades to version 2 with durable tombstones. A manager's `backup()` contains private membership metadata only. Store the separately reviewed source securely. Never restore the SQLite file over newer security state. `restore(snapshot)` accepts the same approved tenant, revision and digest and narrows membership to still eligible, indexed IDs. It cannot promote changes. After losing the index, obtain a fresh authority with all revocations, review and promote the matching source first, then apply the snapshot. To roll back content, reissue reviewed bytes under a new revision and epoch.

There is no background synchronization. Revalidation and cleanup run on access. Revocation cannot recall earlier responses, remote copies, external backups or another program's caches. Invalidate those separately and discard contaminated sessions before restarting.

For optional scoped decision reuse and diagnostic windows, see [local continuity](continuity.md).
