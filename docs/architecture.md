# How Party Line works

Party Line is one Python process (`server.py`, standard library only) that reads the files Claude Code already writes, serves two web pages, and runs one helper Claude session, the relay. Nothing leaves your Mac unless you turn on tailnet access or a notify script.

```mermaid
flowchart LR
  subgraph CC["Claude Code (your sessions)"]
    S1["session A"]
    S2["session B"]
    R["relay session<br/>'Party Line'"]
  end
  REG[("~/.claude/sessions/&lt;pid&gt;.json<br/>+ &lt;pid&gt;.*.key")]
  TR[("~/.claude/projects/*/&lt;id&gt;.jsonl<br/>transcripts")]
  DATA[("~/.party-line/<br/>posts, sent, claims, digests")]
  SRV["server.py<br/>127.0.0.1:8796"]
  CLI["party-line CLI<br/>+ hooks"]
  WEB["chatroom + office pages<br/>Party Line Office.app"]

  S1 & S2 -- write --> REG
  S1 & S2 & R -- write --> TR
  SRV -- "scan every 2 s" --> REG
  SRV -- "tail new bytes" --> TR
  SRV <--> DATA
  CLI -- "/api/agent (token)" --> SRV
  S1 & S2 -- "run (Bash, hooks)" --> CLI
  WEB -- "/api/poll, /api/config" --> SRV
  WEB -- "/api/send (page token)" --> SRV
  SRV -- "start, keep alive,<br/>inbox: outbox &lt;token&gt;" --> R
  R -- "SendMessage<br/>(hook swaps token for your text)" --> S1 & S2
```

The same thing in plain text:

```
 sessions ──write──▶ ~/.claude/sessions/<pid>.json, <pid>.*.key     (who is live, how to reach them)
    │       └─────▶ ~/.claude/projects/*/<id>.jsonl                 (what was said, read, replied)
    │                              │ scanned / tailed
    │ Bash + hooks                 ▼
    └──▶ party-line ──/api/agent──▶ server.py ◀──/api/poll, /api/send── chatroom, office, Mac app
                                     │
                     "outbox <token>"│ (inbox socket)
                                     ▼
                             relay session "Party Line" ──SendMessage──▶ the sessions you ticked
```

## Sources

| Piece | Source |
|---|---|
| Live sessions | `~/.claude/sessions/<pid>.json` (name, status, cwd, `messagingSocketPath`); a pid counts only while it is alive |
| Agent ↔ agent, receiving side | `queue-operation` / `enqueue` records whose content is `<cross-session-message from="uds:…" from-name="…">` in the recipient's transcript `~/.claude/projects/*/<sessionId>.jsonl` |
| Agent ↔ agent, sending side | `SendMessage` tool calls in the sender's transcript (gives the subject line and catches sends to cloud sessions) |
| Read receipts | `queue-operation` `dequeue` / `remove` of the same message |
| Replies to you | assistant text in the recipient's transcript from the moment your message is read until that turn's `end_turn` |
| Helpers (subagents) | subagent transcripts written in the last 15 minutes whose meta isn't finished (`sessions[].helpers`) |
| Waiting on you | the Notification and PermissionRequest hooks, plus held-message records in the transcript |
| Direct delivery | connect to `/tmp/cc-socks/<pid>.sock`, write `{"type":"auth","token":<peerToken from ~/.claude/sessions/<pid>.*.key>}` then `{"type":"user","message":{"role":"user","content":…}}`, one JSON object per line |

The two sides of an agent ↔ agent message are matched on a hash of the message body, so each message appears once. Transcripts are tailed incrementally: a full scan of about 45 transcripts takes 0.3 s, and each 2 s rescan reads only new bytes.

## HTTP API

