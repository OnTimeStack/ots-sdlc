// Retired entry point. Old automation must never silently configure another client.
console.error(
  "Delta support has ended. See the OpenCode section of docs/install.md.",
);
process.exitCode = 2;
