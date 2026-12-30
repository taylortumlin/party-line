"""Parser tests on synthetic transcripts shaped like Claude Code 2.1.34x writes them.
Run: /usr/bin/python3 -m unittest discover -s test    (from the party-line folder)
If Claude Code changes its transcript format, these keep passing but the live room goes quiet:
compare a real transcript with the shapes below (see README "If it breaks")."""
import contextlib
import io
import json
import os
import shutil
import subprocess
import sys
import stat
import tempfile
import threading
import time
import types
import unittest
from http.client import HTTPConnection
from unittest import mock

TMP = tempfile.mkdtemp(prefix="party-line-test-")
os.environ["CLAUDE_CONFIG_DIR"] = TMP
os.environ["PARTY_LINE_DATA"] = os.path.join(TMP, "data")
# A fixed owner, so the tests read the same on every Mac (see OwnerTest for how it is resolved).
os.environ["PARTY_LINE_OWNER"] = "Robin"
os.environ.pop("PARTY_LINE_GUARD_URL", None)
os.environ.pop("PARTY_LINE_TS_HOST", None)
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import server  # noqa: E402

A = "aaaaaaaa-0000-0000-0000-000000000001"
B = "bbbbbbbb-0000-0000-0000-000000000002"


def iso(offset_s):
    return time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(time.time() - 600 + offset_s))


def write(sid, rows):
    d = os.path.join(TMP, "projects", "-Users-test-proj")
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, sid + ".jsonl"), "a") as fh:
        for r in rows:
            fh.write(json.dumps(r, separators=(",", ":")) + "\n")


def assistant(mid, content, ts, stop="tool_use"):
    return {"parentUuid": None, "isSidechain": False, "type": "assistant", "timestamp": iso(ts),
            "message": {"id": mid, "role": "assistant", "content": content, "stop_reason": stop}}


class ParseTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        body = "Heads-up: moving 200 GB tonight.\nAnything clash?"
        write(A, [
            {"type": "custom-title", "customTitle": "release-notes", "sessionId": A},
            assistant("m1", [{"type": "tool_use", "id": "tu1", "name": "SendMessage",
                              "input": {"to": "uds:/tmp/cc-socks/222.sock", "summary": "Coordinate move",
                                        "message": body}}], 1),
            assistant("m2", [{"type": "tool_use", "id": "tu2", "name": "SendMessage",
                              "input": {"to": "cloud-thing", "summary": "To the cloud", "message": "hello cloud"}}], 2),
        ])
        xs = ('<cross-session-message from="uds:/tmp/cc-socks/111.sock" from-name="release-notes" '
              'from-mode="bypass">\n%s\n</cross-session-message>' % body)
        write(B, [
            {"type": "ai-title", "aiTitle": "web-work", "sessionId": B},
            {"type": "queue-operation", "operation": "enqueue", "timestamp": iso(3), "sessionId": B, "content": xs},
            {"type": "queue-operation", "operation": "remove", "timestamp": iso(4), "sessionId": B, "content": xs},
        ])
        # The owner's chatroom message to B, as the sent log and B's transcript record it.
        server.add_taylor_event({"id": "abcdef0123", "ts": int(time.time() * 1000) - 500000, "text": "status?",
                                 "targets": [{"pid": 222, "sid": B, "name": "web-work", "status": "sent",
                                              "error": None}]})
        wrapped = server.compose("abcdef0123", "status?", "web-work", [])
        write(B, [
            {"type": "queue-operation", "operation": "enqueue", "timestamp": iso(10), "sessionId": B, "content": wrapped},
            {"type": "queue-operation", "operation": "dequeue", "timestamp": iso(11), "sessionId": B},
            {"type": "user", "isSidechain": False, "timestamp": iso(11),
             "message": {"role": "user", "content": "Another Claude session sent a message:\n" + wrapped}},
            assistant("m3", [{"type": "thinking", "thinking": "..."}], 12),
            assistant("m3", [{"type": "text", "text": "Checking the deploy."}], 12),
            assistant("m3", [{"type": "tool_use", "id": "tu3", "name": "Bash", "input": {"command": "x"}}], 12),
            {"type": "user", "isSidechain": False, "timestamp": iso(13),
             "message": {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "tu3", "content": "ok"}]}},
            assistant("m4", [{"type": "thinking", "thinking": "..."}], 14, stop="end_turn"),
            assistant("m4", [{"type": "text", "text": "All green: deploy finished."}], 14, stop="end_turn"),
        ])
        server.scan()
        server.scan()  # second pass: closes the finished turn, must not double anything
        cls.events = server.poll(0)["events"]

    def test_peer_merged_once_with_both_sides(self):
        peers = [e for e in self.events if e["kind"] == "peer" and "200 GB" in e["text"]]
        self.assertEqual(len(peers), 1)
        p = peers[0]
        self.assertEqual(p["from"]["label"], "release-notes")
        self.assertEqual(p["to"][0]["label"], "web-work")
        self.assertEqual(p["subject"], "Coordinate move")
        self.assertTrue(p["local"])
        self.assertTrue(p["read"])

    def test_send_to_unseen_target_is_kept(self):
        outs = [e for e in self.events if e["kind"] == "peer" and e["text"] == "hello cloud"]
        self.assertEqual(len(outs), 1)
        self.assertFalse(outs[0]["local"])
        self.assertEqual(outs[0]["to"][0]["label"], "cloud-thing")

    def test_taylor_message_replied(self):
        t = [e for e in self.events if e["kind"] == "taylor"][0]
        self.assertEqual(t["to"][0]["status"], "replied")
        r = [e for e in self.events if e["kind"] == "reply"][0]
        self.assertTrue(r["done"])
        self.assertIn("Checking the deploy.", r["text"])
        self.assertIn("All green: deploy finished.", r["text"])
        self.assertEqual(r["re"], t["id"])

    def test_compose_marker_round_trips(self):
        self.assertEqual(server.MARK_RE.findall(server.compose("0123456789", "x", "me", ["a", "b"])), ["0123456789"])


class HelpersTest(unittest.TestCase):
    def setUp(self):
        import tempfile
        self.dir = tempfile.mkdtemp()
        self.path = os.path.join(self.dir, "sess.jsonl")
        open(self.path, "w").close()
        self.sub = os.path.join(self.dir, "sess", "subagents")
        os.makedirs(self.sub)
        server._helpers.clear()

    def agent(self, aid, meta, age=0):
        with open(os.path.join(self.sub, "agent-%s.meta.json" % aid), "w") as f:
            json.dump(meta, f)
        tr = os.path.join(self.sub, "agent-%s.jsonl" % aid)
        open(tr, "w").close()
        if age:
            t = time.time() - age
            os.utime(tr, (t, t))

    def test_running_finished_and_stale(self):
        self.agent("a1", {"description": "Builder: visuals", "agentType": "frontend-ux-expert"})
        self.agent("a2", {"description": "Scout", "agentType": "general-purpose", "finished": True})
        self.agent("a3", {"description": "Crashed long ago"}, age=server.HELPER_FRESH + 60)
        got = server.helpers_of(self.path)
        self.assertEqual([h["name"] for h in got], ["Builder: visuals"])
        self.assertEqual(got[0]["type"], "frontend-ux-expert")
        self.assertIsInstance(got[0]["since"], int)

    def test_no_folder_and_bad_meta(self):
        self.assertEqual(server.helpers_of(self.path), [])
        server._helpers.clear()
        with open(os.path.join(self.sub, "agent-zz.meta.json"), "w") as f:
            f.write("{not json")
        open(os.path.join(self.sub, "agent-zz.jsonl"), "w").close()
        self.assertEqual(server.helpers_of(self.path), [])
        self.assertEqual(server.helpers_of(None), [])


