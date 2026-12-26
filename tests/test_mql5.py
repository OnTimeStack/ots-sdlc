"""Exercise the portable oracle and the offline terminal protocol without MT5."""
import runpy
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
probe = runpy.run_path(str(ROOT / "scripts/mql5.py"))


class HybridProbe(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw = subprocess.check_output([
            "node", "--input-type=module", "-e",
            'import {strategyCases} from "./scripts/strategy-probe.mjs";'
            'process.stdout.write(JSON.stringify(strategyCases()))',
        ], cwd=ROOT)
        cls.cases = probe["approved"](cls.raw)

    def test_reject_unreviewed_source(self):
        with self.assertRaises(ValueError):
            probe["approved"](self.raw.replace(b"OnTick()", b"OnTimer()"))

    def test_configuration_is_local_only(self):
        config = probe["configuration"]("Expert", "EURUSD", "2024-01-01", "2024-02-01")
        for flag in ("ProxyEnable=0", "AllowLiveTrading=0", "AllowDllImport=0", "UseLocal=1",
                     "UseCloud=0", "UseRemote=0", "Optimization=0", "ShutdownTerminal=1"):
            self.assertIn(flag, config.splitlines())
        for symbol in ("EURUSD\nUseCloud=1", "..\\file", ""):
            with self.assertRaises(ValueError):
                probe["configuration"]("Expert", symbol, "2024-01-01", "2024-02-01")

    def test_offline_config_cannot_be_overridden(self):
        script = probe["script_config"]
        self.assertIn("ProxyEnable=0", script("Guard", "EURUSD").splitlines())
        injected = "Guard\nProxyEnable=1"
        for name, symbol in ((injected, "EURUSD"), ("Guard", injected)):
            with self.assertRaises(ValueError):
                script(name, symbol)
            with self.assertRaises(ValueError):
                probe["configuration"](name, symbol, "2024-01-01", "2024-02-01")

    def test_saved_proxy_refused_before_launch(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            (root / "config").mkdir()
            for value in ("1", "true", "0\n proxyENABLE = 1", ""):
                (root / "config/common.ini").write_text(
                    "[Common]\nProxyEnable=" + value, encoding="utf-16")
                with patch("subprocess.run") as launch, self.assertRaises(ValueError):
                    probe["run_terminal"](root, root, "[Tester]", root, launch)
                launch.assert_not_called()

    @unittest.skipIf(sys.platform == "win32", "Wine drive links require POSIX")
    def test_failed_network_probe_stops_wine(self):
        with tempfile.TemporaryDirectory() as work:
            prefix = Path(work).resolve()
            (prefix / ".ots-mql5").write_bytes(b"disposable-v1")
            (prefix / "dosdevices").mkdir()
            (prefix / "drive_c").mkdir()
            (prefix / "dosdevices/c:").symlink_to(prefix / "drive_c")
            with patch("subprocess.run") as run:
                run.return_value.returncode = 1
                with self.assertRaises(ValueError):
                    probe["wine_launcher"](prefix, prefix)
                run.assert_called_once()
                command = run.call_args.args[0]
                self.assertIn(probe["OFFLINE"], command)
                self.assertIn(probe["NETWORK_CHECK"], command)

    def test_reject_unrelated_or_duplicate_marker(self):
        for log in ("", "OTS_FAILURES=10", "OTS_FAILURES=1\nOTS_FAILURES=1",
                    "NOT_OTS_FAILURES=1", "OTS_FAILURES=0"):
            with self.assertRaises(ValueError):
                probe["verify_log"](log, 1)

    def simulate(self, fault=None):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "MQL5/Experts").mkdir(parents=True)
            logs = root / "Tester/logs"
            logs.mkdir(parents=True)
            journal = logs / "20240101.log"
            journal.write_text("OTS_FAILURES=0\n", encoding="utf-16")
            results = []
            for case in self.cases:
                def launch(exe, mode, *args):
                    self.assertEqual(mode, "/portable")
                    if exe.name == "metaeditor64.exe":
                        source = Path(args[0].split(":", 1)[1])
                        self.assertEqual(source.read_text(), case["files"]["model_test.mq5"])
                        self.assertEqual(args[1], "/log")
                        source.with_suffix(".log").write_text(
                            "10 errors, 0 warnings" if fault == "compiler" else
                            "Result: 0 errors, 0 warnings", encoding="utf-16")
                        if fault != "binary":
                            source.with_suffix(".ex5").write_bytes(b"synthetic")
                        return 2 if fault == "exit" else 1
                    self.assertEqual(exe.name, "terminal64.exe")
                    ini = Path(args[0].split(":", 1)[1])
                    name = ini.parent.name
                    self.assertIn(name, ini.read_text(encoding="utf-16"))
                    if fault == "preset":
                        profiles = root / "MQL5/Profiles/Tester"
                        profiles.mkdir(parents=True)
                        (profiles / (name + ".EURUSD.H1.last_year.000.ini")).write_text(
                            ini.read_text(encoding="utf-16").replace("Model=2", "Model=0"))
                    if fault == "binary-drift":
                        (ini.parent / (name + ".ex5")).write_bytes(b"changed")
                    if fault == "source":
                        (ini.parent / "model.mqh").write_text("drift")
                    summary = " Ticks: 369 Bars: 96 Total Trades: 0 Total Deals: 0"
                    if fault == "divergent":
                        summary = summary.replace("369", "370")
                    (root / (name + ".htm")).write_text(
                        "unrelated" if fault == "report" else name + " EURUSD H1 (2024.01.01 - 2024.02.01)" + summary)
                    with journal.open("ab") as stream:
                        entry = f'"{name}\\{name}.ex5" X64\n'
                        if fault == "mixed":
                            entry += '"Advisors\\Other.ex5" X64\n'
                        if fault == "history":
                            entry += "EURUSD: no history data\n"
                        entry += (
                            "Tester\tCloud servers switched off\n"
                            "Tester\tLocal network farm switched off\n"
                            "Core 01\tconnecting to 127.0.0.1:3000\n"
                            "Core 01\tcloud network mode is off\n"
                            f"Core 01\tEURUSD,H1: testing of Experts\\{name}\\{name}.ex5 "
                            "from 2024.01.01 00:00 to 2024.02.01 00:00 started\n"
                            f"Core 01\tOTS_FAILURES={case['expected']}\n"
                            "Core 01\tEURUSD,H1: 369 ticks, 96 bars generated.\n"
                            "Tester\ttesting finished\n")
                        mutations = {
                            "stale": ("OTS_FAILURES", "OTHER"),
                            "remote": ("127.0.0.1", "192.0.2.1"),
                            "second": ("connecting to", "connecting to 192.0.2.1:3010\nconnecting to"),
                            "cloud": ("mode is off", "mode is on"),
                            "farm": ("farm switched off", "farm switched on"),
                            "zero": ("369 ticks", "0 ticks"),
                            "no-bars": ("96 bars", "0 bars"),
                            "partial": ("testing finished", "testing interrupted"),
                            "wrong-symbol": ("EURUSD,H1", "XEURUSD,H1"),
                            "wrong-range": ("2024.01.01", "2023.01.01"),
                            "other-core": ("01\tOTS", "02\tOTS"),
                            "early": ("testing of", "testing finished\ntesting of"),
                        }
                        if fault in mutations:
                            entry = entry.replace(*mutations[fault])
                        stream.write(entry.encode("utf-16-le"))
                    return 0
                results.append(probe["stage"](root, case, "EURUSD",
                                              "2024-01-01", "2024-02-01", launch))
            return results

    def test_saved_defaults_cannot_validate_a_custom_run(self):
        args = ("CheckBaseline", "EURUSD", "2024-06-01", "2024-06-07")
        text = probe["configuration"](*args)
        probe["verify_preset"](text.encode("utf-16"), *args)
        for old, new in (("Model=2", "Model=0"), ("Model=2", "Model=2\nDates=2"), ("FromDate=2024.06.01", "Dates=2"),
                         ("ToDate=2024.06.07", "ToDate=2026.12.25"),
                         ("UseLocal=1", "UseLocal=0"), ("UseRemote=0", "UseRemote=1"), ("UseCloud=0", "UseCloud=1"),
                         ("CheckBaseline.ex5", "Other.ex5"), ("Period=H1", "Period=M1")):
            with self.subTest(old=old), self.assertRaises(ValueError):
                probe["verify_preset"](text.replace(old, new).encode(), *args)

    def test_simulated_sequence(self):
        rows = self.simulate()
        self.assertEqual([r["failures"] for r in rows], [0, 1, 0])
        self.assertEqual(len({r["directory"] for r in rows}), 3)

    def test_reject_incomplete_rounds(self):
        for fault in ("compiler", "exit", "binary", "binary-drift", "source", "report", "stale", "mixed", "history", "preset", "remote", "second", "cloud",
                      "farm", "zero", "no-bars", "partial", "divergent", "wrong-symbol", "wrong-range", "other-core", "early"):
            with self.subTest(fault=fault), self.assertRaises((OSError, ValueError)):
                self.simulate(fault)

    def test_wine_paths_are_physical_and_confined(self):
        with tempfile.TemporaryDirectory() as work:
            prefix = Path(work).resolve()
            drive = prefix / "drive_c"
            drive.mkdir()
            source = drive / "test case.ini"
            source.touch()
            self.assertEqual(probe["wine_path"](prefix, source), r"C:\test case.ini")
            outside = prefix / "other.ini"
            outside.touch()
            with self.assertRaises(ValueError):
                probe["wine_path"](prefix, outside)
            with self.assertRaises(ValueError):
                probe["wine_path"](prefix, drive / ".." / "other.ini")

    def test_wine_requires_an_explicit_disposable_prefix(self):
        with tempfile.TemporaryDirectory() as work:
            prefix = Path(work).resolve()
            with patch("subprocess.run") as run:
                with self.assertRaises((ValueError, OSError)):
                    probe["wine_launcher"](prefix, prefix)
                run.assert_not_called()

    def test_udp_denial_alone_cannot_qualify_tcp(self):
        import errno
        import socket
        for family in (socket.AF_INET, socket.AF_INET6):
            with self.subTest(family=family), patch("socket.socket") as factory:
                def route(af=socket.AF_INET, kind=socket.SOCK_STREAM):
                    instance = factory.return_value.__enter__.return_value
                    allowed = af == family and kind == socket.SOCK_STREAM
                    instance.connect_ex.return_value = errno.EINPROGRESS if allowed else errno.EPERM
                    return factory.return_value
                factory.side_effect = route
                with self.assertRaises(SystemExit) as stop:
                    exec(probe["NETWORK_CHECK"], {})
                self.assertEqual(stop.exception.code, 1)

    def test_demo_guard_refuses_ambiguous_or_non_demo_evidence(self):
        guard = probe["demo_check"]
        for value in ("DEMO", "MISSING", "REFUSED", "DEMO\nOTS_ACCOUNT=DEMO", "DEMO-extra"):
            def journal(root, folder, *args):
                return folder.name + " (EURUSD,H1)\tOTS_ACCOUNT=" + value
            with self.subTest(value=value), patch.dict(guard.__globals__, {
                    "compiled": lambda *args: None, "run_terminal": journal}):
                if value == "DEMO":
                    guard(ROOT, "EURUSD", None)
                else:
                    expected = probe["AccountRequired"] if value == "MISSING" else ValueError
                    with self.assertRaises(expected):
                        guard(ROOT, "EURUSD", None)

    def test_script_cannot_supply_a_tester_receipt(self):
        with tempfile.TemporaryDirectory() as work:
            base = Path(work).resolve()
            root = base / "drive_c/MT5"
            (root / "MQL5/Scripts").mkdir(parents=True)
            (root / "MQL5/Logs").mkdir()
            for tool in ("metaeditor64.exe", "terminal64.exe"):
                (root / tool).touch()
            terminal = probe["terminal"]
            with patch("sys.platform", "darwin"), patch.dict(terminal.__globals__, {
                    "wine_launcher": lambda *args: None, "stage": lambda *args: {}}):
                result = terminal(self.cases, "--wine-script", str(base), "native",
                                  "EURUSD", "2024-06-01", "2024-06-07")
                self.assertEqual(result["runtime"], "UNKNOWN")
                self.assertNotIn("observed", result)

    def test_sync_failure_needs_fresh_diagnostics(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            logs = root / "Tester/logs"
            logs.mkdir(parents=True)
            (root / "logs").mkdir()
            path = root / "logs/20240101.log"
            failure = "12:00:00\tTester\tterminal is not synchronized with the trade server before start automatic testing\n"
            path.write_bytes(failure.encode("utf-16"))
            for fresh in (False, True):
                def launch(*args):
                    if fresh:
                        with path.open("ab") as stream:
                            stream.write(failure.encode("utf-16-le"))
                    raise subprocess.TimeoutExpired("terminal", 180)
                reason = "offline-synchronization-required" if fresh else "terminal-timeout"
                with self.assertRaisesRegex(probe["TerminalUnavailable"], reason):
                    probe["run_terminal"](root, root, "[Tester]", logs, launch)

    def test_unrelated_period_range_or_symbol_cannot_pass(self):
        correct = "<td>OTS_test</td> EURUSD H1 (2024.06.01 - 2024.06.07) Ticks: 369 Bars: 96 Total Trades: 0 Total Deals: 0"
        args = ("OTS_test", "EURUSD", "2024-06-01", "2024-06-07")
        probe["verify_report"](correct.encode("utf-16"), *args)
        for old, new in (("EURUSD", "EURUSDx"), ("H1", "H12"),
                         ("Trades: 0", "Trades: 1"), ("Deals: 0", "Deals: 2"),
                         ("Bars: 96", "Bars: 0"), ("Ticks: 369", "Ticks: 369 Ticks: 1"),
                         ("H1", "H1 M15"), ("06.07", "06.08) (2024.06.07"),
                         ("06.07", "06.08"), ("OTS_test", "OTS_test2")):
            with self.assertRaises(ValueError):
                probe["verify_report"](correct.replace(old, new).encode(), *args)

    def test_compiled_contract(self):
        result = probe["portable"](self.cases)
        self.assertEqual(result["status"], "PASS")
        self.assertEqual(result["observed"], ["pass", "assertion", "pass"])


if __name__ == "__main__":
    unittest.main()
