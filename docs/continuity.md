# Local continuity and diagnostic capture

## Scope and implementation plan

An authenticated host should recover a verified workflow after interruption, reuse current project decisions for the exact receiving task and inspect a bounded timeline when the operator requests it. No implicit enrollment, private model context, new permissions, remote services or release evidence. Existing context review, effect reconciliation and workflow storage remain authoritative.

1. Extend the private context policy with exact destination bindings to confirmed rules. Test both grants, expiry, supersession and isolation before returning any content.
2. Derive a short resume view from the current workflow journal. Include the next stage and unresolved effects. Revalidate on claim. No new transcript or persistent summary cache.
3. Add a separate owner-only SQLite diagnostic store. Enable one run explicitly, capture only typed metadata after commit and enforce retention and capacity. Keep every existing governance check independent.
4. Offer only non-content status to a private MCP session pinned by the host. Preserve the public protocol. Validate with disposable projects, the full engine suite and separate client qualification.

Acceptance includes a changed revision, a pending effect, revoked access, a blind run, independent tasks with identical names, optional collection disabled, an interrupted capture, stale cleanup, quotas, unknown telemetry and a denied MCP scope change. No browser journey or new UI is shipped. The consumers are trusted local TypeScript hosts and JSON-RPC clients.

## Host operation

Keep [the private context](context.md), [workflow](workflow.md) and the optional diagnostic root separate from the checkout and each other. Only a trusted, isolated process may open these handles. Use one private directory per operator for diagnostic quotas, with mode 0700 outside Git. Keep authority, signing material and budgets separate. A process with access to the operator account can read SQLite directly. Do not mount these files in a model session or an untrusted build.

### Resume

Pass the authenticated context handle returned by `connect` as `continuity` to `openWorkflow`. Reopen the original workflow directory and select one unambiguous task from the authenticated assignment. Call `resume(task)` for a read-only projection. A held result suspends resumption. Check the physical checkout, current pin, parent and policy on every operation. A different clone needs independent enrollment.

- `wait` means another lease or a sibling effect is pending.
- `claim` means the host can request a fresh lease. A successful claim with continuity returns the current projection automatically.
- `reconcile` means the earlier effect remains uncertain. Acquire a valid ticket and obtain independent evidence of the outcome before doing more work. Never replay an uncertain request or renew a grant from memory.
- `continue` describes the claimed stage. Every transition still requires its normal permission and proof.

The view is derived on demand. There is no additional disk cache, transcript import or vector store. Workflow journals and revocation history retain their existing lifecycle. An inactive project is never automatically deleted by this API. Keep blind trials in separate roots with no shared context handle. Plans with an evaluation also suppress shared decisions and workflow diagnostics for their children.

### Share a confirmed decision

The administrator pins an optional `decisions` list in the external registry. Each row binds the source rule ID (`record`), `sourceTask`, reviewed `sourceDigest`, receiving `task` and exact plan `pin`, `project`, `product`, `contract`, `purpose` and `confirmed` time in Unix seconds. The receiving plan pin must be recomputed independently. Both tasks require explicit local grants for that record and consumer. Follow the normal policy epoch and source promotion procedure.

Only current, directly reviewed rules are eligible. A denial, expired source, changed document, unconfirmed revision, conflicting assignment, duplicated rule or confirmation aged 90 days holds the entire handoff. A matching plan can consume up to five decisions within 3,500 UTF-8 bytes. The host must resolve any hold before proceeding. After a claim with shared decisions, only their combined digest is added to workflow state. A changed or withdrawn decision holds further reservations and advancement until the host resolves the change and replans. Treat text as data. Never forward a private decision to a model, tool or provider, grant a permission with it, or reveal sibling verdicts. Agents must never search private storage themselves.

### Diagnostic windows

Open `openAudit({directory, checkout, task, run, pin, now, current})` from the operator process. Pin the task, run and plan. Supply a trusted clock in Unix seconds and a synchronous function that rechecks the operator identity, isolation and authority. Attach the handle as `audit` to the workflow. Opening storage does not enable logging. Use `start()` only on an explicit request for that run. It accepts retention of 1, 7 (default) or 30 days. Capture lasts at most 24 hours. A terminal event and its stop commit together. Close handles in a finally block.

Use `status()` for scope-local counts and pressure warnings, `timeline()` for sanitized events and `stop()` to end capture. A stopped run cannot silently restart. `gap` and `capacity` indicate incomplete coverage. Never infer full coverage from a trace alone. A crash between the mandatory commit and optional observation may lose the last event. Compare sequences against an independent record. Time is in UTC seconds. Unknown usage is omitted. Model identifiers are digested. Free text, prompts, file paths, message bodies, raw tool inputs and receipts do not belong in diagnostic events.

Use `preview()` and get separate operator authorization for the exact preview pin before `exportSelection(pin)` or `purge(pin)`. The first returns a JSONL string for local review. It sends nothing. The second requires an inactive window. Recheck the destination and retention before saving any copy. Cleanup does not delete workflow evidence, receipts or budget history. Expiry is applied on access. A separately authorized operator can call `maintain()` on the shared diagnostic store independently of an expired recording grant. Schedule that call in the trusted host for idle installations. No daemon is installed. SQLite may keep freed pages for reuse.

Charge one KiB of logical quota per event, up to 10 MiB per run, 50 MiB per project and 250 MiB per operator. Warn at 80 percent. The database also has an earlier 96 MiB page ceiling to reserve room for rollback and bookkeeping. Logical charges are estimates. The operator must enforce an overall filesystem quota including temporary space. Never interpret a diagnostic failure as permission to skip a mandatory check.

### Client boundaries

The public MCP server stays unchanged. A trusted host may create a separate `mcpSession({current, resume, audit})` with bound callbacks. The private `ots_continuity` tool accepts an empty object. It returns stage, sequence, next action, a negative authorization flag and optionally diagnostic state, event count and a warning flag. Missing audit means no observer was supplied. Off means no current capture. Only allow metadata that may be disclosed to that client. No raw decisions, paths, selectors, activation or write operations are exposed to the caller. Internal maintenance can persist revocations and remove expired records on a read.

For a granted native OpenCode session, the private model policy can include a top-level `diagnostic` object with `sessionID`, verified `checkout` digest and `issued` and `expires` in Unix milliseconds, at most one day apart. Before the next turn the operator must also explicitly start a matching audit under the private home directory at `.local/share/ots-sdlc/diagnostics`. Bind task `opencode`, the session ID as run, the canonical checkout directory and the lifecycle digest of that exact object as pin. The plugin rechecks the grant and emits allowlisted metadata after journal replacement. Removing the grant cuts off observation. The existing native session store is distinct and can retain turn text. Keep its permissions and retention under separate control.

The package needs a built SQLite adapter and a compatible runtime. A journal integration test is not live editor qualification. Other clients require a trusted host implementing these ports. No editor receives private data automatically from the generic plugin. See [client evidence](client-parity.md).