class GuardTest(unittest.TestCase):
    def test_findings_worst_first(self):
        known = ("OPEN FINDINGS\n  [notice] Example: certificate renews in 7 days\n"
                 "  [warning] Example: host-a went down, cause unknown\n      first seen 2026-01-02\n"
                 "  [critical] Example: DNS server is down\n")
        got = server.guard_findings(known)
        self.assertEqual([f["sev"] for f in got], ["critical", "warning", "notice"])
        self.assertEqual(got[0]["text"], "Example: DNS server is down")
        self.assertEqual(server.guard_findings(None), [])
        self.assertEqual(server.guard_findings("OPEN FINDINGS\n  (none)"), [])

    def test_fixed_and_accepted_do_not_count(self):
        # A fixed drill critical is still listed: it must not turn the lamp red.
        known = ("OPEN FINDINGS\n  [warning] Example: backup job is late\n\n"
                 "ACCEPTED BY OWNER\n  [warning] Example: legacy port left open\n\n"
                 "FIXED\n  [critical] Drill: test alert\n")
        self.assertEqual([f["text"] for f in server.guard_findings({"known": known})], ["Example: backup job is late"])
        state = {"known": known, "findings": [
            {"title": "Drill: test alert", "severity": "critical", "status": "fixed"},
            {"title": "Example: legacy port left open", "severity": "warning", "status": "accepted"},
            {"title": "Example: updates waiting on host-a", "severity": "notice", "status": "open"},
            {"title": "Example: backup job is late", "severity": "warning", "status": "open"},
            {"title": "odd", "severity": "bogus", "status": "open"}]}
        got = server.guard_findings(state)
        self.assertEqual([(f["sev"], f["text"]) for f in got],
                         [("warning", "Example: backup job is late"), ("notice", "Example: updates waiting on host-a")])
        self.assertEqual(server.guard_findings({"findings": []}), [])



class AgentPostTest(unittest.TestCase):
    SID = "cccccccc-0000-0000-0000-000000000003"
    OTHER = "dddddddd-0000-0000-0000-000000000004"

    def test_checkin_board_help_answer(self):
        r = server.agent_op({"op": "checkin", "session": self.SID, "text": "fixing the login page"})
        self.assertTrue(r["ok"], r)
        self.assertEqual(server.ROOM.checkins[self.SID]["text"], "fixing the login page")
        h = server.agent_op({"op": "help", "session": self.SID, "text": "Which API call renames a project?"})
        self.assertTrue(h["ok"], h)
        self.assertIn("room only", h["message"])  # nobody live in the test
        again = server.agent_op({"op": "answer", "session": self.SID, "id": h["id"], "text": "me"})
        self.assertFalse(again["ok"])  # cannot answer your own question
        a = server.agent_op({"op": "answer", "session": self.OTHER, "id": "#" + h["id"], "text": "PATCH /api/projects/{id}"})
        self.assertTrue(a["ok"], a)
        evs = {e["id"]: e for e in server.poll(0)["events"]}
        self.assertEqual(evs["a:" + h["id"]]["answers"], 1)
        self.assertEqual(evs["a:" + a["id"]]["re"], "a:" + h["id"])
        lines = server.agent_read(10)["lines"]
        self.assertTrue(any("ASKS FOR HELP #" + h["id"] in ln for ln in lines))

    def test_rejects_bad_input(self):
        self.assertFalse(server.agent_op({"op": "checkin", "session": "nope", "text": "x"})["ok"])
        self.assertFalse(server.agent_op({"op": "checkin", "session": self.SID, "text": ""})["ok"])
        self.assertFalse(server.agent_op({"op": "checkin", "session": self.SID, "text": "x" * 5000})["ok"])
        self.assertFalse(server.agent_op({"op": "rm -rf", "session": self.SID, "text": "x"})["ok"])
        self.assertFalse(server.agent_op({"op": "answer", "session": self.SID, "id": "ffffffff", "text": "x"})["ok"])

    def test_join_once_per_hour(self):
        self.assertEqual(server.agent_op({"op": "join", "session": self.OTHER, "cwd": "/x"}).get("message"), "Posted.")
        self.assertEqual(server.agent_op({"op": "join", "session": self.OTHER, "cwd": "/x"}).get("message"), "already joined")


class HeldTest(unittest.TestCase):
    def test_held_record_marks_status_and_holder(self):
        sid = "eeeeeeee-0000-0000-0000-000000000005"
        mid = "abcdef1234"
        server.ROOM.sent[mid] = "t:" + mid
        server.ROOM.events["t:" + mid] = {"id": "t:" + mid, "kind": "taylor", "ts": 1, "text": "hi",
                                          "targets": [{"name": "x", "sid": sid, "status": "sent"}], "rev": 0}
        st = server.FileState("/nonexistent/%s.jsonl" % sid)
        st.sid = sid
        # Older history: the wrapper named the room's first owner. Only the marker matters for parsing.
        line = json.dumps({"type": "system", "subtype": "informational", "timestamp": "2026-12-12T21:48:00.000Z",
                           "content": "Held peer message — from an unidentified session; preview: «Party Line #%s Message from Taylor» — not delivered" % mid})
        server.handle_line(st, line.encode())
        self.assertEqual(server.ROOM.events["t:" + mid]["targets"][0]["status"], "held")
        self.assertIn(sid, server.ROOM.holders)
        # Approving it later moves it on, and does not clear the holder flag.
        q = json.dumps({"type": "queue-operation", "operation": "enqueue", "timestamp": "2026-12-12T21:50:00Z",
                        "content": "[Party Line #%s] Message from Taylor" % mid})
        server.handle_line(st, q.encode())
        self.assertEqual(server.ROOM.events["t:" + mid]["targets"][0]["status"], "queued")
        self.assertIn(sid, server.ROOM.holders)

    def test_accept_setting_retires_old_holds(self):
        sid = "eeeeeeee-0000-0000-0000-000000000006"
        settings = os.path.join(server.CLAUDE_DIR, "settings.json")
        server.ROOM.holders[sid] = int(time.time() * 1000) - 60000
        try:
            self.assertTrue(server.holds(sid))
            with open(settings, "w") as fh:
                json.dump({"crossSessionInbound": "accept"}, fh)
            self.assertFalse(server.holds(sid))          # held before accept was set
            server.ROOM.holders[sid] = int(time.time() * 1000) + 60000
            self.assertTrue(server.holds(sid))           # a hold seen after it still counts
            with open(settings, "w") as fh:
                json.dump({"crossSessionInbound": "hold"}, fh)
            os.utime(settings, (time.time() + 5, time.time() + 5))
            server.ROOM.holders[sid] = 1
            self.assertTrue(server.holds(sid))
        finally:
            server.ROOM.holders.pop(sid, None)
            os.remove(settings)


def live(sid, label, status="idle", **kw):
    row = {"pid": abs(hash(sid)) % 90000 + 1000, "sid": sid, "name": label, "label": label, "status": status,
           "kind": "interactive", "cwd": "/x", "sock": None, "procStart": None, "sendable": False,
           "updatedAt": int(time.time() * 1000) - 120000, "bridge": None}
    row.update(kw)
    return row


