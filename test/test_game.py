"""Tests for the game (game.py) and what server.py adds to it: calls, jobs, the frame, the moves over HTTP.

    /usr/bin/python3 -m unittest discover -s test
"""

import json
import os
import shutil
import stat
import sys
import tempfile
import threading
import time
import unittest
from http.client import HTTPConnection
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_parse import server  # noqa: E402  (it puts the test settings in place before server.py loads; one server for all tests)
import game                    # noqa: E402

A, B = "aaaaaaaa-0000-0000-0000-000000000001", "bbbbbbbb-0000-0000-0000-000000000002"
NOON = time.mktime((2026, 5, 4, 12, 0, 0, 0, 0, -1))


class GameTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="party-line-game-")
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.path = os.path.join(self.dir, "game.json")
        self.now = NOON
        self.g = game.Game(self.path, clock=lambda: self.now)
        self.n = 0

    def post(self, sid, text, kind="checkin", ago=0):
        self.n += 1
        rec = {"id": "p%d" % self.n, "sid": sid, "type": kind, "text": text, "label": sid[:1], "ts": int((self.now - ago) * 1000)}
        self.g.note_post(rec)
        return rec

    def test_only_finished_work_help_and_talking_pay(self):
        self.post(A, "looking at the logs")
        self.post(A, "started")
        self.post(A, "donehouse is not done")
        self.post(A, "anyone?", "help")
        self.assertEqual(self.g.earned(), 0)
        rec = self.post(A, "Done: the logs are clean")
        self.g.note_post(rec)                                        # the same post twice counts once
        self.post(B, "it is the clock", "answer")
        for _ in range(3):                                           # one session, one day: paid once
            self.g.note_sent({"ts": self.now * 1000, "targets": [{"sid": A, "status": "sent"}, {"sid": B, "status": "failed"}]})
        self.assertEqual(self.g.earned(), game.PAY_DONE + game.PAY_HELP + game.PAY_TALK)
        self.assertEqual(self.g.pile()[0]["text"], "the logs are clean")

    def test_the_pile_is_small_new_and_goes_away(self):
        self.post(A, "done: long ago", ago=3 * 86400)
        for i in range(15):
            self.post(A, "done: %d" % i, ago=i * 60)
        self.assertEqual([c["text"] for c in self.g.pile()], [str(i) for i in range(game.PILE_MAX)])
        first = self.g.pile()[0]["id"]
        self.assertTrue(self.g.play("stamp", first, 0)[0])
        self.assertFalse(self.g.play("stamp", first, 0)[0])          # no second time, no second pay
        self.assertFalse(self.g.play("stamp", "nonsense", 0)[0])
        self.assertEqual(self.g.mine["stamps"], 1)

    # ---- what the owner handed out
    def wall(self, live=(A,), busy=(), waits=(), mail=None, said=None, listed=None):
        got = self.g.errands({s: {"label": "now " + s[:1], "status": "busy" if s in busy else "idle"} for s in live}, set(waits),
                             lambda mid: (mail or {}).get(mid, {}), lambda sid: said, listed or {})
        return got

    def give(self, mid="m1", job="API-31", sids=(A,), live=(A, B), **more):
        return self.g.hand_out(mid, dict({"kind": "job", "title": "Old  keys\nstill work", "job": job}, **more), "Please take on it", {s: s[:1] for s in sids}, live)

    def test_a_job_is_followed_from_the_desk_to_the_end(self):
        self.assertTrue(self.give())
        e = self.wall()[0]
        self.assertEqual((e["state"], e["title"], e["read"], e["who"][0]["label"]), ("desk", "Old keys still work", None, "now a"))
        mail = {"m1": {A: "read"}}
        self.assertEqual(self.wall(mail=mail)[0]["state"], "works")                  # just read: it may only be starting
        self.now += 60
        self.assertEqual(self.wall(busy=[A])[0]["state"], "works")                   # that it was read is kept without the message
        self.assertEqual(self.wall(waits=[A], busy=[A])[0]["state"], "waits")
        old = {"ts": int((self.now - 600) * 1000), "text": "about something else"}
        self.assertEqual((self.wall(said=old)[0]["state"], self.wall(said=old)[0]["said"]), ("back", None))
        self.wall(said={"ts": int(self.now * 1000), "text": "Half of it is done."})
        gone = game.Game(self.path, clock=lambda: self.now).errands({}, set(), lambda m: {}, lambda s: None, {})[0]
        self.assertEqual((gone["state"], gone["said"]["text"], gone["who"][0]["label"]), ("left", "Half of it is done.", "a"))   # after a restart, too
        self.post(A, "done: API-310, another one")
        self.post(A, "done: the coffee")
        self.assertNotEqual(self.wall()[0]["state"], "done")                         # finished something, but not this
        rec = self.post(B, "Done: api-31, old keys are refused")                     # whoever names it has finished it
        e = self.wall()[0]
        self.assertEqual((e["state"], e["done"]["label"], e["done"]["post"]), ("done", "b", rec["id"]))
        self.assertTrue(self.g.play("stamp", rec["id"], 0)[0])                       # seen: the card comes off the wall
        self.assertEqual(self.wall(), [])

    def test_a_done_from_before_is_not_this_time(self):
        self.post(A, "done: API-31", ago=60)
        self.give()
        self.assertEqual(self.wall()[0]["state"], "desk")
        self.assertEqual(self.wall(listed={"API-31": "doing"})[0]["started"], True)
        self.assertEqual(self.wall(listed={"API-31": "done"})[0]["state"], "done")   # the project list says so
        self.assertEqual(self.wall()[0]["state"], "done")                            # and it stays that way
        self.now += 3 * 86400
        self.assertEqual(self.wall(), [])                                            # finished cards go by themselves

    def test_handed_on_the_old_card_goes(self):
        self.give()
        self.give("m2", sids=(B,))
        self.assertEqual([e["id"] for e in self.wall(live=(A, B))], ["m1", "m2"])    # two have it: both cards stay, so it can be seen
        self.give("m3", sids=(B,), live=(B,))                                        # A is gone, and B got it again
        self.assertEqual([e["id"] for e in self.wall(live=(B,))], ["m3"])
        self.give("m4", job="", sids=(A,))
        self.give("m5", job="", sids=(B,), again="m4")
        self.assertEqual([e["id"] for e in self.wall()], ["m3", "m5"])
        self.assertFalse(self.give("m6", title=" "))
        self.assertFalse(self.give("m7", sids=()))
        self.assertEqual(self.g.play("down", "m3", 0), (True, "Off the wall."))
        self.assertFalse(self.g.play("down", "m3", 0)[0])
        for i in range(40):
            self.give("x%d" % i, job="", sids=(A,))
        self.assertEqual(len(self.wall()), game.ERRAND_KEEP)
        self.now += 15 * 86400
        self.assertEqual(self.wall(), [])

    def test_several_people_one_card(self):
        self.give(sids=(A, B), kind="meet")
        mail = {"m1": {A: "read", B: "queued"}}
        self.wall(live=(A, B), mail=mail)
        self.now += 60
        self.assertEqual(self.wall(live=(A, B), mail=mail)[0]["state"], "desk")      # one hasn't read it
        self.assertEqual(self.wall(live=(A, B), busy=(A,), mail=mail)[0]["state"], "works")
        self.assertEqual(self.wall(live=(A,), mail={"m1": {A: "failed"}})[0]["state"], "left")

    def test_a_damaged_wall_is_left_out(self):
        with open(self.path, "w") as fh:
            json.dump({"errands": [{"id": "m1"}, 7, {"id": "m2", "sids": [A]}]}, fh)
        self.assertEqual(game.Game(self.path, clock=lambda: self.now).mine["errands"], [])

    def test_shop(self):
        self.assertFalse(self.g.play("buy", "rug", 0)[0])            # no coins
        for i in range(10):
            self.post(A, "done: %d" % i)
        self.assertEqual(self.g.play("buy", "rug", 0), (True, "Delivered."))
        self.assertEqual(self.g.coins(), 100 - game.PRICE["rug"])
        self.assertEqual(self.g.earned(), 100)                       # the level never goes down by spending
        self.assertFalse(self.g.play("buy", "rug", 0)[0])
        self.assertFalse(self.g.play("buy", "yacht", 0)[0])
        self.assertFalse(self.g.play("rob", "", 0)[0])

    def test_a_day_closes_once_and_pays_for_its_lamps(self):
        self.assertTrue(self.g.play("water", "", 1)[0])
        self.assertFalse(self.g.play("water", "", 1)[0])
        self.assertEqual(self.g.lights(1), {"calls": False, "pile": True, "water": True})
        self.assertEqual(self.g.play("close", "", 1), (True, "Day closed. +20"))
        self.assertFalse(self.g.play("close", "", 0)[0])
        self.now += 86400
        self.assertEqual(self.g.lights(0), {"calls": True, "pile": True, "water": False})
        self.assertIsNone(self.g.summary([], 0)["closed"])
        self.assertFalse(self.g.summary([], 0)["dry"])
        self.now += 86400
        self.assertTrue(self.g.summary([], 0)["dry"])

    def test_star_and_ranks(self):
        self.post(A, "done: 1", ago=86400)
        for i in range(2):
            self.post(B, "done: %d" % i)
        self.post(A, "done: 2")
        self.assertEqual(self.g.star()["sid"], B)
        self.assertEqual(self.g.summary([], 0)["today"], 3)
        self.assertEqual(self.g.rank(A), {"stars": 1, "name": "On the team", "done": 2, "helps": 0, "next": 1})
        self.assertEqual(self.g.rank("nobody")["stars"], 0)

    def test_a_meeting_is_two_to_six_people_and_ends(self):
        meet = lambda topic, *sids: self.g.play("meet", json.dumps({"topic": topic, "sids": list(sids)}), 0)[0]
        for bad in (meet("x"), meet("x", A), meet("x", A, A), meet("", A, B), meet("x", A, "not-a-session"), meet("x", *["%036d" % i for i in range(7)]),
                    self.g.play("meet", "nonsense", 0)[0], self.g.play("meet", "[]", 0)[0], self.g.play("meet", '{"topic":"x","sids":[1,2]}', 0)[0]):
            self.assertFalse(bad)
        self.assertIsNone(self.g.summary([], 0)["meeting"])
        self.assertTrue(meet(" the  old keys ", A, B))
        self.assertEqual(self.g.summary([], 0)["meeting"], {"topic": "the old keys", "sids": [A, B], "ts": int(NOON * 1000)})
        self.assertEqual(self.g.earned(), 0)                         # talking about work is not work
        self.now += 13 * 3600
        self.assertIsNone(self.g.summary([], 0)["meeting"])
        self.assertTrue(meet("again", B, A))
        self.assertTrue(self.g.play("meet", "", 0)[0])
        self.assertIsNone(self.g.summary([], 0)["meeting"])

    def test_kept_on_disk_privately_and_a_broken_file_is_not_lost(self):
        self.g.play("water", "", 0)
        self.assertEqual(stat.S_IMODE(os.stat(self.path).st_mode), 0o600)
        self.assertEqual(game.Game(self.path).mine["watered"], int(NOON * 1000))
        with open(self.path, "w") as fh:
            fh.write("{broken")
        self.assertEqual(game.Game(self.path).mine["watered"], 0)
        with open(self.path + ".unreadable") as fh:
            self.assertEqual(fh.read(), "{broken")
        for odd in ("[]", '{"bought": {"yacht": 1}, "stamps": "many", "closed": []}'):
            with open(self.path, "w") as fh:
                fh.write(odd)
            self.assertEqual(game.Game(self.path).coins(), 0)


