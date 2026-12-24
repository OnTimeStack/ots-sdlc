import {
  lstatSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  realpathSync,
  readdirSync,
  rmdirSync,
  unlinkSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fixture, parseTrial } from "../domain/experiment.js";
import {
  lifecycle,
  type TrialAuthority,
  type TrialState,
} from "../application/experiment.js";
import { privateStore, fingerprint } from "./store.js";
import { identify } from "./local.js";
export function fixturePin(value: unknown) {
  return fingerprint(fixture.parse(value));
}
export function experimentPin(input: unknown) {
  return fingerprint(parseTrial(input));
}
const worker = `
if(!process.permission||['fs.read','fs.write','child','worker','addons'].some(scope=>process.permission.has(scope)))process.exit(2)
let input=''
process.stdin.setEncoding('utf8')
process.stdin.on('data',chunk=>{input+=chunk})
process.stdin.on('end',()=>{
const data=JSON.parse(input)
const accuracy=values=>100*values.filter((v,i)=>v===data.expected[i]).length/values.length
process.stdout.write(JSON.stringify({score:accuracy(data.candidate),baseline:accuracy(data.baseline)}))
})
`;
export function openExperiment(
  root: string,
  input: unknown,
  authority: TrialAuthority,
) {
  const exp = parseTrial(input),
    pin = fingerprint(exp),
    id = fingerprint([exp.plan.tenant, exp.plan.task]);
  const store = privateStore(root, "experiments");
  function owns(s: TrialState) {
    try {
      const dir = s.directory,
        file = join(dir, "owner");
      if (
        dirname(dir) !== root ||
        realpathSync(dir) !== dir ||
        fingerprint(identify(dir)) !== s.identity
      )
        return false;
      const meta = lstatSync(file);
      return (
        meta.isFile() &&
        meta.nlink === 1 &&
        meta.uid === process.getuid?.() &&
        meta.size === s.marker.length &&
        !(meta.mode & 0o077) &&
        !(lstatSync(dir).mode & 0o077) &&
        readFileSync(file, "utf8") === s.marker
      );
    } catch {
      return false;
    }
  }
  try {
    const directory = store.transaction(() => {
      const previous = store.read(id) as TrialState | null;
      if (previous) {
        if (previous.pin !== pin) throw Error("Trial already bound");
        return previous.directory;
      }
      const now = authority.now();
      const end = Math.min(
        now + exp.maxSeconds,
        exp.plan.expires,
        exp.plan.evaluation?.expires ?? exp.plan.expires,
      );
      if (
        !Number.isSafeInteger(now) ||
        now < 0 ||
        now >= exp.expires ||
        now >= end ||
        !Number.isSafeInteger(end) ||
        authority.current() !== pin ||
        authority.task(exp.plan.task) !== fingerprint(exp.plan) ||
        authority.killed(exp.killSwitch) !== false
      )
        throw Error("Trial not approved");
      const directory = mkdtempSync(join(root, "trial-"));
      const marker = randomUUID();
      writeFileSync(join(directory, "owner"), marker, {
        flag: "wx",
        mode: 0o600,
      });
      const state: TrialState = {
        pin,
        directory,
        marker,
        identity: fingerprint(identify(directory)),
        clock: now,
        end,
        expires: exp.expires,
        status: "active",
        attempts: 0,
        pending: null,
        spent: 0,
        observations: [],
        disposed: false,
      };
      store.save(id, state);
      return directory;
    });
    const api = lifecycle(exp, {
      now: () => authority.now(),
      current: () => authority.current(),
      task: (id) => authority.task(id),
      killed: (id) => authority.killed(id),
      verify: (binding, proof) => authority.verify(binding, proof),
      start: (plan) => authority.start(plan),
      hash: fingerprint,
      owns,
      update(fn) {
        return store.transaction(() => {
          const s = store.read(id) as TrialState;
          if (!s || s.pin !== pin) throw Error("Missing trial");
          const result = fn(s);
          store.save(id, s);
          return result;
        });
      },
      cleanup(s) {
        if (!owns(s) || readdirSync(directory).length !== 1) return false;
        unlinkSync(join(directory, "owner"));
        rmdirSync(directory);
        return true;
      },
      execute(input, seconds) {
        const result = spawnSync(
          process.execPath,
          [
            "--permission",
            "--max-old-space-size=32",
            "--disable-proto=throw",
            "-e",
            worker,
          ],
          {
            env: {},
            cwd: directory,
            input: JSON.stringify(input),
            encoding: "utf8",
            timeout: Math.min(2000, seconds * 1000),
            maxBuffer: 512,
            killSignal: "SIGKILL",
          },
        );
        if (result.status !== 0 || result.error) return null;
        return JSON.parse(result.stdout);
      },
    });
    return { ...api, directory, close: store.close };
  } catch (e) {
    store.close();
    throw e;
  }
}