class ScreenTest(unittest.TestCase):
    """What the walk-in office shows of a session's work: steps in words, never a command or a result."""
    def path(self, rows):
        p = os.path.join(TMP, "screen-%d.jsonl" % len(server._SCREEN))
        with open(p, "w") as fh:
            fh.writelines(json.dumps(r, separators=(",", ":")) + "\n" for r in rows)   # as Claude Code writes them
        return p

    @staticmethod
    def use(i, name, **inp):
        return assistant("s%s" % i, [{"type": "tool_use", "id": "u%s" % i, "name": name, "input": inp}], i)

    @staticmethod
    def result(i, bad=False):
        return {"type": "user", "message": {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "u%s" % i, "content": "hunter2", "is_error": bad}]}}

    def test_steps_and_their_state(self):
        rows = [self.use(1, "Read", file_path="/a/b/notes.md"), self.result(1), assistant("t", [{"type": "text", "text": "I found it."}], 2),
                self.use(3, "Bash", command="make", description="Build it"), self.result(3, True), dict(self.use(4, "Edit", file_path="/a/x.py"), isSidechain=True),
                self.use(5, "Edit", file_path="/a/b/app.py", new_string="hunter2")]
        got = server.screen_of(self.path(rows))
        self.assertEqual([(s["text"], s["state"], s["kind"]) for s in got["steps"]],
                         [("Reads notes.md", "done", "read"), ("Build it", "failed", "shell"), ("Changes app.py", "running", "edit")])
        self.assertEqual(got["said"]["text"], "I found it.")
        self.assertNotIn("hunter2", json.dumps(got))

    def test_what_was_left_open_before_does_not_run_for_ever(self):
        two = assistant("m", [{"type": "tool_use", "id": "u%d" % i, "name": "Read", "input": {"file_path": "f%d" % i}} for i in (2, 3)], 2)
        states = lambda *rows: [s["state"] for s in server.screen_of(self.path(rows))["steps"]]
        self.assertEqual(states(self.use(1, "Read"), two), ["done", "running", "running"])
        self.assertEqual(states(self.use(1, "Read"), two, self.result(3)), ["done", "running", "done"])

    def test_a_command_never_shows(self):
        for cmd, say in (("TOKEN=hunter2 curl -H 'x: hunter2' https://x", "Runs a command"), ("cd /x/hunter2 && git push", "Runs git"), ("/usr/bin/python3 -c 'hunter2'", "Runs python3"),
                         ("echo 'a; hunter2 b'", "Runs a command"), ("hunter2", "Runs a command"), ("", "Runs a command"), ("cat x | grep hunter2", "Runs cat")):
            self.assertEqual(server.step_words("Bash", {"command": cmd}), say)
        self.assertEqual(server.step_words("WebFetch", {"url": "https://user:hunter2@example.com/hunter2?k=hunter2"}), "Reads example.com")
        self.assertEqual(server.step_words("mcp__some_app__get_file", {"key": "hunter2"}), "Uses get file")
        for tool in ("Grep", "SendMessage", "WebSearch", "AskUserQuestion", "Write", None):
            self.assertNotIn("hunter2", server.step_words(tool, {"pattern": "hunter2", "message": "hunter2", "query": "hunter2", "content": "hunter2"}))

    def test_a_long_one_shows_its_end_and_a_strange_one_nothing(self):
        rows = [r for i in range(40) for r in (self.use(i, "Read", file_path="f%d" % i), self.result(i))]
        self.assertEqual([s["text"] for s in server.screen_of(self.path(rows))["steps"]], ["Reads f%d" % i for i in range(26, 40)])
        self.assertEqual(server.screen_of(self.path([{"type": "user", "message": None}, {"type": "assistant", "message": {"content": "x"}}])), {"steps": [], "said": None})
        self.assertEqual(server.screen_of("/nowhere"), {"steps": [], "said": None})

    def test_only_a_session_that_is_here(self):
        with mock.patch.object(server.ROOM, "live", [live("aaaa", "notes")]), mock.patch.object(server.ROOM, "paths", {"aaaa": self.path([self.use(1, "Glob")])}):
            self.assertIsNone(server.screen("bbbb"))
            self.assertEqual(server.screen("aaaa")["steps"][0]["text"], "Searches the files")


class NeedsTest(unittest.TestCase):
    SID = "ffffffff-0000-0000-0000-000000000010"

    def path(self, rows):
        p = os.path.join(TMP, "needs-%d.jsonl" % len(server._TAIL))
        with open(p, "w") as fh:
            for r in rows:
                fh.write(json.dumps(r) + "\n")
        return p

    def test_question_permission_held_and_answered(self):
        ask = assistant("n1", [{"type": "tool_use", "id": "q1", "name": "AskUserQuestion", "input": {"questions": [
            {"question": "Which drive?", "options": [{"label": "disk_a"}, {"label": "disk_b"}]}]}}], 1)
        st = server.tail_state(self.path([ask]))
        self.assertEqual(st["kind"], "question")
        self.assertEqual(st["options"], ["disk_a", "disk_b"])
        bash = assistant("n2", [{"type": "tool_use", "id": "b1", "name": "Bash",
                                 "input": {"command": "pct  stop\n901"}}], 2)
        st = server.tail_state(self.path([bash]))
        self.assertEqual((st["kind"], st["tool"], st["text"]), ("permission", "Bash", "pct stop 901"))
        done = {"type": "user", "message": {"role": "user", "content": [
            {"type": "tool_result", "tool_use_id": "b1", "content": "ok"}]}}
        self.assertIsNone(server.tail_state(self.path([bash, done])))
        held = {"type": "system", "subtype": "informational", "content":
                "Held peer message — from an unidentified session; preview: «Party Line #x Hello» — not delivered"}
        self.assertEqual(server.tail_state(self.path([bash, done, held]))["kind"], "held")
        typed = {"type": "user", "message": {"role": "user", "content": "carry on"}}
        self.assertIsNone(server.tail_state(self.path([held, typed])))

    def test_needs_lists_waiting_sessions_with_link(self):
        p = self.path([assistant("n3", [{"type": "tool_use", "id": "e1", "name": "ExitPlanMode", "input": {"plan": "x"}}], 1)])
        old_live, old_paths = server.ROOM.live, dict(server.ROOM.paths)
        try:
            server.ROOM.live = [live(self.SID, "planner", "waiting", bridge="session_abc"), live(A, "idle-one")]
            server.ROOM.paths[self.SID] = p
            server.agent_op({"op": "notify", "session": self.SID, "text": "Claude needs your approval for the plan"})
            with server.ROOM.lock:
                n = server.needs()
            self.assertEqual(len(n), 1)
            self.assertEqual(n[0]["detail"]["kind"], "plan")
            self.assertEqual(n[0]["link"], "https://claude.ai/code/session_abc")
            self.assertEqual(n[0]["notice"], "Claude needs your approval for the plan")
        finally:
            server.ROOM.live, server.ROOM.paths = old_live, old_paths

    def test_permission_hook_fills_in_what_the_transcript_lacks(self):
        # While a prompt is open the transcript has no tool call yet; the PermissionRequest hook does.
        p = self.path([{"type": "user", "message": {"role": "user", "content": "run it"}}])
        old_live, old_paths = server.ROOM.live, dict(server.ROOM.paths)
        try:
            server.ROOM.live = [live(self.SID, "runner", "waiting")]
            server.ROOM.paths[self.SID] = p
            with server.ROOM.lock:
                self.assertIsNone(server.needs()[0]["detail"])
            server.agent_op({"op": "ask", "session": self.SID, "tool": "Bash",
                             "input": {"command": "qm  stop 902", "description": "x"}})
            with server.ROOM.lock:
                d = server.needs()[0]["detail"]
            self.assertEqual((d["kind"], d["tool"], d["text"]), ("permission", "Bash", "qm stop 902"))
            server.agent_op({"op": "ask", "session": self.SID, "tool": "AskUserQuestion", "input": {"questions": [
                {"question": "Which?", "options": [{"label": "Red"}, {"label": "Blue"}]}]}})
            with server.ROOM.lock:
                d = server.needs()[0]["detail"]
            self.assertEqual((d["kind"], d["options"]), ("question", ["Red", "Blue"]))
        finally:
            server.ROOM.live, server.ROOM.paths = old_live, old_paths
            server.ROOM.asks.pop(self.SID, None)


