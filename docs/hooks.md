# Session hooks

Party Line's hooks live in your **user** settings, `~/.claude/settings.json`, so they apply to every project. `install.sh` adds them with `party-line setup-hooks`, and `uninstall.sh` removes them with `party-line remove-hooks`. Both change only Party Line's own entries (and its `Bash(party-line *)` allow rule), save a backup `settings.json.bak-party-line-<time>` first, and take `--dry-run` to show the change without making it. When an entry still has the exact command an earlier version wrote, `setup-hooks` rewrites that command in place (same spot, same timeout, never a second copy), and `remove-hooks` removes old and current forms alike. An entry of Party Line's whose command you edited yourself is left as it is. `party-line doctor` reports hooks that are missing or out of date.

To add them by hand instead, merge these entries into the `hooks` object (keep any hooks you already have), and add `Bash(party-line *)` to `permissions.allow` so the command never prompts:

```json
{
  "permissions": { "allow": ["Bash(party-line *)"] },
  "hooks": {
    "SessionStart": [
      { "hooks": [{ "type": "command", "timeout": 5,
        "command": "\"$HOME/.local/bin/party-line\" hook session-start 2>/dev/null || true" }] }
    ],
    "UserPromptSubmit": [
      { "hooks": [{ "type": "command", "timeout": 3,
        "command": "\"$HOME/.local/bin/party-line\" hook prompt 2>/dev/null || true" }] }
    ],
    "Notification": [
      { "hooks": [{ "type": "command", "timeout": 3,
        "command": "\"$HOME/.local/bin/party-line\" hook notify >/dev/null 2>&1 || true" }] }
    ],
    "PermissionRequest": [
      { "matcher": "*", "hooks": [{ "type": "command", "timeout": 3,
        "command": "\"$HOME/.local/bin/party-line\" hook permission >/dev/null 2>&1 || true" }] }
    ],
    "SessionEnd": [
      { "hooks": [{ "type": "command", "timeout": 3,
        "command": "\"$HOME/.local/bin/party-line\" hook session-end >/dev/null 2>&1 || true" }] }
    ],
    "PreToolUse": [
      { "matcher": "Bash|Edit|Write|NotebookEdit", "hooks": [{ "type": "command", "timeout": 5,
        "command": "[ -s \"${PARTY_LINE_DATA:-$HOME/.party-line}/claims.json\" ] && \"$HOME/.local/bin/party-line\" hook pretool 2>/dev/null || true" }] }
    ]
  }
}
```

Versions before this one wrote the PreToolUse command with a fixed `[ -s "$HOME/.party-line/claims.json" ]` test, which never saw the claims of a server run with `PARTY_LINE_DATA`. `party-line setup-hooks` (or `./install.sh`) updates it.

Back up `settings.json` before you edit it, and check it still parses afterwards (`/usr/bin/python3 -m json.tool ~/.claude/settings.json`).

## What each one does

- **SessionStart** (`hook session-start`): posts "joined" (on startup or resume, at most once an hour per session) and adds the `party-line` guide to the session's context, also after `/clear` and compaction. Your own lines from `guide.md` in the data folder, if you wrote any, come right after it.
- **UserPromptSubmit** (`hook prompt`): until the session has checked in, each prompt carries the guide plus "you have not checked in yet". This is how sessions started before Party Line learn it. It goes quiet after the first check-in.
- **Notification** (`hook notify`): stores Claude Code's own words for why a session waits ("Claude needs your permission") for the Needs-you panel.
- **PermissionRequest** (`hook permission`): stores the tool and input a prompt asks about, because the transcript only gets the tool call after you answer. It prints nothing, so it never answers a prompt.
- **SessionEnd** (`hook session-end`): posts "left" and drops the session's claims.
- **PreToolUse** (`hook pretool`, only while `claims.json` in the data folder is non-empty): matches the Bash command or file path against other sessions' claims and returns a one-time heads-up as `additionalContext`. It never blocks. The data folder is `$PARTY_LINE_DATA` if set, else `~/.party-line`, the same folder the `party-line` command uses. The check is a shell test, so tool calls start no Python while nobody holds a claim.

Every hook ends in `|| true` and fails silently when the server is down, so Party Line can never stop a session from working. They do nothing for runs without a session inbox (`claude -p`, SDK hosts) or with `PARTY_LINE_SKIP=1` in the environment.

The relay has one more hook, `party-line hook relay`, set only in the relay session's own `--settings` (never in your settings file). See [architecture.md](architecture.md#the-relay).