class CallsTest(unittest.TestCase):
    """A turn that ends with a question rings; a statement, a running turn or an old one doesn't."""

    def test_closing_question(self):
        ask = lambda t: (server.closing_question(t) or {}).get("ask")
        self.assertEqual(ask("All done.\n\nShould I ship it?"), "Should I ship it?")
        self.assertEqual(ask("Should I start? It takes a minute."), "Should I start? It takes a minute.")
        self.assertEqual(ask("**Ship it?**"), "**Ship it?**")
        for t in ("", None, "All done.", "Why did it fail?\n\nThe clock was wrong.", "See http://x.test/?a=1 for more."):
            self.assertIsNone(ask(t), t)

    def rows(self, lines, status="idle", ago=60, hush=False):
        d = tempfile.mkdtemp(prefix="party-line-calls-")
        self.addCleanup(shutil.rmtree, d, True)
        path = os.path.join(d, A + ".jsonl")
        with open(path, "w") as fh:
            fh.write("".join(json.dumps(x) + "\n" for x in lines))
        since = int((time.time() - ago) * 1000)
        live = [{"sid": A, "pid": 1, "label": "A", "status": status, "updatedAt": since, "sendable": True}]
        g = game.Game(os.path.join(d, "game.json"))
        if hush:
            g.play("hush", "%s:%d" % (A, since), 1)
        with mock.patch.object(server.ROOM, "live", live), mock.patch.object(server.ROOM, "paths", {A: path}), mock.patch.object(server, "GAME", g):
            return server.asks()

    def test_who_rings(self):
        said = lambda *c: {"type": "assistant", "message": {"content": list(c)}}
        text = lambda t: {"type": "text", "text": t}
        q = said(text("Two ways work.\n\nWhich one?"))
        self.assertEqual([(r["text"], r["before"]) for r in self.rows([q])], [("Which one?", "Two ways work.")])
        self.assertEqual(self.rows([q], status="busy"), [])
        self.assertEqual(self.rows([q], ago=1), [])                 # give the end of a turn a moment
        self.assertEqual(self.rows([q], ago=30 * 3600), [])
        self.assertEqual(self.rows([q], hush=True), [])
        self.assertEqual(self.rows([q, {"type": "user", "message": {"content": "The first."}}]), [])
        self.assertEqual(self.rows([q, said({"type": "tool_use", "id": "t", "name": "Read", "input": {}})]), [])
        self.assertEqual(self.rows([dict(q, isSidechain=True)]), [])


