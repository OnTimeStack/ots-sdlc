# Signed change verification

## P17 · Portability audit

The consumer owns its task policy, signing service, public verification key, artifact decisions, native tests and branch settings. Keep organization memory and private keys outside the distribution. Only a trusted signer may attest an independently reviewed baseline or an explicitly requested task skip. The same signer must enforce the approved baseline file policy and all local technical controls before signing. A signature binds the tree, not the truth of a test result.

| Responsibility | Portable boundary | Remaining evidence |
| --- | --- | --- |
| Plan and review | Existing workflow and review library | Consumer authenticates human choice and technical observations |
| Signed Git range | Read-only adapter across editors and CI | Key enrollment and rotation remain external |
| Artifact integrity | Inventory digest bound to both trees | Independent inventory review and artifact scanning remain required |
| Scope | Exact implementation paths from signed task manifest | Baseline file ownership stays with the signer |
| Architecture, language and behavior | Separate required native jobs | No execution of candidate code inside the verifier |
| Host | Skills provide guidance, local MCP provides read-only checks | No automatic interception or hosted qualification |

Adversarial review found two trust gaps. A proposed workflow can change its own checks. Require a separately controlled workflow or external required check and pin the action by reviewed full commit ID. A skip can be misreported as approval. Verify the disposition in both signatures, count them separately and keep native checks required. Never retire an existing consumer gate based on a signature check alone.

## P18 · Implementation contract

1. Verify a bounded linear range from the trusted base to the exact candidate. Read Git objects without running hooks, installing packages or loading project code.
2. Authenticate each baseline and implementation against the trusted repository ID and Ed25519 public key. Reject incomplete, duplicate or inconsistent tasks. Check the inventory and implementation scope.
3. Use the same verifier for the local CLI and the GitHub Action. Fail closed on missing history, wrong event or malformed evidence. Report only counts and status.
4. Rehearse with synthetic disposable repositories. Roll back by restoring the last verified action pin while retaining required native gates.

Given a valid signed pair, when checked locally or by the action, then both report the same disposition. Given changed scope, missing history or a changed review choice, when verified, then the check fails without revealing commit contents.

## Consumer setup

Each task in a signed range also needs an independent [specialist proof](governance.md#specialist-execution-evidence), including signed skips. Set OTS_SPECIALIST_KEY to a separately pinned supervisor public key. OTS_SPECIALIST_PROOFS is a JSON object keyed by the exact task IDs with a signed review envelope for each task. Bind scope to `range`, repository to the decimal ID, base and revision to the full range endpoints and task to the matching ID. Keep the private signing key outside the runner.

Use Node 24.21 or later in the Node 24 line and Git with a complete history. The package provides `ots-sdlc-ci`. In a trusted checkout with the public key in OTS_REVIEW_PUBLIC_KEY, supply the decimal repository ID and two full Git SHA-1 commit IDs.

```sh
ots-sdlc-ci "$REPOSITORY_ID" "$BASE_SHA" "$HEAD_SHA"
```

For GitHub Actions, configure a repository variable named OTS_REVIEW_PUBLIC_KEY. Replace both action references with reviewed, immutable commits before use. This template is for a consumer after publication. Require separate build, test and policy jobs. Avoid paid execution until budget controls are in place.

```yaml
name: Signed changes
on: pull_request
permissions:
  contents: read
jobs:
  signatures:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@REVIEWED_CHECKOUT_SHA
        with:
          ref: ${{ github.event.pull_request.head.sha }}
          fetch-depth: 0
          persist-credentials: false
      - uses: OWNER/REPOSITORY@REVIEWED_ACTION_SHA
        with:
          public-key: ${{ vars.OTS_REVIEW_PUBLIC_KEY }}
          specialist-key: ${{ vars.OTS_SPECIALIST_KEY }}
          specialist-proofs: ${{ vars.OTS_SPECIALIST_PROOFS }}
```

The repository variable in this example holds one exact reviewed range. Concurrent changes require independently protected inputs per range. Never aggregate unrelated proofs or reuse the proof of a different head.

## Signing protocol

Use a trusted signing service outside the job. Supply a canonical base64 DER SPKI Ed25519 public key. Never put the signing key in a repository, PR job or plugin. A consumer without a signer cannot use this gate yet.

Each linear task pair ends its commit messages with a single OTS-Review trailer. Its value is a task ID, phase and unpadded base64url signature separated by spaces. Use baseline then implementation. Append -skipped to both phase labels only for a recorded task waiver. Sign the UTF-8 compact JSON array below with the phase suffix removed.

```text
[protocol,repositoryIdString,taskId,phase,parentCommit,tree,inventoryDigest]
```

The protocol is ots-review-v1 or ots-skip-v1. The inventory digest is lowercase SHA-256 of the exact .ots-artifacts.json bytes or an empty string for absence. The baseline must contain docs/TASK-ID.json with version 1, task, scope and contract. Use compact JSON or two-space JSON serialization. Scope contains exact repository-relative paths. The contract and all declared unit contracts must be nonempty regular files. Implementation changes are limited to regular files. Symlinks and submodules fail verification. Both signatures must bind the same inventory. The verifier checks up to 50 distinct pairs and bounds each Git response to 12 MB. Exit 1 means unverified. Keep output free of task text.

A passing verdict establishes signed history, path membership and authenticated supervisor evidence for every task, including human review skips. Each task requires distinct context, receipt and report digests across the range. It cannot prove that a signer inspected the baseline, that a key belongs to a human or that inventory entries match physical files. The local tests use ephemeral keys. They grant no release authority.

## P18 · Consumer key enrollment

Obtain an Ed25519 public key in PEM SubjectPublicKeyInfo format from the trusted signer. Confirm the fingerprint with the signer through an independent channel. Never provide a private key. Run the installed command in a trusted shell.

```sh
ots-sdlc-ci public-key < reviewer-public.pem
```

Given a valid public key, the command returns the SHA-256 fingerprint of its DER bytes and the exact base64 value for OTS_REVIEW_PUBLIC_KEY. Only an authorized maintainer should set that repository variable. A malformed input, private key or unsupported algorithm fails without echoing input. The command creates no keys, signatures or remote settings. Keep signing and technical policy in an independently governed service. Rehearse rotation on a test branch before replacing a key. A range must use one key throughout.
