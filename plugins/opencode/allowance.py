"""Local macOS subscription controller. No prompts or credentials in the protocol."""

import concurrent.futures
import datetime as dt
import fcntl
import hashlib
import json
import math
import os
import pty
import pwd
import re
import select
import stat
import struct
import subprocess
import sys
import tempfile
import termios
import time
import zoneinfo
from pathlib import Path

ROOT = Path(__file__).resolve().parent
HOME = Path.home()
CLAUDE = HOME / ".local/bin/claude"
CODEX = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex"
OC = "/Applications/OpenCode.app/Contents/Resources/opencode-cli"
ENV = {
    "HOME": str(HOME),
    "PATH": str(HOME / ".local/bin") + ":/opt/homebrew/bin:/usr/bin:/bin",
    "TERM": "xterm-256color",
    "DISABLE_AUTOUPDATER": "1",
    "LANG": "en_US.UTF-8",
}
ENV.update(
    USER=pwd.getpwuid(os.getuid()).pw_name,
    LOGNAME=pwd.getpwuid(os.getuid()).pw_name,
    SHELL="/bin/zsh",
    TMPDIR=tempfile.gettempdir(),
)
PROVIDERS = ["openai", "claude-agent"]


INVALID = (
    ValueError,
    TypeError,
    LookupError,
    OSError,
    AttributeError,
    OverflowError,
    subprocess.SubprocessError,
)


def require(ok):
    if not ok:
        raise ValueError("unverified")


def private(path):
    info = path.lstat()
    require(
        path.resolve() == path
        and info.st_uid == os.getuid()
        and not (info.st_mode & 0o077)
    )
    require(
        stat.S_ISDIR(info.st_mode)
        if path == ROOT
        else stat.S_ISREG(info.st_mode) and info.st_nlink == 1
    )


def read(name):
    path = ROOT / name
    private(path)
    return json.loads(path.read_bytes())


