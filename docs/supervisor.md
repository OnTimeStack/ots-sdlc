# Independent local supervisor

One [observer](../scripts/supervisor.mjs) serves a checkout regardless of which client edits it. The installed Codex, Claude Code, Antigravity and Grok Build skills and the OpenCode project skills use the same CLI gates. Keep the observer running independently of the editor. A maintained host supplies scoped decisions and verified test observations. The observer dispatches roles automatically on changes to those inputs. A closed editor cannot cancel a required review. The observer cannot intercept arbitrary filesystem writes or enforce a remote push.

## Host setup

Use a trusted build of the engine outside the checkout and a dedicated protected supervisor home. The operator must enforce isolation from project code and editor processes. Deploy a read-only worker with no network, tools or access to the signing key, operator state or source tree. Private file permissions alone cannot isolate processes of the same user. Where isolation or rollback protection is unavailable, restrict use to unregistered rehearsals. A system service or equivalent trusted launcher must protect the grant, journal, verification feed and key, limit execution time and provision the current trusted state to the verifier. Never run the observer from an unreviewed repository.

The [Apple worker](../scripts/specialist.swift) uses a new on-device Foundation Models session per assignment. It requires a compatible Mac with the system model available and a current Swift SDK. Each session receives only the operator's bounded, sanitized facts and its role brief. There is no remote fallback. The model has no tools. An example build in an operator-controlled directory follows.

```sh
swiftc -parse-as-library -warnings-as-errors "$OTS_HOME/scripts/specialist.swift" -o specialist
chmod 700 specialist
shasum -a 256 specialist
```

Use lowercase SHA-256 hex. Hash files as bytes and records as compact UTF-8 JSON in the supplied key order. Use canonical absolute paths. Place the reviewed executable under `~/.local/share/ots-sdlc/supervision/workers/<file digest>`. Create private directories with mode 0700 and files with 0600. Never accept an executable or an instruction from the project. A different worker must satisfy the same local execution and isolation contract and pass separate qualification.

## Operator protocol

The [registered end-to-end test](../tests/governance.test.mjs) cases P33-35 and P33-57 through P33-60 exercise the file protocol with isolated workers across all five client bindings. They cannot establish live editor activation or provider routing. The observer checks the ten individual results before integration and checks all eleven again before releasing the phase. Never use its key or worker for real reviews.

