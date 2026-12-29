"""Observe two real, sequential Orca announcements inside a disposable Linux session."""

import hashlib
import http.server
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess as sp
import sys
import threading
import time
from urllib.parse import urlsplit

import pyatspi


def require(condition):
    if not condition:
        raise RuntimeError("Missing screen reader evidence")


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def normalize(text):
    return " ".join(text.casefold().split())


def command(*args):
    return sp.check_output(args, stderr=sp.DEVNULL, timeout=5, text=True).strip()


def launch(*args):
    return sp.Popen(args, stdout=sp.DEVNULL, stderr=sp.DEVNULL, stdin=sp.DEVNULL)


class StaticPage(http.server.SimpleHTTPRequestHandler):
    def list_directory(self, path):
        self.send_error(404)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; style-src 'self' 'unsafe-inline'; "
                         "img-src 'self' data:; frame-src 'none'; object-src 'none'; "
                         "base-uri 'none'; form-action 'none'; worker-src 'none'")
        super().end_headers()


def wait_for_page(url, firefox, reader):
    # Wait for the intended document in the accessibility bus before sending a key.
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        require(reader.poll() is None and firefox.poll() is None)
        for app in pyatspi.Registry.getDesktop(0):
            if app and app.name == "Firefox":
                docs = pyatspi.utils.findAllDescendants(app, lambda x: x.getRoleName() == "document web")
                for doc in docs:
                    if (doc.queryDocument().getAttributeValue("DocURL") == url and
                            doc.childCount > 0 and not doc.getState().contains(pyatspi.STATE_BUSY)):
                        return
        time.sleep(0.25)
    raise RuntimeError("Preview did not reach the accessibility bus")


def focused_role(url, phrase):
    # Only accept a focused object below the exact web document, never browser chrome.
    roles = []
    for app in pyatspi.Registry.getDesktop(0):
        if not app or app.name != "Firefox":
            continue
        find = pyatspi.utils.findAllDescendants
        for doc in find(app, lambda x: x.getRoleName() == "document web"):
            if doc.queryDocument().getAttributeValue("DocURL") != url:
                continue
            for item in find(doc, lambda x: x.getState().contains(pyatspi.STATE_FOCUSED)):
                require(normalize(item.name) == normalize(phrase))
                roles.append(item.getRoleName())
    require(len(roles) == 1)
    return roles[0]


def announcements(log):
    # Diagnostic bytes need not be UTF-8. Decode the speech records strictly.
    records = re.findall(rb"^\d\d:\d\d:\d\d\.\d+ - SPEECH OUTPUT: '(.*)'\s*\{", log, re.M)
    return [record.decode("utf-8", errors="strict") for record in records]


def observe(url, phrases):
    os.chdir("/site")
    # Match the private tmpfs layout defined by the container launcher.
    config_root = Path(os.environ["XDG_CONFIG_HOME"])
    for directory in (Path.home(), Path("/tmp/runtime"), config_root):
        directory.mkdir(mode=0o700, exist_ok=True)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", urlsplit(url).port), StaticPage)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    launch("openbox")
    command("gsettings", "set", "org.gnome.desktop.interface", "toolkit-accessibility", "true")
    command("gsettings", "set", "org.gnome.desktop.a11y.applications", "screen-reader-enabled", "true")
    # Use the speech server with an isolated ALSA sink. Never capture host audio.
    Path.home().joinpath(".asoundrc").write_text("pcm.!default { type null }\n")
    config = config_root / "speech-dispatcher"
    shutil.copytree("/etc/speech-dispatcher", config)
    with (config / "speechd.conf").open("a") as stream:
        stream.write('\nAudioOutputMethod "alsa"\n')
    sp.run(["speech-dispatcher", "-d", "-L", "/tmp"], stdout=sp.DEVNULL,
           stderr=sp.DEVNULL, check=True, timeout=5)
    profile = Path("/tmp/profile")
    profile.mkdir()
    (profile / "user.js").write_text("""
user_pref("accessibility.force_disabled", -1);
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.aboutwelcome.enabled", false);
user_pref("browser.startup.page", 0);
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("network.captive-portal-service.enabled", false);
user_pref("network.connectivity-service.enabled", false);
""")
    version = command("orca", "--version")
    browser = command("firefox-esr", "--version")
    reader = launch("orca", "-e", "speech", "-d", "braille", "--debug-file=/tmp/orca.log")
    time.sleep(2)
    firefox = launch("firefox-esr", "--profile", str(profile), "--no-remote",
                     "--new-instance", "--new-window", url)
    time.sleep(3)
    wait_for_page(url, firefox, reader)
    time.sleep(1)
    roles = []
    for phrase in phrases:
        require(reader.poll() is None and firefox.poll() is None)
        command("xdotool", "key", "Tab")
        time.sleep(1)
        roles.append(focused_role(url, phrase))
        time.sleep(1)
    reader.send_signal(signal.SIGTERM)
    reader.wait(timeout=5)  # Flush the reader's buffered debug file.
    log = Path("/tmp/orca.log").read_bytes()
    speech = announcements(log)
    tabs = [i for i, line in enumerate(speech) if normalize(line) == "tab"]
    require(len(tabs) == len(phrases) and "Screen reader off." in speech)
    observations = []
    for index, (phrase, role) in enumerate(zip(phrases, roles)):
        start = tabs[index] + 1
        end = (tabs + [len(speech)])[index + 1]
        require(start < end)
        output = speech[start]
        require(normalize(output).startswith(normalize(phrase) + " "))
        require(normalize(role) in normalize(output)[len(normalize(phrase)):])
        observations.append({"action": "Tab", "role": role,
                             "label": digest(phrase), "speech": digest(output)})
    return {"version": version, "browser": browser, "target": digest(url),
            "observations": observations, "session": hashlib.sha256(log).hexdigest()}


if __name__ == "__main__":
    data = json.load(sys.stdin)
    result = observe(data["expectedUrl"], data["phrases"])
    print(json.dumps(result), flush=True)
