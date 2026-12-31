"""Party Line's game: the owner runs the office, and every point is work that really happened.

Coins come from what sessions finish (a "done:" check-in), from help they give each other, and from
the owner's own part: answering, going through the finished pile, closing the day. They buy things
for the office. There is no clock to beat, nothing is lost by staying away, and yes and no are worth
the same, so the game never pays for a hasty yes.

Most of it is counted from posts.jsonl and sent.jsonl. Only the owner's own moves (what was bought,
stamped, watered, and when the day was closed) are kept, in game.json in the data folder.
"""

import json
import os
import re
import threading
import time

DONE_RE = re.compile(r"done\b[\s:.,!-]*", re.I)
PAY_DONE, PAY_HELP, PAY_TALK, PAY_STAMP, PAY_LIGHT = 10, 10, 5, 2, 10
PILE_DAYS, PILE_MAX = 2, 12          # the pile is always small enough to finish
KEEP_STAMPS = 1000
ERRAND_KEEP, ERRAND_DAYS = 24, 14    # what the owner handed out: this many cards, and none for longer than this
ERRAND_KINDS = ("job", "look", "meet", "word")
ERRAND_KEYS = {"id", "kind", "title", "job", "text", "ts", "sids", "labels", "read", "said", "done"}
SETTLE_S = 15                        # so long after reading, a session that looks idle may only be starting
MEETING_S, MEETING_MAX = 12 * 3600, 6
SID_RE = re.compile(r"[0-9a-f-]{36}")
DRY_AFTER_S = 40 * 3600
LEVELS = [(0, "Back room"), (300, "Shop floor"), (800, "Small office"), (1600, "Whole floor"),
          (3000, "Own building"), (6000, "Head office")]
RANKS = [(0, "New here"), (1, "On the team"), (3, "Skilled"), (6, "Expert"), (12, "Legend")]
SHOP = [
    ("rug", "Red carpet", 80, "From the door to the desks."),
    ("poster", "Hang in there", 120, "A cat on a branch, for the back wall."),
    ("lava", "Lava lamp", 160, "Bubbles on the windowsill."),
    ("lights", "String lights", 220, "Along the ceiling. They blink when something gets done."),
    ("fish", "Aquarium", 300, "Three fish. The cat is interested."),
    ("neon", "Neon sign", 380, "Lit when somebody works, dark when nobody does."),
    ("vacuum", "Robot vacuum", 450, "Does its rounds in the aisle."),
    ("kitten", "A second cat", 600, "Black, and sleeps near whoever finished the most today."),
    ("juke", "Jukebox", 750, "Plays a few notes when you click it."),
    ("disco", "Disco ball", 900, "Turns for a minute after you close the day."),
    ("trophy", "Golden phone", 1500, "For the wall. You earned it."),
]
PRICE = {i: p for i, _, p, _ in SHOP}


def day_of(ms):
    return time.strftime("%Y-%m-%d", time.localtime(ms / 1000))


def step(table, n):
    """The last row of a [(from, name)] table that n has reached: (index, name, from, next from or None)."""
    i = max(k for k, (at, _) in enumerate(table) if n >= at)
    return i, table[i][1], table[i][0], table[i + 1][0] if i + 1 < len(table) else None


