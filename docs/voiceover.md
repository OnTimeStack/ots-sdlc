# Screen reader evidence for a website preview

The [website collector](website.md) runs the Linux Orca screen reader in Firefox ESR. This name refers to the GNOME assistive technology. The collector can run from a Mac with Docker Desktop. It does not use macOS VoiceOver or certify the host operating system.

## Prepare the trusted host

Review the [image recipe](../scripts/orca-reader.Dockerfile), the [host adapter](../scripts/orca-reader.mjs) and the [reader worker](../scripts/orca-reader.py) in the installed engine. Build the image separately from the application checkout. With OTS_HOME set to the trusted package directory, the following commands use an empty build context and print the local immutable image ID.

```sh
docker build --pull=false --tag ots-orca-reader:local - < "$OTS_HOME/scripts/orca-reader.Dockerfile"
docker image inspect --format '{{.Id}}' ots-orca-reader:local
```

Building may fetch the base image and Debian packages. Record the reviewed image ID and digest of the local Docker executable in the private collector configuration. Revalidate after upgrades. Use a dedicated local daemon with access to the staged preview and worker file. Supported sockets are the Docker Desktop user socket on macOS and /var/run/docker.sock on Linux.

## Verify a focus sequence

For a synthetic page with two initial buttons labeled Mask image and Reveal face, set the route's phrases to `["Mask image", "Reveal face"]`. Use the exact accessible names of the first two distinct controls in Tab order. Prefer short labels spoken literally. Start with the same URL, locale, static assets and candidate as the Lighthouse runs.

The adapter launches a disposable non-root container with pulls disabled, no external network, no host display and no host audio. It mounts the staged site and worker read-only. A fresh Xvfb display, D-Bus session, AT-SPI registry, Firefox profile, Orca and Speech Dispatcher operate on loopback. Audio uses a temporary ALSA sink. The test observes the reader's speech output log. It does not assess audio quality.

For each Tab, the worker requires a focused control in the exact Firefox document, a matching accessible name and an Orca announcement containing the expected name and role. A missing daemon, blocked mount, delayed page, unexpected focus or missing speech holds verification. The archived result contains browser and reader versions, target and session digests, actions, roles and digests of the labels and announcements. Keep raw text and the disposable profile out of project logs.

This check covers two controls on the tested route. Separately assess the full journey, dynamic announcements, recovery, locale-specific pronunciation and each required device and reader combination. Never infer a VoiceOver, NVDA or TalkBack result from Orca. If the target matrix includes macOS, configure [VoiceOver scripting](https://support.apple.com/guide/voiceover/cpvougen/mac) only with the operator's permission and retain distinct session evidence. A disabled or unobserved reader remains unverified.
