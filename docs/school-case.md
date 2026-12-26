# Media Mask engineering evidence

[Back to the walkthrough](../README.md#a-face-blurring-app-for-schools)

The [first publication](https://github.com/OnTimeStack/media-mask/tree/4639852c02c1e3f68b130042bca0157d1a3783ae) is a negative regression case. Its browser tests and plan captured user feedback. The checkout lacked a recorded architecture decision, a complete test guide and an environment profile. A functioning app alone cannot establish that the engineering workflow ran.

## What to verify after remediation

- Check the approved Functional Core, Imperative Shell decision against the module graph. Mask geometry, tracking and review rules must remain independent of browser effects.
- Verify a linked plan, privacy limits, architecture diagram, reproducible synthetic fixtures and separate photo and video commands.
- Verify a Dev Container for Node tests and Python serving. Test removal and unexpected lifecycle commands in a disposable checkout. A static profile check cannot establish that Docker starts.
- Compare masks against independently labeled synthetic frames. Track missed faces, extra masks, timing and exports separately. Keep the human review of each final file. This is a proposed evaluation, not a measured accuracy claim.

## What the RC9 checks missed

The local RC9 workspace identified Media Mask as unregistered. No OTS pre-commit or pre-push hook was active there. The shared session reported registration and independent review as pending. Local registration is separate from the public repository.

- **Architecture.** The [page](https://github.com/OnTimeStack/media-mask/blob/4639852c02c1e3f68b130042bca0157d1a3783ae/public/index.html) loads scripts in order. The photo controller reads video state and the video controller calls shared drawing and tracking functions. A graph of imports misses those dependencies. Tracking also mutates its inputs. Test these contracts before treating the tracker as a pure core.
- **Documentation.** The README explains local startup and photo testing. A new contributor still needs a reproducible synthetic video fixture and an exact video test command. The architecture diagram from the session should live alongside the decision. Mark earlier plan assumptions as superseded and update the manifest beyond local video testing.
- **Coverage.** Both RC9 scans returned unknown (exit 2). Two scripts under `public/vendor` exceed the 512 KiB file limit. A disposable copy without those scripts exposed additional limitations. The checks expect root HTML pages, specific test and spec names and particular heading words. They missed `public/index.html`, `test.cjs`, `video-test.cjs` and the criteria in `PLAN.md`. The heading “Local use” triggered setup and first-use findings despite a working startup command. A partial scan cannot clear a release.

## Replay the regression

From the built core, point the [read-only replay](../examples/media-mask.mjs) at a checkout of the initial revision to reproduce the gaps. Use the same command on the corrected checkout to verify the structural evidence. Neither mode runs the application or grants release approval.

```sh
node examples/media-mask.mjs ../media-mask
```

The updated scanner finds the cycle between the photo and video controllers, two test scripts, one browser entry point and one plan. It fingerprints four bundled scripts without interpreting them. Five documentation findings remain in that revision. The README needs an architecture section, a privacy section, a plan link and a video test command. The plan needs separate automated and browser checks.

The regression passes when the [delivery check](governance.md) refuses the incomplete project. The portable suite reproduces this layout with synthetic files and needs no sibling repository or network.

## What to verify next

1. Ask the owner whether to keep the current scripts or isolate timing, visibility and export decisions from browser I/O. Record the trade-off and the allowed dependencies. The two apps can make different choices.
2. Run the [architecture check](architecture.md) and [documentation check](documentation.md) against the complete project. Keep unknown results visible. Track bundled dependencies separately and verify their integrity before relying on exclusions.
3. Reproduce the video case with a generated moving face and audio. The local check used a two-second, 480 × 480 clip at 15 fps. It verified 30 silent output frames. A separate stream inspection confirmed VP9 and Opus when audio was enabled. The export comparison reuses the editor's drawing code, so also compare against independently labeled regions.
4. Require a passing regression suite before deploying the tested revision. Test changing a mask after review, switching audio on, and two people crossing paths. A person must still decide whether the final file can be shared.