class ClaimTest(unittest.TestCase):
    X = "12121212-0000-0000-0000-000000000011"
    Y = "34343434-0000-0000-0000-000000000012"

    def setUp(self):
        self.old_live = server.ROOM.live
        server.ROOM.live = [live(self.X, "cache-fixer"), live(self.Y, "release-notes")]
        server.ROOM.names[self.X] = {"custom": "cache-fixer"}
        server.ROOM.names[self.Y] = {"custom": "release-notes"}

    def tearDown(self):
        server.ROOM.live = self.old_live
        server.ROOM.claims.clear()
        server.save_claims()

    def test_claim_conflict_force_touch_release(self):
        r = server.agent_op({"op": "claim", "session": self.X, "system": "CT 901, wiki", "text": "restarting", "minutes": 30})
        self.assertTrue(r["ok"], r)
        with open(server.CLAIMS_FILE) as fh:
            self.assertEqual(json.load(fh)[0]["keys"], ["ct901", "wiki"])
        clash = server.agent_op({"op": "claim", "session": self.Y, "system": "ct-901", "text": "moving files"})
        self.assertFalse(clash["ok"])
        self.assertIn("cache-fixer", clash["error"])
        board = server.agent_op({"op": "board", "session": self.Y})
        self.assertEqual(board["claims"][0]["system"], "CT 901, wiki")
        cid = next(iter(server.ROOM.claims))
        t1 = server.agent_op({"op": "touch", "session": self.Y, "claim": cid, "text": "Bash: pct exec 901 -- ls"})
        self.assertTrue(t1["warn"])
        self.assertIn("claimed by cache-fixer", t1["message"])
        self.assertFalse(server.agent_op({"op": "touch", "session": self.Y, "claim": cid, "text": "again"})["warn"])
        self.assertFalse(server.agent_op({"op": "touch", "session": self.X, "claim": cid, "text": "own"})["warn"])
        forced = server.agent_op({"op": "claim", "session": self.Y, "system": "CT901", "text": "urgent", "force": True})
        self.assertTrue(forced["ok"], forced)
        evs = {e["id"]: e for e in server.poll(0)["events"]}
        self.assertEqual(evs["a:" + forced["id"]]["took"], "cache-fixer")
        self.assertFalse(server.agent_op({"op": "release", "session": self.X, "system": "CT901"})["ok"])
        self.assertTrue(server.agent_op({"op": "release", "session": self.Y, "system": "all"})["ok"])
        self.assertFalse(os.path.exists(server.CLAIMS_FILE))

    def test_claims_end_with_session_or_time(self):
        server.agent_op({"op": "claim", "session": self.X, "system": "node1", "text": "kernel"})
        server.agent_op({"op": "claim", "session": self.Y, "system": "disk_a", "text": "fsck", "minutes": 5})
        server.agent_op({"op": "leave", "session": self.X, "text": "exit"})
        self.assertEqual([c["name"] for c in server.ROOM.claims.values()], ["disk_a"])
        next(iter(server.ROOM.claims.values()))["until"] = int(time.time() * 1000) - 1
        with server.ROOM.lock:
            server.prune_claims()
        self.assertEqual(server.ROOM.claims, {})

    def test_bad_claims(self):
        self.assertFalse(server.agent_op({"op": "claim", "session": self.X, "system": "", "text": "x"})["ok"])
        self.assertFalse(server.agent_op({"op": "claim", "session": self.X, "system": "rm -rf /;", "text": "x"})["ok"])
        self.assertFalse(server.agent_op({"op": "claim", "session": self.X, "system": "node1", "minutes": "soon"})["ok"])


class SearchDigestTest(unittest.TestCase):
    Z = "56565656-0000-0000-0000-000000000013"

    def test_search_and_digest(self):
        server.add_taylor_event({"id": "5ea2c4d160", "ts": int(time.time() * 1000), "text": "status?",
                                 "targets": [{"pid": 1, "sid": self.Z, "name": "docs-search", "status": "sent", "error": None}]})
        server.ROOM.names[self.Z] = {"custom": "docs-search"}
        server.agent_op({"op": "checkin", "session": self.Z, "text": "ticket #42 in the docs site, preview only"})
        server.agent_op({"op": "checkin", "session": self.Z, "text": "done: ticket #42 fixed on preview"})
        hits = server.search("preview ticket", 30)
        self.assertGreaterEqual(len(hits), 2)
        self.assertEqual(hits[0]["from"], "docs-search")
        self.assertTrue(any(h["kind"] == "taylor" for h in server.search("status?", 30)))
        self.assertEqual(server.search("", 30), [])
        d = server.build_digest()
        self.assertIn("Done:", d["text"])
        self.assertIn("docs-search: ticket #42 fixed on preview", d["text"])
        self.assertGreater(d["posts"], 0)


class RelayTest(unittest.TestCase):
    R = "dddddddd-0000-0000-0000-0000000000a1"
    T = "dddddddd-0000-0000-0000-0000000000a2"

    def setUp(self):
        self.saved = (server.ROOM.live, server.ROOM.relay, server.deliver)
        self.sent = []
        server.deliver = lambda sess, payload: self.sent.append((sess["sid"], payload)) or None
        self.relay = live(self.R, "Party Line", pid=55501, sock="/tmp/cc-socks/55501.sock", sendable=True)
        self.target = live(self.T, "worker", pid=55502, sock="/tmp/cc-socks/55502.sock", sendable=True)
        server.ROOM.relay = self.relay
        server.ROOM.relay_sids.add(self.R)
        server.ROOM.live = [self.target]
        server.ROOM.pid_sid.update({55501: self.R, 55502: self.T})

    def tearDown(self):
        server.ROOM.live, server.ROOM.relay, server.deliver = self.saved
        server.ROOM.outbox.clear()

    def test_send_goes_through_relay_and_token_trades_once(self):
        res = server.send_message([55502], "deploy status?")
        self.assertTrue(res["ok"])
        self.assertEqual(res["targets"][0]["via"], "relay")
        # Only the relay got anything: an outbox list with a token, not the owner's text.
        self.assertEqual([sid for sid, _ in self.sent], [self.R])
        self.assertNotIn("deploy status?", self.sent[0][1])
        tok = server.OUTBOX_TOKEN_RE.search(self.sent[0][1]).group(1)
        to = "uds:/tmp/cc-socks/55502.sock"
        self.assertFalse(server.agent_op({"op": "relay", "session": self.T, "token": tok, "to": to})["ok"])
        self.assertFalse(server.agent_op({"op": "relay", "session": self.R, "token": tok,
                                          "to": "uds:/tmp/cc-socks/1.sock"})["ok"])
        got = server.agent_op({"op": "relay", "session": self.R, "token": tok, "to": to})
        self.assertTrue(got["ok"])
        self.assertTrue(got["message"].startswith("[Party Line #%s] Message from Robin," % res["id"]))
        self.assertEqual(got["summary"], "Robin, via Party Line")
        self.assertIn('SendMessage with to: "Party Line"', got["message"])
        self.assertIn("deploy status?", got["message"])
        self.assertFalse(server.agent_op({"op": "relay", "session": self.R, "token": tok, "to": to})["ok"])

    def test_late_item_goes_direct_and_no_relay_means_direct(self):
        res = server.send_message([55502], "first")
        for it in server.ROOM.outbox.values():
            it["ts"] -= server.RELAY_WAIT_S + 1
        server.ROOM.relay_started = time.time()   # don't launch a real relay from a test
        server.relay_tick()
        self.assertEqual(self.sent[-1][0], self.T)
        self.assertIn("has no `from`", self.sent[-1][1])
        _, t = server.taylor_target(res["id"], self.T)
        self.assertEqual(t["via"], "direct")
        server.ROOM.relay = None
        res2 = server.send_message([55502], "second")
        self.assertNotIn("via", res2["targets"][0])
        self.assertEqual(self.sent[-1][0], self.T)

    def test_delivery_and_reply_by_message_are_tracked(self):
        res = server.send_message([55502], "which CT?")
        mid = res["id"]
        wrapped = server.compose_relay(mid, "which CT?", "worker", [])
        xs = ('<cross-session-message from="uds:/tmp/cc-socks/55501.sock" from-name="Party Line" '
              'from-mode="prompting">\n%s\n</cross-session-message>' % wrapped)
        st = server.FileState("/nonexistent/%s.jsonl" % self.T)
        st.sid = self.T
        before = len(server.ROOM.events)
        rows = [
            {"type": "queue-operation", "operation": "enqueue", "timestamp": iso(20), "content": xs},
            {"type": "queue-operation", "operation": "dequeue", "timestamp": iso(21)},
            {"type": "user", "isSidechain": False, "timestamp": iso(21),
             "message": {"role": "user", "content": "Another Claude session sent a message:\n" + xs}},
            assistant("rr1", [{"type": "tool_use", "id": "rt1", "name": "SendMessage", "input": {
                "to": "Party Line", "summary": "answer", "message": "Use v2, re #" + mid}}], 22),
        ]
        server.handle_line(st, json.dumps(rows[0], separators=(',', ':')).encode())
        _, t = server.taylor_target(mid, self.T)
        self.assertEqual(t["status"], "queued")
        self.assertEqual(len(server.ROOM.events), before)   # a delivery, not an agent-to-agent message
        for r in rows[1:]:
            server.handle_line(st, json.dumps(r, separators=(',', ':')).encode())
        self.assertEqual(t["status"], "replied")
        peer = [e for e in server.ROOM.events.values() if e["kind"] == "peer" and e.get("text", "").startswith("Use v2")][0]
        self.assertEqual(peer["re"], "t:" + mid)
        v = server.view_event(peer)
        self.assertEqual(v["to"][0]["label"], "Robin")
        # The relay's own SendMessage calls are the owner's messages, never shown twice.
        rs = server.FileState("/nonexistent/%s.jsonl" % self.R)
        rs.sid = self.R
        n = len(server.ROOM.events)
        server.handle_line(rs, json.dumps(assistant("rr2", [{"type": "tool_use", "id": "rt2", "name": "SendMessage",
            "input": {"to": "uds:/tmp/cc-socks/55502.sock", "message": "outbox 0123456789ab"}}], 23),
            separators=(',', ':')).encode())
        self.assertEqual(len(server.ROOM.events), n)


