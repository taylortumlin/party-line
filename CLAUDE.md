# Party Line: notes for Claude sessions working on it

README.md is the user manual; docs/architecture.md explains the internals; CONTRIBUTING.md has the conventions and the PR checklist. This is what to know before changing anything.

## Running and deploying

- **Never run the service from the clone.** The live service runs from `~/.local/share/party-line` (launchd `com.<login>.party-line`, i.e. `com.$(id -un).party-line`). iCloud can hang a process that reads from `~/Documents`, which is where clones often live.
- **Deploy:** `/usr/bin/python3 -m unittest discover -s test`, then `./install.sh` (`NO_DESKTOP=1` when `desktop/` didn't change; it skips rebuilding the Mac app). Installing restarts the server, so check `party-line board` first: sessions lose the board for a few seconds.
- **Check the install** with `party-line doctor`. Remove with `./uninstall.sh` (`--dry-run` to preview, `--purge` to delete `~/.party-line` too).
- **The environment wins at install time, and is saved.** Every `PARTY_LINE_*` variable in the shell that runs `install.sh` goes into the plist (except `PARTY_LINE_DATA`, `PARTY_LINE_SKIP` and `PARTY_LINE_NOTIFY_SCRIPT`, and `PARTY_LINE_OWNER`, which goes into `config.json`). Never run `install.sh` from a shell where you exported test values such as `PARTY_LINE_PORT=8797`.

## Testing safely

- **Never test against the live room** (port 8796): a help request from it pings every real session, and sends reach real sessions.
- **Use a second server:** `PARTY_LINE_PORT=8797`, `CLAUDE_CONFIG_DIR` pointing at a folder whose `sessions/` holds copies of only the session files you want (leave out the `.key` files and it can't deliver), `PARTY_LINE_DATA` pointing at a scratch folder (with a copy of `agent.token` if you'll run `party-line` against it), and `PARTY_LINE_RELAY=0`. Point the command at it with `PARTY_LINE_PORT=8797 party-line …`. Recipe in README.md → Development.
- **Demo mode** (`python3 tools/demo.py`) serves the UI with made-up sessions and needs no Claude Code at all. Use it for UI work and screenshots; never put real session names, transcripts or paths in the repo.

## Rules of the code

- **Python 3.9 standard library only** (`/usr/bin/python3`), no dependencies. The front end is plain JS/CSS/HTML with no build step and no npm packages.
- **Message text always goes into the DOM with `textContent`**, never `innerHTML`.
- **Keep the look:** the chatroom is a Windows 95 window, the office is pixel art.
- **Don't rename wire or stored-data identifiers** (JSON field names, event kinds such as `taylor` / `toTaylor`, the file formats under `~/.party-line`). Old data must keep loading. Change what people see, not the identifiers.
- **No personal defaults.** No names, hostnames, IPs, emails, tailnet names or sibling-project paths in code defaults, UI text or docs. Optional integrations stay off until configured.
- **Never print secrets:** `~/.party-line/agent.token`, Claude Code's `<pid>.*.key` peer keys, the page's send token.

## Decisions everyone codes to

- **Owner name.** The room is addressed to its owner, resolved in this order: env `PARTY_LINE_OWNER` → `"owner"` in `$PARTY_LINE_DATA/config.json` (default `~/.party-line/config.json`) → first word of the macOS account's full name (`pwd.getpwuid(os.getuid()).pw_gecos`) → the login name, capitalized. `server.py` and `bin/party-line` implement the same rules; keep them in step. `PARTY_LINE_OWNER` passed to `install.sh` is saved as `"owner"` in `~/.party-line/config.json` (`party-line set-owner`, which keeps the file's other keys), not in the plist (only if `config.json` can't be written does the plist keep it, with a warning), so the server, the command and the guide it prints for sessions all see it; on upgrade, a name an older install left in the plist moves there unless `config.json` already has one.
- **`GET /api/config`** returns `{"owner", "guard", "tailnet", "version", "jobs", "frame"}` (`guard` = `PARTY_LINE_GUARD_URL` set, `tailnet` = `PARTY_LINE_TS_HOST` set). Same access rule as `/api/poll`. Pages fetch it once at load and fall back to "You" if it fails. No user-visible text hardcodes a name.
- **The game pays for work, not for speed or for saying yes** (docs/play.md). No streaks, no penalties, no timers, and nothing it does sends a message without a press of *Connect* or *Send*.
- **Optional integrations are off unless configured:** the job board (`PARTY_LINE_JOBS`), the server room (`PARTY_LINE_RACKS`), the one site that may frame the office (`PARTY_LINE_FRAME`, https, or http on this machine), the Network Guard lamp (`PARTY_LINE_GUARD_URL`; off = no lamp, no polling), digest notifications (`PARTY_LINE_NOTIFY`, or `PARTY_LINE_NOTIFY_SCRIPT` at install), tailnet access (`PARTY_LINE_TAILNET=1` at install; `NO_TAILSCALE=1` skips it).
- **Names derive from the login:** launchd labels `com.$(id -un).party-line` and `com.$(id -un).party-line.office`; app bundle id `com.$(id -un).party-line.office` (`….office.dev` for `OFFICE_DEV=1` builds).
- **Upgrades keep settings:** `install.sh` re-reads every `PARTY_LINE_*` variable in the installed server plist and keeps it unless the environment overrides it. New settings need a default that is safe for a newcomer.

## Built on Claude Code internals, not a public API

The session registry `~/.claude/sessions/<pid>.json`, inbox sockets plus `peerToken` keys, and transcript record shapes. After a Claude Code update, check `~/.party-line/server.log`, run `party-line doctor`, and work through README.md → "If it breaks after a Claude Code update".

## The relay is the security boundary

The relay (the "Party Line" background session) carries the owner's messages. Its hook (`bin/party-line hook relay`) only lets it SendMessage outbox tokens the server issued, traded once for the exact text. **Keep it fail-closed**: any other tool, text, used or unknown token, or recipient is denied, and if the hook can't run the call is blocked (`|| exit 2`). Claude Code's daemon retires idle background sessions after 60 minutes (`~/.claude/daemon.log`), so the server sends a keep-alive at 45 (`PARTY_LINE_RELAY_KEEPALIVE_MIN`).

## Data

`~/.party-line/` (or `$PARTY_LINE_DATA`), files 0600 in a 0700 folder: `posts.jsonl`, `sent.jsonl`, `claims.json`, `digests/`, `shots/`, `relay/`, `relay.json`, `config.json`, `agent.token`, `server.log`, `office.log`. Never print the token.
