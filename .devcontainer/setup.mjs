import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";

// Refuse to let npm ci clean host dependencies if a client ignored the mounts.
const mounts =
  process.platform === "linux"
    ? readFileSync("/proc/self/mountinfo", "utf8").split("\n")
    : [];
for (const path of ["node_modules", "dist"]) {
  const target = "/workspaces/ots-sdlc/" + path;
  if (
    process.cwd() !== "/workspaces/ots-sdlc" ||
    !mounts.some(
      (line) => line.split(" ")[4] === target && line.includes(" - tmpfs "),
    ) ||
    !lstatSync(path).isDirectory()
  ) {
    console.error(
      "Expected an isolated tmpfs mount at " +
        path +
        ". Rebuild the Dev Container.",
    );
    process.exit(1);
  }
}

const read = (name) => readFileSync(name, "utf8").trim();
const npm = execFileSync("npm", ["--version"], { encoding: "utf8" }).trim();
if (
  process.getuid() === 0 ||
  process.versions.node !== read(".nvmrc") ||
  "npm@" + npm !== JSON.parse(read("package.json")).packageManager
) {
  console.error(
    "Expected a non-root user and the repository's pinned Node and npm versions.",
  );
  process.exit(1);
}
execFileSync(
  "npm",
  ["ci", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund"],
  { stdio: "inherit" },
);
execFileSync("npm", ["run", "build"], { stdio: "inherit" });