class RelayLifeTest(unittest.TestCase):
    """Keeping one relay alive: keep-alive before the daemon's 60-minute idle retirement, a grace
    period before relaunching (it may only be respawning), and stopping a second relay."""
    R = "eeeeeeee-0000-0000-0000-0000000000b1"
    X = "eeeeeeee-0000-0000-0000-0000000000b2"

    def setUp(self):
        self.saved = (server.ROOM.relay, server.ROOM.relay_extras, server.deliver, server.claude_cli,
                      server.start_relay, server.ROOM.relay_started, server.ROOM.relay_ping, server.ROOM.relay_gone)
        self.sent, self.cli, self.starts = [], [], []
        server.deliver = lambda sess, payload: self.sent.append((sess["sid"], payload)) or None
        server.claude_cli = lambda args, timeout=60: self.cli.append(args) or "exit 0"
        server.start_relay = lambda: self.starts.append(time.time())
        server.ROOM.relay_started = 0.0
        server.ROOM.relay_ping = 0.0
        server.ROOM.relay_gone = None
        server.ROOM.relay_stopping.clear()
        server.ROOM.outbox.clear()

    def tearDown(self):
        (server.ROOM.relay, server.ROOM.relay_extras, server.deliver, server.claude_cli, server.start_relay,
         server.ROOM.relay_started, server.ROOM.relay_ping, server.ROOM.relay_gone) = self.saved
        server.ROOM.outbox.clear()

    def relay(self, sid, idle_min, status="idle", start="Wed Dec 16 23:16:08 2026"):
        return live(sid, "Party Line", status=status, pid=abs(hash(sid)) % 9000 + 60000, sendable=True,
                    sock="/tmp/cc-socks/x.sock", procStart=start,
                    updatedAt=int((time.time() - idle_min * 60) * 1000))

    def test_proc_start_compares_by_time_not_weekday(self):
        wed = {"procStart": "Wed Dec 16 23:16:08 2026"}
        thu = {"procStart": "Thu Dec 17 00:01:00 2026"}
        self.assertGreater(server.proc_start_ts(thu), server.proc_start_ts(wed))
        self.assertIs(max([thu, wed], key=server.proc_start_ts), thu)
        self.assertEqual(server.proc_start_ts({"procStart": None}), 0.0)
        self.assertEqual(server.proc_start_ts({"procStart": "garbage"}), 0.0)

    def test_keepalive_before_idle_retirement(self):
        server.ROOM.relay, server.ROOM.relay_extras = self.relay(self.R, 10), []
        server.relay_tick()
        self.assertEqual(self.sent, [])                      # recently active: nothing to do
        server.ROOM.relay = self.relay(self.R, 50)
        server.relay_tick()
        self.assertEqual(self.sent, [(self.R, server.RELAY_PING)])
        server.relay_tick()
        self.assertEqual(len(self.sent), 1)                  # once, not every scan
        server.ROOM.relay_ping = 0.0
        server.ROOM.relay = self.relay(self.R, 50, status="busy")
        server.relay_tick()
        self.assertEqual(len(self.sent), 1)                  # never into a busy relay
        server.ROOM.relay = self.relay(self.R, 50)
        server.ROOM.outbox["t1"] = {"sent": False, "ts": time.time()}
        server.relay_tick()
        self.assertEqual(len(self.sent), 1)                  # nor while an outbox list is in flight
        self.assertEqual(self.starts, [])

    def test_ping_is_not_room_traffic(self):
        st = server.FileState("/nonexistent/%s.jsonl" % self.R)
        st.sid = self.R
        n = len(server.ROOM.events)
        row = {"type": "queue-operation", "operation": "enqueue", "timestamp": iso(30), "content": server.RELAY_PING}
        server.handle_line(st, json.dumps(row, separators=(",", ":")).encode())
        self.assertEqual(len(server.ROOM.events), n)

    def test_grace_before_relaunch(self):
        server.ROOM.relay, server.ROOM.relay_extras = None, []
        server.relay_tick()
        self.assertEqual(self.starts, [])                    # just vanished: maybe respawning
        server.ROOM.relay_gone = time.time() - server.RELAY_GRACE_S - 1
        server.relay_tick()
        self.assertEqual(len(self.starts), 1)
        server.ROOM.relay = self.relay(self.R, 1)            # it came back: the clock resets
        server.relay_tick()
        self.assertIsNone(server.ROOM.relay_gone)

    def test_second_relay_is_stopped_once_idle(self):
        server.ROOM.relay = self.relay(self.R, 1, start="Thu Dec 17 00:01:00 2026")
        server.ROOM.relay_extras = [self.relay(self.X, 1, status="busy")]
        server.relay_tick()
        self.assertEqual(self.cli, [])                       # busy: leave it
        server.ROOM.relay_extras = [self.relay(self.X, 1)]
        server.relay_tick()
        self.assertEqual(self.cli, [["stop", self.X[:8]]])
        server.relay_tick()
        self.assertEqual(len(self.cli), 1)                   # not again within RELAY_DUP_STOP_S
        self.assertEqual(self.starts, [])


class ActivityTest(unittest.TestCase):
    def line(self, content, side=False):
        r = assistant("am1", content, 30)
        r["isSidechain"] = side
        return json.dumps(r, separators=(',', ':')).encode()

    def test_activity(self):
        st = server.FileState("/nonexistent/%s.jsonl" % A)
        server.handle_line(st, self.line([{"type": "tool_use", "id": "t1", "name": "Edit", "input": {}}]))
        self.assertEqual(st.act[:2], ("edit", "Edit"))
        self.assertTrue(st.act[2] > 0)
        server.handle_line(st, self.line([{"type": "tool_use", "id": "t2", "name": "mcp__chrome-devtools__click", "input": {}}]))
        self.assertEqual(st.act[0], "web")
        server.handle_line(st, self.line([{"type": "tool_use", "id": "t3", "name": "Bash", "input": {}}], side=True))
        self.assertEqual(st.act[0], "web")          # a subagent's work doesn't change the main thread's screen
        server.handle_line(st, self.line([{"type": "text", "text": "done"}]))
        self.assertEqual(st.act[:2], ("reply", None))
        self.assertEqual(server.activity_kind("Bash"), "shell")
        self.assertEqual(server.activity_kind("mcp__net-guard__scan"), "tool")


class SubagentSendTest(unittest.TestCase):
    def test_brief_to_own_subagent_is_not_room_traffic(self):
        st = server.FileState("/nonexistent/%s.jsonl" % A)
        n = len(server.ROOM.events)
        server.handle_line(st, json.dumps(assistant("sa1", [{"type": "tool_use", "id": "sat1", "name": "SendMessage",
            "input": {"to": "a0123456789abcdef", "summary": "brief", "message": "lead here: new data field"}}], 40),
            separators=(',', ':')).encode())
        self.assertEqual(len(server.ROOM.events), n)


