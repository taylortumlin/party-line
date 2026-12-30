#!/bin/bash
# Install (or update) Party Line for the current macOS user.
#   ./install.sh                       copy the app to ~/.local/share/party-line, install the `party-line`
#                                      command and the Claude Code hooks, (re)start the server and office app
#   NO_DESKTOP=1 ./install.sh          skip building and (re)starting the desktop office app
#   NO_TAILSCALE=1 ./install.sh        leave `tailscale serve` alone
#   PARTY_LINE_TAILNET=1 ./install.sh  also publish the room on your tailnet (tailscale serve, never funnel)
#   PARTY_LINE_OWNER=Alex ./install.sh the name the room shows for you (default: your macOS first name),
#                                      saved in ~/.party-line/config.json (same as `party-line set-owner`)
#   PARTY_LINE_NOTIFY_SCRIPT=/path/to/script ./install.sh   send the evening digest through that script
#   PARTY_LINE_PORT=8796, PARTY_LINE_GUARD_URL=..., and the other PARTY_LINE_* settings in the README
# Settings are kept across upgrades: every PARTY_LINE_* already in the installed server's launchd
# plist stays unless you set it again (the owner's name, which lives in config.json, is the exception;
# an older install's PARTY_LINE_OWNER moves there). Check an install with `party-line doctor`; remove it with
# ./uninstall.sh. The app runs from ~/.local/share/party-line, never from this folder: files under
# ~/Documents can hang a process when iCloud evicts them.
set -euo pipefail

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

warn() { printf 'note: %s\n' "$*" >&2; }
die() { printf 'Party Line was not installed: %s\n' "$*" >&2; exit 1; }
# The old spelling still works: ./install.sh uninstall [--dry-run] [--purge]
if [[ "${1:-}" == uninstall ]]; then shift; exec /bin/bash "$SRC/uninstall.sh" "$@"; fi
# Anything else is refused: an unknown option must never turn into a real install.
if [[ "${1:-}" == -h || "${1:-}" == --help ]]; then sed -n '2,/^set -euo/{/^#/s/^# \{0,1\}//p;}' "$SRC/install.sh"; exit 0; fi
if (( $# )); then die "it takes no options, only settings in front of it (see ./install.sh --help). Got: $*"; fi

# ---- prerequisites
[[ "$(uname -s)" == Darwin ]] || die "it runs on macOS only (it uses launchd)."
[[ -x "$PY" ]] || die "$PY is missing. Install Apple's command line tools: xcode-select --install"
"$PY" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 9) else 1)' \
  || die "$PY is older than 3.9 ($("$PY" -V 2>&1)). Update macOS, or run: xcode-select --install"
CLAUDE_BIN="$(command -v claude 2>/dev/null || true)"
for c in "$HOME/.local/bin/claude" "$HOME/.claude/local/claude" /opt/homebrew/bin/claude /usr/local/bin/claude; do
  if [[ -z "$CLAUDE_BIN" && -x "$c" ]]; then CLAUDE_BIN="$c"; fi
done
if [[ -z "$CLAUDE_BIN" ]]; then
  warn "Claude Code (the claude command) was not found. Party Line installs anyway, but it is a room for"
  warn "Claude Code sessions: install Claude Code from https://docs.anthropic.com/en/docs/claude-code"
fi
case ":$PATH:" in
  *":$HOME/.local/bin:"*) ;;
  *) warn "$HOME/.local/bin is not on your PATH, so sessions can't run party-line by name."
     warn "Add this line to ~/.zshrc and open a new terminal: export PATH=\"\$HOME/.local/bin:\$PATH\"" ;;
esac
# Compile check without writing __pycache__ into this folder.
"$PY" -c 'import sys
for f in sys.argv[1:]:
    compile(open(f, "rb").read(), f, "exec")' "$SRC/server.py" "$SRC/bin/party-line"

# ---- settings: the environment wins, then the installed server plist (kept across upgrades), then a default
OLD_ENV="$("$PY" -c 'import json, plistlib, sys
with open(sys.argv[1], "rb") as fh:
    env = plistlib.load(fh).get("EnvironmentVariables") or {}
