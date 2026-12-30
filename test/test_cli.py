"""Tests for bin/party-line (the sessions' command and hook handler) and for the parts of install.sh
that can be checked without installing anything.
Run: /usr/bin/python3 -m unittest discover -s test    (from the party-line folder)
They never touch ~/.claude, ~/.party-line, launchd or a server: settings files and data folders are
temporary, and every command run here either needs no server or has a PARTY_LINE_PORT that can't be
used. install.sh is never run; single functions and blocks are cut out of it and run on their own."""
import contextlib
import copy
import glob
import io
import json
import os
import plistlib
import shutil
import stat
import subprocess
import sys
import tempfile
import types
import unittest
from unittest import mock

REPO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
CLI_PATH = os.path.join(REPO, "bin", "party-line")
INSTALL = os.path.join(REPO, "install.sh")
OLD_PRETOOL = '[ -s "$HOME/.party-line/claims.json" ] && "$HOME/.local/bin/party-line" hook pretool 2>/dev/null || true'
BAD_PORT_LINE = "party-line: PARTY_LINE_PORT must be a port number (1-65535), not %r"
# (PARTY_LINE_PORT, the port it means or None for "refused"); test_parse.py checks server.py on the same cases.
PORT_CASES = [("", 8796), ("8796", 8796), ("8797", 8797), ("1", 1), ("65535", 65535), ("08797", 8797),
              ("000065535", 65535), ("0", None), ("00000", None), ("65536", None), ("123456", None),
              ("abc", None), ("-1", None), ("+80", None), (" 8796", None), ("8796 ", None), ("8796\n", None),
              ("87.96", None), ("0x1f", None), ("\u0668\u0667\u0669\u0666", None), ("9" * 40, None)]


def load_cli():
    """bin/party-line as a module (it has no .py name, and this writes no bytecode next to it). It
    reads the environment once, when loaded, so tests change the module's attributes instead."""
    mod = types.ModuleType("party_line_cli")
    mod.__file__ = CLI_PATH
    with open(CLI_PATH, encoding="utf-8") as fh:
        exec(compile(fh.read(), CLI_PATH, "exec"), mod.__dict__)
    return mod


cli = load_cli()
NEW_PRETOOL = [spec[3] for spec in cli.HOOK_SPECS if spec[2] == "pretool"][0]


def temp_dir(test, prefix):
    """A temporary folder, removed when the test ends."""
    path = tempfile.mkdtemp(prefix=prefix)
    test.addCleanup(shutil.rmtree, path, True)
    return path


def quiet(fn, *a, **kw):
    """Call fn, capturing what it prints: (return value, stdout, stderr)."""
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        res = fn(*a, **kw)
    return res, out.getvalue(), err.getvalue()


def clean_env(**extra):
    """The environment for a child process: no PARTY_LINE_* or Claude Code session variables from
    whoever runs the tests (a Claude session, or a shell with test values exported)."""
    env = {k: v for k, v in os.environ.items()
           if not k.startswith(("PARTY_LINE_", "CLAUDE_CODE_")) and k not in ("CLAUDE_CONFIG_DIR", "CLAUDECODE")}
    env.update(extra)
    return env


def run_cli(args, home, port=None, stdin="", **extra):
    """bin/party-line as a separate process, with HOME and the data folder in a temporary folder."""
    env = clean_env(HOME=home, PARTY_LINE_DATA=os.path.join(home, "data"), **extra)
    if port is not None:
        env["PARTY_LINE_PORT"] = port
    return subprocess.run([sys.executable, CLI_PATH] + args, input=stdin, capture_output=True, text=True,
                          env=env, timeout=60)


def entry(kind, command=None):
    for event, matcher, k, cmd, timeout in cli.HOOK_SPECS:
        if k == kind:
            return {"type": "command", "command": command or cmd, "timeout": timeout}
    raise KeyError(kind)


OTHER = {"type": "command", "command": "/usr/local/bin/other-tool notify", "timeout": 10}
OTHER_GUARD = {"type": "command", "command": "/usr/local/bin/other-tool guard"}


def earlier_install():
    """settings.json as an earlier install left it: Party Line's hooks (the PreToolUse one in its old
    form) among another tool's hooks, an allow rule of each, and unrelated settings."""
    return {
        "model": "opus",
        "env": {"SOME_FLAG": "1"},
        "permissions": {"allow": ["Bash(git status)", "Bash(party-line *)"], "deny": ["Read(./.env)"]},
        "hooks": {
            "SessionStart": [{"hooks": [entry("session-start")]}],
            "UserPromptSubmit": [{"hooks": [dict(OTHER)]}, {"hooks": [entry("prompt")]}],
            "Stop": [{"hooks": [dict(OTHER)]}],
            "Notification": [{"hooks": [dict(OTHER)]}, {"hooks": [entry("notify")]}],
            "PermissionRequest": [{"matcher": "*", "hooks": [entry("permission")]}],
            "SessionEnd": [{"hooks": [entry("session-end")]}],
            "PreToolUse": [{"matcher": "Bash|Edit|Write|NotebookEdit", "hooks": [entry("pretool", OLD_PRETOOL)]},
                           {"matcher": "Bash", "hooks": [dict(OTHER_GUARD)]}],
        },
        "crossSessionInbound": "accept",
    }