class OwnerTest(unittest.TestCase):
    """$PARTY_LINE_OWNER, then "owner" in <data dir>/config.json, then the first word of the
    account's full name, then the login name capitalized."""

    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="party-line-owner-")

    def pw(self, gecos, name):
        return mock.patch("pwd.getpwuid", return_value=mock.Mock(pw_gecos=gecos, pw_name=name))

    def config(self, text):
        with open(os.path.join(self.dir, "config.json"), "w") as fh:
            fh.write(text)

    def test_env_comes_first(self):
        self.config('{"owner": "Jordan"}')
        with self.pw("Casey Smith", "csmith"):
            self.assertEqual(server.resolve_owner({"PARTY_LINE_OWNER": "  Alex  "}, self.dir), "Alex")
            # A name is one tidy line of at most 40 characters.
            self.assertEqual(server.resolve_owner({"PARTY_LINE_OWNER": "Al\nex\t B"}, self.dir), "Al ex B")
            self.assertEqual(len(server.resolve_owner({"PARTY_LINE_OWNER": "x" * 99}, self.dir)), 40)

    def test_config_file_next(self):
        self.config('{"owner": "Jordan"}')
        with self.pw("Casey Smith", "csmith"):
            self.assertEqual(server.resolve_owner({}, self.dir), "Jordan")
            self.assertEqual(server.resolve_owner({"PARTY_LINE_OWNER": "   "}, self.dir), "Jordan")

    def test_bad_or_empty_config_falls_through(self):
        with self.pw("Casey Smith", "csmith"):
            for text in ('{"owner": ""}', "not json", "[1, 2]", '{"owner": null}', '{"other": 1}', '{"owner": 7}'):
                self.config(text)
                self.assertEqual(server.resolve_owner({}, self.dir), "Casey", text)

    def test_full_name_first_word(self):
        with self.pw("Casey Smith", "csmith"):
            self.assertEqual(server.resolve_owner({}, self.dir), "Casey")
        with self.pw("Casey Smith,Room 4,,", "csmith"):
            self.assertEqual(server.resolve_owner({}, self.dir), "Casey")

    def test_login_name_capitalized(self):
        with self.pw("", "csmith"):
            self.assertEqual(server.resolve_owner({}, self.dir), "Csmith")
        with self.pw("   ", "dana"):
            self.assertEqual(server.resolve_owner({}, self.dir), "Dana")
        with mock.patch("pwd.getpwuid", side_effect=KeyError(501)):
            self.assertEqual(server.resolve_owner({"USER": "lee"}, self.dir), "Lee")
            self.assertEqual(server.resolve_owner({}, self.dir), "Owner")

    def test_module_constant(self):
        self.assertEqual(server.OWNER, "Robin")

    def test_set_owner_writes_what_the_server_reads(self):
        """`party-line set-owner` (what install.sh runs for PARTY_LINE_OWNER) and the server agree."""
        self.config('{"keep": 1}')
        cli = types.ModuleType("party_line_cli")
        path = os.path.join(os.path.dirname(__file__), "..", "bin", "party-line")
        with open(path) as fh:
            exec(compile(fh.read(), path, "exec"), cli.__dict__)
        with mock.patch.object(cli, "DATA", self.dir), contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(cli.set_owner(["Jordan", "Lee"]), 0)
        with self.pw("Casey Smith", "csmith"):
            self.assertEqual(server.resolve_owner({}, self.dir), "Jordan Lee")
            self.assertEqual(server.resolve_owner({"PARTY_LINE_OWNER": "Alex"}, self.dir), "Alex")   # env still first


class PortTest(unittest.TestCase):
    """PARTY_LINE_PORT: digits only, 1-65535, unset or empty = 8796. bin/party-line and install.sh
    check it the same way (test_cli.py runs the same cases through both)."""
    CASES = [("", 8796), ("8796", 8796), ("8797", 8797), ("1", 1), ("65535", 65535), ("08797", 8797),
             ("000065535", 65535), ("0", None), ("00000", None), ("65536", None), ("123456", None),
             ("abc", None), ("-1", None), ("+80", None), (" 8796", None), ("8796 ", None), ("8796\n", None),
             ("87.96", None), ("0x1f", None), ("\u0668\u0667\u0669\u0666", None), ("9" * 40, None)]

    def test_parse_port(self):
        self.assertEqual(server.parse_port(None), 8796)
        for value, port in self.CASES:
            if port is None:
                with self.assertRaises(ValueError, msg=repr(value)) as cm:
                    server.parse_port(value)
                self.assertEqual(str(cm.exception), "PARTY_LINE_PORT must be a port number (1-65535), not %r" % value)
            else:
                self.assertEqual(server.parse_port(value), port, repr(value))

    def test_bad_port_stops_the_server_with_one_line(self):
        root = tempfile.mkdtemp(prefix="party-line-port-")
        self.addCleanup(shutil.rmtree, root, True)
        env = {k: v for k, v in os.environ.items() if not k.startswith(("PARTY_LINE_", "CLAUDE_CODE_"))}
        env.update(HOME=root, CLAUDE_CONFIG_DIR=os.path.join(root, "claude"), PARTY_LINE_DATA=os.path.join(root, "data"),
                   PARTY_LINE_PORT="abc", PARTY_LINE_RELAY="0", PARTY_LINE_CLAUDE="/usr/bin/false")
        r = subprocess.run([sys.executable, os.path.join(os.path.dirname(__file__), "..", "server.py")],
                           capture_output=True, text=True, env=env, timeout=30)
        self.assertEqual(r.returncode, 2, r.stderr)
        self.assertEqual(r.stdout, "")
        self.assertRegex(r.stderr, r"\A\d\d:\d\d:\d\d Party Line can't start: PARTY_LINE_PORT must be a port "
                                   r"number \(1-65535\), not 'abc'\n\Z")
        self.assertFalse(os.path.exists(os.path.join(root, "data")))   # it stopped before touching anything


class ConfigTest(unittest.TestCase):
    """GET /api/config, with the same access rule as /api/poll."""

    def test_shape(self):
        c = server.config()
        self.assertEqual(set(c), {"owner", "guard", "tailnet", "version", "jobs", "frame"})
        self.assertEqual(c["owner"], "Robin")
        self.assertIs(c["guard"], False)       # no PARTY_LINE_GUARD_URL: the guard is off
        self.assertIs(c["tailnet"], False)
        self.assertIsInstance(c["version"], str)

    def test_version_file(self):
        d = tempfile.mkdtemp(prefix="party-line-ver-")
        p = os.path.join(d, "VERSION")
        self.assertEqual(server.read_version(p), "dev")
        with open(p, "w") as fh:
            fh.write("1.4.0 (a604397)\n")
        self.assertEqual(server.read_version(p), "1.4.0 (a604397)")
        with open(p, "w") as fh:
            fh.write("\n")
        self.assertEqual(server.read_version(p), "dev")

    def test_http(self):
        srv = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        try:
            def get(path, host):
                c = HTTPConnection("127.0.0.1", srv.server_address[1], timeout=5)
                c.request("GET", path, headers={"Host": host})
                r = c.getresponse()
                body = r.read()
                c.close()
                return r.status, body
            code, body = get("/api/config", "127.0.0.1:%d" % server.PORT)
            self.assertEqual(code, 200)
            self.assertEqual(json.loads(body), server.config())
            self.assertEqual(get("/api/config", "evil.example")[0], 421)   # as /api/poll refuses it
            self.assertEqual(get("/api/poll", "evil.example")[0], 421)
        finally:
            srv.shutdown()
            srv.server_close()


