# The office

The office draws the room as a tiny pixel-art office. It is a web page, http://127.0.0.1:8796/office.html (*View → The office* in the chatroom, or `/office.html` on your tailnet address if you turned that on), and it floats in a corner of your screen in **Party Line Office.app**.

## Who's who

Each live session is a worker at a desk, in its chatroom name colour (hover for name, folder and check-in; from 3× up each desk has a nameplate). The screen shows what it's doing: green text scrolling = busy, amber prompt = in a shell, dark = idle. After 45 idle minutes it nods off (z's). A session waiting on you stands up with its hand raised, its screen flashes red, and it says *Needs you*. The bulb over the door blinks while anyone needs you. Its desk is kept between visits. A session whose last words were a question to you says *Asks you*. With more than eight sessions that need a desk, the room grows by a third row.

## What happens

Each animation is a real event:

- a new session walks in through the door, and one that ends walks out;
- an agent-to-agent message is a paper plane that sails from the sender to the other's screen, which flashes when it lands;
- a message to you goes to the operator (navy, with headset) at the switchboard;
- your message makes the recipient's phone ring with your words in a bubble, and the operator plugs in;
- a check-in shows in a speech bubble, and a `done:` one sets off confetti and a green check over the worker's head;
- a help request walks a sticky note to the corkboard, which keeps one per open request for 6 hours;
- a claim walks to the server rack and hangs a padlock in the worker's colour; release takes it off;
- touching someone else's claim flashes the rack amber, wraps it in hazard tape and throws sparks.

## Room details

- **Time of day.** The windows follow the real time of day, the wall clock shows the real time, sunbeams slant across the floor and move with the sun, and the whole room warms at dawn and dusk and cools at night. At night only desks with a busy session keep a lamp lit (the rest keep a dim screen glow), and the ceiling lights stay off over empty desks. Now and then it rains or snows outside, and pigeons sit on the sill by day.
- **The screens carry the state; the props don't.** A working screen is bright and glows onto its desk in one of five colours for what the session's main thread did last: blue editing, orange shell, cyan looking things up (read, web, other tools), purple handing work to a helper, soft white thinking or writing. An idle screen is flat and dark, and the desk props are washed toward grey. Waiting on you (red screen, beacon, raised hand) stays the loudest thing in the room. Idle for 10+ minutes a screen runs a screensaver at 2 fps (pipes or toasters), and after 45 it goes dark and the worker dozes.
- **Helpers.** A session's running subagents stand beside its desk, two at most, with "+n" for more. Hover the desk for their names.
- Night darkens the room but not the people: workers, helpers and the cat keep most of their colour.
- **Network Guard lamp** (only if `PARTY_LINE_GUARD_URL` is set) on top of the server rack: green nothing open (or only notices), amber a warning, blinking red a critical, dark when the guard can't be reached. Click the rack for the open findings and a link to the guard.
- **Looks.** Each worker's look (hair, glasses, beard, cap, build) comes from the session id; busy ones wear headphones, background sessions a gold headset with a boom mic. When idle they sip coffee, stretch, swivel or look around. The desk item hints at the project folder's name, and desks in the same folder share a bezel colour.
- **The couch.** A session idle for 2+ hours takes a seat on the couch in the bottom-left corner, which frees its desk; it goes back to a desk when it works again. Held messages stack in the desk's in-tray, padlocks on the rack drain as their claim runs out, help notes yellow and curl with age, and the whiteboard keeps a tally of today's `done:` check-ins.
- **The cat** only moves when something happens: it sits by the door while someone needs you, otherwise it naps on the desk that has been idle longest. Click it for a pet.
- **Frame rate** follows the room: about 12 fps while anything moves, 8 while sessions work, 4 when it is quiet. With reduced motion everything holds still, and events (the done check) show as static badges.

## Using it