class JobsTest(unittest.TestCase):
    def test_what_the_command_prints_is_checked(self):
        got = server.read_jobs(json.dumps([
            {"id": "A-1", "title": "t" * 900, "state": "yours", "url": "javascript:alert(1)", "extra": "x"},
            {"id": "A-2", "title": "ok", "state": "whatever", "url": "https://x.test/1"}, {"id": "", "title": "no id"}, "text", None]))
        self.assertEqual([(j["id"], len(j["title"]), j["state"], j["url"]) for j in got],
                         [("A-1", 200, "yours", ""), ("A-2", 2, "open", "https://x.test/1")])
        board, track = server.split_jobs(server.read_jobs(json.dumps([{"id": i, "title": "x", "state": "done" if i < 3 else "doing" if i < 5 else "open"} for i in range(1, 300)])))
        self.assertEqual((len(board), board[0]["id"], track), (80, "5", {"1": "done", "2": "done", "3": "doing", "4": "doing"}))
        for bad in ("{}", "nonsense"):
            self.assertRaises(ValueError, server.read_jobs, bad)

    def test_a_command_that_fails_keeps_the_last_list(self):
        d = tempfile.mkdtemp(prefix="party-line-jobs-")
        self.addCleanup(shutil.rmtree, d, True)
        cmd = os.path.join(d, "jobs")
        state = {"on": True, "ok": False, "at": None, "list": []}
        with mock.patch.object(server, "JOBS", state), mock.patch.object(server, "JOBS_CMD", cmd), mock.patch.object(server, "log"):
            for body, ok in (('echo \'[{"id":"A-1","title":"x"}]\'', True), ("exit 3", False), ("echo no", False)):
                with open(cmd, "w") as fh:
                    fh.write("#!/bin/sh\n" + body + "\n")
                os.chmod(cmd, 0o700)
                server.jobs_once()
                self.assertEqual((state["ok"], len(state["list"])), (ok, 1), body)