class TailnetTest(unittest.TestCase):
    """Who gets in through `tailscale serve`: the owner's login AND one of the owner's own devices."""
    HOST, LOGIN, PHONE, PHONE6, SERVER = "mac.tail1.ts.net", "robin@example.com", "100.64.0.2", "fd7a:115c:a1e0::2", "100.64.0.9"

    def setUp(self):
        self.srv = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.said = []
        for p in (mock.patch.object(server, "READY", mock.Mock(is_set=lambda: True)), mock.patch.object(server, "TS_HOST", self.HOST), mock.patch.object(server, "TS_USERS", {self.LOGIN}),
                  mock.patch.object(server, "TS_DEVICES", server.addresses("%s, %s" % (self.PHONE, "FD7A:115C:A1E0:0:0:0:0:2"))),
                  mock.patch.object(server, "VISITS", {}), mock.patch.object(server, "log", lambda *a: self.said.append(" ".join(map(str, a))))):
            p.start()
            self.addCleanup(p.stop)
        self.addCleanup(self.srv.server_close)
        self.addCleanup(self.srv.shutdown)

    def ask(self, path="/api/config", method="GET", src=PHONE, login=LOGIN, host=HOST, body=None, **more):
        c = HTTPConnection("127.0.0.1", self.srv.server_address[1], timeout=5)
        c.putrequest(method, path, skip_host=True)
        c.putheader("Host", host)
        for x in ([] if src is None else [src] if isinstance(src, str) else src):
            c.putheader("X-Forwarded-For", x)
        if login:
            c.putheader("Tailscale-User-Login", login)
        for k, v in more.items():
            c.putheader(k.replace("_", "-"), v)
        if body is not None:
            c.putheader("Content-Length", str(len(body)))
        c.endheaders(body)
        r = c.getresponse()
        got = r.read()
        c.close()
        return r.status, got

    def test_the_owners_phone_gets_in_by_either_address(self):
        for src in (self.PHONE, self.PHONE6, " %s " % self.PHONE):
            for path in ("/", "/api/config", "/api/poll"):
                self.assertEqual(self.ask(path, src=src)[0], 200, (src, path))
        self.assertEqual(self.ask(login=self.LOGIN.upper())[0], 200)

    def test_a_server_with_the_owners_login_does_not(self):
        for path in ("/", "/api/config", "/api/poll", "/api/search?q=x", "/api/digest", "/office.html", "/nothing"):
            code, body = self.ask(path, src=self.SERVER)
            self.assertEqual(code, 403, path)
            self.assertNotIn(server.TOKEN.encode(), body)
        body = json.dumps({"to": "all", "text": "do this"}).encode()
        for path in ("/api/send", "/api/agent", "/api/game"):
            self.assertEqual(self.ask(path, "POST", src=self.SERVER, body=body, X_Party_Token=server.TOKEN,
                                      Origin="https://" + self.HOST, Content_Type="application/json")[0], 403, path)

    def test_an_address_that_is_missing_doubled_or_made_up_does_not(self):
        for src in (None, "", "x", [self.PHONE, self.SERVER], [self.SERVER, self.PHONE], [self.PHONE, self.PHONE],
                    "%s, %s" % (self.PHONE, self.SERVER), "%s %s" % (self.PHONE, self.SERVER), self.PHONE + ":443",
                    self.PHONE + "/32", "::ffff:" + self.PHONE, "100.64.0.20", "0100.64.0.2"):
            self.assertEqual(self.ask(src=src)[0], 403, src)

    def test_another_login_does_not_even_from_the_phone(self):
        for login in ("", "sam@example.com", self.LOGIN + ",sam@example.com"):
            code, body = self.ask(login=login)
            self.assertEqual(code, 403, login)
            self.assertIn(b"private to its owner", body)

    def test_without_a_list_nobody_does(self):
        with mock.patch.object(server, "TS_DEVICES", server.addresses(None)):
            self.assertEqual(self.ask()[0], 403)
        self.assertEqual(server.addresses(" , x,100.64.0.2/10;1.2.3"), set())

    def test_this_mac_is_not_asked(self):
        c = HTTPConnection("127.0.0.1", self.srv.server_address[1], timeout=5)
        c.request("GET", "/api/config", headers={"Host": "127.0.0.1:%d" % server.PORT})
        self.assertEqual(c.getresponse().status, 200)
        c.close()
        self.assertEqual(self.ask(host="evil.example")[0], 421)

    def test_the_log_says_who_came_and_who_was_turned_away_once_a_day(self):
        for _ in range(3):
            self.ask()
            self.ask(src=self.SERVER)
        self.assertEqual(len(self.said), 2, self.said)
        self.assertIn("%s came in" % self.PHONE, self.said[0])
        self.assertIn("turned away %s" % self.SERVER, self.said[1])
        with mock.patch.object(server.time, "strftime", lambda *a: "2030-01-01"):
            self.ask(src=self.SERVER)
        self.assertEqual(len(self.said), 3)



class PollRunTest(unittest.TestCase):
    """/api/poll says which run of the server answered ("boot") and its version. Revs start over in a
    new run, so an open page that sees a new boot polls again from 0; a new version makes it reload."""

    def test_boot_and_version_in_every_poll(self):
        p = server.poll(0)
        self.assertRegex(p["boot"], r"\A[0-9a-f]{8}\Z")
        self.assertEqual(p["boot"], server.BOOT)
        self.assertEqual(p["version"], server.VERSION)
        self.assertIsInstance(p["version"], str)
        later = server.poll(p["rev"])
        self.assertEqual(later["boot"], p["boot"])          # the same for every poll of one run
        self.assertEqual(later["version"], p["version"])
        self.assertTrue({"rev", "events", "sessions", "needs", "relay", "guard", "stats"} <= set(p))   # nothing renamed

    def test_each_run_has_its_own_boot(self):
        root = tempfile.mkdtemp(prefix="party-line-boot-")
        self.addCleanup(shutil.rmtree, root, True)
        env = {k: v for k, v in os.environ.items() if not k.startswith(("PARTY_LINE_", "CLAUDE_CODE_"))}
        env.update(HOME=root, CLAUDE_CONFIG_DIR=os.path.join(root, "claude"), PARTY_LINE_DATA=os.path.join(root, "data"),
                   PARTY_LINE_OWNER="Robin", PARTY_LINE_RELAY="0", PYTHONDONTWRITEBYTECODE="1")
        code = "import server; print(server.BOOT, server.BOOT, server.poll(0)['boot'])"
        boots = []
        for _ in range(2):
            r = subprocess.run([sys.executable, "-c", code], cwd=os.path.join(os.path.dirname(__file__), ".."),
                               capture_output=True, text=True, env=env, timeout=60)
            self.assertEqual(r.returncode, 0, r.stderr)
            a, b, c = r.stdout.split()
            self.assertEqual(a, b)
            self.assertEqual(a, c)                           # stable within a run
            boots.append(a)
        self.assertNotEqual(boots[0], boots[1])              # and new in the next one
        self.assertNotIn(server.BOOT, boots)

    def test_http(self):
        with mock.patch.object(server, "READY", threading.Event()):
            self.http_run()

    def http_run(self):
        srv = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        try:
            def ask():
                c = HTTPConnection("127.0.0.1", srv.server_address[1], timeout=5)
                c.request("GET", "/api/poll?since=0", headers={"Host": "127.0.0.1:%d" % server.PORT})
                r = c.getresponse()
                got = json.loads(r.read())
                c.close()
                return r.status, got
            self.assertEqual(ask()[0], 503)   # still reading the last days: the pages try again
            server.READY.set()
            status, body = ask()
            self.assertEqual(status, 200)
            self.assertEqual(body["boot"], server.BOOT)
            self.assertEqual(body["version"], server.config()["version"])
        finally:
            srv.shutdown()
            srv.server_close()


class WrapperHistoryTest(unittest.TestCase):
    """Transcripts keep the wrapper text: older ones say "Message from Taylor" (the first owner),
    newer ones the configured owner's name. Both must still be recognised as the owner's messages."""

    def test_old_and_new_wording_both_parse(self):
        sid = "ffffffff-0000-0000-0000-000000000007"
        st = server.FileState("/nonexistent/%s.jsonl" % sid)
        st.sid = sid
        old_mid, new_mid = "0ld0000001", "new0000002"
        for mid in (old_mid, new_mid):
            server.add_taylor_event({"id": mid, "ts": int(time.time() * 1000), "text": "hi",
                                     "targets": [{"pid": 1, "sid": sid, "name": "w", "status": "sent", "error": None}]})
        old = ("[Party Line #%s] Message from Taylor, typed in Party Line (the agent chatroom on this Mac). "
               "Sent to you.\n\nhi\n\n(To answer, just reply in this session: Party Line shows your reply to "
               "Taylor. This message has no `from`, so there is nothing to SendMessage back to.)" % old_mid)
        new = server.compose(new_mid, "hi", "w", [])
        self.assertIn("Message from Robin,", new)
        self.assertNotIn("Taylor", new + server.compose_relay(new_mid, "hi", "w", ["v"]) + server.RELAY_PROMPT)
        for i, (mid, body) in enumerate(((old_mid, old), (new_mid, new))):
            server.handle_line(st, json.dumps({"type": "queue-operation", "operation": "enqueue",
                                               "timestamp": iso(20 + i), "sessionId": sid, "content": body}).encode())
            self.assertEqual(server.ROOM.events["t:" + mid]["targets"][0]["status"], "queued")
            server.handle_line(st, json.dumps({"type": "user", "isSidechain": False, "timestamp": iso(21 + i),
                                               "message": {"role": "user", "content":
                                                           "Another Claude session sent a message:\n" + body}}).encode())
            self.assertEqual(server.ROOM.events["t:" + mid]["targets"][0]["status"], "read")
            view = server.view_event(server.ROOM.events["t:" + mid])
            self.assertEqual(view["from"]["label"], "Robin")
        st.awaiting = None