def save(name, data):
    with tempfile.NamedTemporaryFile(dir=ROOT, mode="w", delete=False) as tmp:
        json.dump(data, tmp, separators=(",", ":"))
        tmp.flush()
        os.fsync(tmp.fileno())
    os.replace(tmp.name, ROOT / name)
    fd = os.open(ROOT, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def local(*args):
    return json.loads(
        subprocess.check_output(
            args, cwd=ROOT, env=ENV, stderr=subprocess.DEVNULL, timeout=9
        )
    )


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def login(provider):
    records = local(OC, "api", "credential.list")["data"]
    active = [r for r in records if r["active"] and r["integrationID"] == provider]
    require(len(active) == 1)
    account = active[0]["value"]
    if provider == "openai":
        require(
            account["type"] == "oauth"
            and account["methodID"] == "chatgpt-token-sharing"
        )
        require(account["expires"] > time.time() * 1000 + 120000)
        return digest(account["metadata"]["email"])
    require(account == {"type": "external", "methodID": "claude-login"})
    info = local(CLAUDE, "auth", "status", "--json")
    require(
        info["loggedIn"]
        and info["authMethod"] == "claude.ai"
        and info["apiProvider"] == "firstParty"
    )
    require(info["subscriptionType"] in ("pro", "max") and info.get("email"))
    return digest(info["email"])


def codex(account):
    p = subprocess.Popen(
        [CODEX, "app-server", "--listen", "stdio://"],
        cwd=ROOT,
        env=ENV,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        bufsize=0,
    )

    def rpc(method, number=None, params=None):
        message = {"method": method, "params": params}
        if number is not None:
            message["id"] = number
        p.stdin.write(json.dumps(message).encode() + b"\n")
        if number is None:
            return
        deadline = time.time() + 8
        while time.time() < deadline and select.select([p.stdout], [], [], 8)[0]:
            packet = json.loads(p.stdout.readline())
            if packet.get("id") == number:
                return packet["result"]
        raise TimeoutError()

    try:
        rpc(
            "initialize",
            1,
            {"clientInfo": {"name": "ots_allowance", "version": "1.0.0"}},
        )
        rpc("initialized")
        auth = rpc("account/read", 2, {"refreshToken": False})["account"]
        require(digest(auth["email"]) == account)
        models = rpc("model/list", 3, {"includeHidden": False})["data"]
        quota = rpc("account/rateLimits/read", 4)["rateLimits"]
        require(
            quota.get("planType") in ("prolite", "plus", "pro")
            and not quota.get("rateLimitReachedType")
        )
        require(
            quota["credits"]["hasCredits"] is False
            and quota["credits"]["unlimited"] is False
        )
        windows = [quota["primary"]]
        if quota.get("secondary"):
            windows.append(quota["secondary"])
        return {
            "plan": quota["planType"],
            "account": account,
            "models": [
                m["model"] for m in models if m.get("model", "").startswith("gpt-")
            ],
            "windows": [
                [w["usedPercent"], w["resetsAt"], w["windowDurationMins"]]
                for w in windows
            ],
            "at": time.time(),
        }
    finally:
        p.terminate()
        try:
            p.wait(timeout=2)
        except subprocess.TimeoutExpired:
            p.kill()


def claude(account, directory):
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 130, 200, 0, 0))
    proc = subprocess.Popen(
        [CLAUDE, "--setting-sources", "", "--strict-mcp-config", "--tools", ""],
        stdin=slave,
        stdout=slave,
        stderr=slave,
        cwd=directory,
        env=ENV,
    )
    os.close(slave)

    def screen(seconds):
        buf = b""
        deadline = time.time() + seconds
        while time.time() < deadline and len(buf) < 1000000:
            if select.select([master], [], [], 0.12)[0]:
                buf += os.read(master, 65536)
        return re.sub(
            r"\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07]*\x07)",
            " ",
            buf.decode("utf8", "ignore"),
        )

    try:
        initial = screen(3)
        require(
            "trust" not in initial.lower()
            and "safety check" not in initial.lower()
            and "Claude Code" in initial
        )
        os.write(master, b"/usage")
        screen(0.8)
        os.write(master, b"\r")
        text = " ".join(re.sub(r"[^a-zA-Z0-9%:.,() /-]", " ", screen(5)).split())
        require(
            "Usage credits are off" in text
            or re.search(r"Usage credits .{0,30}are off /usage-credits to turn", text)
        )
        require(
            not re.search(
                r"credits are on|extra usage is on|credits enabled", text, re.IGNORECASE
            )
        )
        zone = zoneinfo.ZoneInfo("America/Sao_Paulo")
        now = dt.datetime.now(zone)
        windows = []
        for label, minutes in [
            (r"Current session", 300),
            (r"Current week \(all models\)", 10080),
        ]:
            match = re.search(
                label + r".{0,20}?(\d+)% used Resets (.{1,26}?) \(America/Sao Paulo\)",
                text,
            )
            require(match)
            timing = match[2].replace(" at ", " ")
            fmt = "%I:%M%p" if ":" in timing else "%I%p"
            if minutes == 300:
                reset = dt.datetime.combine(
                    now.date(), dt.datetime.strptime(timing, fmt).time(), tzinfo=zone
                )
                if reset <= now:
                    reset += dt.timedelta(days=1)
            else:
                reset = dt.datetime.strptime(
                    str(now.year) + " " + timing, "%Y %b %d " + fmt
                ).replace(tzinfo=zone)
                if reset <= now:
                    reset = reset.replace(year=now.year + 1)
            windows.append([int(match[1]), int(reset.timestamp()), minutes])
        require(not re.search(r"Current week \((?!all models)", text))
        return {
            "plan": "claude-subscription",
            "account": account,
            "windows": windows,
            "at": time.time(),
        }
    finally:
        proc.terminate()
        os.close(master)
        try:
            proc.wait(timeout=2)
        except subprocess.TimeoutExpired:
            proc.kill()


def probe(provider, config):
    account = login(provider)
    require(config["accounts"][provider] == account)
    return (
        codex(account) if provider == "openai" else claude(account, config["directory"])
    )