class PortTest(unittest.TestCase):
    """A PARTY_LINE_PORT that isn't a port: one clear line and exit 2, never a traceback."""

    def setUp(self):
        self.home = temp_dir(self, "party-line-cli-")

    def test_parse_port(self):
        for value, port in PORT_CASES:
            if port is None:
                with self.assertRaises(ValueError, msg=repr(value)) as cm:
                    cli.parse_port(value)
                self.assertEqual(str(cm.exception), BAD_PORT_LINE[len("party-line: "):] % value)
                self.assertNotIn("\n", str(cm.exception))
            else:
                self.assertEqual(cli.parse_port(value), port, repr(value))
        self.assertEqual(cli.parse_port(None), 8796)

    def test_commands_refuse_a_bad_port(self):
        for args in (["board"], ["doctor"], ["read"], ["checkin", "testing"], ["--help"], []):
            for port in ("abc", "70000", "8796 "):
                r = run_cli(args, self.home, port)
                self.assertEqual(r.returncode, 2, (args, port, r.stderr))
                self.assertEqual(r.stderr, BAD_PORT_LINE % port + "\n", (args, port))
                self.assertNotIn("Traceback", r.stderr)
                self.assertEqual(r.stdout, "")

    def test_commands_that_never_use_the_port_still_work(self):
        r = run_cli(["guide"], self.home, "abc", PARTY_LINE_OWNER="Robin")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("party-line checkin", r.stdout)
        r = run_cli(["set-owner", "Robin"], self.home, "abc")
        self.assertEqual(r.returncode, 0, r.stderr)
        settings = os.path.join(self.home, "settings.json")
        r = run_cli(["setup-hooks", settings, "--dry-run"], self.home, "abc")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertFalse(os.path.exists(settings))

    def test_empty_port_means_the_default(self):
        r = run_cli(["--help"], self.home, "")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("http://127.0.0.1:8796", r.stdout)
        r = run_cli(["--help"], self.home, "08797")
        self.assertIn("http://127.0.0.1:8797", r.stdout)

    def test_relay_hook_fails_closed(self):
        send = json.dumps({"session_id": "x", "tool_name": "SendMessage",
                           "tool_input": {"to": "uds:/tmp/cc-socks/1.sock", "message": "outbox 0123456789ab"}})
        for stdin in (send, "", "not json", "[1, 2]", json.dumps({"tool_name": "Bash", "tool_input": {"command": "ls"}})):
            r = run_cli(["hook", "relay"], self.home, "abc", stdin=stdin)
            self.assertNotIn('"allow"', r.stdout, stdin)
            if r.returncode == 0:   # a decision on stdout must be a denial
                decision = json.loads(r.stdout)["hookSpecificOutput"]
                self.assertEqual(decision["permissionDecision"], "deny", stdin)
                if stdin == send:
                    self.assertIn("PARTY_LINE_PORT must be a port number", decision["permissionDecisionReason"])
            self.assertNotIn("Traceback", r.stderr)

    def test_other_hooks_stay_quiet(self):
        for kind in ("session-start", "prompt", "notify", "permission", "pretool", "session-end"):
            r = run_cli(["hook", kind], self.home, "abc", stdin=json.dumps({"session_id": "x", "message": "m"}),
                        CLAUDE_CODE_MESSAGING_SOCKET="/nonexistent.sock")
            self.assertEqual((r.returncode, r.stdout, r.stderr), (0, "", ""), kind)


