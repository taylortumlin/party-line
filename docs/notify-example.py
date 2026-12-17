#!/usr/bin/python3
"""Example notify script for Party Line's daily digest: shows it as a macOS notification.

Install it with:  PARTY_LINE_NOTIFY_SCRIPT=/path/to/this/file ./install.sh

Party Line runs it once a day (when anything was posted) as:
  /usr/bin/python3 notify-example.py --kind finished --project party-line --source party-line \
      --tag party-line-digest-YYYY-MM-DD "<digest text>"
(A .py script runs with Python; any other executable script runs as is.) Exit status 0 means "sent". Replace the osascript call with whatever reaches you:
a text message, an email, a chat webhook. Python 3.9 standard library only.
"""
import argparse
import subprocess
import sys


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--kind", default="")
    ap.add_argument("--project", default="party-line")
    ap.add_argument("--source", default="")
    ap.add_argument("--tag", default="")
    ap.add_argument("text")
    args = ap.parse_args()
    first_line = args.text.strip().splitlines()[0] if args.text.strip() else "Party Line digest"
    # Pass the text as argv items to AppleScript so quotes in it can't break the script.
    script = ('on run argv\n'
              'display notification (item 2 of argv) with title "Party Line" subtitle (item 1 of argv)\n'
              'end run')
    r = subprocess.run(["osascript", "-e", script, first_line[:120], args.text[:900]],
                       capture_output=True, text=True, timeout=30)
    if r.returncode != 0:
        print(r.stderr.strip(), file=sys.stderr)
    return r.returncode


if __name__ == "__main__":
    sys.exit(main())
