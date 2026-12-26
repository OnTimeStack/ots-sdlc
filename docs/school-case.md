# What changed between the two school editors?

[Back to the walkthrough](../README.md#a-face-blurring-app-for-schools)

Both apps let someone edit masks in a browser. **Media Mask applied part of the workflow.** Its plan and browser tests capture user feedback. The evidence stops short of an approved architecture, a complete documentation check or a release gate. A later commit date alone cannot tell us which plugin ran.

## Compare the same milestones

| Evidence | [Privacy Lens at first publication](https://github.com/OnTimeStack/ots-privacy-lens/tree/3649877bd382cf8365043affd166233636a7c0de) | [Privacy Lens after follow-up work](https://github.com/OnTimeStack/ots-privacy-lens/tree/511279ea272bc33c209ae996ba311f51af2068b9) | [Media Mask at first publication](https://github.com/OnTimeStack/media-mask/tree/4639852c02c1e3f68b130042bca0157d1a3783ae) |
| --- | --- | --- | --- |
| Design | Separate browser modules and calculation functions. No recorded owner choice in the tree. | Functional Core, Imperative Shell. The decision lists dependencies and allowed effects. | One page with shared scripts, a geometry tracker and a separate video detector. No recorded choice or boundary rules. |
| Guidance | Short README and separate photo and video specifications. RC9 reported 12 documentation findings. | Linked guides, diagram, tests and decision record. The registered workspace passed both checks. | README, plan and acceptance examples. The plan still describes reusing photo detection for video. A later section proposes YuNet and the shipped code uses it. |
| Verification | 12 Node tests passed. | 56 Node tests and nine synthetic scenes passed. The Pages workflow requires successful checks. | Photo and video browser scripts passed locally. The published tree matches the public directory. No test workflow is checked in on main. |
| Video release | Export checked a confirmation box. | Export also checks readiness and unfinished edits. Editing invalidates confirmation. | Review is advisory. Audio is optional and may identify people. |

## What the RC9 checks missed

The local RC9 workspace identified Media Mask as unregistered. No OTS pre-commit or pre-push hook was active there. The shared session reported registration and independent review as pending. Local registration is separate from the public repository.

- **Architecture.** The [page](https://github.com/OnTimeStack/media-mask/blob/4639852c02c1e3f68b130042bca0157d1a3783ae/public/index.html) loads scripts in order. The photo controller reads video state and the video controller calls shared drawing and tracking functions. A graph of imports misses those dependencies. Tracking also mutates its inputs. Test these contracts before treating the tracker as a pure core.
- **Documentation.** The README explains local startup and photo testing. A new contributor still needs a reproducible synthetic video fixture and an exact video test command. The architecture diagram from the session should live alongside the decision. Mark earlier plan assumptions as superseded and update the manifest beyond local video testing.
- **Coverage.** Both RC9 scans returned unknown (exit 2). Two scripts under `public/vendor` exceed the 512 KiB file limit. A disposable copy without those scripts exposed additional limitations. The checks expect root HTML pages, specific test and spec names and particular heading words. They missed `public/index.html`, `test.cjs`, `video-test.cjs` and the criteria in `PLAN.md`. The heading “Local use” triggered setup and first-use findings despite a working startup command. A partial scan cannot clear a release.

## Replay the regression

From the built core, point the [read-only replay](../examples/media-mask.mjs) at the pinned Media Mask checkout.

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