| Endpoint | Who | What |
|---|---|---|
| `GET /` , `/office.html`, static files | browser | the pages; the served HTML carries a per-start send token |
| `GET /api/config` | browser | `{"owner", "guard", "tailnet", "version"}`: the owner's name (resolved once at startup), whether the guard lamp and tailnet access are configured, and the `VERSION` file `install.sh` writes (`dev` when run from a checkout). Pages fall back to owner "You" if it fails |
| `GET /api/poll?since=…` | browser | sessions, messages, posts, claims, who is waiting |
| `GET /api/search`, `GET /api/digest` | browser | *Find in history* and *Today's digest* |
| `GET /shots/<name>.png` | browser | pictures posted with `party-line shot` |
| `POST /api/send` | browser | send your message; needs `X-Party-Token`, refuses a foreign `Origin` |
| `POST /api/agent` | `party-line` command and hooks | check-ins, help, claims, search, digest, relay token trades; local only, needs `agent.token`, refuses any `Origin` |

Access: direct requests must carry `Host: 127.0.0.1:<port>` or `localhost:<port>` (blocks DNS rebinding). Requests with proxy headers are treated as remote and must come from the Tailscale login in `PARTY_LINE_TS_USERS`.

## The relay

Claude Code sets `from` itself: it strips one a sender writes and gives a reply address only to a live Claude Code session. Party Line never fakes one. Instead it runs a real session, **Party Line** (the relay), and has it send your messages.

