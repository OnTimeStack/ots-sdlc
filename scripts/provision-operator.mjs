// Build an isolated operator module from a reviewed engine build. Provisioning
// code is separate from enrolling an observer, approving a budget or signing.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, writeFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const source = fileURLToPath(new URL("../", import.meta.url));
function check(ok) {
  if (!ok) throw Error("Operator installation denied");
}

function privateRoot(root) {
  check(
    typeof root === "string" && isAbsolute(root) && realpathSync(root) === root,
  );
  const info = lstatSync(root);
  check(
    info.isDirectory() && info.uid === process.getuid() && !(info.mode & 0o077),
  );
  for (let parent = root; ; parent = dirname(parent)) {
    check(!lstatSync(join(parent, ".git"), { throwIfNoEntry: false }));
    if (dirname(parent) === parent) break;
  }
}
export function checkOperator(root, pin) {
  privateRoot(root);
  check(/^[a-f0-9]{64}$/.test(pin));
  const path = join(root, pin + ".mjs");
  const info = lstatSync(path);
  check(
    info.isFile() &&
      info.nlink === 1 &&
      info.uid === process.getuid() &&
      !(info.mode & 0o377) &&
      digest(readFileSync(path)) === pin,
  );
  return path;
}

export async function provisionOperator(root) {
  privateRoot(root);
  const result = await build({
    absWorkingDir: source,
    write: false,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node24",
    define: { "import.meta.main": "false" },
    metafile: true,
    stdin: {
      resolveDir: source,
      contents: [
        'export {runObserved} from "./scripts/independent-operator.mjs"',
        'export {startClientTransport} from "./scripts/client-transport.mjs"',
        'export {assessCampaign,bindings,progress} from "./scripts/autonomy.mjs"',
      ].join("\n"),
    },
  });
  check(
    result.outputFiles.length === 1 &&
      Object.values(result.metafile.outputs).every((o) =>
        o.imports.every((i) => i.path.startsWith("node:")),
      ),
  );
  const bytes = result.outputFiles[0].contents;
  const pin = digest(bytes);
  const path = join(root, pin + ".mjs");
  if (!lstatSync(path, { throwIfNoEntry: false }))
    writeFileSync(path, bytes, { flag: "wx", mode: 0o400, flush: true });
  checkOperator(root, pin);
  return { pin, observerEnrolled: false, authorized: false };
}

if (import.meta.main) {
  check(process.argv.length === 3);
  console.log(JSON.stringify(await provisionOperator(process.argv[2])));
}