class RacksTest(unittest.TestCase):
    PAGE = {"publicGroupList": [{"name": "Machines", "monitorList": [{"id": 1, "name": "alpha"}, {"id": 2, "name": "beta"}, {"id": 3, "name": "gamma"}]},
                                {"name": "Empty", "monitorList": []}, "nonsense", {"monitorList": [{"id": 9}, None]}]}
    BEATS = {"heartbeatList": {"1": [{"status": 0, "time": "2026-05-04 11:00:00"}, {"status": 1, "time": "2026-05-04 11:01:00"}],
                               "2": [{"status": 1, "time": "2026-05-04 11:00:00"}, {"status": 0, "time": "2026-05-04 11:01:00.000"}, {"status": 0, "time": "2026-05-04 11:02:00"}],
                               "3": [{"status": 3, "time": "x"}]}}

    def test_a_status_page_becomes_racks(self):
        got = server.read_racks(self.PAGE, self.BEATS)
        self.assertEqual([(g["name"], [(i["name"], i["state"]) for i in g["items"]]) for g in got],
                         [("Machines", [("alpha", "up"), ("beta", "down"), ("gamma", "off")]), ("Servers", [("?", "off")])])
        self.assertEqual(got[0]["items"][1]["since"], server.beat_ms("2026-05-04 11:01:00"))
        many = {"publicGroupList": [{"name": "x", "monitorList": [{"id": i, "name": "n" * 300} for i in range(900)]}]}
        self.assertEqual((len(server.read_racks(many, self.BEATS)[0]["items"]), len(server.read_racks(many, self.BEATS)[0]["items"][0]["name"])), (240, 60))
        for page, beats in (({}, self.BEATS), (self.PAGE, {}), ([], []), (None, None)):
            self.assertRaises(ValueError, server.read_racks, page, beats)

    def test_a_page_that_goes_away_keeps_the_last_racks_and_says_so(self):
        state = {"on": True, "ok": False, "at": None, "rev": 0, "groups": []}
        answers = [self.PAGE, self.BEATS, self.PAGE, self.BEATS, OSError("gone"), OSError("gone")]

        def ask(req, timeout):
            self.assertLessEqual(timeout, 15)
            a = answers.pop(0)
            if isinstance(a, Exception):
                raise a
            return mock.MagicMock(__enter__=lambda s: mock.Mock(read=lambda n: json.dumps(a).encode()))
        with mock.patch.object(server, "RACKS", state), mock.patch.object(server, "RACKS_URL", "http://status.test/api/status-page/x"), \
                mock.patch.object(server.urllib.request, "urlopen", ask), mock.patch.object(server, "log"):
            seen = []
            for _ in range(4):
                server.racks_once()
                seen.append((state["ok"], state["rev"], len(state["groups"])))
        self.assertEqual(seen, [(True, 1, 2), (True, 1, 2), (False, 2, 2), (False, 2, 2)])