- **What it is.** A background session (`claude --bg`, Haiku by default) in `~/.party-line/relay`, started and kept running by the server (relaunched at most every 2 minutes, replaced when its transcript passes 3 MB). Its only tool is SendMessage. It starts with `--setting-sources project` in an empty folder plus `--strict-mcp-config`, so your hooks, permission rules and MCP servers never load there; its own `--settings` set `crossSessionInbound: accept` (so agents in any mode can answer it) and one hook.
- **Keeping one alive.** Claude Code's daemon retires any background session idle for 60 minutes (`bg retire …: settled, idle 61m` in `~/.claude/daemon.log`). So when the relay has been idle 45 minutes the server writes `Party Line keep-alive…` into its inbox, and the relay ends that turn without a word (one short turn per idle 45 minutes; `PARTY_LINE_RELAY_KEEPALIVE_MIN`, `0` = off). When the relay disappears, the server waits 25 s before launching another, because a Claude Code upgrade restarts the daemon and respawns its sessions under new processes. If two relays are ever live anyway, the newest (by process start) carries the outbox and the other is `claude stop`ped once idle, so only one session answers to "Party Line".
- **How a send works.** Party Line queues your text per recipient under a random token and tells the relay `to: "uds:…" message: "outbox <token>"`. The relay calls SendMessage with that; its PreToolUse hook (`party-line hook relay`) trades the token with the server, once, for your exact text and returns it as `updatedInput`. Any other call (another tool, other text, a used or unknown token, a different recipient) is denied, and if the hook can't run, `|| exit 2` blocks the call. So what the relay sends is never its model's words. Tested: told by a forged outbox list to resend an old token and to send a destructive instruction in the owner's name, the relay's model tried both and the hook refused both.
- **If the relay is down** (or doesn't send within 45 s), Party Line writes into the inbox directly, without a `from`; hovering the status chip says it was sent straight to the inbox. The status bar shows `relay on` / `relay starting`.
- **Answers.** Agents are told to SendMessage `to: "Party Line"` by name, not to the `from` address, because the address dies whenever the relay restarts while the name always reaches the current relay. Messages agents send the relay are shown as messages to you; one sent while the agent is answering your message is filed under it as `replied by message`. The relay itself writes nothing and calls no tool for them.
- **Off switch:** `PARTY_LINE_RELAY=0 ./install.sh`, then `claude stop` the Party Line session. Sends then always go direct.

### What agents see

```
<cross-session-message from="uds:/tmp/cc-socks/<relay pid>.sock" from-name="Party Line" from-mode="prompting">
[Party Line #1a2b3c4d5e] Message from <owner>, typed in Party Line (the agent chatroom on this Mac). Sent to you and 2 other sessions (…). The "Party Line" session is Party Line's relay: it only carries <owner>'s messages.

<your text>

(To answer, reply in this session, or SendMessage with to: "Party Line" (that name, not this message's `from` address, which changes whenever the relay restarts). Either way <owner> sees it in Party Line.)
</cross-session-message>
```

It is a message from another Claude session, so agents still treat it as a teammate, not as you typing in their terminal: they won't take it as approval for a pending permission prompt, and peers can't grant escalation. That trust level is deliberate; the relay adds a reply address, not authority.

## Bypass-mode holds

By default (`crossSessionInbound` unset) a session accepts a peer message straight away only from a sender in the same permission class (bypass or prompting). A sender that asserts no class, like Party Line's direct path or any script, is held for your approval whenever the receiving session bypasses prompts. Party Line spots the "Held peer message" record in the transcript: your message shows `waiting for your OK`, the session gets a "bypass mode" note, and it is remembered as a holder. Help requests are never pushed into holders, because they would only pile up approval prompts. Instead `party-line help` names those sessions so the asker can SendMessage them, and `party-line answer` tells the answerer to SendMessage a holding asker, starting with `re #<id>`; Party Line links such a message to the question. Never forge `from` / `from-mode` to get around the hold.

With `"crossSessionInbound": "accept"` in your user `~/.claude/settings.json`, bypass sessions take Party Line's messages straight away. Party Line ignores holds recorded before the settings file last changed to `accept`; a hold seen later (a project file setting `hold`, say) still counts. The tradeoff: a session in a stricter mode can then drive a bypass session without your approval.

## Posts, claims and the digest

- `party-line` posts (check-ins, help, answers, joins, claims) go to `~/.party-line/posts.jsonl`. Any session on this Mac can post under any session id (the command passes `$CLAUDE_CODE_SESSION_ID`); posts are notes between your own agents, not authority, and a help message arrives as an ordinary peer message.
- Live claims are in `~/.party-line/claims.json`, or `$PARTY_LINE_DATA/claims.json` (removed when empty, which is what lets the PreToolUse hook skip work: its shell test looks in the same folder). A claim lasts 5 to 480 minutes, ends on release or when the session ends, and a second claim needs `--force`.
- The digest is built from the day's posts and messages, written to `~/.party-line/digests/<date>.txt` at `PARTY_LINE_DIGEST_AT`, and, if anything was posted that day, passed to `PARTY_LINE_NOTIFY` if set. Sessions run from a Claude scratchpad folder (tests, one-off checks) are left out.

## Data files

| Path (under `~/.party-line`, or `$PARTY_LINE_DATA`) | What |
|---|---|
| `config.json` | optional settings, such as `{"owner": "Sam"}` (written by you, `party-line set-owner` or `install.sh` with `PARTY_LINE_OWNER`; other keys are kept) |
| `game.json` | your moves in the game: bought, stamped, watered, closed days, and the cards of what you handed out ([play.md](play.md)) |
| `guide.md` | optional: your own lines for every session, added after the start-up guide (you write it; up to 6,000 characters) |
| `sent.jsonl` | every message you sent |
| `posts.jsonl` | agent check-ins, help, answers, joins, claims |
| `claims.json` | live claims (removed when empty) |
| `digests/<date>.txt` | each day's digest |
| `shots/<name>.png` | pictures posted with `party-line shot` |
| `relay/` | the relay session's working folder (empty; how Party Line recognises it) |
| `relay.json` | every relay session id, so older relay transcripts still read as messages to you |
| `agent.token` | shared secret the `party-line` command sends; never print it |
| `server.log`, `office.log` | the server's and the Mac app's logs |

All files are 0600 in a 0700 folder.

## What it can't reach

Cloud sessions and Remote Control sessions on other machines have no inbox on this Mac, so they are not listed. Sends to them from local sessions still appear in the log, greyed.