class Game:
    def __init__(self, path, clock=time.time):
        self.path, self.clock = path, clock
        self.lock = threading.RLock()
        self.seen = set()       # post ids counted
        self.work = {}          # sid -> {"done", "helps"}
        self.today = {}         # day -> {sid: [points, last ts]}
        self.done = {}          # post id -> card, the last days only
        self.talks = set()      # (day, sid): the owner wrote to that session that day
        self.labels = {}
        self.mine = self.load()

    # ---- the owner's own moves
    def load(self):
        blank = {"v": 1, "bought": {}, "stamped": [], "stamps": 0, "bonus": 0, "watered": 0, "closed": {}, "hushed": [], "meeting": {}, "errands": []}
        try:
            with open(self.path, encoding="utf-8") as fh:
                got = json.load(fh)
        except FileNotFoundError:
            return blank
        except (OSError, ValueError):
            try:                # never overwrite a file that can't be read: keep it beside the new one
                os.replace(self.path, self.path + ".unreadable")
            except OSError:
                pass
            return blank
        for k, v in blank.items():
            if type(got.get(k) if isinstance(got, dict) else None) is type(v):
                blank[k] = got[k]
        blank["bought"] = {k: v for k, v in blank["bought"].items() if k in PRICE}
        blank["errands"] = [e for e in blank["errands"] if isinstance(e, dict) and set(e) >= ERRAND_KEYS and e["sids"]]
        return blank

    def save(self):
        tmp = self.path + ".tmp"
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(self.mine, fh)
        os.replace(tmp, self.path)

    # ---- what happened in the room
    def note_post(self, rec):
        pid, sid, ts = rec.get("id"), rec.get("sid"), rec.get("ts")
        if not pid or not sid or not isinstance(ts, (int, float)):
            return
        with self.lock:
            if pid in self.seen:
                return
            self.seen.add(pid)
            text = str(rec.get("text") or "").strip()
            m = DONE_RE.match(text) if rec.get("type") == "checkin" else None
            if rec.get("label"):
                self.labels[sid] = rec["label"]
            if not m and rec.get("type") != "answer":
                return
            w = self.work.setdefault(sid, {"done": 0, "helps": 0})
            w["done" if m else "helps"] += 1
            d = self.today.setdefault(day_of(ts), {}).setdefault(sid, [0, 0])
            d[0] += 1
            d[1] = max(d[1], ts)
            if m:
                self.done[pid] = {"id": pid, "sid": sid, "label": rec.get("label") or "", "ts": ts,
                                  "text": text[m.end():] or text}

    def note_sent(self, rec):
        with self.lock:
            for t in rec.get("targets") or []:
                if t.get("sid") and t.get("status") != "failed":
                    self.talks.add((day_of(rec.get("ts") or 0), t["sid"]))

    def hushed(self, sid, since):
        """The owner put this question aside. A new one from the same session rings again."""
        return "%s:%d" % (sid, since) in self.mine["hushed"]

    # ---- counting
    def earned(self):
        done = sum(w["done"] for w in self.work.values())
        helps = sum(w["helps"] for w in self.work.values())
        return (done * PAY_DONE + helps * PAY_HELP + len(self.talks) * PAY_TALK
                + self.mine["stamps"] * PAY_STAMP + self.mine["bonus"])

    def coins(self):
        return self.earned() - sum(PRICE[i] for i in self.mine["bought"])

    def pile(self):
        now = self.clock() * 1000
        old = now - PILE_DAYS * 86400000
        for k in [k for k, c in self.done.items() if c["ts"] < old]:
            del self.done[k]
        stamped = set(self.mine["stamped"])
        cards = sorted((c for c in self.done.values() if c["id"] not in stamped), key=lambda c: -c["ts"])
        return cards[:PILE_MAX]

    def star(self):
        got = self.today.get(day_of(self.clock() * 1000)) or {}
        if not got:
            return None
        sid = max(got, key=lambda s: (got[s][0], got[s][1]))
        return {"sid": sid, "label": self.labels.get(sid) or "", "n": got[sid][0]}

    def finished_today(self):
        today = day_of(self.clock() * 1000)
        return sum(1 for c in self.done.values() if day_of(c["ts"]) == today)

    def rank(self, sid):
        w = self.work.get(sid) or {"done": 0, "helps": 0}
        i, name, _, nxt = step(RANKS, w["done"] + w["helps"])
        return {"stars": i, "name": name, "done": w["done"], "helps": w["helps"],
                "next": nxt - w["done"] - w["helps"] if nxt else None}

    def lights(self, waiting):
        """The three lamps of a day: nobody waits, the pile is empty, the plants have water."""
        return {"calls": waiting == 0, "pile": not self.pile(),
                "water": day_of(self.mine["watered"]) == day_of(self.clock() * 1000)}

    def summary(self, sids, waiting):
        """The part every poll carries."""
        with self.lock:
            now, e = self.clock() * 1000, self.earned()
            i, name, at, nxt = step(LEVELS, e)
            return {"coins": self.coins(), "earned": e, "level": {"n": i + 1, "name": name, "from": at, "next": nxt},
                    "owned": sorted(self.mine["bought"]), "pile": len(self.pile()), "lights": self.lights(waiting),
                    "dry": now - self.mine["watered"] > DRY_AFTER_S * 1000, "closed": self.mine["closed"].get(day_of(now)),
                    "days": len(self.mine["closed"]), "star": self.star(), "meeting": self.meeting(), "today": self.finished_today(), "ranks": {s: self.rank(s) for s in sids}}

    def details(self, sids, waiting):
        with self.lock:
            return dict(self.summary(sids, waiting), cards=self.pile(),
                        shop=[{"id": i, "name": n, "price": p, "what": w, "owned": i in self.mine["bought"]}
                              for i, n, p, w in SHOP])

    def meeting(self):
        m = self.mine["meeting"]
        return m if m and self.clock() * 1000 - m.get("ts", 0) < MEETING_S * 1000 else None

    def call_meeting(self, arg, now):
        """arg: {"topic", "sids" (the first one leads)} as JSON, or nothing to end the meeting. It only says who sits
        in the room; the page has sent the invitation itself, like any other message of the owner's."""
        if not arg:
            self.mine["meeting"] = {}
            return "The meeting is over."
        try:
            got = json.loads(arg)
            sids, topic = got["sids"], " ".join(str(got["topic"]).split())[:200]
            good = isinstance(sids, list) and 2 <= len(set(sids)) == len(sids) <= MEETING_MAX and all(SID_RE.fullmatch(s) for s in sids)
        except (ValueError, KeyError, TypeError):
            good = False
        if not good or not topic:
            return None
        self.mine["meeting"] = {"topic": topic, "sids": sids, "ts": now}
        return "They are on their way."

    # ---- what the owner handed out, and how far it is
    def hand_out(self, mid, what, text, people, live):
        """The owner gave a job, an errand or a meeting to these people ({sid: label}, the first one leads) with
        message `mid`. what: {"kind", "title", "job", "again" (the card it was on before)} from the page. False if there
        is nothing to follow."""
        title = " ".join(str(what.get("title") or "").split())[:200]
        job = " ".join(str(what.get("job") or "").split())[:40]
        kind = what.get("kind") if what.get("kind") in ERRAND_KINDS else "word"
        if not title or not people:
            return False
        with self.lock:
            # The same job handed on: the old card goes, unless somebody who is still here has it, too.
            keep = [e for e in self.mine["errands"]
                    if e["id"] != what.get("again") and not (job and e["job"] == job and (set(e["sids"]) == set(people) or not set(e["sids"]) & set(live)))]
            keep.append({"id": mid, "kind": kind, "title": title, "job": job, "text": text[:4000], "ts": int(self.clock() * 1000),
                         "sids": list(people), "labels": dict(people), "read": {}, "said": None, "done": None})
            if len(keep) > ERRAND_KEEP:          # finished ones make room first, then the oldest
                keep.remove(next((e for e in keep if e["done"]), keep[0]))
            self.mine["errands"] = keep
            self.save()
        return True

    def errands(self, live, waits, mail, said, listed):
        """Every card on the wall, oldest first. live: {sid: session}, waits: sids that wait for the owner, mail(id): {sid:
        message status}, said(sid): {"ts", "text"} or None, listed: {job id: state} from the jobs command.

        A job is finished when somebody's "done:" check-in names it, or when the project list says so. A session that
        merely stopped is only "back": what it said last stands on the card, and the owner decides."""
        with self.lock:
            now, day, out, keep, was = int(self.clock() * 1000), 86400000, [], [], json.dumps(self.mine["errands"])
            for e in self.mine["errands"]:
                if now - e["ts"] > ERRAND_DAYS * day or (e["done"] and now - e["done"]["ts"] > PILE_DAYS * day):
                    continue
                keep.append(e)
                post, lead = mail(e["id"]), e["sids"][0]
                for s in e["sids"]:
                    if s not in e["read"] and post.get(s) in ("read", "replied"):
                        e["read"][s] = now
                if e["job"] and not e["done"]:
                    names = re.compile(r"(?<![\w-])%s(?![\w-])" % re.escape(e["job"]), re.I)
                    c = min((c for c in self.done.values() if c["ts"] >= e["ts"] and names.search(c["text"])), key=lambda c: c["ts"], default=None)
                    if c:
                        e["done"] = {"ts": c["ts"], "text": c["text"][:900], "sid": c["sid"], "label": c["label"], "post": c["id"]}
                    elif listed.get(e["job"]) == "done":
                        e["done"] = {"ts": now, "text": "", "sid": None, "label": "", "post": None}
                who = [{"sid": s, "label": (live.get(s) or {}).get("label") or e["labels"].get(s) or "", "state": self.how(e, s, live, waits, post, now)}
                       for s in e["sids"]]
                if who[0]["state"] == "back" and not e["done"]:
                    last = said(lead)
                    if last and last["ts"] >= e["ts"]:
                        e["said"] = {"ts": last["ts"], "text": last["text"][:900]}
                state = "done" if e["done"] else next(s for s in ("waits", "works", "desk", "back", "left", "failed") if any(w["state"] == s for w in who))
                out.append({"id": e["id"], "kind": e["kind"], "title": e["title"], "job": e["job"], "text": e["text"], "ts": e["ts"], "who": who,
                            "state": state, "read": min(e["read"].values()) if e["read"] else None, "said": e["said"], "done": e["done"],
                            "started": listed.get(e["job"]) == "doing" if e["job"] else False})
            self.mine["errands"] = keep
            if json.dumps(keep) != was:
                self.save()
            return out

    @staticmethod
    def how(e, sid, live, waits, post, now):
        """One person and one errand: failed, left, waits (for the owner), desk (not read yet), works or back (has stopped)."""
        if post.get(sid) == "failed":
            return "failed"
        if sid not in live:
            return "left"
        if sid in waits:
            return "waits"
        if sid not in e["read"]:
            return "desk"
        return "works" if live[sid]["status"] in ("busy", "shell") or now - e["read"][sid] < SETTLE_S * 1000 else "back"

    # ---- moves
    def play(self, op, arg, waiting):
        """One move of the owner's: (ok, words for the screen)."""
        with self.lock:
            now = int(self.clock() * 1000)
            m = self.mine
            if op == "buy":
                if arg not in PRICE:
                    return False, "The shop doesn't have that."
                if arg in m["bought"]:
                    return False, "You have that already."
                if self.coins() < PRICE[arg]:
                    return False, "%d coins short." % (PRICE[arg] - self.coins())
                m["bought"][arg] = now
                said = "Delivered."
            elif op == "stamp":
                if arg not in {c["id"] for c in self.pile()}:
                    return False, "That one is already off the pile."
                m["stamped"] = (m["stamped"] + [arg])[-KEEP_STAMPS:]
                m["stamps"] += 1
                m["errands"] = [e for e in m["errands"] if not (e["done"] and e["done"]["post"] == arg)]   # seen: its card comes off the wall
                said = "Seen. +%d" % PAY_STAMP
            elif op == "water":
                if day_of(m["watered"]) == day_of(now):
                    return False, "They had water today."
                m["watered"] = now
                said = "The plants thank you."
            elif op == "hush":
                m["hushed"] = (m["hushed"] + [arg])[-200:]
                said = "Put aside. It rings again when it asks something new."
            elif op == "down":
                left = [e for e in m["errands"] if e["id"] != arg]
                if len(left) == len(m["errands"]):
                    return False, "That card is already off the wall."
                m["errands"] = left
                said = "Off the wall."
            elif op == "meet":
                said = self.call_meeting(arg, now)
                if not said:
                    return False, "A meeting needs a subject and two to six people."
            elif op == "close":
                if day_of(now) in m["closed"]:
                    return False, "Today is closed already."
                n = sum(self.lights(waiting).values())
                m["closed"][day_of(now)] = {"lights": n, "ts": now}
                m["bonus"] += n * PAY_LIGHT
                said = "Day closed. +%d" % (n * PAY_LIGHT)
            else:
                return False, "Unknown move."
            self.save()
            return True, said