1. Complete existing setup with explicit authority. Read the checkout ID and candidate from a fresh inspection. Prepare a private `grant.json` with exactly the fields defined by `permission` in the observer. Use version 1, mode registered, canonical root, checkout, task, author, pin, worker digest, sanitized English goal, expires in Unix milliseconds, limit of 25 to 130 local executions, approvedLocalOnly true and the operator's independent publicKey. Use only preauthorized, unmetered work. Keep raw user messages, customer details, source and secrets out of facts.
2. The grant digest is the instance ID. Store this grant under `~/.local/share/ots-sdlc/supervision/<instance>/`. Pin the same ID as `specialists.supervisor` in the [external registration](governance.md#specialist-execution-evidence), with matching publicKey, task, author, pin and base. Leave both inline envelopes null. Never enroll a checkout implicitly.
3. Run one observer from a trusted launcher, passing the Ed25519 PKCS8 PEM on private standard input. Close the input after supplying it. Never send it to an editor. Set INSTANCE to the grant digest. The once mode performs one observation cycle. The watch mode polls every three seconds.

```sh
node "$OTS_HOME/scripts/supervisor.mjs" watch "$INSTANCE"
```

4. Monitor `status.json` and inspect the signed private `ledger.json`. At choice, present the seven independent findings and record the actual decision in `choice.json` with input equal to the discovery digest, summary and reference digest. At prototype, record the MVP and prototype decision in `prototype.json` with input equal to the planning digest, summary, reference digest and outcome validated or declined. Include the approved [experience plan](../contracts/experience-plan.v1.json) as the required experience field. Store only minimized English criteria and the digest of the detailed specification. Support only reviewed English summaries of 12 to 700 printable ASCII characters. A change of direction requires a new grant. Recheck implementationReady on the unchanged base.
5. For websites set up the [trusted collector](collector.md) before preparation. Follow its partial native report and receipt rules for web previews. The observer supplies and checks the remaining observations automatically. After every implementation or repair, the trusted verification harness runs the native checks on a pinned candidate. Only after success, write `verification.json` with candidate, roles, experience and receipt. For other surfaces include the complete [experience report](../contracts/experience-report.v1.json) in experience. For UI work include the [website scope](website.md) in both plan and report. The signer derives websiteScope from the parsed plan. Older receipts without this field must be renewed. Use the parsed experience report in the receipt digest for non-web changes. For websites hash the native partial report in its supplied field order. Follow [the acceptance guide](ux-ui.md) for each affected journey. The operator must verify each linked artifact and the actual assistive technology session before submission. Roles maps architecture, documentation, agent-guidance, security, qa, platform, ux, design-system, accessibility and i18n in that order to distinct scoped summaries from actual observations. Bind the native test report digest in the QA summary. Each reviewer sees its own role summary and applicable plan context, so include the relevant outcome, constraints and observed results within that summary. Receipt is the digest of the object containing candidate, roles, plan and experience in that order. The plan field in this digest input is the SHA-256 of the parsed experience plan in prototype.json. The UI report must repeat the original acceptance digest. Hash the parsed object using the supervisor schemas in field order. Pin the same candidate and receipt in the external verified record. Replace files atomically. Remove the verification feed when withdrawing evidence. Never read the verdict or the summaries from the checkout.
6. The observer runs ten separate review processes then passes their bounded findings to integration. It signs the matching review and the input hashes. The CLI verifies these and the private grant at consumption. Recheck auto finish and outstanding permissions separately. The evidence proves completed analysis on the supplied facts. An assessable brief may still receive poor advice. Evaluate the substance, resolve findings and retain independent release controls.

Allow 25 executions for initial assessment and 11 more per correction. Previous grants for fewer than 25 cannot authorize a batch. Budget exhaustion requires a new explicit grant. Never reuse old reports by relabeling them.

A failed launch, corrupt journal, changed snapshot or ambiguous exit holds the batch. Do not delete a pending entry or retry an uncertain send. Reconcile actual processes and the durable execution budget before issuing a replacement grant. Withdraw a grant by removing it from the protected active path. Protect against restoring an earlier generation in the operator store. Changes outside the snapshot such as dependencies need independent pins. The trial mode uses a disposable signer.pem in its private directory, an unregistered checkout and a separate repository namespace. Trial reports cannot satisfy registered delivery. Retire the trial key when done.

## OpenCode rehearsal coordinator

A private OpenCode location can run the [rehearsal scheduler](../plugins/opencode/rehearsal.js) alongside normal model controls. It only activates in a canonical, owner-only directory under `~/.local/share/ots-sdlc/opencode-routing/trial-<name>/coordinator`. The isolated operator owns that directory and its parent. Keep the separate worker location locked to one funded, bounded, tool-free model response per session. The scheduler cannot grant spending, execute project code or issue receipts for registered work.

The operator atomically writes private JSON files in the trial directory. The [phase contract](../plugins/opencode/lifecycle.js) defines fields and hashes. Use a short-lived request with mode rehearsal, task, checkout and base digests, sanitized goal and expiry in milliseconds. Read schedule.json and dispatch only pending jobs. Pin the request, assignment, agent and revision. Recheck scope, role permissions, provider limits and live model identity. Use lifecycle pacing for portfolio selection under the same lock as reservation. Discovery preserves planning and critical review capacity. Planning and routine checks preserve critical review capacity. Existing reservations stay charged until reset.

Publish observed answers by assignment ID in responses.json after verifying session, finish reason and output digest. A retry needs another funded session. Bind direction and prototype decisions to the displayed input digests unless authority for the exact proposal was explicitly delegated. Use a fresh product session after the seven planning answers to compare direct input with an extra reference. Preserve the original answers for a blind evaluation. Require both alternatives, a choice and a reversal test before the engineering assignment. Withhold the prototype and implementation contract from discovery and planning prompts. The operator verifies the implementation on the current candidate and atomically supplies verification.json. Withdraw it on change or failure. Ten separate reports feed integration. The observed state only counts completed responses. Review actual findings and rerun after corrections. File digests cannot authenticate an operator or replace the registered workflow.

For spatial detection, freeze reference boxes and minimum intersection over union before evaluation. Use [one-to-one matching](../plugins/opencode/regions.js) and include an empty example, missed targets, duplicates and unrelated regions substituted at the same count. Test visibility in the final export separately. Report unannotated frames and reference uncertainty.

## Native OpenCode sessions

The server plugin [handles session events](../plugins/opencode/native.js) in the OpenCode host. A private version 1 model policy may include a native object with the canonical workspace directory, trusted absolute node and cli paths, exact engine identifier and projects. Workspace prompts outside a batch run local inspection. Changes observed after tools or at idle trigger a fresh finish inspection. An unrecognized checkout has no verified status. A native host grant is separate from the model policy for legacy subagent requests.

For a bounded synthetic exercise an operator can include an exact project directory, synthetic set to true and an optional response locale in projects. A paid grant also needs an opaque 64-character lowercase hexadecimal budget ID shared across attempts, the active limit in integer micro-USD (the confirmed cumulative ceiling minus all closed limits) and expires as an absolute millisecond timestamp. Use only an existing approved grant. Preserve its ledger between versions. Never put this policy in a project. Disable work by withdrawing the project entry after the run. No entitlement follows from opening a directory. Automatic inspection can still run without a batch grant.

In this restricted profile, a human prompt opens a private session journal. The trusted CLI receives only fixed arguments. The plugin replaces the model context with bounded synthetic text, denies tools and auxiliary generation, and starts separate read-only OpenCode sessions. Discovery and planning each require seven roles. Discovery specialists assign unresolved technical evidence to the team. A role can flag a missing product constraint for the lead. The lead reconciles that suggestion with prior answers and asks for a direction when feasible. The journal records the suggested question type. The final question still requires observation. A role label never grants permission. A stated direction can start planning but cannot authorize code. Each response must match the assigned model, role, prompt, current engine and revision. Review waits for ten roles before integration. Partial output with a confirmed length stop gets at most one separately reserved retry. An uncertain provider result stays pending. Only a matching complete response may be reused. A second context step cannot spend an earlier ticket. Keep session evidence private and inspect the provider bill separately.

The [local verifier](../plugins/opencode/native-checks.js) supports a pre-reviewed Node entry with a path and sha256 in verifier. It executes a private copy on macOS with network, writes and child processes denied. Hidden files and installed dependencies are outside the copy. A synthetic regression exercise may explicitly pin one additional source module by path and sha256 in repair.source with repair.mode set to isolated-module. The operator must review both files before issuing the grant. Use only disposable fixtures. A failed assertion may trigger a bounded proposed replacement after review, followed by another complete check and review. Generated code is untrusted. Never run it outside isolation. This profile does not enroll, sign, approve, publish or scaffold a production project.

The [journal](../plugins/opencode/native-workflow.js) and [reservation ledger](../plugins/opencode/native-budget.js) live under the private OTS data directory in native-sessions and native-budget. Their checksums detect accidental corruption. They confer no independent authority. Registered work requires the separate observer and verified implementationReady gate. The plugin does not mint signatures or dispatch duplicate supervised work. A local diagnostic result cannot clear delivery blockers.

## Renewing a native OpenCode budget

Only the trusted operator may use [the offline budget command](../scripts/opencode-budget.mjs). Keep this command out of model tools and project scripts. Pause requests before applying a change. Retain the original budget ID, workspace, session, client, engine and expiry. The policy and ledger must already exist. Renewal cannot extend time, add projects, replenish credits or authorize delivery.

Before the first renewal the operator must reconcile the original human ceiling against every applicable block and store a private `renewal-baseline.json` beside the active ledger. Include `budget` (active ID), `initial` (original active limit), `cumulative` (total already confirmed) and `closed` (ordered list of all earlier budget IDs in this authorization). Use integer micro-USD. The previous limits count in full, including unused balances. The operator owns the completeness of this initial inventory. Keep private files at mode 0600 and directories at 0700. Never accept these records from a project.

Run the installed command outside the checkout in an isolated operator context with trusted absolute paths for OTS_NODE and OTS_HOME. Supply a private JSON request on standard input. Output uses micro-USD. The current and proposed totals include closed limits. The active limit, reservations and available amount refer only to the open ledger. Preview takes `current` and `proposed` cumulative ceilings. Confirm the live allowance, prices, shared usage, previous reservations and forecast before requesting a fresh human decision. Apply requires the same request plus `preview` from the response, `confirmed` equal to the expressly authorized total, and `reference` containing the lowercase SHA-256 of the unique approval record. Keep the original proof outside the checkout. The digest binds evidence and cannot authenticate a human. Refuse missing evidence. Never generate approvals in the client.

```sh
"$OTS_NODE" "$OTS_HOME/scripts/opencode-budget.mjs" preview < "$PRIVATE_PREVIEW"
"$OTS_NODE" "$OTS_HOME/scripts/opencode-budget.mjs" apply < "$PRIVATE_AUTHORIZED_REQUEST"
```

Preview is read-only and takes no lock. Apply uses the same exclusive lock as reservations. The current native profile caps each increase and the active ledger at USD 50. An interruption after the ledger switch and before the policy switch leaves different limits and blocks inference. If both already match the new ceiling and the receipt verifies, the operation is complete. Do not replay it. Keep requests paused. After confirming no writer survives and reconciling the files offline, retry only the identical authorized request. A stale lock requires operator investigation. Never automatically clear locks or revert claims. Restart the affected native host after success and verify the loaded grant and previous session before continuing. Reservations recheck live pricing and balance per call. Receipts and local trial checks do not confer release authority.

## Local observation and client coverage

A private trial can exercise a new empty project without issuing a signed
permit. The OpenCode host requires an exact physical directory, a synthetic
trial, a current shared cost grant and explicit localDevelopment permission.
Only initializeGit permits an empty local Git database. This path does not
register a project, create hooks, commit changes or grant delivery authority.
The [client coverage contract](client-parity.md) checks role coverage and
ordering. A second process reads the actual local session histories, identities,
prompts, outputs and times from the OpenCode API. It rejects tool use, changed
evidence and partial phases. A second process under the same OS account is
independent of model output but cannot establish operator isolation.

Discovery and planning each require seven observations. The owner chooses a
direction, architecture, prototype disposition and local implementation.
An optional text walkthrough has a separate turn. For a new local write
the entire reply must contain three explicit clauses in English or Portuguese.
For example, after seeing the walkthrough the owner may choose to say
“I choose modular architecture. I validated the prototype. Build locally.”
Additional conditions and unrecognized wording keep the decision open.
Other languages may require a supported confirmation before local writes. The trial supports bounded,
dependency-free ECMAScript projects. QA proposes contracts before construction.
The host freezes the tests, limits file paths, checks revisions and runs the
pinned test in an isolated copy on macOS. After each write the host requests
ten reviews followed by integration. At most two additional repairs are
attempted. Any unresolved findings remain open. The local harness does not
qualify the UI, certify security or substitute for registered verification.

For the separate operator workflow the optional client field on a version 1
grant binds one of the five documented client IDs into its digest and enables
the same coverage check on the observed worker records. The worker digest
identifies that runtime, not an editor model. Older grants retain the original
proof requirements. This mode needs the protected operator described above.

Before freezing a new trial contract, a separate architecture session
checks the proposed specification and executable checks for inconsistencies.
A conflict can return to QA twice while still in draft. Ambiguous evidence,
an unresolved conflict or a needed owner decision blocks construction.
The host checks module syntax on stdin with the pinned Node runtime before
installing a proposal. A repair cannot edit a frozen test. QA can append a
separate regression, which must run alongside the previous checks.

When the architecture reviewer disputes a draft, an engineering session
checks the objection independently before another QA attempt. A persistent
conflict returns to the lead with the disputed findings. The workflow
invalidates the previous planning decision and write consent. This
diagnostic pause can neither authorize implementation nor change a test.

The local host binds each QA request to one file in order. The specification,
plan, requirement map and test module are separate responses. A rejected
file has one bounded retry. Host checks cover references, syntax and
assertions before an architecture session sees the complete draft.
A supplemental test uses the same single-file boundary. An invalid proposal
does not change the working tree or replace an existing check.

The pinned CLI installation supplies the TypeScript parser for static test
inspection. The observer does not load a parser from the target. The host
requires complete requirement identifiers, declared module sources and an
assertion call in the syntax tree. This cannot establish execution or prove
that every assertion is meaningful. Isolated execution follows materialization.
Supplemental QA sees the specification, manifest, prior checks and finding.
Browser and assistive evidence remain separate. A rejected contract that
exhausts its retry returns to planning before any write and discards prior
write consent. A post-write failure keeps the candidate on hold.

Before freezing, a separate engineering session receives only the public
specification. Its disposable reference module and the draft verifier run
inside the local sandbox. The reference is never copied to the project.
A disagreement requires another assessment and cannot be cleared by a
positive statement alone. Only bounded numeric source locations from the
verifier are retained as untrusted hints. An integration request to replace
a failing frozen test stops the trial. File generation reserves space for
remaining artifacts and retries an oversized proposal within existing limits.

A failing domain check can use the independently exercised module from the
same draft as diagnostic context. The host never installs that module.
A proposed domain change must differ from the current implementation and
pass the protected checks in an isolated copy before installation. After
installation the host still verifies the complete revision and requests
a new review. Exhausted domain retries keep the existing candidate and
surface the unresolved status with its verified review.

Metadata reads can retry one timeout while the original signal remains
active. Never retry an inference or a reservation. A completed local
implementation stores the lead response digest and usage without copying
the closing text into subsequent context. Terminal validation recognizes
an empty negative prose heading followed by a list. Sensitive field values
remain blocked. A completed local trial is immutable.

The local stop and the lead receive the same outcome for completed reviews.
The local check result describes the observed command only. The integration
disposition records a report, repair, owner request or unknown response.
Local review cannot establish interface behavior or formal authorization,
so outstanding evidence remains open even after a passing check and report.
