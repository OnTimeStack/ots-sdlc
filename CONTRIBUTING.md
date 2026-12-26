# Contributing

Start from the source archive and the [offline workflow](docs/start.md#run-locally). Propose one observable change with a synthetic failure, a minimal fix and a passing recheck. Add a unique Given, when, then case and register its ID in the case inventory. Keep policy in the domain, orchestration in the application and transport in adapters. Do not include generated local profiles, private dictionaries, credentials, customer fixtures, unauthorized code or logs.

Run the local checks. The [hybrid MQL5 checks](docs/conformance.md#hybrid-mql5-probe) use Python 3.9+ and a C++17 compiler (Clang or GCC). Schema changes need regenerated contracts. A changed fingerprint requires a new independently reviewed catalog from a matching environment. Never edit the result table to force a pass. Document unsupported surfaces, failure behavior and rollback. Seek separate review of behavior, privacy and rights before sharing. Submit only material you can license under MIT.