class HookSettingsTest(unittest.TestCase):
    """setup-hooks brings the old PreToolUse entry up to date in place; remove-hooks removes either form."""

    def setUp(self):
        self.dir = temp_dir(self, "party-line-settings-")
        self.path = os.path.join(self.dir, "settings.json")

    def write(self, settings, path=None):
        with open(path or self.path, "w") as fh:
            json.dump(settings, fh, indent=4)   # not the command's own layout: only the meaning must survive

    def read(self, path=None):
        with open(path or self.path) as fh:
            return json.load(fh)

    def pretool_commands(self, settings):
        return [h["command"] for _g, h in cli.find_hooks(settings, "PreToolUse", "pretool")]

    def test_old_and_current_forms(self):
        self.assertNotEqual(OLD_PRETOOL, NEW_PRETOOL)
        self.assertIn(OLD_PRETOOL, cli.OLD_HOOK_COMMANDS["pretool"])
        self.assertIn('"${PARTY_LINE_DATA:-$HOME/.party-line}/claims.json"', NEW_PRETOOL)
        kinds = {spec[2]: spec[3] for spec in cli.HOOK_SPECS}
        for kind, olds in cli.OLD_HOOK_COMMANDS.items():
            for old in olds:
                self.assertTrue(cli.is_ours(old, kind))
                self.assertNotEqual(old, kinds[kind])

    def test_docs_quote_the_current_commands(self):
        with open(os.path.join(REPO, "docs", "hooks.md"), encoding="utf-8") as fh:
            block = fh.read().split("```json\n", 1)[1].split("```", 1)[0]
        documented = sorted(h["command"] for groups in json.loads(block)["hooks"].values()
                            for g in groups for h in g["hooks"])
        self.assertEqual(documented, sorted(spec[3] for spec in cli.HOOK_SPECS))

    def test_upgrade_replaces_the_old_entry_in_place(self):
        before = earlier_install()
        self.write(before)
        with open(self.path) as fh:
            original = fh.read()
        self.assertEqual(cli.hook_states(before)["pretool"], "old")
        res, out, _err = quiet(cli.edit_settings, self.path, True)
        self.assertEqual(res, 0)
        self.assertIn("update the PreToolUse hook (party-line hook pretool) to the current command", out)
        after = self.read()
        self.assertEqual(self.pretool_commands(after), [NEW_PRETOOL])
        expected = copy.deepcopy(before)   # same group, same place, same timeout; nothing else differs
        expected["hooks"]["PreToolUse"][0]["hooks"][0]["command"] = NEW_PRETOOL
        self.assertEqual(after, expected)
        self.assertEqual(set(cli.hook_states(after).values()), {"ok"})
        backups = glob.glob(self.path + ".bak-party-line-*")
        self.assertEqual(len(backups), 1)
        with open(backups[0]) as fh:
            self.assertEqual(fh.read(), original)
        self.assertEqual(stat.S_IMODE(os.stat(backups[0]).st_mode), 0o600)

    def test_second_run_changes_nothing(self):
        self.write(earlier_install())
        quiet(cli.edit_settings, self.path, True)
        with open(self.path, "rb") as fh:
            once = fh.read()
        res, out, _err = quiet(cli.edit_settings, self.path, True)
        self.assertEqual(res, 0)
        self.assertIn("nothing to change", out)
        with open(self.path, "rb") as fh:
            self.assertEqual(fh.read(), once)
        self.assertEqual(len(glob.glob(self.path + ".bak-party-line-*")), 1)

    def test_dry_run_writes_nothing(self):
        self.write(earlier_install())
        with open(self.path, "rb") as fh:
            original = fh.read()
        res, out, _err = quiet(cli.edit_settings, self.path, True, True)
        self.assertEqual(res, 0)
        self.assertIn("would update the PreToolUse hook", out)
        with open(self.path, "rb") as fh:
            self.assertEqual(fh.read(), original)
        self.assertEqual(glob.glob(self.path + ".bak-party-line-*"), [])

    def test_extra_copies_go(self):
        s = earlier_install()
        groups = s["hooks"]["PreToolUse"]
        groups[1]["hooks"].append(entry("pretool", OLD_PRETOOL))          # beside another tool's hook
        groups.append({"matcher": "Bash", "hooks": [entry("pretool", OLD_PRETOOL)]})
        self.write(s)
        quiet(cli.edit_settings, self.path, True)
        after = self.read()
        self.assertEqual(self.pretool_commands(after), [NEW_PRETOOL])
        self.assertEqual(after["hooks"]["PreToolUse"],
                         [{"matcher": "Bash|Edit|Write|NotebookEdit", "hooks": [entry("pretool")]},
                          {"matcher": "Bash", "hooks": [OTHER_GUARD]}])

    def test_current_entry_wins_over_an_old_copy(self):
        s = earlier_install()
        s["hooks"]["PreToolUse"].append({"matcher": "Bash|Edit|Write|NotebookEdit", "hooks": [entry("pretool")]})
        self.write(s)
        quiet(cli.edit_settings, self.path, True)
        after = self.read()
        self.assertEqual(self.pretool_commands(after), [NEW_PRETOOL])
        self.assertEqual(after["hooks"]["PreToolUse"][0], {"matcher": "Bash", "hooks": [OTHER_GUARD]})

    def test_an_entry_edited_by_hand_is_left_alone(self):
        s = earlier_install()
        mine = '"$HOME/src/party-line/bin/party-line" hook pretool || true'
        s["hooks"]["PreToolUse"][0]["hooks"][0]["command"] = mine
        self.write(s)
        self.assertEqual(cli.hook_states(s)["pretool"], "edited")
        res, out, _err = quiet(cli.edit_settings, self.path, True)
        self.assertIn("nothing to change", out)
        self.assertEqual(self.pretool_commands(self.read()), [mine])

    def test_new_file_gets_every_hook(self):
        res, _out, _err = quiet(cli.edit_settings, self.path, True)
        self.assertEqual(res, 0)
        after = self.read()
        self.assertEqual(set(cli.hook_states(after).values()), {"ok"})
        self.assertEqual(after["permissions"]["allow"], ["Bash(party-line *)"])

    def test_remove_takes_out_old_and_new_forms(self):
        s = earlier_install()
        s["hooks"]["PreToolUse"].append({"matcher": "Bash|Edit|Write|NotebookEdit", "hooks": [entry("pretool")]})
        self.write(s)
        res, out, _err = quiet(cli.edit_settings, self.path, False)
        self.assertEqual(res, 0)
        after = self.read()
        self.assertNotIn("/party-line", json.dumps(after["hooks"]))
        expected = earlier_install()
        expected["hooks"] = {"UserPromptSubmit": [{"hooks": [OTHER]}], "Stop": [{"hooks": [OTHER]}],
                             "Notification": [{"hooks": [OTHER]}], "PreToolUse": [{"matcher": "Bash", "hooks": [OTHER_GUARD]}]}
        expected["permissions"]["allow"] = ["Bash(git status)"]
        self.assertEqual(after, expected)
        self.assertEqual(set(cli.hook_states(after).values()), {"missing"})

    def test_symlinked_settings_stays_a_link(self):
        real_dir = os.path.join(self.dir, "dotfiles")
        os.makedirs(real_dir)
        real = os.path.join(real_dir, "settings.json")
        self.write(earlier_install(), real)
        os.symlink(real, self.path)
        res, _out, _err = quiet(cli.edit_settings, self.path, True)
        self.assertEqual(res, 0)
        self.assertTrue(os.path.islink(self.path))
        self.assertEqual(self.pretool_commands(self.read(real)), [NEW_PRETOOL])
        self.assertEqual(len(glob.glob(real + ".bak-party-line-*")), 1)

    def test_from_the_command_line(self):
        self.write(earlier_install())
        r = run_cli(["setup-hooks", self.path], self.dir)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("update the PreToolUse hook", r.stdout)
        self.assertEqual(self.pretool_commands(self.read()), [NEW_PRETOOL])
        r = run_cli(["setup-hooks", self.path], self.dir)
        self.assertIn("nothing to change", r.stdout)


