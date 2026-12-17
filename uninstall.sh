#!/bin/bash
# Remove Party Line for the current macOS user.
#   ./uninstall.sh            stop and remove both launchd agents, the office app, the `party-line`
#                             command, the app folder, and only Party Line's hooks and allow rule in
#                             Claude Code's settings.json (backed up first; nothing else in it changes)
#   ./uninstall.sh --dry-run  print what it would do and change nothing
#   ./uninstall.sh --purge    also delete ~/.party-line (posts, logs, digests, pictures, the agent token)
# It never changes Tailscale: if `tailscale serve` points at Party Line, it prints the command to turn it off.
set -euo pipefail

DRY=""; PURGE=""
for a in "$@"; do
  case "$a" in
    --dry-run|-n) DRY=1 ;;
    --purge) PURGE=1 ;;
    -h|--help) sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $a (try --help)" >&2; exit 2 ;;
  esac
done

SRC="$(cd "$(dirname "$0")" && pwd)"
ME="$(id -un)"
LABEL="com.$ME.party-line"
OFFICE_LABEL="com.$ME.party-line.office"
APP="$HOME/.local/share/party-line"
DATA="$HOME/.party-line"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
OFFICE_PLIST="$HOME/Library/LaunchAgents/$OFFICE_LABEL.plist"
OFFICE_APP="$HOME/Applications/Party Line Office.app"
PY=/usr/bin/python3
DOMAIN="gui/$(id -u)"
BIN="$HOME/.local/bin/party-line"
SETTINGS="${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json"
TS=/Applications/Tailscale.app/Contents/MacOS/Tailscale
if command -v tailscale >/dev/null 2>&1; then TS="$(command -v tailscale)"; fi

# Every change goes through `run`, so --dry-run only prints.
run() {
  if [[ -n "$DRY" ]]; then printf 'would run: %s\n' "$*"; else "$@"; fi
}
[[ -n "$DRY" ]] && echo "Dry run: nothing will be changed."

# The port, from the installed plist (read-only), for the tailscale check below.
PORT="$("$PY" -c 'import plistlib, sys
with open(sys.argv[1], "rb") as fh:
    print((plistlib.load(fh).get("EnvironmentVariables") or {}).get("PARTY_LINE_PORT") or "8796")' "$PLIST" 2>/dev/null || echo 8796)"

# 1. Claude Code settings first, while the party-line command is still here to do it.
CLI=""
if [[ -f "$SRC/bin/party-line" ]]; then CLI="$SRC/bin/party-line"; elif [[ -f "$BIN" ]]; then CLI="$BIN"; fi
if [[ -f "$SETTINGS" && -n "$CLI" ]]; then
  if [[ -n "$DRY" ]]; then
    "$PY" "$CLI" remove-hooks "$SETTINGS" --dry-run
  elif ! "$PY" "$CLI" remove-hooks "$SETTINGS"; then
    echo "Left $SETTINGS as it was. Remove the entries whose command contains /party-line by hand." >&2
  fi
elif [[ -f "$SETTINGS" ]]; then
  echo "Can't find the party-line command to edit $SETTINGS; remove the entries whose command contains /party-line, and the \"Bash(party-line *)\" allow rule, by hand." >&2
fi

# 2. The office app and its agent, then the server and its agent.
for lab in "$OFFICE_LABEL" "$LABEL"; do
  if launchctl print "$DOMAIN/$lab" >/dev/null 2>&1; then
    run launchctl bootout "$DOMAIN/$lab" || true
  fi
done
for f in "$OFFICE_PLIST" "$PLIST" "$BIN"; do
  if [[ -e "$f" ]]; then run rm -f "$f"; fi
done
for d in "$OFFICE_APP" "$APP" "$APP.new"; do
  if [[ -e "$d" ]]; then run rm -rf "$d"; fi
done

# 3. Tailscale: never changed here.
SERVE_JSON=""
if [[ -x "$TS" ]]; then SERVE_JSON="$("$TS" serve status --json 2>/dev/null || true)"; fi
SERVE_RE="(127\.0\.0\.1|localhost):${PORT}([^0-9]|\$)"
if [[ $SERVE_JSON =~ $SERVE_RE ]]; then
  echo "tailscale serve still points at Party Line (port $PORT). To turn it off, run:"
  echo "  $TS serve --https=443 off"
fi

# 4. The data folder.
if [[ -n "$PURGE" ]]; then
  if [[ -e "$DATA" ]]; then run rm -rf "$DATA"; fi
  [[ -n "$DRY" ]] || echo "Party Line is removed, with its data."
else
  [[ -n "$DRY" ]] || echo "Party Line is removed. Your posts, logs and digests are still in $DATA (delete them with --purge)."
fi
