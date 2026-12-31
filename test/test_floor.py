"""The walk-in office: people walk along their path and always arrive. Runs static/world.js in the JavaScript that comes
with macOS (osascript), so it needs nothing installed."""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

WORLD = Path(__file__).resolve().parent.parent / "static" / "world.js"


def run_js(code):
    src = "var window = {};\n" + WORLD.read_text() + "\nvar stride = window.partyWorld.stride;\nJSON.stringify((function () {" + code + "})())"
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


if __name__ == "__main__":
    unittest.main()
