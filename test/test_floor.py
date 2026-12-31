"""The walk-in office: people walk along their path and always arrive, and a quick answer says what it answers. Runs
static/world.js and rules.js in the JavaScript that comes with macOS (osascript), so it needs nothing installed."""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

STATIC = Path(__file__).resolve().parent.parent / "static"


def run_js(code):
    src = "var window = {};\n" + (STATIC / "world.js").read_text() + (STATIC / "rules.js").read_text() + "\nvar stride = window.partyWorld.stride, RULES = window.partyRules;\nJSON.stringify((function () {" + code + "})())"
    out = subprocess.run(["osascript", "-l", "JavaScript", "-"], input=src, capture_output=True, text=True, timeout=30)
    if out.returncode:
        raise AssertionError(out.stderr)
    return json.loads(out.stdout)


@unittest.skipUnless(shutil.which("osascript"), "needs macOS")
class StrideTest(unittest.TestCase):
    def test_a_step_that_rounds_badly_ends(self):
        # On December 30, 2026 this step never ended: 5e-324 metres were left, again and again, and the tab hung.
        r = run_js("var p = { x: 9.315989891431277, z: 6.700462858153327, step: 0, yaw: 0, path: [[15.2, 11.2]] };"
                   "stride(p, 0.0161 * 1.9); return [p.x, p.z, p.step, p.path.length];")
        self.assertAlmostEqual(r[2], 0.0161 * 1.9)
        self.assertGreater(r[0], 9.3159)
        self.assertEqual(r[3], 1)

    def test_everybody_arrives(self):
        r = run_js("""
          var seed = 7, rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, bad = 0, frames = 0;
          for (var t = 0; t < 4000; t++) {
            var path = []; for (var i = 0; i < 4; i++) path.push([rnd() * 27, rnd() * 15]);
            var p = { x: rnd() * 27, z: rnd() * 15, step: 0, yaw: 0, path: path.slice() }, far = 0, x = p.x, z = p.z, f = 0;
            path.forEach(function (q) { far += Math.hypot(q[0] - x, q[1] - z); x = q[0]; z = q[1]; });
            while (p.path.length && f < 5000) { stride(p, (0.004 + rnd() * 0.126) * 1.9); f++; }
            frames += f; if (p.path.length || p.x !== x || p.z !== z || Math.abs(p.step - far) > 1e-6) bad++;
          }
          return [bad, frames];""")
        self.assertEqual(r[0], 0)
        self.assertGreater(r[1], 100000)

    def test_numbers_that_are_none_end_too(self):
        self.assertEqual(run_js("var p = { x: NaN, z: 1, step: 0, yaw: 0, path: [[1, 1], [2, 2]] }; stride(p, 0.1); return p.path.length;") <= 1, True)


@unittest.skipUnless(shutil.which("osascript"), "needs macOS")
class AnswerTest(unittest.TestCase):
    CASES = [  # what a session said last, how a yes begins, the question it names
        ("Shall I merge it?", "Yes, go ahead.", "Shall I merge it?"),
        ("The dry run is clean. Do you want me to change gateway.yaml now?", "Yes, go ahead.", "Do you want me to change gateway.yaml now?"),
        ("**One question from last time:** does the mouse turn your view? I still haven't tested that.", "Yes.", "One question from last time: does the mouse turn your view?"),
        ("Did the parcel arrive?\nAnd is it all right if I close the ticket?", "Yes, go ahead.", "And is it all right if I close the ticket?"),
        ("Tell me when you are ready.", "Yes, go ahead.", None),
        ("", "Yes, go ahead.", None),
    ]

    def test_yes_says_what_it_answers_and_is_a_go_ahead_only_where_one_was_asked_for(self):
        got = run_js("return %s.map(function (q) { return RULES.answers(q); });" % json.dumps([c[0] for c in self.CASES]))
        for (said, begins, names), answers in zip(self.CASES, got):
            yes = dict(answers)["Yes"]
            self.assertTrue(yes.startswith(begins + " ("), (said, yes))
            self.assertTrue(yes.endswith("ask me in your own window.)"), yes)          # however it begins, it reaches no further
            for name, text in answers:
                self.assertEqual("(To your question \u201c%s\u201d)" % names in text if names else "To your question" not in text, True, (name, text))

    def test_a_long_question_is_cut(self):
        text = run_js("return RULES.answers(%s)[1][1];" % json.dumps("Should I " + "really " * 90 + "do it?"))
        self.assertLess(len(text), 260)
        self.assertTrue(text.endswith("do it?\u201d)"), text)


if __name__ == "__main__":
    unittest.main()