def check(ledger):
    require(
        ledger["version"] == 1
        and ledger["paidMicroUSD"] == 0
        and ledger["count"] == len(ledger["events"])
    )
    require(len({e["claim"] for e in ledger["events"]}) == len(ledger["events"]))
    for e in ledger["events"]:
        require(
            e["provider"] in PROVIDERS
            and type(e["points"]) == int
            and 0 < e["points"] <= 100
            and e["resets"]
            and all(type(x) == int and x > 0 for x in e["resets"])
        )
        require(re.fullmatch("[0-9a-f]{64}", e["claim"]) and e["paidMicroUSD"] == 0)


def budget(ledger, provider, state, size, now):
    require(0 <= now - state["at"] <= 45 and state["windows"] and 0 < size <= 40000)
    points = (5 if provider == "openai" else 10) * math.ceil(size / 20000)
    windows = []
    durations = [w[2] for w in state["windows"]]
    require(10080 in durations and len(set(durations)) == len(durations))
    require(provider == "openai" or 300 in durations)
    for used, reset, minutes in state["windows"]:
        require(
            type(used) in (int, float)
            and 0 <= used <= 100
            and type(reset) == int
            and minutes in (300, 10080)
        )
        require(300 < reset - now <= minutes * 60 + 120)
        prior = sum(
            e["points"]
            for e in ledger["events"]
            if e["provider"] == provider
            and any(abs(reset - r) <= 120 for r in e["resets"])
        )
        windows.append(
            {"used": used, "reset": reset, "reserved": prior, "minutes": minutes}
        )
    return {
        "available": all(w["used"] + w["reserved"] + points <= 95 for w in windows),
        "points": points,
        "windows": windows,
        "models": state.get("models"),
        "at": state["at"],
    }


def main(req):
    private(ROOT)
    config = read("settings.json")
    require(req["directory"] == config["directory"])
    require(all(type(req[k]) == int and req[k] > 0 for k in ("input", "output")))
    size = req["input"] + req["output"]
    action = req["action"]
    require(action in ("inspect", "reserve"))
    providers = PROVIDERS if action == "inspect" else [req["provider"]]
    require(set(providers) <= set(PROVIDERS))
    private(ROOT / "lock")
    with open(ROOT / "lock", "r") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        ledger = read("ledger.json")
        check(ledger)
        cache = read("cache.json")

        def status(provider):
            try:
                state = cache.get(provider, {})
                if (
                    0 <= time.time() - state.get("at", 0) < 25
                    and state.get("account") == config["accounts"][provider]
                    and login(provider) == state["account"]
                ):
                    return state
                return probe(provider, config)
            except INVALID:
                return None

        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            results = dict(zip(providers, pool.map(status, providers)))
        output = {}
        for provider, state in results.items():
            if not state:
                cache.pop(provider, None)
                continue
            cache[provider] = state
            try:
                output[provider] = budget(ledger, provider, state, size, time.time())
            except INVALID:
                cache.pop(provider, None)
        save("cache.json", cache)
        if action == "inspect":
            return output
        provider = providers[0]
        quota = output[provider]
        require(quota["available"] and req["model"] in config["models"][provider])
        require(provider != "openai" or req["model"] in quota["models"])
        require(re.fullmatch(r"ots-[a-z-]+", req["agent"]))
        require(req["claim"] not in {e["claim"] for e in ledger["events"]})
        entry = {
            "claim": req["claim"],
            "provider": provider,
            "model": req["model"],
            "agent": req["agent"],
            "points": quota["points"],
            "at": int(time.time()),
            "resets": [w["reset"] for w in quota["windows"]],
            "observed": [w["used"] for w in quota["windows"]],
            "paidMicroUSD": 0,
        }
        ledger["events"].append(entry)
        ledger["count"] += 1
        check(ledger)
        save("ledger.json", ledger)
        return {"claim": entry["claim"], "reserved": True}


if __name__ == "__main__":
    try:
        print(json.dumps(main(json.load(sys.stdin))))
    except INVALID:
        print("{}")
