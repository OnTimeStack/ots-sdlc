"""Offline smoke probe for one reviewed synthetic fixture. No project commands."""
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

# Pin all stages before compiling anything, including test code and file names.
APPROVED = "d49b77d44b3bafe84335d1d219b3b491c457004f350145266954eaa77d72bf61"
DRIVER = r'''
#include <stdio.h>
void Print(const char *key,int n){printf("%s%d\n",key,n);}
#include "model_test.mq5"
int main(){
  OnTick();
  const int failures_seen=(int)OnTester();
  for(int live=0;live<2;++live)
    for(int n=-2;n<=4;++n)
      printf("%d",paper(live) && allowed(n));
  return failures_seen;
}
'''


def require(condition):
    if not condition:
        raise ValueError("Unverified observation")


def approved(raw):
    require(hashlib.sha256(raw).hexdigest() == APPROVED)
    return json.loads(raw)


def portable(cases):
    compiler = shutil.which("clang++") or shutil.which("g++")
    if not compiler:
        return dict(status="UNKNOWN", reason="missing-compiler")
    # Independent synthetic position requests, including rejected live requests.
    oracle = "".join(str(int(not live and 0 <= n <= 2))
                     for live in (False, True) for n in range(-2, 5))
    for case in cases:
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            for name, data in case["files"].items():
                (root / name).write_bytes(data.encode())
            (root / "driver.cpp").write_bytes(DRIVER.encode())
            exe = root / ("probe.exe" if sys.platform == "win32" else "probe")
            subprocess.run([compiler, "-std=c++17", "-Wall", "-Werror",
                            "driver.cpp", "-o", str(exe)], cwd=root,
                           check=True, capture_output=True, timeout=20)
            result = subprocess.run([str(exe)], cwd=root, timeout=5,
                                    capture_output=True, text=True)
            count = case["expected"]
            decisions = oracle[:4] + "0" + oracle[5:] if count else oracle
            require(result.returncode == count and not result.stderr and
                    result.stdout == f"OTS_FAILURES={count}\n{decisions}")
    return dict(status="PASS", observed=["pass", "assertion", "pass"],
                requestsPerStage=14)


def decode(raw):
    if raw.startswith(b"\xff\xfe"):
        return raw.decode("utf-16")
    return raw.decode("utf-16-le" if b"\x00" in raw else "utf-8-sig")


def configuration(expert, symbol, start, end):
    from datetime import date
    require(re.fullmatch(r"[A-Za-z0-9_.-]{1,32}", symbol))
    require(all(re.fullmatch(r"\d{4}-\d{2}-\d{2}", d) for d in (start, end)))
    require(date.fromisoformat(start) < date.fromisoformat(end))
    require(re.fullmatch(r"[A-Za-z0-9_]+", expert))
    return f"""[Common]
ProxyEnable=0
[Experts]
AllowLiveTrading=0
AllowDllImport=0
[Tester]
Expert={expert}\\{expert}.ex5
Symbol={symbol}
Period=H1
Model=2
FromDate={start.replace('-', '.')}
ToDate={end.replace('-', '.')}
Optimization=0
Visual=0
UseLocal=1
UseRemote=0
UseCloud=0
Report={expert}.htm
ReplaceReport=0
ShutdownTerminal=1
"""


def verify_log(log, expected):
    markers = [line for line in log.splitlines() if "OTS_FAILURES" in line]
    require(len(markers) == 1 and
            re.search(r"\bOTS_FAILURES=" + str(expected) + r"\s*$", markers[0]))


def digest(data):
    return hashlib.sha256(data).hexdigest()


def bounded(path, offset=0):
    require(not path.is_symlink() and path.is_file() and
            0 <= path.stat().st_size - offset <= 16 * 1024 * 1024)
    with path.open("rb") as stream:
        stream.seek(offset)
        data = stream.read(16 * 1024 * 1024 + 1)
        require(len(data) <= 16 * 1024 * 1024)
        return data


# Seatbelt permits the Wine IPC and local tester, but no remote IP traffic.
OFFLINE = """(version 1)
(allow default)
(deny network*)
(allow network* (local unix-socket) (remote unix-socket))
(allow network-inbound network-bind (local ip "localhost:*"))
(allow network-outbound (remote ip "localhost:*"))
"""


