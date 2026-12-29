// Isolated OpenCode scheduler. No checkout scripts, keys or provider calls.
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import {
  readFileSync,
  writeFileSync,
  renameSync,
  lstatSync,
  realpathSync,
} from "node:fs";
import { advance, digest } from "./lifecycle.js";
export function rehearsal(directory) {
  const root = join(homedir(), ".local/share/ots-sdlc/opencode-routing");
  if (
    !directory?.startsWith(root + "/") ||
    !/^trial-[a-z0-9-]+\/coordinator$/.test(directory.slice(root.length + 1))
  )
    return;
  const base = dirname(directory);
  function secure(path, file = false) {
    const s = lstatSync(path);
    if (
      realpathSync(path) !== path ||
      s.uid !== process.getuid() ||
      s.mode & 0o077 ||
      (file
        ? !s.isFile() || s.nlink !== 1 || s.size > 1048576
        : !s.isDirectory())
    )
      throw Error("Private operator directory required");
  }
  secure(base);
  secure(directory);
  function read(name) {
    const path = join(base, name + ".json");
    if (!lstatSync(path, { throwIfNoEntry: false })) return;
    secure(path, true);
    return JSON.parse(readFileSync(path, "utf8"));
  }
  let previous;
  function tick() {
    let output;
    try {
      const input = read("request");
      if (
        !input ||
        !Number.isSafeInteger(input.expires) ||
        !(input.expires > Date.now())
      )
        output = { stage: "inactive", jobs: [], authorized: false };
      else
        output = {
          ...advance(input, read("responses") ?? {}, read("verification")),
          request: digest(input),
        };
    } catch {
      output = { stage: "blocked", jobs: [], authorized: false };
    }
    const value = JSON.stringify(output);
    if (previous === value) return;
    const temp = join(base, "schedule-" + process.pid + "-" + Date.now());
    writeFileSync(temp, value, { flag: "wx", mode: 0o600 });
    renameSync(temp, join(base, "schedule.json"));
    previous = value;
  }
  tick();
  const timer = setInterval(tick, 500);
  return () => clearInterval(timer);
}