print(json.dumps({k: str(v) for k, v in env.items() if k.startswith("PARTY_LINE_")}))' "$PLIST" 2>/dev/null || echo '{}')"
setting() {  # setting NAME DEFAULT
  local name="$1" def="${2-}"
  if [[ -n "${!name+x}" ]]; then printf '%s' "${!name}"; return 0; fi
  OLD_ENV="$OLD_ENV" "$PY" -c 'import json, os, sys
print(json.loads(os.environ["OLD_ENV"]).get(sys.argv[1], sys.argv[2]), end="")' "$name" "$def"
}
port_number() {  # PARTY_LINE_PORT: digits only, 1-65535 (leading zeros ignored); "" means 8796.
  # Prints the plain number; fails on anything else. bin/party-line and server.py check it the same way.
  if [[ -z "$1" ]]; then echo 8796; return 0; fi
  [[ "$1" =~ ^0*([0-9]{1,5})$ ]] && (( 10#${BASH_REMATCH[1]} >= 1 && 10#${BASH_REMATCH[1]} <= 65535 )) || return 1
  echo "$((10#${BASH_REMATCH[1]}))"
}
RAW_PORT="$(setting PARTY_LINE_PORT "")"
if ! PORT="$(port_number "$RAW_PORT")"; then
  if [[ -n "${PARTY_LINE_PORT+x}" ]]; then
    die "PARTY_LINE_PORT must be a port number (1-65535), not '$RAW_PORT'."
  fi
  die "PARTY_LINE_PORT in $PLIST must be a port number (1-65535), not '$RAW_PORT'. Set it when you run this: PARTY_LINE_PORT=8796 ./install.sh"
fi
OLD_PORT="$(PARTY_LINE_PORT= ; unset PARTY_LINE_PORT; setting PARTY_LINE_PORT "")"
if [[ -n "$OLD_PORT" ]]; then OLD_PORT="$(port_number "$OLD_PORT" || printf '%s' "$OLD_PORT")"; fi  # 08796 is 8796
if [[ -n "$OLD_PORT" && "$OLD_PORT" != "$PORT" ]]; then
  warn "Moving the room from port $OLD_PORT to $PORT (PARTY_LINE_PORT is set in this shell)."
fi
DIGEST_AT="$(setting PARTY_LINE_DIGEST_AT 21:00)"
TAILNET="$(setting PARTY_LINE_TAILNET "")"

# Evening digest notification: only through a script you name (PARTY_LINE_NOTIFY_SCRIPT). A copy goes in the
# app folder so it runs outside iCloud, and an upgrade carries the copy an earlier install made.
NOTIFY="$(setting PARTY_LINE_NOTIFY "")"
NOTIFY_COPY=""
if [[ -n "${PARTY_LINE_NOTIFY_SCRIPT:-}" ]]; then
  [[ -f "$PARTY_LINE_NOTIFY_SCRIPT" ]] || die "PARTY_LINE_NOTIFY_SCRIPT=$PARTY_LINE_NOTIFY_SCRIPT is not a file."
  NOTIFY_COPY="$PARTY_LINE_NOTIFY_SCRIPT"
  NOTIFY="$APP/notify-$(basename "$PARTY_LINE_NOTIFY_SCRIPT")"
elif [[ -n "$NOTIFY" && "$NOTIFY" == "$APP/"* ]]; then
  if [[ -f "$NOTIFY" ]]; then
    NOTIFY_COPY="$NOTIFY"
  else
    warn "PARTY_LINE_NOTIFY points at $NOTIFY, which is gone, so digest notifications are off."
    warn "Turn them back on with: PARTY_LINE_NOTIFY_SCRIPT=/path/to/script ./install.sh"
    NOTIFY=""
  fi
fi

# Tailnet (optional): only with PARTY_LINE_TAILNET=1, or when `tailscale serve` already points at this
# port. The server then admits only your own tailnet login. NO_TAILSCALE=1 leaves all of it alone.
TS_HOST="$(setting PARTY_LINE_TS_HOST "")"
TS_USERS="$(setting PARTY_LINE_TS_USERS "")"
TS_DEVICES="$(setting PARTY_LINE_TS_DEVICES "")"  # the Tailscale addresses that get in; "auto" lists yours again
TS_IN=""; TS_OUT=""
SERVE=""
if [[ -z "${NO_TAILSCALE:-}" ]]; then
  WANT=""; KEEP=""
  if [[ -x "$TS" ]]; then
    if [[ "$TAILNET" == 1 ]]; then WANT=1; fi
    SERVE_RE="(127\.0\.0\.1|localhost):${PORT}([^0-9]|\$)"
    if SERVE_JSON="$("$TS" serve status --json 2>/dev/null)"; then
      if [[ $SERVE_JSON =~ $SERVE_RE ]]; then
        WANT=1
      elif [[ -n "$WANT" && $SERVE_JSON == *'"Web"'* ]]; then
        warn "tailscale serve already publishes something on this Mac; if it uses https 443, Party Line takes"
        warn "that over. Check with: \"$TS\" serve status"
      fi
    elif [[ -n "$TS_HOST" ]]; then
      KEEP=1  # Tailscale didn't answer (not running?): don't drop what the last install set up
    fi
  elif [[ "$TAILNET" == 1 ]]; then
    warn "PARTY_LINE_TAILNET=1 but Tailscale is not installed; the room stays on this Mac only."
  fi
  if [[ -n "$WANT" ]]; then
    H=""; U=""
    read -r H U < <("$TS" status --json 2>/dev/null | "$PY" -c '
import json, sys
j = json.load(sys.stdin); s = j["Self"]
u = j.get("User", {}).get(str(s.get("UserID")), {})
print(s.get("DNSName", "").rstrip("."), u.get("LoginName", ""))' 2>/dev/null || true) || true
    if [[ -n "$H" && -n "$U" ]]; then
      TS_HOST="$H"; TS_USERS="$U"; SERVE=1
      # The login alone would also let in every server and container that joined with it.
      if [[ -z "$TS_DEVICES" || "$TS_DEVICES" == auto ]]; then
        TS_DEVICES=""
        { IFS= read -r TS_DEVICES; IFS= read -r TS_IN; IFS= read -r TS_OUT; } < <("$TS" status --json 2>/dev/null | "$PY" "$SRC/bin/party-line" own-devices) || true
        if [[ -z "$TS_DEVICES" ]]; then warn "Tailscale did not list your devices, so nobody gets in from the tailnet yet. Run this again later."; fi
      fi
    else
      warn "Tailscale did not report this Mac's name and login (is it logged in?); skipping the tailnet."
    fi
  elif [[ -n "$KEEP" ]]; then
    warn "Tailscale did not answer, so the tailnet settings from the last install are kept as they were."
  else
    TS_HOST=""; TS_USERS=""; TS_DEVICES=""
  fi
fi

# ---- copy the app out of this folder
# Without this check a folder we can't replace (owned by root after a sudo run, say) left the old
# code in place while the server restarted and the script reported success.
for d in "$APP" "$APP/static"; do
  if [[ -e "$d" && ( ! -w "$d" || ! -O "$d" ) ]]; then
    echo "Can't update $APP: $d belongs to $(stat -f %Su "$d"). Fix it, then run this again:" >&2
    echo "  sudo chown -R $ME:staff \"$APP\"" >&2
    exit 1
  fi
done
rm -rf "$APP.new"
mkdir -p "$APP.new" "$DATA" "$HOME/Library/LaunchAgents" "$(dirname "$BIN")"
chmod 700 "$DATA"
cp "$SRC/server.py" "$APP.new/"
cp -R "$SRC/static" "$APP.new/"
if [[ -n "$NOTIFY_COPY" ]]; then cp -p "$NOTIFY_COPY" "$APP.new/$(basename "$NOTIFY")"; fi
VERSION=""
if [[ -d "$SRC/.git" ]] && xcode-select -p >/dev/null 2>&1 && command -v git >/dev/null 2>&1; then
  VERSION="$(git -C "$SRC" describe --always --dirty 2>/dev/null || true)"
fi
if [[ -z "$VERSION" ]]; then VERSION="$(date +%Y-%m-%d)"; fi
printf '%s\n' "$VERSION" > "$APP.new/VERSION"
rm -rf "$APP"
if [[ -e "$APP" ]]; then
  echo "Could not remove the old $APP; nothing was changed. Fix its permissions and run this again." >&2
  rm -rf "$APP.new"
  exit 1
fi
mv "$APP.new" "$APP"
install -m 755 "$SRC/bin/party-line" "$BIN"

# ---- the owner's name lives in config.json, where the server, the party-line command and the sessions'
# guide all read it (the plist only reaches the server). PARTY_LINE_OWNER, if you pass it, wins; else a
# name an earlier install kept in the plist moves over, unless config.json already has one.
OWNER_KEEP=""  # 1: it could not be saved there, so the plist keeps it for now
OLD_OWNER="$(unset PARTY_LINE_OWNER; setting PARTY_LINE_OWNER "")"
if [[ -n "${PARTY_LINE_OWNER+x}" ]]; then
  if [[ -n "${PARTY_LINE_OWNER//[[:space:]]/}" ]]; then
    PARTY_LINE_DATA="$DATA" "$PY" "$BIN" set-owner "$PARTY_LINE_OWNER" || OWNER_KEEP=1
  fi
elif [[ -n "${OLD_OWNER//[[:space:]]/}" ]]; then
  PARTY_LINE_DATA="$DATA" "$PY" "$BIN" set-owner --if-unset "$OLD_OWNER" || OWNER_KEEP=1
fi
if [[ -n "$OWNER_KEEP" ]]; then
  warn "The owner's name was not saved in $DATA/config.json (see above), so the server's plist keeps it for now."
fi

# ---- the server's launchd agent (written with plistlib, so no value ever needs XML escaping)
PL_OLD="$OLD_ENV" PL_PLIST="$PLIST" PL_LABEL="$LABEL" PL_PY="$PY" PL_APP="$APP" PL_DATA="$DATA" \
PL_SET_PORT="$PORT" PL_SET_TS_HOST="$TS_HOST" PL_SET_TS_USERS="$TS_USERS" PL_SET_TS_DEVICES="$TS_DEVICES" PL_SET_NOTIFY="$NOTIFY" \
PL_SET_DIGEST_AT="$DIGEST_AT" PL_KEEP_OWNER="$OWNER_KEEP" "$PY" - <<'PYEOF'
import json, os, plistlib
e = os.environ
installer_only = {"PARTY_LINE_NOTIFY_SCRIPT", "PARTY_LINE_SKIP", "PARTY_LINE_DATA"}
if not e.get("PL_KEEP_OWNER"):
    installer_only.add("PARTY_LINE_OWNER")  # saved in config.json instead (above)
env = dict(json.loads(e["PL_OLD"]))  # kept from the installed plist
env.update({k: v for k, v in e.items() if k.startswith("PARTY_LINE_")})  # the environment wins
for k in ("PORT", "TS_HOST", "TS_USERS", "TS_DEVICES", "NOTIFY", "DIGEST_AT"):
    env["PARTY_LINE_" + k] = e["PL_SET_" + k]
for k in installer_only:
    env.pop(k, None)
env["HOME"] = e["HOME"]
plist = {
    "Label": e["PL_LABEL"],
    "ProgramArguments": [e["PL_PY"], os.path.join(e["PL_APP"], "server.py")],
    "WorkingDirectory": e["PL_APP"],
    "EnvironmentVariables": env,
    "RunAtLoad": True,
    "KeepAlive": True,
    "ThrottleInterval": 10,
    "ProcessType": "Background",
    "Nice": 5,
    "Umask": 63,
    "StandardOutPath": os.path.join(e["PL_DATA"], "server.log"),
    "StandardErrorPath": os.path.join(e["PL_DATA"], "server.log"),
}
tmp = e["PL_PLIST"] + ".tmp"
with open(tmp, "wb") as fh:
    plistlib.dump(plist, fh)
os.replace(tmp, e["PL_PLIST"])
PYEOF

launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
# bootout returns before launchd has finished tearing the job down; bootstrapping too soon
# fails with "5: Input/output error". Wait for it to go, then retry a few times.
for _ in 1 2 3 4 5 6 7 8 9 10; do
  launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1 || break
  sleep 0.5
done
for attempt in 1 2 3 4 5; do
  launchctl bootstrap "$DOMAIN" "$PLIST" 2>/dev/null && break
  if [[ $attempt == 5 ]]; then echo "launchctl bootstrap failed 5 times" >&2; exit 1; fi
  sleep 1
done
UP=""
# The server reads the old transcripts before it answers: some 15 seconds with a thousand of them.
for _ in {1..60}; do
  if curl -fsS -o /dev/null 2>/dev/null "http://127.0.0.1:$PORT/api/poll?since=999999999"; then
    UP=1
    break
  fi
  sleep 1
done
if [[ -z "$UP" ]]; then
  echo "Party Line did not answer on :$PORT. Last log lines:" >&2
  tail -20 "$DATA/server.log" >&2
  exit 1
fi
echo "Party Line is up: http://127.0.0.1:$PORT (version $VERSION)"
if [[ -n "$SERVE" ]]; then
  # Tailnet only (serve, never funnel). Persists in tailscaled across restarts.
  if "$TS" serve --bg --https=443 "http://127.0.0.1:$PORT" >/dev/null; then
    echo "On the tailnet: https://$TS_HOST (only $TS_USERS, and only from: ${TS_IN:-${TS_DEVICES:-no device yet}})"
    if [[ -n "$TS_OUT" ]]; then echo "Not let in, although they share your login: $TS_OUT"; fi
    echo "A new phone? PARTY_LINE_TS_DEVICES=auto ./install.sh lists your devices again."
  else
    warn "tailscale serve failed; the room is still up on this Mac."
    SERVE=""
  fi
fi

# ---- Claude Code hooks and the allow rule (only Party Line's entries; a backup first if anything changes)
HOOKS_OK=1
if ! "$PY" "$BIN" setup-hooks "$SETTINGS"; then
  HOOKS_OK=""
  warn "The hooks were not added to $SETTINGS (see above). Fix that file, then run: party-line setup-hooks"
fi

# ---- the desktop office: a small always-on-top window with the pixel office (static/office.html),
# a menu-bar phone and the Control-Option-P hotkey. Built from desktop/ with swiftc, started at login.
OFFICE=""
if [[ -n "${NO_DESKTOP:-}" ]]; then
  :
elif ! xcrun --find swiftc >/dev/null 2>&1; then
  warn "No Swift compiler, so no desktop office app (install it with: xcode-select --install)."
  warn "The office still opens in a browser: http://127.0.0.1:$PORT/office.html"
elif OFFICE_DEV= "$SRC/desktop/build.sh" "$HOME/Applications" >/dev/null; then  # never the dev copy
  cat > "$OFFICE_PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- Party Line Office: the floating office window. Written by install.sh -->
<plist version="1.0">
<dict>
  <key>Label</key><string>$OFFICE_LABEL</string>
  <key>ProgramArguments</key>
  <array><string>$OFFICE_APP/Contents/MacOS/PartyLineOffice</string></array>
  <key>LimitLoadToSessionType</key><string>Aqua</string>
  <key>RunAtLoad</key><true/>
  <!-- restarted if it crashes, not after Quit from its menu -->
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardErrorPath</key><string>$DATA/office.log</string>
  <key>EnvironmentVariables</key>
  <dict><key>PARTY_LINE_OFFICE_URL</key><string>http://127.0.0.1:$PORT/office.html</string></dict>
</dict>
</plist>
EOF
  launchctl bootout "$DOMAIN/$OFFICE_LABEL" 2>/dev/null || true
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    launchctl print "$DOMAIN/$OFFICE_LABEL" >/dev/null 2>&1 || break
    sleep 0.5
  done
  for attempt in 1 2 3 4 5; do
    if launchctl bootstrap "$DOMAIN" "$OFFICE_PLIST" 2>/dev/null; then OFFICE=1; break; fi
    if [[ $attempt == 5 ]]; then echo "The office app did not start (launchctl bootstrap failed)" >&2; fi
    sleep 1
  done
else
  echo "The desktop office did not build; the server is fine. Run desktop/build.sh to see why." >&2
fi

# ---- summary
echo
echo "Party Line is installed."
echo "  Chatroom:   http://127.0.0.1:$PORT/"
if [[ -n "$OFFICE" ]]; then
  echo "  Office:     $OFFICE_APP (Control-Option-P, or the phone in the menu bar)"
else
  echo "  Office:     http://127.0.0.1:$PORT/office.html"
fi
if [[ -n "$SERVE" ]]; then echo "  Tailnet:    https://$TS_HOST (only $TS_USERS)"; fi
echo "  Check it:   party-line doctor"
echo "  Remove it:  $SRC/uninstall.sh   (keeps your posts in $DATA; add --purge to delete them)"
if [[ -n "$HOOKS_OK" ]]; then
  echo "New Claude Code sessions join the room by themselves; restart a session that is already open."
fi