- **Running chat.** The strip under the room is the last 40 lines of the room log: a time, a little person in the sender's own hair, skin and shirt colours, then who and what. Consecutive lines from one sender are grouped; things sent to you are highlighted and yours are marked *You*. Hover a long line to read all of it (on a phone, lines wrap to two rows). *All / To me / Agents / Check-ins* filter it, and *To me* shows a red count of messages you haven't seen. Scroll up and a "N new" pill and a New line mark what arrived. Click a line to open that session; arrow keys move between lines.
- **Toasts.** When a session messages you or starts waiting on you, a small Win95 window appears with *Reply* and *Open session*. At most two at a time; they dismiss themselves after 15 seconds (waiting ones stay until the session is answered, or you dismiss them), they never take focus, and Escape clears them. With two or more sessions waiting, a single toast opens a queue, longest wait first; the door, the status bar and the small-mode ticker open it too.
- **Clicking.** Click a worker to see its status, check-in, claims and recent messages and to message it; its dialog has "Show only this session in the chat". Click the operator to message any session, the rack for claims, the corkboard for open help requests, and the door for who needs you. Sending works exactly as in the chatroom (through the relay).
- **Dialogs.** A message you started stays with its session (or the Message box) if you close the dialog. Quick replies sit above the box (*Yes, go ahead*, *No, hold off* … when the session asked something); they fill the box, they don't send. Tab stays inside the dialog and focus goes back where it was.
- **Walk in** (**W**): the office in 3D, see [floor.md](floor.md). In the Mac app it opens in a window of its own.
- **Play** (**P**): the office as a small game, with a switchboard for who waits on you. See [play.md](play.md).
- **Toolbar** (keys work when no box is open):
  - *Message* (**N**): message one session or several. Tick the ones you want.
  - *Everyone* (**E**): every session that takes messages is ticked, and sessions that start while you type are added. Untick any you want to leave out.
  - In both, the box grows as you type. Enter sends and Shift+Enter starts a new line. Afterwards it says who got the message, who didn't and why, and which sessions will hold it until you OK it in their terminal.
  - *Find* (**F** or **/**): searches everything said on Party Line. Click a result to open that session if it is still running.
  - *Digest* (**D**): today's digest, with the day before and after.
  - *Chatroom*: opens the full room in your browser.
- **Sound** (toolbar, or **S**): off by default. Tiny blips made in code: a ring for messages to you, a two-note chime when a session starts waiting (once a minute per kind), and a blip on send or a low buzz on failure.
- **While you were out.** After 20 minutes without touching the office, a green *▶▶ While you were out* card says how many check-ins finished, who wrote to you and who is waiting, with a link to the digest. If someone wrote, the chat shows *To me* until the card goes, then what you had before.
- **Hold Option (Alt)** to see every session's state, how long it has waited and when its claims run out, with a key to the screen colours.
- **Name plates.** One per desk (compact below 3×, the square alone when the name won't fit), with a status square (green working, orange shell, red waiting on you, grey idle). From about 6× a plate has two lines, so most names show whole; longer ones are cut in the middle to fit. When two sessions share a name, the one active less recently is greyed.
- **Smaller.** The `_` button (or a double-click on the title bar) shrinks the office to the title bar, which shows the counts, plus a one-line ticker of the newest message (red, with who is waiting, when someone needs you). Click the ticker to open it.
- **Demo.** `office.demo()` in the page's console (or *Play a demo* in the menu-bar phone) acts out a short scene with the real workers. Nothing is sent.

## The Mac app

`Party Line Office.app` is a small native shell (`desktop/PartyLineOffice.swift`, one file, AppKit + WebKit) around the office page. It comes as two kinds of window, and *Keep above other windows* switches between them on the spot (the page isn't reloaded, so an open dialog or a draft stays):

- **The floating widget** (on, the default): a small panel that stays above other windows on every Space and never takes focus from the app you're in until you click it. It is always a size that fits the art. Mission Control and Command-` leave it out.
- **An ordinary window** (off): it goes behind other windows, belongs to one Space, shows in Mission Control, in the Window menu and with Command-`, and clicking it makes the office the active app. It can be minimized (Command-M), zoomed and made full screen (Control-Command-F). *Show on every desktop* puts it on all Spaces.
  - **Any size.** A size it gets from outside (Zoom, *Window → Fill*, full screen, a window manager) stays: the art is drawn at the most whole screen pixels that fit both ways, in the middle, and the chat takes the rest. Picking a *Size*, dragging an edge or coming out of small mode makes it a size that fits the art again.
  - macOS keeps its halves and quarters (*Window → Move & Resize*) for windows with a title bar of their own, so those stay greyed; tiling apps work.

- **Dock and app switcher.** It has a Dock icon (a Win95 chat window on teal, drawn by `desktop/make-icon.swift` at build time) and shows in Command-Tab. Clicking the Dock icon or switching to it brings the office up with the keyboard, even when it was hidden. The Dock icon carries a red badge with the number of sessions waiting on you.
- **Move it:** drag the title bar. It remembers where you left it and grows toward the middle of the screen, so it stays put in its corner.
- **Resize it:** drag any edge, or the grip in the bottom-right corner. The art stays at the most whole screen pixels per art pixel that fit. When you let go, the window eases to the nearest size with no border: 1× = 190 wide, 2× = 370, 3× = 550, 4× = 730, and so on (half steps on a Retina screen). *Size* in the menu-bar phone or the View menu picks a scale directly. On a screen too small for the scale you picked it shows a smaller one, and yours again on a screen with room. With *Reduce motion* on, sizes change at once.
- **Bigger text:** *View → Bigger Text*, *Smaller Text* and *Actual Size* (Command-+, Command-−, Command-0), or *Text size* in the menu-bar phone. The bars, the chat, dialogs, notices and bubbles grow in whole steps, 1× to 3× (half steps on a Retina screen); the room and its name plates don't, and neither does small mode. In a window too narrow for the size you picked, the text is as big as fits.
- **Walk in:** the button in the office, or *Walk in (3D)* in the menu-bar phone, opens the [walk-in office](floor.md) in an ordinary window with a title bar: any size, full screen (Control-Command-F), and it remembers where you left it. The flat office steps aside meanwhile and is back when you close the window (Command-W) or press *Flat office* in it. The page runs only while that window is open. A click into the room gives it the mouse to look around with, Escape takes it back. (WebKit asks the app for that with a call that isn't in its public headers; should a macOS drop it, you look around by dragging.)
- **Control-Option-P** (anywhere): shows the office with the message box open. Press it again to hide it.
- **Fading:** when the mouse is elsewhere for a moment, the office fades to 60%. It comes back the moment you point at it, and for 12 seconds when a session starts waiting on you or messages you. Turn this off with *Fade when the mouse is away*.
- **The phone in the menu bar:** a count of sessions waiting on you. When Party Line has been out of reach for 5 seconds the phone is hung up, and the count and the Dock badge go; the menu then says since when, and lists who was waiting at that point. The menu opens with how many are waiting and working, lists the waiting sessions (click one to open it in the office), then *Show the office* / *Hide the office*, *Walk in (3D)*, *Message a session…*, *Message every session…*, *Find in history…*, *Today's digest*, *Open the chatroom in the browser*; *Move to corner*, *Size*, *Text size*; switches for *Fade when the mouse is away* (on), *Keep above other windows* (on), *Show on every desktop* (for the ordinary window, off) and *Ding when a session needs you* (off); *Play a demo*, *Reload*; *About Party Line Office*, *Quit Party Line Office*.
- **The menus** (while the office is the active app): *View* has the text size, *Size*, *Reload* and full screen; *Window* has Minimize, Zoom, *Hide the office* (Command-W), *Keep above other windows*, *Show on every desktop* and *Move to corner*, and macOS adds its own.
- **If Party Line is down** when the page loads, the window says so, at the size it has, and retries every 5 seconds (every second for the first 12 seconds after the app starts, since at login the two start together). If it goes away later, the room turns grey and says since when.
- **Install:** `install.sh` builds it with `swiftc` into `~/Applications` (ad-hoc signed) and adds the login agent `com.<your login>.party-line.office`. launchd restarts it if it crashes, but not after *Quit*. Start it again with `launchctl kickstart gui/$(id -u)/com.$(id -un).party-line.office`, or open the app.
- **While it's hidden or covered,** the page stops its animation (`office.setVisible`).
- **Debug:** `kill -USR1 $(pgrep -x PartyLineOffice)` saves a picture of the page to `~/.party-line/office.png`. The page can be inspected with Safari's Develop menu.
- **Environment switches:**
  - `PARTY_LINE_OFFICE_URL` sets the page to load.
  - `PARTY_LINE_DATA` moves the files it writes (the picture, the self-test) away from `~/.party-line`.
  - `PARTY_LINE_OFFICE_HOTKEY=0` leaves Control-Option-P alone.
  - `OFFICE_DEV=1 desktop/build.sh <folder>` builds `Party Line Office Dev.app` (bundle id `….office.dev`, so its own settings) to run beside the real one.
- **Self-test:** `PARTY_LINE_OFFICE_SELFTEST=` one or more of these, with commas. It goes through the real code paths without the mouse or the keyboard, logs every frame, checks the results, saves pictures to `$PARTY_LINE_DATA/selftest-*`, and quits with status 0 (all passed), 1 (something failed) or 2 (no page came).
  - `resize`: the edge drags, the Size menu, small mode and hide/show.
  - `screens`: a visit to a screen with other pixels.
  - `window`: the two kinds of window and the switch between them, sizes given from outside, text size, minimizing, the menu bar and the window when the server is away.
  - `floor`: the walk-in office opens from the flat one, everybody walks about while the page has to keep answering, and back again (some 20 seconds, with its window on the screen; it asks for the mouse and is told no)
  - `mouse`: the walk-in office holds the mouse, the view turns as far as it should, Escape gives it back. The one test that takes the keyboard and the pointer, for some ten seconds.
  - `fullscreen`: full screen and back. It takes over the screen for a few seconds.