class FirstRunTest(unittest.TestCase):
    """A new user: no data dir yet, and a Claude config dir with no sessions/ or projects/."""

    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="party-line-new-")
        self.data = os.path.join(self.root, "data")
        self.saved = (server.ROOM.live, server.ROOM.relay, list(server.ROOM.relay_extras))
        self.patches = [mock.patch.object(server, k, v) for k, v in (
            ("DATA_DIR", self.data), ("AGENT_TOKEN_FILE", os.path.join(self.data, "agent.token")),
            ("POSTS_LOG", os.path.join(self.data, "posts.jsonl")),
            ("SESSIONS", os.path.join(self.root, "claude", "sessions")),
            ("PROJECTS", os.path.join(self.root, "claude", "projects")))]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        server.ROOM.live, server.ROOM.relay, server.ROOM.relay_extras = self.saved

    def mode(self, path):
        return stat.S_IMODE(os.stat(path).st_mode)

    def test_private_files_from_the_start(self):
        server.ensure_data_dir()
        self.assertEqual(self.mode(self.data), 0o700)
        tok = server.load_agent_token()
        self.assertGreaterEqual(len(tok), 20)
        self.assertEqual(self.mode(server.AGENT_TOKEN_FILE), 0o600)
        self.assertEqual(server.load_agent_token(), tok)          # created once, then kept
        server.persist_post({"id": "00000001", "type": "say", "ts": 1, "text": "hi"})
        self.assertEqual(self.mode(server.POSTS_LOG), 0o600)

    def test_too_open_is_tightened(self):
        os.makedirs(self.data)
        os.chmod(self.data, 0o755)
        with open(server.AGENT_TOKEN_FILE, "w") as fh:
            fh.write("t" * 32 + "\n")
        os.chmod(server.AGENT_TOKEN_FILE, 0o644)
        server.ensure_data_dir()
        self.assertEqual(self.mode(self.data), 0o700)
        self.assertEqual(server.load_agent_token(), "t" * 32)
        self.assertEqual(self.mode(server.AGENT_TOKEN_FILE), 0o600)

    def test_empty_claude_config_dir(self):
        os.makedirs(os.path.join(self.root, "claude"))
        self.assertEqual(server.read_registry(), [])
        server.scan()                                              # no sessions/, no projects/: no crash
        self.assertEqual(server.ROOM.live, [])
        self.assertIn("sessions", server.poll(0))


class NotifyScriptTest(unittest.TestCase):
    """PARTY_LINE_NOTIFY gets the digest: a .py runs with this Python, any other executable as is."""

    def test_shell_and_python_scripts(self):
        d = tempfile.mkdtemp(prefix="party-line-notify-")
        out = os.path.join(d, "got.txt")
        sh = os.path.join(d, "notify.sh")
        with open(sh, "w") as fh:
            fh.write('#!/bin/sh\nfor a in "$@"; do printf "%%s\\n" "$a"; done > "%s"\n' % out)
        os.chmod(sh, 0o700)
        py = os.path.join(d, "notify.py")
        with open(py, "w") as fh:
            fh.write("import sys\nopen(%r, 'w').write('\\n'.join(sys.argv[1:]) + '\\n')\n" % out)
        dg = {"date": "2026-01-02", "text": "the day", "posts": 3}
        for script in (sh, py):
            if os.path.exists(out):
                os.remove(out)
            with mock.patch.object(server, "NOTIFY", script), mock.patch.object(server, "DIGEST_DIR", d), \
                    mock.patch.object(server, "build_digest", return_value=dg):
                res = server.send_digest(force=True)
            self.assertTrue(res["sent"], (script, res))
            with open(out) as fh:
                got = fh.read().split("\n")
            self.assertIn("--kind", got)
            self.assertIn("party-line-digest-2026-01-02", got)
            self.assertEqual(got[-2], "the day")
        with mock.patch.object(server, "NOTIFY", ""), mock.patch.object(server, "DIGEST_DIR", d), \
                mock.patch.object(server, "build_digest", return_value=dg):
            self.assertFalse(server.send_digest(force=True)["sent"])   # not configured: saved only


class RelayTranscriptFolderTest(unittest.TestCase):
    """A relay whose registry row came and went between two scans (hourly churn, a Claude Code upgrade
    respawning sessions) is still a relay: its transcript sits in the folder named after RELAY_DIR, so
    its SendMessage deliveries never show up as messages from a session called "Party Line"."""
    SID = "eeeeeeee-0000-0000-0000-0000000000b1"

    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="party-line-relayfolder-")
        self.saved = (server.ROOM.live, server.ROOM.relay, list(server.ROOM.relay_extras), set(server.ROOM.relay_sids))
        self.patches = [mock.patch.object(server, k, v) for k, v in (
            ("SESSIONS", os.path.join(self.root, "claude", "sessions")),
            ("PROJECTS", os.path.join(self.root, "claude", "projects")),
            ("RELAY_FILE", os.path.join(self.root, "relay.json")))]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        server.ROOM.live, server.ROOM.relay, server.ROOM.relay_extras, server.ROOM.relay_sids = self.saved
        for path in [p for p in server.ROOM.files if p.startswith(self.root)]:
            del server.ROOM.files[path]

    def test_folder_name(self):
        self.assertTrue(server.is_relay_transcript(os.path.join("/x", server.RELAY_PROJECT, self.SID + ".jsonl")))
        self.assertFalse(server.is_relay_transcript(os.path.join("/x", "-Users-someone-work", self.SID + ".jsonl")))

    def test_unregistered_relay_sends_are_not_peer_messages(self):
        folder = os.path.join(server.PROJECTS, server.RELAY_PROJECT)
        os.makedirs(folder)
        os.makedirs(server.SESSIONS)
        with open(os.path.join(folder, self.SID + ".jsonl"), "w") as fh:
            fh.write(json.dumps(assistant("rf1", [{"type": "tool_use", "id": "rf1t", "name": "SendMessage",
                "input": {"to": "uds:/tmp/cc-socks/55599.sock", "message": "[Party Line #0123456789] hello"}}], 5)) + "\n")
        server.ROOM.relay_sids.discard(self.SID)
        before = len(server.ROOM.events)
        server.scan()
        self.assertIn(self.SID, server.ROOM.relay_sids)
        self.assertEqual(len(server.ROOM.events), before)


class GoneRelayDeliveryTest(unittest.TestCase):
    """A delivery from a relay process that has since exited: its address names a pid nobody owns
    now, so only the sender's name says it is the relay. It must count as the owner's message."""

    def test_dead_relay_pid_falls_back_to_the_name(self):
        pid = 1  # launchd: never a Claude session
        self.assertNotIn(pid, server.ROOM.pid_sid)
        self.assertTrue(server.addr_is_relay("uds:/tmp/cc-socks/%d.sock" % pid, "Party Line"))
        self.assertFalse(server.addr_is_relay("uds:/tmp/cc-socks/%d.sock" % pid, "Docs site refresh"))
        self.assertTrue(server.addr_is_relay("Party Line"))

    def test_live_session_named_party_line_is_not_the_relay(self):
        server.ROOM.pid_sid[424242] = "not-a-relay-sid"
        try:
            self.assertFalse(server.addr_is_relay("uds:/tmp/cc-socks/424242.sock", "Party Line"))
        finally:
            del server.ROOM.pid_sid[424242]


if __name__ == "__main__":
    unittest.main()