class MovesOverHttpTest(unittest.TestCase):
    def setUp(self):
        d = tempfile.mkdtemp(prefix="party-line-moves-")
        self.addCleanup(shutil.rmtree, d, True)
        for p in (mock.patch.object(server, "GAME", game.Game(os.path.join(d, "game.json"))),
                  mock.patch.object(server.ROOM, "live", [])):
            p.start()
            self.addCleanup(p.stop)
        self.srv = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.server_close)
        self.addCleanup(self.srv.shutdown)

    def ask(self, method, path, body=None, **headers):
        c = HTTPConnection("127.0.0.1", self.srv.server_address[1], timeout=5)
        h = {"Host": "127.0.0.1:%d" % server.PORT, "Content-Type": "application/json"}
        h.update({k.replace("_", "-"): v for k, v in headers.items()})
        c.request(method, path, None if body is None else json.dumps(body), h)
        r = c.getresponse()
        out = r.read()
        c.close()
        return r.status, out, r

    def test_a_move_needs_the_page_token_and_the_pages_own_origin(self):
        move = {"op": "water"}
        self.assertEqual(self.ask("POST", "/api/game", move)[0], 403)
        self.assertEqual(self.ask("POST", "/api/game", move, X_Party_Token="wrong")[0], 403)
        self.assertEqual(self.ask("POST", "/api/game", move, X_Party_Token=server.TOKEN, Origin="https://evil.test")[0], 403)
        self.assertEqual(self.ask("POST", "/api/game", move, X_Party_Agent=server.AGENT_TOKEN or "x")[0], 403)
        self.assertEqual(server.GAME.mine["watered"], 0)
        code, out, _ = self.ask("POST", "/api/game", move, X_Party_Token=server.TOKEN)
        got = json.loads(out)
        self.assertEqual((code, got["ok"], got["game"]["lights"]["water"]), (200, True, True))
        self.assertEqual(len(json.loads(self.ask("GET", "/api/game")[1])["shop"]), len(game.SHOP))

    def test_a_message_is_followed_only_when_the_page_asks(self):
        def sent(status):
            return {"ok": status != "failed", "id": "0123456789", "targets": [{"sid": A, "name": "worker", "status": status}]}
        for body, status, want in (({}, "sent", 0), ({"follow": "yes"}, "sent", 0), ({"follow": {"title": "t", "job": "API-31"}}, "failed", 0),
                                   ({"follow": {"title": "t", "job": "API-31", "kind": "job"}}, "sent", 1)):
            with mock.patch.object(server, "send_message", lambda pids, text: sent(status)), mock.patch.object(server, "log"):
                code, out, _ = self.ask("POST", "/api/send", dict({"text": "Please", "targets": [1]}, **body), X_Party_Token=server.TOKEN)
            self.assertEqual((code, len(server.GAME.mine["errands"])), (200, want), body)
        e = json.loads(self.ask("GET", "/api/game")[1])["errands"][0]
        self.assertEqual((e["job"], e["state"], e["who"][0]["label"]), ("API-31", "left", "worker"))    # nobody is live in this test
        self.assertEqual(json.loads(self.ask("POST", "/api/game", {"op": "down", "arg": e["id"]}, X_Party_Token=server.TOKEN)[1])["game"]["errands"], [])

    def test_nobody_may_frame_the_room_unless_named(self):
        self.assertIn("frame-ancestors 'none'", self.ask("GET", "/office.html")[2].getheader("Content-Security-Policy"))

    def test_only_one_plain_https_site_can_be_named(self):
        for value, want in (("https://app.example.com", "https://app.example.com"), ("https://app.example.com/", "https://app.example.com"),
                            ("https://a.test:8443", "https://a.test:8443"), ("http://127.0.0.1:8095", "http://127.0.0.1:8095"), ("*", None), ("https://*.example.com", None), ("http://a.test", None), ("http://localhost.evil.test", None),
                            ("https://a.test https://b.test", None), ("https://a.test; script-src *", None), ("", None)):
            env = dict(os.environ, PARTY_LINE_FRAME=value)
            code = "import server; print(server.config()['frame']); print(server.CSP.split('frame-ancestors ')[1])"
            r = __import__("subprocess").run(["/usr/bin/python3", "-c", code], capture_output=True, text=True, env=env, timeout=30,
                                             cwd=os.path.dirname(os.path.abspath(server.__file__)))
            self.assertEqual(r.stdout.split("\n")[:2], [str(want), want or "'none'"], value)


if __name__ == "__main__":
    unittest.main()
