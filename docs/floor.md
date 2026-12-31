# The floor: the office on your own feet

http://127.0.0.1:8796/floor.html, or *Walk in* (**W**) in the flat office; the Mac app opens it in a window of its own (*Walk in (3D)* in the menu-bar phone, too). The same room, the same people and the same game as in [play.md](play.md), seen with your own eyes. You are the boss, and you begin behind your desk.

![Three sessions wait in front of the boss's desk](screenshots/floor.png)

| | Keyboard and mouse | Phone |
|---|---|---|
| Walk | **W A S D** or the arrows, **Shift** to hurry | left thumb |
| Look | the mouse (after a click into the room), or drag | right thumb |
| Use what you look at | **E** or a click | the round button |
| Put down what you carry | **Q** | *Put down* |
| Free the mouse | **Esc** | |
| Sound on or off | **M** | the speaker at the top |

## Work moves by hand

- **Whoever wants you comes to your desk** and waits in front of it, three at most; the others put a hand up at their own desk, where a lamp glows. It is a question, or a prompt in that session's own window. The arrow at the top says where they are. As everywhere, a prompt can only be answered in its own window, and a *Yes* counts for ordinary work.
- **Jobs** hang on the board in the west ([PARTY_LINE_JOBS](play.md#the-job-board)). Take one down, carry the folder to somebody and put it on the desk. You see the words before they go out.
- **What you handed out** hangs on the green board beside it, one card for each job: who has it, whether it was read, and whether it is finished. The lamp on the card is green while they are at work, red when they wait for you, blue when they reported back or stopped, orange when they have left. Use a card to read what they said last, ask how far they are, or look at their screen. *Take it back…* tells them to stop and puts the folder in your hands again; when somebody has left with the job half done, just take the folder, and the next one hears what the first one said last. The folder also lies on their desk until the job is finished. To follow any other message, tick *Follow it* when you write it. See [play.md](play.md#what-you-handed-out).
- **Finished work** lies as a green folder on the desk of whoever did it, or in your tray when that person has left. Read it, carry it to your desk, stamp it.
- **Look over somebody's shoulder:** walk behind a desk and use the screen (or *Look at the screen* while you talk). You see their last steps in words, an ✗ where one ended with an error, and what they said last, and it keeps up while you look. They don't notice and work on.
- **The tally** on the wall beside the job board counts what got finished today; use it for the list.
- **A meeting** puts two to six people on one job. Go through the doorway in the east, with a folder or without, and use the table. The first one you tick leads. The invitation asks them to split the work, to say on the board who does what, and to write to each other directly; you read and change it before it goes out. While the meeting lasts they sit in the room, and the screen there shows what they say. *End the meeting* sends nothing.
- **The phone** on your desk rings through to the first who waits, the **megaphone** reaches everybody, the **catalogue** is the shop, the **light switch** by the door closes the day.
- Coffee, high fives, *Good work!* and the cat are for the mood. They stay in the room and send nothing.

## The server room

Set `PARTY_LINE_RACKS` to a status page of [Uptime Kuma](https://github.com/louislam/uptime-kuma), or of anything that answers like one, and the room behind the grey door fills with racks: `PARTY_LINE_RACKS=http://<host>:3001/api/status-page/<name> ./install.sh`. Each group of the page is a rack, each service a slot, twelve to a rack and ten racks at most. Party Line reads the page once a minute and does nothing else with it.

The status page is all the room knows. A green slot means that the page got an answer from that service, not that the app behind it does everything right.

When something is down, its slot and the room turn red, and your round leads you there. Use the rack for the list, and *Send them…* asks somebody to have a look: to read first, and to tell you what they would do. The console in the middle says which systems the sessions have reserved.

## Your round

*Start your round* leads you from one thing to the next with the arrow at the top: whoever wants a word, then what is down in the server room, then cards on the green board that need a look (somebody stopped, left or finished), then finished folders, then the plants. Then it is over and says so. *Just walk in* leaves you alone. When half an hour or more has passed, the first window also says what got finished since you were last here.

People look the same here and in the flat office. They walk in through the door, type while they work (the colour of the screen says at what), sleep when they have been idle for long, and move to the couch after two hours. When one writes to another, they get up, walk over and say it; if they can't, the message flies across the room as a paper plane. A session's running subagents stand beside its desk, three at most, smaller than the rest.

## Sound

Your steps, keys near somebody at work, a voice without words when somebody speaks, the door, two rings of the phone when somebody new wants you, two low tones when a service goes down, and fans in the server room. What is far is quiet, and what is to your left comes from the left. Everything is made in code, nothing is loaded. It plays only while the page is in front, and the choice (**M**) is kept.

## For whoever works on it

Looking about counts every movement of the mouse, also those that WebKit (Safari and the Mac app) keeps back: it sends one event for each picture with only the last bit of the way in it, and the others in `getCoalescedEvents()`. Without them the view turned half as far as the hand. `PARTY_LINE_OFFICE_SELFTEST=mouse` checks it in the Mac app; it holds the mouse for some seconds.

What stands on a screen comes from `GET /api/screen?sid=…`, out of the end of the session's transcript. Commands, file contents and results never leave the server, because they can hold a password: a step is told by its own description, a file's name, a web page's host, or the name of a program from a fixed list (`step_words` in `server.py`). `static/sound.js` makes the sounds; `floor.SND.played` counts them.


`static/world.js` is the 3D part: coloured boxes, up to ten lights, WebGL 1, no library, drawn small and scaled up. `static/floor.js` is the room and everything in it. `static/rules.js` holds what an answer, a job and an invitation may say, for both offices. Who sits in the meeting stands in `game.json`, so a phone and the Mac show the same room. In the page's console, `floor.stand(x, z, yaw)`, `floor.face(x, y, z)`, `floor.use()` and `floor.things()` move you about; `?hr=22` sets the hour, `?nolock` leaves the mouse free, `?px=2` sets the size of a pixel.

The page draws 60 pictures a second at most while you walk or look about, 30 while others move, about 8 when all is quiet, and none while it is hidden, so an open page doesn't keep the computer busy. With reduced motion nobody bobs, and people appear at their desks instead of walking there. If the computer takes the graphics away (after a sleep, say), the page begins again once they are back.
