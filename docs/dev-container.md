# Local Dev Container

This optional profile builds the OTS SDLC source checkout with Git, Node and npm on Linux. Plugin users do not need Docker or a cloud account. Open the repository root in VS Code with Docker running in Linux container mode and the Dev Containers extension installed. Review the configuration, setup script, lockfile and package scripts before trusting the checkout. Choose **Dev Containers: Reopen in Container**. Wait for setup to finish.

From the integrated terminal run the local tour and the same verification command as the main CI job.

```sh
node scripts/tour.mjs
npm run verify
```

With the Dev Container CLI on the host, the equivalent commands from the checkout root are:

```sh
devcontainer up --workspace-folder .
devcontainer exec --workspace-folder . node scripts/tour.mjs
devcontainer exec --workspace-folder . npm run verify
```

## Lifecycle and limits

- The official Node image is pinned by digest. The first start downloads the image and locked dependencies. Setup checks the non-root user, Node against .nvmrc and npm against packageManager. It disables dependency lifecycle scripts and runs the repository build. Verification excludes the separate online advisory audit.
- Only the checkout is requested as a writable bind mount. The container shadows node_modules and dist with temporary Linux filesystems. Stopping it discards these outputs. Each start reinstalls from the lockfile, preferring the container's npm cache. An empty cache requires network access. Run the setup again after a lockfile change with `node .devcontainer/setup.mjs` inside the container. Rebuild after changing the image or configuration.
- Use **Dev Containers: Reopen Folder Locally** to return. Remove only this checkout's stopped container in Docker Desktop if desired. Source edits persist on the host. Empty mount directories may remain. Run the native setup separately for host dependencies.
- Use a clean, trusted checkout with ordinary directories. Keep secrets and private memory outside it. A writable checkout includes ignored files and Git metadata. Review editor credential forwarding separately. This profile does not request a Docker socket, privileged mode, host home, published ports or credentials. It does not isolate untrusted agents or block network access.
- A missing mount, root user or version mismatch stops setup. Check Docker file sharing, free memory and Linux container mode. Rebuild instead of removing the checks. Update the image digest together with the toolchain pins and validate a clean start and restart before releasing.

## Consumer projects

Use the trusted OTS SDLC executable from the project root. From a built checkout you can instead run Node with the absolute path to its dist/cli.js and the same arguments. The command needs no Docker daemon, model, GitHub account or network. Plugins provide instructions and require the separate CLI. The read-only MCP server has no write tool.

1. Run `ots-sdlc devcontainer`. Inspect the proposed config, runtimes, tools and warnings. Do not redirect the full preview into the configuration file.
2. After reviewing the project and authorizing the change, run `ots-sdlc devcontainer --write`. It scans the current checkout again and creates only `.devcontainer.json`. Review the actual diff before opening it. No overwrite or force mode is available.
3. Use a trusted Dev Containers client to open the project. Verify the installed versions against CI. Install project dependencies using the project's reviewed workflow. Verify native tests and a clean restart. To roll back, close the container and remove only the generated file after checking for subsequent edits.

For example, a frontend with .nvmrc set to 22.14.0 and packageManager set to pnpm@10.4.1 plus a backend with .python-version set to 3.12.4 selects both Node and Python, requests pnpm 10.4.1 and uses the vscode remote user. A compose.yaml adds a service review warning. The generator never runs Compose or copies its contents.

### Detection rules

| Runtime | Signals | Selection |
| --- | --- | --- |
| Node.js, JavaScript and TypeScript | package.json, npm/pnpm/Yarn lockfiles, .nvmrc, .node-version | Intersect numeric pins including volta.node with engines.node. Prefer Node 24 when compatible. Request explicit npm or pnpm versions from packageManager. Verify Yarn separately. |
| Python | pyproject.toml, requirements.txt, Pipfile, setup.py, uv.lock, .python-version | Use .python-version and simple single-line requires-python constraints. Prefer 3.13 when compatible. Review uv, Poetry or Pipenv separately. |
| Go | go.mod | Use its go directive as the requested version. Verify toolchain directives separately. |
| Rust | Cargo.toml | Use a numeric rust-toolchain or rust-toolchain.toml channel. Stable selects latest. |
| Java | pom.xml, build.gradle, build.gradle.kts, .java-version | Use a numeric JDK pin or 21. Request Maven or Gradle when detected. Check wrappers separately. |
| .NET | global.json, project and solution files | Use sdk.version from strict JSON. Without a pin review the latest SDK selection. |

The generator uses a digest-pinned Debian base and versioned [Dev Container Features](https://containers.dev/features). A floating-runtime warning means a full patch is unspecified. Verify versions and transitive downloads before trusting a build. The generated file selects tools only. It has no project lifecycle commands, secret forwarding, socket mounts or port publishing. Client defaults and repository mounts still apply. Unlike the contributor profile, consumer configurations share build directories with the checkout. Use a disposable clone for platform-specific dependency installation.

### Boundaries

- Scan the root, frontend, backend, web, api, client, server, mobile, apps, packages and services. Also check direct, non-hidden module directories under apps, packages and services. Ignore node_modules, dist, build and target children there. Limit discovery to 32 directories, 1,024 entries per directory and 128 KiB per metadata read. For custom layouts run from the selected module.
- Use numeric pins with one to three components. Simple constraints support bare versions, trailing .x, >=, < and caret on positive majors, with comma or whitespace intersections. This is a conservative selector, not a full semver, TOML or package resolver. Check other manifests and CI manually.
- Exit 0 reports preview or created. Exit 2 indicates a blocked request. Inspect existing .devcontainer or .devcontainer.json entries, mismatched pins, competing lockfiles in a module, unsafe paths or unsupported syntax. Split incompatible environments by module. Recognized Flutter/Dart, Bun, Deno, PHP Composer, Ruby Bundler, Elixir and Swift manifests require manual setup. Unrecognized languages can be missed in mixed projects.
- Use a trusted, stationary checkout. Recheck the configuration after any manifest change. No agent authorization, cloud provisioning, service inference, credential handling or CI parity is implied.
