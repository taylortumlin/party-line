# Play: running the office

*Play* in the office's toolbar (key **P**) turns the room into a small game. You run the place. Every coin is work that really happened, there is no clock to beat, nothing is lost by staying away, and yes and no are worth the same.

## A day

*Today at the office* shows three lamps, and each one is a button:

- **Calls.** The switchboard. A call is a session whose last words were a question to you, or one with a prompt open in its own window. For a question, drag the plug to *Yes*, *No*, *You decide* or *Tell me more* (or tap the answer), read what will be sent, and press *Connect*. Nothing goes out before that. The answer names the question it belongs to, and *Yes* says "go ahead" only when the session asked whether it may. A *Yes* or *You decide* from here says itself that it counts for ordinary work only: for deleting, money, keys, access or anything public, the session is told to ask you in its own window. *Own words…* opens the normal message box; *Put aside* stops the ringing until the session asks something new. A prompt can't be answered by a message (see README, Security model), so the switchboard links to the session instead.
- **Finished.** The `done:` check-ins of the last two days, one card at a time, twelve at most. Stamp a card as seen, or ask its session about it. The whiteboard opens the pile, too.
- **Plants.** Click them. After two dry days they turn brown.

*Close the day* pays 10 coins for each lamp that is green, once a day. You can close with lamps still amber.

## Coins, levels, stars

| What happened | Coins |
|---|---|
| a session checks in with `done: …` | 10 |
| a session answers another's help request | 10 |
| you write to a session (once a day for each) | 5 |
| you stamp a finished card | 2 |
| a green lamp when you close the day | 10 |

The office's level follows everything ever earned, so shopping never lowers it. Each session gets a rank and up to four stars on its desk for what it finished and whom it helped, and whoever did the most today wears the crown. The shop sells things for the room; they are drawn in `static/play.js`.

What was earned is counted from `posts.jsonl` and `sent.jsonl` at every start. Only your own moves are kept, in `game.json` in the data folder, and with them the cards of what you handed out. Delete it to start the shop, the stamps, the closed days and the cards over.

## The job board

Set `PARTY_LINE_JOBS` to a program of yours and *Play* gets a *Jobs* button. Party Line runs the program every five minutes, without arguments or a shell, and reads a JSON list from its output:

```json
[{"id": "API-31", "title": "Old keys still work", "app": "Gateway", "state": "open",
  "url": "https://…", "why": "A customer noticed it.", "say": "Please take on API-31 …"}]
```

Only `id` and `title` are required. `state` is `yours` (only you can do it: a click opens `url`) or `open` (you can hand it to a session: that fills the message box with `say`, and you send it; a line is added that this hands over the work and is no yes to deleting, money, keys, access or anything public). A program that fails or takes more than 50 seconds leaves the last list up.

Two more states don't show on the board and only help to follow a job: `doing` (somebody has begun) and `done` (finished lately).

## What you handed out

A job you give to somebody is followed until it is finished: on the green board in the [walk-in office](floor.md), and at the top of *Jobs* here. A card says who has it and one of these:

![The green board with five cards, and one of them open: handed over, read, finished](screenshots/handed-out.png)

| On the card | What Party Line knows |
|---|---|
| not read yet | the message is delivered, and the session hasn't taken it in |
| at work | it was read, and the session is working |
| waits for you | the session has a question or an open prompt |
| reported back, has stopped | it was read, and the session is idle. What it said last stands on the card |
| has left | the session has ended |
| finished | a `done:` check-in names the job, or the jobs program says `done` |

Only the last one says that the job itself is finished. "At work" means that the session is working, perhaps on something it had begun before. The message that hands a job over asks for a check-in with the job's name, so that its end is noticed.

Stamping the finished folder takes its card down. You can take down any card yourself; nobody hears of it. Cards go by themselves two days after the end, and after two weeks in any case. Before a job goes to a second session, you see who has it already.

## Inside another app's page

`PARTY_LINE_FRAME=https://app.example.com ./install.sh` lets that one site show the office in a frame. The page still comes straight from this Mac to your own device, with the same access rules as ever: the other app's server never sees the room and can't send into it. `office.html#play`, `#call`, `#pile`, `#shop` and `#jobs` open that part directly.

Inside a frame, *Connect* works only while the browser says that nothing covers the button (Chrome and its relatives can tell, Safari can't).

Inside the frame the page tells the surrounding page a few numbers, never any text: `{type: "party-line", calls, finished, live, working, coins, level}` with `postMessage`, to that origin only.