class DoctorHooksTest(unittest.TestCase):
    def test_out_of_date_hook_is_reported_with_a_fix(self):
        checks = cli.settings_checks(earlier_install(), "/x/settings.json")
        self.assertIn(("warn", "out-of-date Party Line hook in /x/settings.json: pretool",
                       "run party-line setup-hooks (or re-run ./install.sh)", False), checks)
        self.assertFalse([c for c in checks if c[0] == "FAIL"])
        self.assertFalse([c for c in checks if "all 6" in c[1]])

    def test_current_hooks_are_ok(self):
        s = earlier_install()
        s["hooks"]["PreToolUse"][0]["hooks"][0]["command"] = NEW_PRETOOL
        checks = cli.settings_checks(s, "/x/settings.json")
        self.assertEqual([c[0] for c in checks], ["ok", "ok"])
        self.assertIn("all 6 Party Line hooks", checks[0][1])

    def test_missing_hooks_fail(self):
        s = earlier_install()
        del s["hooks"]["SessionEnd"]
        status, what, fix, essential = cli.settings_checks(s, "/x/settings.json")[0]
        self.assertEqual((status, essential), ("FAIL", True))
        self.assertIn("session-end", what)


class ClaimsGuardTest(unittest.TestCase):
    """The PreToolUse hook's shell test looks for claims.json where the command does."""

    def ran(self, command, shell, home_claims=False, data=None, data_claims=False, empty=False):
        home = temp_dir(self, "party-line-guard-")
        bindir = os.path.join(home, ".local", "bin")
        os.makedirs(bindir)
        fake = os.path.join(bindir, "party-line")
        with open(fake, "w") as fh:
            fh.write('#!/bin/sh\nprintf "%s\\n" "$*" >> "$PL_TEST_MARK"\n')
        os.chmod(fake, 0o755)
        for wanted, folder in ((home_claims, os.path.join(home, ".party-line")),
                               (data_claims, os.path.join(home, "elsewhere"))):
            if wanted:
                os.makedirs(folder, exist_ok=True)
                with open(os.path.join(folder, "claims.json"), "w") as fh:
                    fh.write("" if empty else '[{"id": "c1"}]')
        mark = os.path.join(home, "ran")
        env = {"HOME": home, "PATH": "/usr/bin:/bin", "PL_TEST_MARK": mark}
        if data is not None:
            env["PARTY_LINE_DATA"] = os.path.join(home, data) if data else ""
        r = subprocess.run([shell, "-c", command], input="{}", capture_output=True, text=True, env=env, timeout=30)
        self.assertEqual(r.returncode, 0)
        return os.path.exists(mark)

    def test_guard(self):
        for shell in [s for s in ("/bin/sh", "/bin/bash", "/bin/zsh") if os.path.exists(s)]:
            self.assertFalse(self.ran(NEW_PRETOOL, shell), shell)                            # no claims: no Python
            self.assertTrue(self.ran(NEW_PRETOOL, shell, home_claims=True), shell)           # default folder
            self.assertFalse(self.ran(NEW_PRETOOL, shell, home_claims=True, empty=True), shell)
            self.assertTrue(self.ran(NEW_PRETOOL, shell, data="elsewhere", data_claims=True), shell)   # the fix
            self.assertFalse(self.ran(NEW_PRETOOL, shell, home_claims=True, data="elsewhere"), shell)
            self.assertTrue(self.ran(NEW_PRETOOL, shell, home_claims=True, data=""), shell)  # empty = default
            # The old form never saw claims in a PARTY_LINE_DATA folder.
            self.assertFalse(self.ran(OLD_PRETOOL, shell, data="elsewhere", data_claims=True), shell)


