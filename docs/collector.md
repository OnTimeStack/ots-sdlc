# Automatic website verification

The [supervisor](supervisor.md) owns browser collection across Codex, Claude Code, Antigravity, Grok Build and OpenCode. The editor cannot set a browser verdict. The operator prepares one independent grant outside the project. Run the observer in watch mode for automatic collection after every verified implementation and correction. The CLI reads evidence without starting an executable from the checkout.

## Bind a synthetic preview

Use a reviewed, isolated local worker with blocked external egress. Prepare Node, a private Lighthouse installation, Chrome, Docker and the [screen reader image](voiceover.md) separately. Review the whole tool installation and dependencies. Pin the executable file bytes and immutable image ID. Keep the preview static and synthetic. No project start command, credential, third-party page or production data belongs here.

Create a private collector.json in the supervisor instance directory. Set the grant's collector field to the SHA-256 of its compact JSON before computing the instance ID. Match the order of the website plan. Each target is the SHA-256 of the exact URL with http, 127.0.0.1, the approved port and path. The example uses http://127.0.0.1:4968/ and two controls on one route. Replace every example path and digest with a reviewed local value.

```json
{
  "version": 1,
  "syntheticOnly": true,
  "port": 4968,
  "directory": "preview",
  "files": ["index.html", "style.css"],
  "pages": [{"route": "/", "phrases": ["Mask image", "Reveal face"]}],
  "lighthouse": {"path": "/opt/tools/node_modules/.bin/lighthouse", "sha256": "<entry digest>"},
  "chrome": {"path": "/opt/tools/chrome", "sha256": "<executable digest>"},
  "reader": {
    "kind": "orca",
    "additionalScenarios": [],
    "docker": {"path": "/opt/tools/docker", "sha256": "<executable digest>"},
    "image": "sha256:<local image digest>"
  }
}
```

Use the [collector schema](../scripts/browser-collector.mjs) for limits. The directory resolves from the checkout. The observer reads only the named regular assets for serving. It rejects links, hidden paths, traversal and unknown file types. Keep HTML paths literal or use a directory ending in a slash for its index.html. Supply a distinct route for each tested locale. Reissue the grant after changing the toolchain or preview contract.

Before issuing a grant pin reader.additionalScenarios as the ordered list of distinct SHA-256 digests of the other agreed reader, platform, locale and task scenarios. An empty list is an explicit operator decision that only the two preview controls are in scope. Renew older grants without this declaration. Never exclude an agreed scenario.

## Native feed and automatic review

For each additional scenario the independent native verifier must archive the recording or transcript under its content digest in the private artifacts directory and provide one entry in experience.readerSessions in the same order. Each entry contains scenario, candidate, reader, platform, method (screen-reader-session), result (pass) and artifact. Verify the original session and its binding independently. A digest alone cannot verify speech. Missing or changed evidence holds review. Omit this array for an explicitly empty list.

After the existing native checks, publish the same candidate, roles and acceptance controls as in [the supervisor protocol](supervisor.md). For a website omit exactly the screenReader entry in experience.checks and the runs field of each website page. Never submit substitutes or placeholders. The native receipt is the digest of the compact object with candidate, roles, plan and experience in that order. Use the digest of the parsed plan and the partial experience in its supplied order. Pin the same candidate and receipt independently in the verified record.

The observer waits for both records before running the [Lighthouse collector](../scripts/lighthouse.mjs) and Firefox with Orca. It freezes a copy of the assets, checks the candidate during collection and closes the preview at the end. Browser output goes into the private artifacts directory by content digest. The browser.json manifest is bound to the signed ledger. The observer merges the reports before checking website budgets and dispatching independent review. The signed proof also binds the collector and browser records. Reopening the same candidate rechecks the archived originals. A changed candidate needs a fresh native feed and fresh browser observations.

A failed acceptance check yields browser-held and prevents delivery. Watch mode can consume a subsequent correction. A lost grant, failed tool or inconsistent snapshot stops the observer. Investigate the failure and restart the trusted observer after recovery. Do not edit records to force progress. Keep failed observations for diagnosis and apply the operator's retention policy.

## Scope limits

The static server applies a restrictive content policy. Its scores describe the preview. Confirm live headers, routing, authentic sign-in, access denial, production behavior and other assistive platforms separately. Never treat a local preview as proof that a private application denies anonymous access. A two-control speech check does not cover a complete journey. Keep any missing manual evidence open. Leave incompatible previews blocked until the required environment is available.
