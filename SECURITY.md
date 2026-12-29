# Security reporting

Send vulnerability reports privately to **diego.moraes+sdlc@ontimestack.com**. The repository owner coordinates triage and disclosure. You can also use **Security → Advisories → Report a vulnerability** in the official GitHub repository. GitHub delivers private reports through its own notification system.

Include the version, checksum, affected boundary, expected result and a synthetic reproduction. Omit credentials, prompts, traces, personal data and customer material. Never open a public issue containing sensitive details. Public distribution requires a verified private reporting channel and a responsible maintainer.

Stop using affected builds, isolate outputs, revoke grants, review potential exposure and rotate exposed credentials through their issuers. Preserve minimal evidence. The maintainer should freeze distribution, assess scope, coordinate a reviewed fix and notify affected users through authorized channels. The 0.3.0 candidate is under evaluation. There is no support guarantee.

## Before opening distribution

The owner must confirm the reporting option from a non-maintainer view and verify private receipt and triage without sharing a real vulnerability. If the channel is unavailable, keep public promotion on hold. Record the supported versions, primary contact role, backup, response targets and retirement date with each release. No stable version is currently supported.

For a suspected release incident, suspend new downloads and listings where possible. Identify affected versions and hashes, preserve a restricted timeline, check publisher access and pending workflows, and verify a known good replacement before restoring service. Recheck the private channel and communicate remediation without exposing reporters. Record the recovery test and a regression case.