class SetOwnerTest(unittest.TestCase):
    """`party-line set-owner` merges {"owner": ...} into config.json (install.sh uses it too)."""

    def setUp(self):
        self.root = temp_dir(self, "party-line-owner-")
        self.data = os.path.join(self.root, "data")
        self.config = os.path.join(self.data, "config.json")
        patcher = mock.patch.object(cli, "DATA", self.data)
        patcher.start()
        self.addCleanup(patcher.stop)

    def put(self, text, mode=0o600):
        os.makedirs(self.data, mode=0o700, exist_ok=True)
        with open(self.config, "w") as fh:
            fh.write(text)
        os.chmod(self.config, mode)

    def got(self):
        with open(self.config) as fh:
            return json.load(fh)

    def mode(self, path):
        return stat.S_IMODE(os.stat(path).st_mode)

    def test_new_file(self):
        res, out, _err = quiet(cli.set_owner, ["Sam"])
        self.assertEqual(res, 0)
        self.assertIn("owner set to Sam", out)
        self.assertEqual(self.got(), {"owner": "Sam"})
        self.assertEqual(self.mode(self.data), 0o700)
        self.assertEqual(self.mode(self.config), 0o600)
        with mock.patch.dict(os.environ):
            os.environ.pop("PARTY_LINE_OWNER", None)
            self.assertEqual(cli.owner_name(), "Sam")

    def test_other_keys_are_kept(self):
        self.put('{"theme": "dark", "owner": "Old", "nested": {"a": [1, 2]}}', 0o644)
        res, _out, _err = quiet(cli.set_owner, ["Sam", "Lee"])
        self.assertEqual(res, 0)
        got = self.got()
        self.assertEqual(got, {"theme": "dark", "owner": "Sam Lee", "nested": {"a": [1, 2]}})
        self.assertEqual(list(got), ["theme", "owner", "nested"])
        self.assertEqual(self.mode(self.config), 0o600)

    def test_invalid_file_is_left_alone(self):
        for text in ("not json {", "[1, 2]", '"Sam"'):
            self.put(text, 0o644)
            res, out, err = quiet(cli.set_owner, ["Sam"])
            self.assertEqual(res, 1, text)
            self.assertIn("left it as it is", err)
            with open(self.config) as fh:
                self.assertEqual(fh.read(), text)
            self.assertEqual(self.mode(self.config), 0o644)
        self.assertEqual(sorted(os.listdir(self.data)), ["config.json"])   # no temporary file left

    def test_empty_file_counts_as_empty(self):
        self.put("\n")
        self.assertEqual(quiet(cli.set_owner, ["Sam"])[0], 0)
        self.assertEqual(self.got(), {"owner": "Sam"})

    def test_permissions(self):
        os.makedirs(self.data)
        os.chmod(self.data, 0o755)
        quiet(cli.set_owner, ["Sam"])
        self.assertEqual(self.mode(self.data), 0o700)
        self.assertEqual(self.mode(self.config), 0o600)
        os.chmod(self.config, 0o666)   # a file someone opened up is written back 0600
        quiet(cli.set_owner, ["Robin"])
        self.assertEqual(self.mode(self.config), 0o600)
        self.assertEqual(self.got(), {"owner": "Robin"})

    def test_if_unset(self):
        self.put('{"owner": "Casey"}')
        res, out, _err = quiet(cli.set_owner, ["--if-unset", "Sam"])
        self.assertEqual(res, 0)
        self.assertIn("owner stays Casey", out)
        self.assertEqual(self.got(), {"owner": "Casey"})
        for text in ('{"owner": ""}', '{"owner": null, "x": 1}', "{}"):
            self.put(text)
            quiet(cli.set_owner, ["--if-unset", "Sam"])
            self.assertEqual(self.got()["owner"], "Sam", text)

    def test_names_are_cleaned_and_required(self):
        quiet(cli.set_owner, ["  Al\nex\t "])
        self.assertEqual(self.got(), {"owner": "Al ex"})
        self.assertEqual(quiet(cli.set_owner, ["x" * 99])[0], 0)
        self.assertEqual(self.got(), {"owner": "x" * 40})
        for rest in ([], ["   "], ["--if-unset"], ["--help"], ["-h"], ["--if-unset", "--help"], ["Sam", "--force"]):
            res, _out, err = quiet(cli.set_owner, rest)
            self.assertEqual(res, 2, rest)
            self.assertIn("usage", err)
        self.assertEqual(self.got(), {"owner": "x" * 40})   # an option is never taken for a name

    def test_symlinked_config_stays_a_link(self):
        os.makedirs(self.data)
        real = os.path.join(self.root, "config-real.json")
        with open(real, "w") as fh:
            fh.write('{"keep": true}')
        os.symlink(real, self.config)
        quiet(cli.set_owner, ["Sam"])
        self.assertTrue(os.path.islink(self.config))
        self.assertEqual(self.got(), {"keep": True, "owner": "Sam"})

    def test_from_the_command_line(self):
        r = run_cli(["set-owner", "Sam"], self.root)
        self.assertEqual(r.returncode, 0, r.stderr)
        r = run_cli(["guide"], self.root)
        self.assertIn("Sam and every Claude Code session", r.stdout)