# UDP connect selects a route without sending a packet.
NETWORK_CHECK = """
import errno, socket
for family, host in [(socket.AF_INET, "192.0.2.1"), (socket.AF_INET6, "2001:db8::1")]:
    for kind in (socket.SOCK_DGRAM, socket.SOCK_STREAM):
        with socket.socket(family, kind) as route:
            route.setblocking(False)
            if route.connect_ex((host, 443)) != errno.EPERM:
                raise SystemExit(1)
with socket.socket() as server, socket.socket() as client:
    server.bind(("127.0.0.1", 0))
    server.listen()
    client.settimeout(2)
    client.connect(server.getsockname())
"""


def wine_tools():
    return Path("/Applications/MetaTrader 5.app/Contents/SharedSupport/wine/bin")


def prepare_wine(path):
    import zipfile
    base = Path(path)
    tools = wine_tools()
    require(sys.platform == "darwin" and base.is_absolute() and
            base.resolve() == base and not base.exists())
    base.mkdir(mode=0o700)
    prefix = base / "prefix"
    env = dict(PATH=str(tools) + ":/usr/bin:/bin", HOME=str(base),
               LANG="en_US.UTF-8", WINEPREFIX=str(prefix), WINEDEBUG="-all",
               WINEDLLOVERRIDES="mscoree,mshtml=")
    sandbox = ["/usr/bin/sandbox-exec", "-p", OFFLINE]
    for exe, args in (("wine", ["wineboot.exe", "-i"]), ("wineserver", ["-w"])):
        subprocess.run([*sandbox, str(tools / exe), *args], env=env, cwd=base,
                       timeout=120, check=True, stdin=subprocess.DEVNULL,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    require((prefix / "drive_c").resolve() == prefix / "drive_c")
    root = prefix / "drive_c/MT5"
    root.mkdir()
    for folder in ("MQL5/Scripts", "MQL5/Experts", "Tester/logs", "MQL5/Logs"):
        (root / folder).mkdir(parents=True, exist_ok=True)
    # Only the vendor binaries and bundled market data. No user profile or credentials.
    with zipfile.ZipFile(tools.parents[2] / "Resources/payload") as archive:
        for entry in archive.infolist():
            if not entry.filename.startswith("MetaTrader 5/") or entry.is_dir():
                continue
            relative = entry.filename[len("MetaTrader 5/"):]
            if relative not in ("metaeditor64.exe", "terminal64.exe", "metatester64.exe") and not (
                    relative.startswith(("Bases/Default/history/", "Bases/Default/symbols/"))
                    and relative.endswith((".dat", ".hcc"))):
                continue
            target = root / relative
            require(target.resolve().is_relative_to(root) and ".." not in target.parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(entry) as src, target.open("xb") as dest:
                shutil.copyfileobj(src, dest)
    require(all((root / name).is_file() for name in
                ("metaeditor64.exe", "terminal64.exe", "metatester64.exe")))
    (prefix / ".ots-mql5").write_bytes(b"disposable-v1")
    return dict(status="PASS", prepared=True)


def wine_path(prefix, path):
    drive = prefix / "drive_c"
    require(drive.resolve() == drive and path.resolve(strict=True) == path)
    parts = path.relative_to(drive).parts
    require(all(re.fullmatch(r"[A-Za-z0-9_. -]+", part) for part in parts))
    return "C:\\" + "\\".join(parts)


def wine_launcher(prefix, tools):
    # A marker guards against selecting a personal Wine profile by accident.
    require(prefix.resolve() == prefix and prefix.is_absolute() and
            bounded(prefix / ".ots-mql5") == b"disposable-v1" and
            (prefix / "dosdevices/c:").resolve() == prefix / "drive_c")
    env = dict(PATH=str(tools) + ":/usr/bin:/bin", HOME=str(prefix.parent),
               LANG="en_US.UTF-8", WINEPREFIX=str(prefix), WINEDEBUG="-all",
               WINEDLLOVERRIDES="mscoree,mshtml=")
    command = ["/usr/bin/sandbox-exec", "-p", OFFLINE]

    def call(name, *args, timeout):
        proc = subprocess.run([*command, str(tools / name), *args], env=env,
                              cwd=prefix, timeout=timeout, stdin=subprocess.DEVNULL,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return proc.returncode

    require(call(sys.executable, "-I", "-B", "-c", NETWORK_CHECK, timeout=10) == 0)
    # Do not attach to an existing, potentially network-enabled Wine server.
    require(call("wineserver", "-w", timeout=15) == 0)

    def launch(exe, mode, arg, *extra):
        flag, value = arg.split(":", 1)
        require(flag in ("/compile", "/config"))
        try:
            code = call("wine", wine_path(prefix, exe), mode,
                        flag + ":" + wine_path(prefix, Path(value)), *extra, timeout=180)
            require(call("wineserver", "-w", timeout=30) == 0)
        except subprocess.TimeoutExpired:
            call("wineserver", "-k", timeout=10)
            require(call("wineserver", "-w", timeout=15) == 0)
            raise
        return code
    return launch


def compiled(root, folder, name, files, launch):
    folder.mkdir()
    source = folder / (name + ".mq5")
    for key, data in files.items():
        target = source if key == "model_test.mq5" else folder / key
        target.write_bytes(data.encode())
    rc = launch(root / "metaeditor64.exe", "/portable", f"/compile:{source}", "/log")
    # Build 6275 returns 1 on success. Never rely on its exit code alone.
    require(rc in (0, 1))
    log = bounded(source.with_suffix(".log"))
    binary = bounded(source.with_suffix(".ex5"))
    summaries = re.findall(r"\b(\d+) errors?, (\d+) warnings?\b", decode(log))
    require(binary and summaries == [("0", "0")])
    return source, log, binary


class AccountRequired(Exception):
    pass


def script_config(name, symbol):
    require(re.fullmatch(r"[A-Za-z0-9_]+", name))
    require(re.fullmatch(r"[A-Za-z0-9_.-]{1,32}", symbol))
    return ("[Common]\nProxyEnable=0\n[Experts]\nAllowLiveTrading=0\nAllowDllImport=0\n[StartUp]\n"
            f"Script={name}\\{name}.ex5\nSymbol={symbol}\nPeriod=H1\nShutdownTerminal=1\n")


class TerminalUnavailable(Exception):
    pass


def log_offsets(folder):
    return {p: p.stat().st_size for p in folder.glob("*.log")
            if re.fullmatch(r"[0-9]{8}\.log", p.name)}


def fresh_logs(folder, offsets):
    return "\n".join(decode(bounded(p, offsets.get(p, 0)))
                      for p in sorted(log_offsets(folder)))


def run_terminal(root, folder, config, logs, launch):
    # Loopback remains available for local agents. Refuse saved proxy routes.
    settings = root / "config/common.ini"
    if settings.is_symlink() or settings.exists():
        require(settings.resolve() == root.resolve() / "config/common.ini")
        for line in decode(bounded(settings)).splitlines():
            if line.strip().casefold().startswith("proxyenable"):
                require(re.fullmatch(r"ProxyEnable\s*=\s*0", line.strip(), re.I))
    ini = folder / "test.ini"
    data = config.replace("\n", "\r\n").encode("utf-16")
    ini.write_bytes(data)
    offsets = log_offsets(logs)
    terminal_logs = root / "logs"
    before = log_offsets(terminal_logs)
    try:
        rc = launch(root / "terminal64.exe", "/portable", f"/config:{ini}")
    except subprocess.TimeoutExpired:
        rc = None
    require(bounded(ini) == data)
    journal = fresh_logs(logs, offsets)
    diagnostics = fresh_logs(terminal_logs, before)
    if "tester not started because the account is not specified" in (journal + diagnostics):
        raise AccountRequired()
    if "[Tester]" in config and "OTS_FAILURES=" not in journal and any(
            "\tTester\t" in line and
            "terminal is not synchronized with the trade server before start" in line.lower()
            for line in diagnostics.splitlines()):
        raise TerminalUnavailable("offline-synchronization-required")
    if rc is None:
        raise TerminalUnavailable("terminal-timeout")
    require(rc == 0)
    return journal


def verify_tester_journal(journal, name):
    # A second expert can print an identical assertion marker.
    experts = re.findall(r'(?i)"([^"\r\n]+\.ex5)"', journal)
    expected = name + ".ex5"
    require(experts and all(re.split(r"[\\/]", path)[-1] == expected for path in experts))
    require(journal.index('"' + experts[0] + '"') < journal.index("OTS_FAILURES"))
    require("no history data" not in journal.lower())


def verify_local_run(journal, name, symbol, start, end):
    """Bind the assertion to one completed local run in an English MT5 journal."""
    lines = journal.splitlines()

    def one(pattern):
        hits = [i for i, line in enumerate(lines) if re.search(pattern, line, re.I)]
        require(len(hits) == 1)
        return hits[0]

    for label in ("Cloud servers switched", "Local network farm switched",
                  "cloud network mode is"):
        states = re.findall(re.escape(label) + r"\s+(\S+)", journal, re.I)
        require(states and all(state.lower() == "off" for state in states))

    agent = one(r"\bconnecting to ")
    endpoint = re.search(r"\bconnecting to 127\.0\.0\.1:(\d+)\s*$", lines[agent], re.I)
    require(endpoint and 0 < int(endpoint[1]) <= 65535)
    market = r"(?<![\w.-])" + re.escape(symbol) + r",H1: "
    first, last = (re.escape(date.replace("-", ".")) for date in (start, end))
    started = one(market + r"testing of (?:.*[\\/])?" + re.escape(name) +
                  r"\.ex5 from " + first + r" 00:00(?::00)? to " + last +
                  r" 00:00(?::00)? started\s*$")
    assertion = one(r"\bOTS_FAILURES=")
    replay = one(market + r"[1-9]\d* ticks, [1-9]\d* bars generated\b")
    finished = one(r"\btesting finished\s*$")
    require(agent < started < assertion < replay < finished)
    cores = [re.search(r"(?:^|\t)(Core \d+)\t", lines[i])
             for i in (agent, started, assertion, replay)]
    require(all(cores) and len({match[1] for match in cores}) == 1)
    return re.search(r"(\d+) ticks, (\d+) bars generated", lines[replay], re.I).groups()


def verify_preset(raw, expert, symbol, start, end):
    from configparser import ConfigParser, Error
    config = ConfigParser(interpolation=None)
    try:
        config.read_string(decode(raw))
        profile = config["Tester"]
        require(profile["Expert"].replace("/", "\\") == expert + "\\" + expert + ".ex5")
        for key, value in (("Symbol", symbol), ("Period", "H1"), ("Model", "2"),
                           ("FromDate", start.replace("-", ".")), ("ToDate", end.replace("-", ".")),
                           ("Optimization", "0"), ("Visual", "0")):
            require(profile[key] == value)
        # The observed last_year preset used Dates=2. Require explicit dates
        # above and reject this preset even if stale date fields remain.
        require(profile.get("Dates") != "2" and profile.get("UseLocal", "1") == "1")
        require(all(profile.get(k, "0") == "0" for k in ("UseCloud", "UseRemote")))
    except (Error, KeyError):
        raise ValueError("Unverified tester profile") from None


def verify_report(raw, expert, symbol, start, end):
    # Match full fields, not a substring of another run, symbol or date.
    from html import unescape
    text = " ".join(unescape(re.sub(r"<[^>]*>", " ", decode(raw))).split())

    def count(label):
        values = re.findall(r"\b" + label + r":\s*(\d+)(?=\s|$)", text, re.I)
        require(len(values) == 1)
        return values[0]

    require(count("Total Trades") == count("Total Deals") == "0")
    ticks, bars = count("Ticks"), count("Bars")
    require(ticks.isascii() and bars.isascii() and int(ticks) > 0 and int(bars) > 0)
    period = f"H1 ({start.replace('-', '.')} - {end.replace('-', '.')})"
    for field in (expert, symbol, period):
        require(re.search(r"(?<![\w.-])" + re.escape(field) + r"(?![\w.-])", text))

    return ticks, bars


def demo_check(root, symbol, launch):
    import secrets
    name = "OTS_" + secrets.token_hex(10)
    folder = root / "MQL5/Scripts" / name
    code = """void OnStart(){
      if(AccountInfoInteger(ACCOUNT_LOGIN)==0) Print("OTS_ACCOUNT=MISSING");
      else if(AccountInfoInteger(ACCOUNT_TRADE_MODE)==ACCOUNT_TRADE_MODE_DEMO
           && !TerminalInfoInteger(TERMINAL_TRADE_ALLOWED)
           && !TerminalInfoInteger(TERMINAL_CONNECTED)) Print("OTS_ACCOUNT=DEMO");
      else Print("OTS_ACCOUNT=REFUSED");
    }"""
    compiled(root, folder, name, {"model_test.mq5": code}, launch)
    journal = run_terminal(root, folder, script_config(name, symbol),
                           root / "MQL5/Logs", launch)
    rows = [line for line in journal.splitlines() if "OTS_ACCOUNT=" in line]
    require(len(rows) == 1 and name + " (" + symbol + ",H1)" in rows[0])
    if rows[0].endswith("OTS_ACCOUNT=MISSING"):
        raise AccountRequired()
    require(rows[0].endswith("OTS_ACCOUNT=DEMO"))


def stage(root, case, symbol, start, end, launch, script=False):
    import secrets
    name = "OTS_" + secrets.token_hex(10)
    config = configuration(name, symbol, start, end)
    folder = root / "MQL5" / ("Scripts" if script else "Experts") / name
    files = case["files"].copy()
    if script:
        config = script_config(name, symbol)
        body = files["model_test.mq5"]
        require(body.count("double OnTester()") == body.count("return (double)failures;") == 1)
        files["model_test.mq5"] = body.replace("double OnTester()", "void OnStart()").replace(
            "return (double)failures;", "")
    source, compile_log, binary = compiled(root, folder, name, files, launch)
    report = root / (name + ".htm")
    require(not report.exists())
    logs = root / ("MQL5/Logs" if script else "Tester/logs")
    journal = run_terminal(root, folder, config, logs, launch)
    verify_log(journal, case["expected"])
    require(name in journal and journal.index(name) < journal.index("OTS_FAILURES"))
    if script:
        require(any(name + " (" + symbol + ",H1)" in line and "OTS_FAILURES=" in line
                    for line in journal.splitlines()))
    else:
        verify_tester_journal(journal, name)
        replay = verify_local_run(journal, name, symbol, start, end)
        presets = root / "MQL5/Profiles/Tester"
        for preset in presets.glob(name + "*.ini"):
            require(preset.resolve() == root.resolve() / preset.relative_to(root))
            verify_preset(bounded(preset), name, symbol, start, end)
        html = bounded(report)
        require(verify_report(html, name, symbol, start, end) == replay)
    require(bounded(source.with_suffix(".ex5")) == binary)
    for key, content in files.items():
        require(bounded(source if key == "model_test.mq5" else folder / key) == content.encode())
    result = dict(stage=case["stage"], source=case["source"], failures=case["expected"],
                  directory=name, binary=digest(binary), compilerLog=digest(compile_log),
                  journal=digest(journal.encode()), compiledSource=digest(bounded(source)))
    if not script:
        result["report"] = digest(html)
    return result


def terminal(cases, mode, path, phase, symbol, start, end):
    require(phase in ("native", "start", "restart"))
    wine = mode in ("--wine-script", "--wine-tester")
    script = mode == "--wine-script"
    require(wine or mode == "--offline-terminal")
    base = Path(path)
    require(base.is_absolute() and not base.drive.startswith("\\") and base.resolve() == base)
    root = base / "drive_c/MT5" if wine else base
    if sys.platform != ("darwin" if wine else "win32") or not all(
            (root / name).is_file() for name in ("metaeditor64.exe", "terminal64.exe")):
        return dict(runtime="UNKNOWN", reason="isolated-platform-required")
    for p in (root / "MQL5" / ("Scripts" if script else "Experts"),
              root / ("MQL5/Logs" if script else "Tester/logs")):
        require(p.is_dir() and p.resolve() == p)
    if wine:
        launch = wine_launcher(base, wine_tools())
        if not script:
            configuration("Guard", symbol, start, end)
            for p in (root / "MQL5/Scripts", root / "MQL5/Logs"):
                require(p.is_dir() and p.resolve() == p)
            demo_check(root, symbol, launch)
    else:
        def launch(exe, *args):
            require(exe.resolve() == exe)
            return subprocess.run([str(exe), *args], cwd=root, timeout=180,
                                  capture_output=True).returncode
    observations = [stage(root, c, symbol, start, end, launch, script) for c in cases]
    result = dict(phase=phase, observations=observations, fixture=cases[0]["fixture"],
                  observed=["pass", "assertion", "pass"])
    if script:
        return dict(runtime="UNKNOWN", reason="strategy-tester-required",
                    script=dict(status="PASS", **result))
    return dict(runtime="PASS", runner="strategy-tester", **result)


if __name__ == "__main__":
    try:
        batch = approved(sys.stdin.buffer.read(32768))
        if len(sys.argv) == 1:
            result = portable(batch)
        elif len(sys.argv) == 3 and sys.argv[1] == "--wine-prepare":
            result = prepare_wine(sys.argv[2])
        else:
            require(len(sys.argv) == 7)
            result = terminal(batch, *sys.argv[1:])
        print(json.dumps(dict(result, authorized=False)))
        sys.exit(0 if result.get("script", result).get("status", result.get("runtime")) == "PASS" else 2)
    except TerminalUnavailable as unavailable:
        print(json.dumps(dict(runtime="UNKNOWN", reason=str(unavailable), authorized=False)))
        sys.exit(2)
    except AccountRequired:
        print(json.dumps(dict(runtime="UNKNOWN", reason="account-required", authorized=False)))
        sys.exit(2)
    except (ValueError, OSError, subprocess.SubprocessError):
        print(json.dumps(dict(status="FAIL", authorized=False, reason="unverified-run")))
        sys.exit(1)
