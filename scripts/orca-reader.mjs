// Run only on a frozen, private, synthetic preview supplied by the trusted host.
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import { userInfo } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { z } from "zod";

const run = promisify(execFile);
const hash = (value) => createHash("sha256").update(value).digest("hex");
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const report = z.strictObject({
  version: z.string().regex(/^\d+(?:\.\d+)+$/),
  browser: z.string().regex(/^Mozilla Firefox [\d.]+esr$/),
  target: digest,
  session: digest,
  observations: z
    .array(
      z.strictObject({
        action: z.literal("Tab"),
        role: z.string().regex(/^[a-z ]{2,48}$/),
        label: digest,
        speech: digest,
      }),
    )
    .length(2),
});
const worker = fileURLToPath(new URL("./orca-reader.py", import.meta.url));
function requireValid(value) {
  if (!value) throw Error("Screen reader evidence missing");
}

export async function observeOrca({
  expectedUrl,
  phrases,
  site,
  image,
  dockerPath,
}) {
  try {
    const url = new URL(expectedUrl);
    requireValid(
      url.origin === "http://127.0.0.1:" + url.port &&
        Number(url.port) >= 1024 &&
        url.origin + url.pathname === expectedUrl &&
        !url.pathname.startsWith("//"),
    );
    requireValid(
      Array.isArray(phrases) &&
        phrases.length === 2 &&
        phrases.every(
          (p) =>
            typeof p === "string" &&
            /^[^\x00-\x1f]{2,100}$/.test(p) &&
            p === p.trim(),
        ) &&
        phrases[0].toLowerCase() !== phrases[1].toLowerCase(),
    );
    requireValid(
      isAbsolute(dockerPath) &&
        /^sha256:[a-f0-9]{64}$/.test(image) &&
        isAbsolute(site) &&
        realpathSync(site) === site &&
        lstatSync(site).isDirectory() &&
        site !== "/" &&
        !/[,"\r\n]/.test(site + worker),
    );
    const socket =
      process.platform === "darwin"
        ? join(userInfo().homedir, ".docker/run/docker.sock")
        : "/var/run/docker.sock";
    requireValid(lstatSync(socket).isSocket());
    const child = run(
      dockerPath,
      [
        "--host",
        "unix://" + socket,
        "run",
        "--pull=never",
        "--rm",
        "-i",
        "--network=none",
        "--read-only",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        "--user=1000:1000",
        "--tmpfs",
        "/tmp:rw,nosuid,nodev,size=384m",
        "--shm-size=256m",
        "--pids-limit=512",
        "--memory=1536m",
        "--cpus=2",
        "--mount",
        "type=bind,source=" + site + ",target=/site,readonly",
        "--mount",
        "type=bind,source=" + worker + ",target=/worker.py,readonly",
        "--env",
        "HOME=/tmp/home",
        "--env",
        "XDG_RUNTIME_DIR=/tmp/runtime",
        "--env",
        "XDG_CONFIG_HOME=/tmp/config",
        "--env",
        "GTK_MODULES=gail:atk-bridge",
        "--env",
        "NO_AT_BRIDGE=0",
        "--env",
        "MOZ_ENABLE_WAYLAND=0",
        "--env",
        "MOZ_ACCESSIBILITY_ATSPI=1",
        "--entrypoint",
        "/usr/bin/timeout",
        image,
        "-k",
        "3",
        "42",
        "dbus-run-session",
        "--",
        "xvfb-run",
        "-a",
        "--server-args=-screen 0 1440x1080x24 -nolisten tcp",
        "/usr/bin/python3",
        "-I",
        "/worker.py",
      ],
      {
        cwd: "/",
        env: { PATH: "/usr/bin:/bin" },
        timeout: 55000,
        maxBuffer: 128 * 1024,
      },
    );
    child.child.stdin.on("error", () => {});
    child.child.stdin.end(JSON.stringify({ expectedUrl, phrases }));
    const result = report.parse(
      JSON.parse(
        (await child).stdout.replace(
          /^SpiRegistry daemon is running with well-known name - org\.a11y\.atspi\.Registry\n/,
          "",
        ),
      ),
    );
    requireValid(
      result.target === hash(expectedUrl) &&
        result.observations.every((row, i) => row.label === hash(phrases[i])),
    );
    return {
      method: "screen-reader-session",
      reader: "Orca",
      platform: "Linux",
      image,
      ...result,
    };
  } catch {
    // Keep raw speech, URLs and potential browser diagnostics in the disposable session.
    throw Error("Screen reader evidence missing");
  }
}