class OwnGuideLinesTest(unittest.TestCase):
    """guide.md in the data folder: the owner's own lines for every session, right after the guide."""

    def setUp(self):
        self.root = temp_dir(self, "party-line-guide-")
        self.data = os.path.join(self.root, "data")
        os.makedirs(self.data)
        self.plain = run_cli(["guide"], self.root, PARTY_LINE_OWNER="Robin").stdout

    def guide(self, text):
        with open(os.path.join(self.data, "guide.md"), "w", encoding="utf-8") as fh:
            fh.write(text)
        r = run_cli(["guide"], self.root, PARTY_LINE_OWNER="Robin")
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout

    def test_own_lines_come_last(self):
        out = self.guide("\nNote finished work with `todo done {id}`. \u00fc\n\n")
        self.assertEqual(out, self.plain.rstrip("\n") + "\n\nNote finished work with `todo done {id}`. \u00fc\n")

    def test_nothing_changes_without_them(self):
        self.assertIn("Robin and every Claude Code session", self.plain)
        self.assertEqual(self.guide("  \n"), self.plain)
        os.remove(os.path.join(self.data, "guide.md"))
        os.mkdir(os.path.join(self.data, "guide.md"))
        self.assertEqual(run_cli(["guide"], self.root, PARTY_LINE_OWNER="Robin").stdout, self.plain)

    def test_long_ones_are_cut_after_a_whole_line_and_say_so(self):
        rules = ["- Rule %03d: %s" % (i, "z" * 88) for i in range(80)]  # 100 characters each, 101 with the newline
        out = self.guide("\n".join(rules))
        self.assertIn(rules[58] + "\n(", out)
        self.assertNotIn("Rule 059", out)
        self.assertIn("(%d more characters did not fit here. Read the end of %s.)"
                      % (80 * 101 - 1 - (59 * 101 - 1), os.path.join(self.data, "guide.md")), out)

    def test_exactly_full_is_not_cut(self):
        self.assertEqual(self.guide("z" * 6000), self.plain.rstrip("\n") + "\n\n" + "z" * 6000 + "\n")
        self.assertIn("(3000 more characters did not fit", self.guide("z" * 9000))

    def test_the_start_hook_carries_them(self):
        self.guide("House rule 7.")
        with mock.patch.object(cli, "DATA", self.data):
            self.assertTrue(cli.guide().endswith("\n\nHouse rule 7."))


def install_function(name):
    """One shell function from install.sh, as text."""
    with open(INSTALL) as fh:
        lines = fh.read().split("\n")
    start = [i for i, line in enumerate(lines) if line.startswith(name + "() {")][0]
    end = lines.index("}", start)
    return "\n".join(lines[start:end + 1])


def install_lines(first, stop):
    """The lines of install.sh from the one starting with `first` up to the one starting with `stop`."""
    with open(INSTALL) as fh:
        lines = fh.read().split("\n")
    start = [i for i, line in enumerate(lines) if line.startswith(first)][0]
    end = [i for i, line in enumerate(lines) if i > start and line.startswith(stop)][0]
    return "\n".join(lines[start:end])


class InstallScriptTest(unittest.TestCase):
    """Pieces of install.sh run on their own (the script itself would replace the live install)."""

    def setUp(self):
        self.home = temp_dir(self, "party-line-install-")
        self.data = os.path.join(self.home, ".party-line")

    def test_port_number_matches_the_command(self):
        fn = install_function("port_number")
        for value, port in PORT_CASES:
            r = subprocess.run(["/bin/bash", "-c", fn + '\nport_number "$1"', "test", value],
                               capture_output=True, text=True, env=clean_env(), timeout=30)
            if port is None:
                self.assertNotEqual(r.returncode, 0, repr(value))
                self.assertEqual(r.stdout, "", repr(value))
            else:
                self.assertEqual((r.returncode, r.stdout), (0, "%d\n" % port), repr(value))

    def test_an_unknown_option_never_installs(self):
        """Only the first lines run here; WENT ON stands for the install."""
        script = "\n".join(["set -euo pipefail", 'SRC="$TEST_SRC"',
                            install_lines("warn() {", "# ---- prerequisites"), "echo WENT ON"])
        def run(*args):
            return subprocess.run(["/bin/bash", "-c", script, "install.sh"] + list(args), capture_output=True, text=True,
                                  env=dict(clean_env(), TEST_SRC=REPO), timeout=30)
        self.assertEqual(run().stdout, "WENT ON\n")
        for arg in ("--help", "-h"):
            r = run(arg)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertTrue(r.stdout.startswith("Install (or update) Party Line"), r.stdout)
            self.assertNotIn("WENT ON", r.stdout)
            self.assertNotIn("set -euo", r.stdout)
        for arg in ("--dry-run", "instal", ""):
            r = run(arg)
            self.assertEqual((r.returncode, r.stdout), (1, ""), arg)
            self.assertIn("takes no options", r.stderr)

    def port_step(self, old_env=None, **env):
        """install.sh's port step, with an earlier install's plist settings: (exit code, last stdout line, stderr)."""
        script = "\n".join([
            "set -euo pipefail", "PY=/usr/bin/python3", 'PLIST="$TEST_PLIST"',
            install_lines("warn() {", "# The old spelling"), install_function("setting"), install_function("port_number"),
            install_lines("RAW_PORT=", "DIGEST_AT="), 'printf "PORT=%s\\n" "$PORT"'])
        r = subprocess.run(["/bin/bash", "-c", script], capture_output=True, text=True, timeout=60,
                           env=clean_env(HOME=self.home, TEST_PLIST="/x/test.plist", OLD_ENV=json.dumps(old_env or {}), **env))
        return r.returncode, (r.stdout.strip().split("\n") or [""])[-1], r.stderr

    def test_port_step(self):
        self.assertEqual(self.port_step(), (0, "PORT=8796", ""))                       # unset: the default
        self.assertEqual(self.port_step(PARTY_LINE_PORT=""), (0, "PORT=8796", ""))     # empty: the default
        for ok in ("1", "8796", "65535"):
            self.assertEqual(self.port_step(PARTY_LINE_PORT=ok)[:2], (0, "PORT=" + ok))
        self.assertEqual(self.port_step({"PARTY_LINE_PORT": "08796"}), (0, "PORT=8796", ""))   # same port: no note
        code, out, err = self.port_step({"PARTY_LINE_PORT": "08796"}, PARTY_LINE_PORT="8797")
        self.assertEqual((code, out), (0, "PORT=8797"))
        self.assertIn("Moving the room from port 8796 to 8797", err)
        for bad in ("0", "65536", " 8796", "abc", "87a6"):
            self.assertEqual(self.port_step({"PARTY_LINE_PORT": "8796"}, PARTY_LINE_PORT=bad),
                             (1, "", "Party Line was not installed: PARTY_LINE_PORT must be a port number (1-65535), "
                                     "not '%s'.\n" % bad), bad)
        code, out, err = self.port_step({"PARTY_LINE_PORT": "87a6"})
        self.assertEqual((code, out), (1, ""))
        self.assertIn("PARTY_LINE_PORT in /x/test.plist must be a port number (1-65535), not '87a6'", err)

    def owner_step(self, old_env=None, config=None, **env):
        """Run install.sh's owner step against a temporary data folder: (OWNER_KEEP, config.json or None, stderr)."""
        os.makedirs(self.data, mode=0o700, exist_ok=True)
        path = os.path.join(self.data, "config.json")
        if config is not None:
            with open(path, "w") as fh:
                fh.write(config)
        script = "\n".join([
            "set -euo pipefail", "PY=/usr/bin/python3", 'BIN="$TEST_BIN"', 'DATA="$TEST_DATA"',
            "warn() { printf 'note: %s\\n' \"$*\" >&2; }", install_function("setting"),
            install_lines("# ---- the owner's name", "# ---- the server's launchd agent"),
            'printf "KEEP=%s\\n" "$OWNER_KEEP"'])
        r = subprocess.run(["/bin/bash", "-c", script], capture_output=True, text=True, timeout=60,
                           env=clean_env(HOME=self.home, TEST_BIN=CLI_PATH, TEST_DATA=self.data,
                                         OLD_ENV=json.dumps(old_env or {}), **env))
        self.assertEqual(r.returncode, 0, r.stderr)
        try:
            with open(path) as fh:
                text = fh.read()
            try:
                got = json.loads(text)
            except ValueError:
                got = text
        except FileNotFoundError:
            got = None
        return r.stdout.strip().split("\n")[-1], got, r.stderr

    def test_owner_from_the_environment(self):
        self.assertEqual(self.owner_step(PARTY_LINE_OWNER="Sam")[:2], ("KEEP=", {"owner": "Sam"}))
        # The environment wins over both config.json and an earlier install's plist.
        keep, got, _ = self.owner_step({"PARTY_LINE_OWNER": "Jordan"}, '{"owner": "Casey", "x": 1}',
                                       PARTY_LINE_OWNER="Sam")
        self.assertEqual((keep, got), ("KEEP=", {"owner": "Sam", "x": 1}))

    def test_owner_moves_from_an_old_plist(self):
        self.assertEqual(self.owner_step({"PARTY_LINE_OWNER": "Jordan"})[:2], ("KEEP=", {"owner": "Jordan"}))
        keep, got, _ = self.owner_step({"PARTY_LINE_OWNER": "Jordan"}, '{"owner": "Casey"}')
        self.assertEqual((keep, got), ("KEEP=", {"owner": "Casey"}))   # config.json already names someone

    def test_no_owner_touches_nothing(self):
        self.assertEqual(self.owner_step()[:2], ("KEEP=", None))
        self.assertEqual(self.owner_step({"PARTY_LINE_OWNER": "Jordan"}, PARTY_LINE_OWNER="")[:2], ("KEEP=", None))

    def test_unreadable_config_keeps_the_plist_value(self):
        keep, got, err = self.owner_step({"PARTY_LINE_OWNER": "Jordan"}, "not json {")
        self.assertEqual((keep, got), ("KEEP=1", "not json {"))
        self.assertIn("plist keeps it for now", err)

    def plist_env(self, old, keep="", **env):
        """Run install.sh's plist writer into a temporary file and return the plist's environment."""
        with open(INSTALL) as fh:
            text = fh.read()
        code = text.split("<<'PYEOF'\n", 1)[1].split("\nPYEOF\n", 1)[0]
        plist = os.path.join(self.home, "test.plist")
        subprocess.run([sys.executable, "-c", code], check=True, timeout=60, env=clean_env(
            HOME=self.home, PL_OLD=json.dumps(old), PL_PLIST=plist, PL_LABEL="com.test.party-line",
            PL_PY=sys.executable, PL_APP=os.path.join(self.home, "app"), PL_DATA=self.data,
            PL_SET_PORT="8797", PL_SET_TS_HOST="", PL_SET_TS_USERS="", PL_SET_TS_DEVICES="100.64.0.1", PL_SET_NOTIFY="", PL_SET_DIGEST_AT="21:00",
            PL_KEEP_OWNER=keep, **env))
        with open(plist, "rb") as fh:
            return plistlib.load(fh)["EnvironmentVariables"]

    def test_plist_carries_the_devices(self):
        self.assertEqual(self.plist_env({"PARTY_LINE_TS_DEVICES": "100.64.0.8"})["PARTY_LINE_TS_DEVICES"], "100.64.0.1")

    def own_devices(self, text):
        r = subprocess.run([sys.executable, os.path.join(os.path.dirname(INSTALL), "bin", "party-line"), "own-devices"],
                           input=text, capture_output=True, text=True, timeout=60, env=clean_env(HOME=self.home, PARTY_LINE_DATA=self.data))
        return r.returncode, r.stdout.split("\n"), r.stderr

    def test_own_devices_are_the_ones_somebody_holds(self):
        def dev(name, system, n, user=7, **more):
            return dict({"HostName": name, "DNSName": name.lower() + ".tail1.ts.net.", "OS": system, "UserID": user,
                         "TailscaleIPs": ["100.64.0.%d" % n, "fd7a::%d" % n]}, **more)
        peers = [dev("Phone", "iOS", 2), dev("Tablet", "android", 3), dev("PC", "windows", 4), dev("web", "linux", 5), dev("db", "linux", 6),
                 dev("Tagged", "macOS", 7, Tags=["tag:x"]), dev("Sams-Phone", "iOS", 8, user=9), dev("Odd", None, 10), dev("a\nb", "linux", 11, DNSName="")]
        code, out, _ = self.own_devices(json.dumps({"Self": dev("Mac", "macOS", 1), "Peer": {str(i): p for i, p in enumerate(peers)}}))
        self.assertEqual(code, 0)
        self.assertEqual(out[0], "100.64.0.1,fd7a::1,100.64.0.4,fd7a::4,100.64.0.2,fd7a::2,100.64.0.3,fd7a::3")
        self.assertEqual(out[1], "mac, pc, phone, tablet")
        self.assertEqual(out[2], "a?b, db, odd, web")
        self.assertEqual(self.own_devices(json.dumps({"Self": dev("Mac", "macOS", 1), "Peer": None}))[1][:3], ["100.64.0.1,fd7a::1", "mac", ""])
        for bad in ("", "[]", "{}", "not running", '{"Self": 1}'):
            code, out, err = self.own_devices(bad)
            self.assertEqual((code, out), (1, [""]), bad)
            self.assertIn("tailscale status", err)

    def test_plist_no_longer_carries_the_owner(self):
        env = self.plist_env({"PARTY_LINE_OWNER": "Jordan", "PARTY_LINE_DAYS": "7"}, PARTY_LINE_OWNER="Sam",
                             PARTY_LINE_DATA="/tmp/x", PARTY_LINE_RELAY="0")
        self.assertNotIn("PARTY_LINE_OWNER", env)
        self.assertNotIn("PARTY_LINE_DATA", env)
        self.assertEqual((env["PARTY_LINE_DAYS"], env["PARTY_LINE_RELAY"], env["PARTY_LINE_PORT"]), ("7", "0", "8797"))

    def test_plist_keeps_the_owner_when_it_could_not_be_saved(self):
        self.assertEqual(self.plist_env({"PARTY_LINE_OWNER": "Jordan"}, "1")["PARTY_LINE_OWNER"], "Jordan")
        self.assertEqual(self.plist_env({"PARTY_LINE_OWNER": "Jordan"}, "1", PARTY_LINE_OWNER="Sam")["PARTY_LINE_OWNER"], "Sam")


if __name__ == "__main__":
    unittest.main()
