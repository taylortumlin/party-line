/* Party Line office: the room drawn as a little pixel office.
   Each live Claude Code session is a worker at a desk, and acts out what it does in Party Line:
   busy sessions type, idle ones lean back (and doze after 45 minutes), a session waiting on you
   stands with its hand up, a message to another session is walked over as a memo, your messages
   come through the operator (the relay) and ring the desk phone, a claim puts a padlock on the
   server rack, a help request goes up on the corkboard, new sessions come in through the door and
   finished ones leave by it. Same data as the chatroom (/api/poll); who you are, and which optional
   parts are set up, come from /api/config.
   The scene is drawn at 180x112 and scaled by whole pixels; bubbles and tooltips are HTML on top. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const NATIVE = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.office;
  const native = m => { if (NATIVE) { try { NATIVE.postMessage(m); } catch (e) { /* the shell went away */ } } };
  if (NATIVE) document.documentElement.classList.add('native');
  let TOKEN = (document.querySelector('meta[name="party-token"]') || {}).content || '';
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches, MOTION = !REDUCED;
  const now = () => Date.now();

  // ------------------------------------------------------------------ geometry (logical pixels)
  // The room grows by a third row of desks when more than 8 sessions need one, so H is not a constant (setRoom).
  const W = 180, H2 = 112, H3 = 141, AISLE = 82;
  let H = H2;
  const DESK_X = [46, 74, 102, 130], DESK_W = 22;
  const ROWS = [{ top: 61, bottom: 71, seat: 66 }, { top: 90, bottom: 100, seat: 95 }, { top: 119, bottom: 129, seat: 124 }];
  const SLOTS = [];
  for (let r = 0; r < 2; r++) for (const x of DESK_X) SLOTS.push({ x, r });
  const DOOR = { x: 3, w: 14, top: 27, bottom: 58 };
  const DOOR_SPOT = { x: 10, y: 60 };
  const OP_SEAT = { x: 39, y: 95 }, OP_VISIT = { x: 44, y: AISLE };
  const RACK = { x: 157, w: 19, top: 20, bottom: 60 }, RACK_VISIT = { x: 166, y: 66 };
  const BOARD = { x: 21, y: 10, w: 24, h: 17 }, BOARD_VISIT = { x: 33, y: 64 };
  const WINS = [{ x: 52, y: 8, w: 30, h: 28 }, { x: 98, y: 8, w: 30, h: 28 }];
  const OVERFLOW = [[152, 109], [160, 111], [144, 111], [168, 110], [136, 110], [176, 110]];
  const HITS = { op: [17, 75, 28, 25], rack: [151, 19, 26, 42], board: [19, 8, 28, 21], door: [1, 19, 18, 40] };
  // The lounge: a couch in the bottom-left corner, under the operator's desk where sessions idle for 2+ hours go to relax, freeing their desk.
  // People sit with only head and shoulders showing above the seat cushion (rows 101-107), so it fits in 11px.
  const COUCH = { x: 10, w: 34, back: 101, front: 108 }, COUCH_GAP = 8, LOUNGE_MIN = 120;
  const COUCH_SEATS = [{ x: 18, y: 108 }, { x: 27, y: 108 }, { x: 36, y: 108 }];
  const WHITEBOARD = { x: 131, y: 26, w: 19, h: 17 };
  const COFFEE = { x: 158, y: 88 };
  const PLANTS = [{ x: 25, y: 58 }, { x: 91, y: 58 }, { x: 134, y: 58 }];

  const C = {
    ceil: '#3b3833', tube: '#fffbe6', tubeDay: '#e9e4d2',
    wall: '#cbc2a8', wallDot: '#c3b99d', base: '#7d745f', baseHi: '#958b72',
    carpet: '#25706b', carpet2: '#2a7a74', carpet3: '#22665f',
    frame: '#efeadb', sill: '#e2dccb', sillLo: '#a79f86',
    deskTop: '#b48c5c', desk: '#8f6b45', deskLo: '#6e5034',
    crt: '#d9d2bd', crtLo: '#a9a28c', key: '#ece7d8',
    pants: '#2f3140', shoes: '#191919', eye: '#1b1b1b',
    phos: '#7cf0a8', phosBg: '#0c2a1d', amber: '#ffb000', alarm: '#e23b2e',
    rack: '#26272c', rackHi: '#3d3f47', unit: '#33353c', led: '#4dff7a', ledOff: '#1f5130',
    door: '#8a5a3a', doorLo: '#6b4429', knob: '#e6c35c',
    cork: '#b98a52', corkDot: '#a87a45', sticky: '#f7e36b', stickyLo: '#c9b24a',
    rug: '#8c4a3a', rugHi: '#a65e48', rugEdge: '#d6b36e', couch: '#6f3d3b', couchHi: '#8f5450', couchLo: '#4c2928',
  };
  const PANTS = ['#2f3140', '#3a3f55', '#4a3b32', '#2d3b36', '#44444c'];
  const REDUCED_T = 0.25;   // the clock reduced-motion draws at: every animation frozen on one calm frame
  const SKIN = ['#f3cfa6', '#e5b887', '#c98e5c', '#9a643c', '#6e4527', '#fde0c4'];
  const HAIR = ['#2a1b0f', '#4b2e1a', '#8a4b22', '#c99a4f', '#141414', '#6f6a66', '#a33b20'];
  // Shirt colours are the chatroom's name colours, so a worker matches its name in Party Line.
  const PALETTE = ['#b3001b', '#087a2a', '#1f4fa3', '#8a4b00', '#7b1fa2', '#00727a', '#a1196d',
    '#5e6600', '#4b3aa8', '#006d8f', '#6d4c41', '#455a64'];

  const BODY = [
    '.hhhhh.',
    '.hssss.',
    '.seses.',
    '.sssss.',
    '..sss..',
    'ccccccc',
    'ccccccc',
    'cdcccdc',
    's.ccc.s',
    '..ppp..',
    '..p.p..',
    '..p.p..',
    '..k.k..',
  ];
  const WALK = ['..p.p..', '.p...p.', '.k...k.'];
  const ZED = ['xxxx', '...x', '..x.', '.x..', 'xxxx'];

  function fnv(s) {
    let h = 0x811c9dc5;
    for (const c of s || '') { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
    return h;
  }
  function hash(n) {
    n = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
    n ^= n >>> 13; n = Math.imul(n, 0xc2b2ae35) >>> 0;
    return (n ^ (n >>> 16)) >>> 0;
  }
  const baseName = label => (label || '').replace(/ \[\d+\]$/, '');
  const liveColor = new Map();
  function assignColors(sessions) {   // same rule as the chatroom: unique colours, each near its hash slot
    liveColor.clear();
    const used = new Set();
    for (const n of [...new Set(sessions.map(s => baseName(s.label)))].sort()) {
      let i = fnv(n) % PALETTE.length;
      for (let k = 0; k < PALETTE.length && used.has(i); k++) i = (i + 1) % PALETTE.length;
      used.add(i);
      liveColor.set(n, PALETTE[i]);
    }
  }
  // The room's owner (you). ME stands for you in chat lines, so a session that happens to share your
  // name is never shown as "you"; CFG.owner is your name as /api/config gives it ("You" until then,
  // or if the server is too old to say). CFG.guard: whether a Network Guard is set up.
  const ME = '\u0000you';
  const CFG = { owner: 'You', guard: null, loaded: false, tries: 0, busy: false };
  const nameText = (label, lead) => label === ME ? (lead ? 'You' : 'you') : (label || '?');
  const ownerWho = () => CFG.owner + ':';   // the owner's own words in a bubble: "Alex: How is it going?"
  const toOwnerWho = () => 'To ' + (CFG.owner === 'You' ? 'you' : CFG.owner) + ':';
  function colorFor(label) {
    if (label === ME) return '#000080';
    const n = baseName(label);
    return liveColor.get(n) || PALETTE[fnv(n) % PALETTE.length];
  }
  function mix(a, b, f) {
    const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    const x = p(a), y = p(b);
    return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * f).toString(16).padStart(2, '0')).join('');
  }

  // ------------------------------------------------------------------ state
  // waiting on you: the session's own status, or its place in the queue (the two can be a poll apart)
  const isWaiting = w => !!w && (w.status === 'waiting' || S.needs.some(n => n.sid === w.sid));
  const S = {
    rev: 0, loaded: false, sessions: [], needs: [], asks: [], relay: null, events: new Map(), seen: new Set(),
    spoken: new Set(), ok: false, failSince: 0, okAt: 0, lost: false,
    boot: '', version: '', newVersion: '', resync: null,   // the server's run and version (see tick)
    doorUntil: 0, opUntil: 0, rackFlash: 0, dlg: null, sending: false,
  };
  const workers = new Map();
  const OPW = { sid: 'op', label: 'Party Line (operator)', x: OP_SEAT.x, y: OP_SEAT.y, atSeat: true, path: [],
    bubble: null, hair: '#3a2416', skin: '#e5b887', shirt: '#1d3a8f', shirtLo: '#14296a', kind: 'bg', seed: 7 };

  const SEAT_KEY = 'plOffice.seats';
  let seats = {};
  try { seats = JSON.parse(localStorage.getItem(SEAT_KEY) || '{}') || {}; } catch (e) { seats = {}; }
  const saveSeats = () => { try { localStorage.setItem(SEAT_KEY, JSON.stringify(seats)); } catch (e) { /* private mode */ } };

  function takeSlot(sid) {
    const used = new Set([...workers.values()].filter(w => w.sid !== sid && w.slot >= 0).map(w => w.slot));
    const want = seats[sid];
    let slot = (Number.isInteger(want) && want >= 0 && want < SLOTS.length && !used.has(want)) ? want : -1;
    if (slot < 0) {
      const taken = new Set(Object.entries(seats).filter(([k]) => k !== sid).map(([, v]) => v));
      for (let i = 0; i < SLOTS.length && slot < 0; i++) if (!used.has(i) && !taken.has(i)) slot = i;
      for (let i = 0; i < SLOTS.length && slot < 0; i++) if (!used.has(i)) slot = i;
    }
    if (slot >= 0) { seats[sid] = slot; saveSeats(); }
    return slot;
  }
  function seatOf(w) {
    if (w.couch >= 0) return { x: COUCH_SEATS[w.couch].x, y: COUCH_SEATS[w.couch].y, gap: COUCH_GAP };
    if (w.slot >= 0) {
      const s = SLOTS[w.slot];
      return { x: s.x + 15, y: ROWS[s.r].seat, gap: s.x + 25 };
    }
    const others = [...workers.values()].filter(o => o.slot < 0 && !o.leaving);
    const [x, y] = OVERFLOW[Math.max(0, others.indexOf(w)) % OVERFLOW.length];
    return { x, y: y + H - H2 };
  }
  function makeWorker(s) {
    const h = fnv(s.sid);
    return {
      sid: s.sid, seed: h, slot: takeSlot(s.sid), x: DOOR_SPOT.x, y: DOOR_SPOT.y, path: [], step: 0,
      queue: [], task: null, atSeat: false, leaving: false, carry: false, bubble: null,
      skin: SKIN[h % SKIN.length], hair: HAIR[(h >>> 8) % HAIR.length],
      flashUntil: 0, ringUntil: 0, couch: -1, coat: false,
      // a stable look per session, from the id hash
      style: (h >>> 14) % 7, glasses: (h >>> 20) % 10 < 3, beard: (h >>> 24) % 7 === 0, pants: PANTS[(h >>> 4) % PANTS.length],
    };
  }
  function sit(w) {
    const p = seatOf(w); w.x = p.x; w.y = p.y; w.path = []; w.atSeat = true;
    if (w.coat) { w.coat = false; if (S.loaded) fx('puff', { x: p.x, y: p.y - 6 }); }   // the coat comes off at the desk
  }

  // ------------------------------------------------------------------ movement
  function route(w, dest) {
    const pts = [];
    if (w.fromCouch) { pts.push([COUCH_GAP, w.y]); w.fromCouch = false; }
    else if (w.atSeat && w.couch >= 0) pts.push([COUCH_GAP, w.y]);
    else if (w.atSeat && w.slot >= 0) pts.push([seatOf(w).gap, w.y]);   // step out between the desks
    const sx = pts.length ? pts[pts.length - 1][0] : w.x;
    pts.push([sx, AISLE]);
    const gx = dest.gap != null ? dest.gap : dest.x;
    pts.push([gx, AISLE], [gx, dest.y]);
    if (dest.gap != null) pts.push([dest.x, dest.y]);
    w.path = pts;
    w.atSeat = false;
  }
  function step(w, dt) {
    let left = 24 * dt;
    while (left > 0 && w.path.length) {
      const [tx, ty] = w.path[0];
      const dx = tx - w.x, dy = ty - w.y, d = Math.hypot(dx, dy);
      if (d <= left) { w.x = tx; w.y = ty; w.path.shift(); left -= d; w.step += d; }
      else { w.x += dx / d * left; w.y += dy / d * left; w.step += left; left = 0; }
    }
  }
  function start(w, t) {
    if (t.k === 'do') { t.fn(); return; }
    w.task = t;
    if (t.k === 'wait') t.until = now() + t.ms;
    else if (t.k === 'go') route(w, t.dest());
    else if (t.k === 'home') route(w, seatOf(w));
    else if (t.k === 'out') { route(w, DOOR_SPOT); }
    if (REDUCED && w.path.length) { const [x, y] = w.path[w.path.length - 1]; w.x = x; w.y = y; w.path = []; }
  }
  function update(dt) {
    const n = now();
    for (const w of [...workers.values()]) {
      if (w.path.length) step(w, dt);
      if (w.task && !w.path.length) {
        const k = w.task.k;
        if (k === 'wait') { if (n >= w.task.until) w.task = null; }
        else if (k === 'home') { sit(w); w.task = null; }
        else if (k === 'out') { S.doorUntil = n + 900; fx('puff', { x: DOOR_SPOT.x, y: DOOR_SPOT.y - 6 }); workers.delete(w.sid); delete seats[w.sid]; saveSeats(); continue; }
        else w.task = null;
      }
      while (!w.task && !w.path.length && w.queue.length) start(w, w.queue.shift());
      if (w.task && w.task.k === 'out' && w.path.length && w.x < 26) S.doorUntil = Math.max(S.doorUntil, n + 700);   // the door swings as they near it
      if (w.leaving && !w.task && !w.queue.length) {
        if (w.atSeat && !REDUCED) w.queue.push({ k: 'do', fn: () => { w.coat = true; fx('puff', { x: w.x, y: w.y - 6 }); } }, { k: 'wait', ms: 450 }, { k: 'out' });   // coat on, then out
        else w.queue.push({ k: 'out' });
      }
      if (!w.leaving && !w.task && !w.queue.length && !w.path.length && !w.atSeat) w.queue.push({ k: 'home' });
    }
  }
  function errand(w, dest, at) {
    if (REDUCED || w.leaving || w.queue.length > 4) { if (at) at(); return; }
    w.queue.push(
      { k: 'do', fn: () => { w.carry = true; } }, { k: 'go', dest }, { k: 'wait', ms: 900 },
      { k: 'do', fn: () => { w.carry = false; if (at) at(); } }, { k: 'wait', ms: 300 }, { k: 'home' });
  }
  function visitSpot(target) {
    if (target.slot >= 0) return { x: SLOTS[target.slot].x + 6, y: AISLE };
    return { x: target.x - 8, y: target.y };
  }

  // ------------------------------------------------------------------ drawing
  // Three cached layers, all 180x112: bg (the room, rebuilt each minute), shade (the time-of-day tint with
  // pools of light cut out of it, rebuilt only when the lighting changes) and the live canvas on top.
  const cv = $('cv'), ctx = cv.getContext('2d');
  const mkCanvas = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  // More than 8 sessions that need a desk: a third row, and back to two once nobody sits in it.
  function setRoom(rows) {
    if (H === (rows > 2 ? H3 : H2)) return;
    H = rows > 2 ? H3 : H2;
    SLOTS.length = rows * DESK_X.length;
    for (let i = 0; i < SLOTS.length; i++) SLOTS[i] = { x: DESK_X[i % DESK_X.length], r: Math.floor(i / DESK_X.length) };
    for (const c of [cv, bg, shade]) c.height = H;
    shadeAl = null; shadeSig = ''; bgKey = '';
    document.documentElement.style.setProperty('--ah', H);
    fitScale(); drawSoon();
  }
  function roomFor(list) {
    const resting = list.filter(s => s.status === 'idle' && s.updatedAt && now() - s.updatedAt > LOUNGE_MIN * 60000).length;
    const need = list.length - Math.min(COUCH_SEATS.length, resting);
    if (need > 8 || FORCE.rows > 2) setRoom(3);
    else if (need < 8 && ![...workers.values()].some(w => w.slot >= 8)) setRoom(2);
  }
  // What play.js (the game) plugs into the room: things to draw, to click, to say and to open.
  const KIT = { wall: [], floor: [], glow: [], hits: [], tips: {}, dlg: {}, poll: [], keys: {}, dry: false };
  const bg = mkCanvas(), bctx = bg.getContext('2d');
  const shade = mkCanvas(), sctx = shade.getContext('2d', { willReadFrequently: true });
  let g = ctx;
  // LIFT: people are drawn through the night shade pre-compensated, so the room stays dark and they stay lit
  let LIFT = false, shadeAl = null, shadeRGB = [0, 0, 0];
  const LIFT_K = 0.3, liftMemo = new Map();   // a person keeps 30% of the darkening the room gets
  function lift(x, y, c) {
    if (!shadeAl || c.length !== 7 || c.charCodeAt(0) !== 35 || x < 0 || y < 0 || x >= W || y >= H) return c;
    const a = shadeAl[y * W + x] / 255;
    if (a < 0.03) return c;
    let row = liftMemo.get(c);
    if (!row) { row = []; liftMemo.set(c, row); }
    const bk = Math.round(a * 40);
    let r = row[bk];
    if (!r) {
      const q = bk / 40;
      r = '#' + [1, 3, 5].map((i, ch) => {
        const v = parseInt(c.slice(i, i + 2), 16), tv = shadeRGB[ch];
        return Math.max(0, Math.min(255, Math.round((v * (1 - q * LIFT_K) - tv * q * (1 - LIFT_K)) / (1 - q)))).toString(16).padStart(2, '0');
      }).join('');
      row[bk] = r;
    }
    return r;
  }
  const px = (x, y, w, h, c) => { g.fillStyle = LIFT ? lift(x, y, c) : c; g.fillRect(x, y, w, h); };
  const rgba = (hex, a) => 'rgba(' + [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(',') + ',' + a + ')';
  const sprite5 = (rows, x, y, c) => rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] !== '.') px(x + i, y + j, 1, 1, c); });
  const art = (rows, x, y, pal) => rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] !== '.' && pal[r[i]]) px(x + i, y + j, 1, 1, pal[r[i]]); });
  function ell(c2, cx, cy, rx, ry, col) {   // a stepped (pixel) ellipse
    c2.fillStyle = col;
    for (let dy = -Math.floor(ry); dy <= Math.floor(ry); dy++) {
      const half = Math.round(rx * Math.sqrt(1 - (dy * dy) / (ry * ry + 0.5)));
      if (half > 0) c2.fillRect(Math.round(cx) - half, Math.round(cy) + dy, half * 2, 1);
    }
  }

  // Test hooks (office.set): force the clock, the weather, idleness, statuses and activity kinds.
  const FORCE = { hr: null, weather: null, idle: 0, status: null, acts: null, holds: 0, claims: [], item: null, helpers: 0, rows: 0 };
  function clockDate() {
    const d = new Date();
    if (FORCE.hr != null) d.setHours(Math.floor(FORCE.hr), Math.round((FORCE.hr % 1) * 60), 0, 0);
    return d;
  }
  // "Now and then" weather, stable for an hour at a time: no network, so it is a pastime and not a forecast.
  function weatherAt(d) {
    if (FORCE.weather) return FORCE.weather;
    const r = hash(Math.floor(d.getTime() / 3600000) * 7 + 3) % 100, m = d.getMonth();
    if (r < 9) return 'rain';
    if ((m === 11 || m <= 1) && r < 13) return 'snow';
    return 'clear';
  }
  function skyAt(hr) {
    const K = [[0, '#0a1236', '#1a2558'], [5, '#0d1a45', '#253366'], [6.5, '#5a6fb0', '#f2a46a'],
      [8, '#6fb2ec', '#c6e6ff'], [16.5, '#68aee9', '#c2e3ff'], [18.5, '#5a4c9a', '#f08a57'],
      [20, '#141c4a', '#2c3570'], [24, '#0a1236', '#1a2558']];
    for (let i = 0; i < K.length - 1; i++) {
      const [h0, t0, b0] = K[i], [h1, t1, b1] = K[i + 1];
      if (hr >= h0 && hr <= h1) { const f = (hr - h0) / (h1 - h0); return [mix(t0, t1, f), mix(b0, b1, f)]; }
    }
    return [K[0][1], K[0][2]];
  }
  // The room's tint over the day: cool and dark at night, a warm wash at dawn and dusk, clear at midday.
  function tintAt(hr) {
    const K = [[0, 6, 10, 40, .44], [5.5, 10, 16, 50, .40], [6.8, 255, 150, 80, .11], [8.5, 255, 220, 170, 0], [16, 255, 235, 200, 0],
      [17.8, 255, 160, 70, .11], [19.3, 30, 25, 70, .32], [20.5, 6, 10, 40, .44], [24, 6, 10, 40, .44]];
    for (let i = 0; i < K.length - 1; i++) {
      const a = K[i], b = K[i + 1];
      if (hr >= a[0] && hr <= b[0]) { const f = (hr - a[0]) / (b[0] - a[0]); return [1, 2, 3, 4].map(k => a[k] + (b[k] - a[k]) * f); }
    }
    return [6, 10, 40, .44];
  }
  let BEAMS = [];
  function buildBg(d, wx) {
    g = bctx;
    const hr = d.getHours() + d.getMinutes() / 60, night = hr < 6 || hr >= 19.5, wet = wx !== 'clear';
    px(0, 0, W, 58, C.wall);
    for (let y = 6; y < 56; y += 4) for (let x = (y % 8) ? 2 : 0; x < W; x += 4) px(x, y, 1, 1, C.wallDot);
    px(0, 45, W, 1, '#b3a98d'); px(0, 46, W, 10, '#c0b697'); px(0, 46, W, 1, '#d2c9ad');   // a dado rail and panelling
    for (let x = 4; x < W; x += 12) px(x, 47, 1, 9, '#b6ac8e');
    px(0, 0, W, 4, C.ceil);
    for (const x of [28, 84, 140]) { px(x, 4, 16, 1, night ? '#6e6a58' : C.tubeDay); if (!night) px(x + 1, 5, 14, 1, '#d6d0bb'); }
    // windows: sky, a far skyline, sun or moon, clouds
    let [top, bot] = skyAt(hr);
    if (wet) { const gr = night ? '#1d2331' : '#7f8896'; top = mix(top, gr, .62); bot = mix(bot, gr, .5); }
    for (const [wi, w] of WINS.entries()) {
      px(w.x - 1, w.y - 1, w.w + 2, w.h + 2, C.frame);
      for (let r = 0; r < w.h; r++) px(w.x, w.y + r, w.w, 1, mix(top, bot, Math.floor(r / w.h * 5) / 4));
      if (night && !wet) for (let k = 0; k < 7; k++) px(w.x + hash(k * 3 + wi * 50) % w.w, w.y + hash(k * 7 + wi * 50) % (w.h - 12), 1, 1, k % 3 ? '#9aa6d8' : '#eef1ff');
      for (let i = 0; i < w.w;) {
        const b = hash(wi * 97 + i), bw = 3 + b % 4, bh = 4 + (b >>> 4) % 9;
        const col = night ? '#1b2142' : mix(wet ? '#8d95a3' : '#7b8aa8', bot, 0.35);
        px(w.x + i, w.y + w.h - bh, Math.min(bw, w.w - i), bh, col);
        if (night) for (let k = 0; k < 3; k++) {
          const lx = w.x + i + hash(b + k) % bw, ly = w.y + w.h - 1 - (hash(b * 3 + k) % Math.max(1, bh - 1));
          if (lx < w.x + w.w && hash(b + k * 11) % 3) px(lx, ly, 1, 1, '#ffd86b');
        }
        i += bw;
      }
    }
    const inPane = (x, y) => WINS.some(w => x >= w.x && x < w.x + w.w && y >= w.y && y < w.y + w.h - 9);
    const blob = (cx, cy, rows, col) => rows.forEach((r, j) => [...r].forEach((ch, i) => { if (ch !== '.' && inPane(cx + i, cy + j)) px(cx + i, cy + j, 1, 1, col); }));
    if (!night && !wet) {
      const f = Math.min(1, Math.max(0, (hr - 6) / 13.5));
      const sx = Math.round(54 + f * 70), sy = Math.round(20 - Math.sin(f * Math.PI) * 9);
      blob(sx, sy, ['.xx.', 'xxxx', 'xxxx', '.xx.'], '#fff3b0');
    }
    if (!night || wet) {
      const cc = wet ? '#aab2bf' : '#ffffff', cx0 = 52 + Math.round(((d.getTime() / 60000) * 0.8) % 96) - 14;
      blob(cx0, 12, ['..xxx...', '.xxxxxx.', 'xxxxxxxx'], cc);
      if (wet) { blob(cx0 + 40, 9, ['...xxxx..', '.xxxxxxx.', 'xxxxxxxxx'], cc); blob(cx0 - 30, 16, ['..xxx..', 'xxxxxxx'], cc); }
    } else blob(118, 11, ['.xx.', 'xx..', 'xx..', '.xx.'], '#f4f1de');
    for (const w of WINS) {
      px(w.x + (w.w >> 1), w.y, 1, w.h, C.frame);
      px(w.x - 2, w.y + w.h + 1, w.w + 4, 2, C.sill); px(w.x - 2, w.y + w.h + 3, w.w + 4, 1, C.sillLo);
    }
    // wall clock, the real time
    const cx = 141, cy = 15;
    for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
      const q = dx * dx + dy * dy;
      if (q <= 40) px(cx + dx, cy + dy, 1, 1, q > 26 ? '#3a3a3a' : '#fbf8ee');
    }
    const hand = (ang, len, col) => {
      for (let k = 1; k <= len; k++) px(cx + Math.round(Math.sin(ang) * k), cy - Math.round(Math.cos(ang) * k), 1, 1, col);
    };
    hand((d.getHours() % 12 + d.getMinutes() / 60) / 12 * Math.PI * 2, 3, '#1b1b1b');
    hand(d.getMinutes() / 60 * Math.PI * 2, 5, '#3b3b3b');
    px(cx, cy, 1, 1, '#b3001b');
    // whiteboard under the clock (the tally is drawn live), corkboard frame
    const B = WHITEBOARD;
    px(B.x - 1, B.y - 1, B.w + 2, B.h + 2, '#8c8c94'); px(B.x, B.y, B.w, B.h, '#f4f6f4'); px(B.x + 1, B.y + B.h, B.w - 2, 1, '#6e6e76');
    px(B.x + 2, B.y + B.h + 1, 5, 1, '#c93b2e'); px(B.x + 8, B.y + B.h + 1, 4, 1, '#2f5fb0');
    px(BOARD.x - 1, BOARD.y - 1, BOARD.w + 2, BOARD.h + 2, '#6e4f2c');
    px(BOARD.x, BOARD.y, BOARD.w, BOARD.h, C.cork);
    for (let k = 0; k < 26; k++) px(BOARD.x + hash(k * 5 + 1) % BOARD.w, BOARD.y + hash(k * 9 + 2) % BOARD.h, 1, 1, C.corkDot);
    // skirting and carpet
    px(0, 56, W, 1, C.baseHi); px(0, 57, W, 2, C.base);
    px(0, 59, W, H - 59, C.carpet);
    for (let y = 60; y < H; y += 3) for (let x = (y % 2) * 3; x < W; x += 6) px(x, y, 1, 1, C.carpet2);
    for (let y = 61; y < H; y += 6) for (let x = 2 + (y % 4); x < W; x += 9) px(x, y, 2, 1, C.carpet3);
    // a mat at the door
    px(3, 60, 14, 3, '#4b3a2a'); px(4, 61, 12, 1, '#6a523a');
    // sunbeams: slanted bands from each window onto wall and floor, moving with the sun
    BEAMS = [];
    if (!night && !wet) {
      const elev = Math.max(0, Math.sin(Math.min(1, Math.max(0, (hr - 6) / 13.5)) * Math.PI));
      const k = (hr - 12) / 6 * -0.55, warm = hr < 8.5 || hr > 16.5;
      const col = warm ? '255,184,100' : '255,244,200', al = (0.05 + 0.09 * elev) * (warm ? 1.25 : 1);
      for (const w of WINS) {
        const rows = [];
        for (let y = 40; y < H; y++) {
          const l = Math.round(w.x + (y - 36) * k), wd = w.w - 3;
          bctx.fillStyle = `rgba(${col},${al})`;
          bctx.fillRect(l, y, wd >> 1, 1); bctx.fillRect(l + (wd >> 1) + 2, y, wd - (wd >> 1) - 2, 1);
          rows.push([l, wd]);
        }
        BEAMS.push({ rows, y0: 40 });
      }
    }
    g = ctx;
  }

  // ---- the lit room: a tint over everything, with pools of light cut out of it at night
  let shadeSig = '', shadeA = 0;
  const hasLamp = w => w && !w.leaving && (w.status === 'busy' || w.status === 'shell');
  function buildShade(hr, wx, sig) {
    buildShade0(hr, wx, sig);
    liftMemo.clear();
    if (shadeA > 0.05) {   // remember how dark each pixel ended up, so people can be lifted to match
      const d = sctx.getImageData(0, 0, W, H).data;
      if (!shadeAl) shadeAl = new Uint8Array(W * H);
      for (let i = 0; i < W * H; i++) shadeAl[i] = d[i * 4 + 3];
    } else shadeAl = null;
  }
  function buildShade0(hr, wx, sig) {
    shadeSig = sig;
    const t4 = tintAt(hr), wet = wx !== 'clear' ? 0.06 : 0, a = Math.min(0.58, t4[3] + (t4[3] > 0.2 ? wet * 0.5 : wet));
    shadeA = t4[3]; shadeRGB = [t4[0], t4[1], t4[2]];
    sctx.globalCompositeOperation = 'source-over';
    sctx.clearRect(0, 0, W, H);
    if (a < 0.015) return;
    sctx.fillStyle = `rgba(${Math.round(t4[0])},${Math.round(t4[1])},${Math.round(t4[2])},${a})`;
    sctx.fillRect(0, 0, W, H);
    const dark = Math.min(1, t4[3] / 0.3);
    if (dark < 0.25) return;
    // only busy desks keep a lamp lit; sessions that are just sitting there get a dim screen glow
    sctx.globalCompositeOperation = 'destination-out';
    const pool = (cx, cy, rx, ry, k) => {
      const e = (f, al) => ell(sctx, cx, cy, rx * f, ry * f, `rgba(0,0,0,${al * k * dark})`);
      e(1, .30); e(.78, .38); e(.56, .5);
    };
    SLOTS.forEach((s, i) => {
      const w = slotOwner(i), R = ROWS[s.r];
      if (hasLamp(w)) pool(s.x + 11, R.top + 3, 17, 11, 1);
      else if (w && w.status !== 'waiting') pool(s.x + 6, R.top - 2, 8, 5, .7);
    });
    if (S.relay && S.relay.live) pool(31, 86, 17, 11, 1);
    pool(166, 40, 12, 24, .45);   // the rack's own glow
    if ([...workers.values()].some(w => w.couch >= 0)) pool(27, 105, 20, 8, .8);
    if (S.needs.length) pool(10, 46, 14, 20, .55);   // the door lamp
    sctx.globalCompositeOperation = 'source-over';
  }
  const lightSig = (hr, wx) => Math.floor(hr * 4) + '|' + wx + '|' + SLOTS.map((s, i) => { const w = slotOwner(i); return w ? (hasLamp(w) ? 'b' : isWaiting(w) ? 'n' : 'i') : '-'; }).join('') +
    '|' + (S.relay && S.relay.live ? 1 : 0) + [...workers.values()].filter(w => w.couch >= 0).length + (S.needs.length ? 'N' : '');

  // ---- people
  function idleMin(w) { return w.status === 'idle' && w.updatedAt ? (now() - w.updatedAt) / 60000 + FORCE.idle : 0; }
  function poseOf(w) {
    if (w.path.length) return 'walk';
    if (w.sid === 'op') return S.opUntil > now() ? 'plug' : 'sit';
    if (w.couch >= 0 && w.atSeat) return 'lounge';
    if (!w.atSeat || w.slot < 0) return (w.atSeat && isWaiting(w)) ? 'raise' : 'stand';
    if (isWaiting(w)) return 'raise';
    if (w.status === 'busy' || w.status === 'shell') return 'type';
    if (idleMin(w) >= 45) return 'sleep';
    return 'sit';
  }
  function headTop(w) {
    const p = poseOf(w);
    return Math.round(w.y) - (p === 'lounge' ? 7 : p === 'sit' || p === 'type' || p === 'plug' ? 12 : p === 'sleep' ? 9 : 13);
  }
  const GLASS = '#2a2a33';
  // hair, glasses, beard, headphones: layered on the 7x13 body
  function adorn(w, x, top, pose, t) {
    const hc = w.hair, st = w.style;
    if (st === 1) { for (let r = 1; r <= 4; r++) { px(x, top + r, 1, 1, hc); px(x + 6, top + r, 1, 1, hc); } px(x, top + 5, 1, 1, hc); px(x + 6, top + 5, 1, 1, hc); }
    else if (st === 3) { px(x + 1, top - 1, 1, 1, hc); px(x + 3, top - 2, 1, 2, hc); px(x + 5, top - 1, 1, 1, hc); }
    else if (st === 4) { px(x + 3, top - 2, 2, 2, hc); px(x + 3, top - 3, 1, 1, hc); }
    else if (st === 5) { px(x + 1, top - 1, 5, 1, hc); px(x, top, 1, 3, hc); px(x + 6, top, 1, 3, hc); }
    else if (st === 6) { px(x, top, 7, 1, w.shirtLo); px(x + 1, top - 1, 5, 1, w.shirtLo); px(x + 5, top + 1, 2, 1, w.shirtLo); }   // a cap
    if (w.beard) { px(x + 1, top + 3, 5, 1, hc); px(x + 2, top + 4, 3, 1, hc); px(x + 3, top + 3, 1, 1, w.skin); }
    if (w.glasses) { px(x + 1, top + 2, 1, 1, GLASS); px(x + 3, top + 2, 1, 1, GLASS); px(x + 5, top + 2, 1, 1, GLASS); }
    if (w.kind === 'bg') {   // a gold headset with a boom mic and an "on air" dot: the one-ear look marks background sessions
      px(x + 1, top - 1, 5, 1, '#d9a92b'); px(x, top + 1, 1, 3, '#d9a92b'); px(x - 0, top + 2, 1, 1, '#fff2b0');
      px(x + 1, top + 4, 2, 1, '#d9a92b'); px(x + 2, top + 4, 1, 1, '#e23b2e');
      if (MOTION ? Math.floor(t * 1.5) % 2 : true) px(x + 6, top - 1, 1, 1, '#4dff7a');
    } else if (pose === 'type') {   // busy: over-ear headphones, both cups
      px(x + 1, top - 1, 5, 1, '#8c92a8'); px(x, top, 1, 1, '#8c92a8'); px(x + 6, top, 1, 1, '#8c92a8');
      px(x, top + 1, 1, 3, '#2b2d3a'); px(x + 6, top + 1, 1, 3, '#2b2d3a'); px(x, top + 2, 1, 1, '#555a72'); px(x + 6, top + 2, 1, 1, '#555a72');
    }
  }
  function sprite(w, left, top, legs, o) {
    const coat = w.coat, map = { h: w.style === 2 ? mix(w.skin, '#000000', 0.12) : w.hair, s: w.skin, e: C.eye,
      c: coat ? '#7a6a58' : w.shirt, d: coat ? '#5e5040' : w.shirtLo, p: w.pants || C.pants, k: C.shoes };
    const rows = o.to || BODY.length;
    for (let r = 0; r < rows; r++) {
      if (o.from && r < o.from) continue;
      const row = legs && r >= 10 ? legs[r - 10] : BODY[r];
      for (let c = 0; c < 7; c++) {
        let ch = row[c];
        if (ch === '.') continue;
        if (r === 8 && ((o.raise && c === 6) || (o.arms && (c === 0 || c === 6)) || (o.sip && c === 6))) continue;
        if (ch === 'e') { if (o.closed || o.look) { px(left + c, top + r, 1, 1, w.skin); if (!o.closed) px(left + c + o.look, top + r, 1, 1, C.eye); continue; } }
        px(left + c, top + r, 1, 1, map[ch]);
      }
    }
    if (coat && rows > 9) px(left + 1, top + 9, 5, 1, map.c);
  }
  // Calm little idle habits, every so often: sip, stretch, swivel, look about
  function idleHabit(w, t) {
    if (!MOTION) return null;
    const cyc = 14 + w.seed % 5, u = t + (w.seed % 97), k = Math.floor(u / cyc), ph = u - k * cyc;
    const kind = ['sip', 'stretch', 'swivel', 'look'][hash(w.seed + k) % 4];
    if (ph > 2.6) return null;
    return { kind, ph };
  }
  function drawWorker(w, t) {
    const pose = poseOf(w), fy = Math.round(w.y);
    let x = Math.round(w.x) - 3;
    const blink = ((t + (w.seed % 50) / 10) % 4.3) < 0.14;
    if (pose === 'sleep') {   // head down on the desk
      const top = fy - 12;
      sprite(w, x, top, null, { from: 5 });
      for (let r = 0; r < 5; r++) for (let c = 0; c < 7; c++) {
        let ch = BODY[r][c]; if (ch === '.') continue; if (ch === 'e') ch = 's';
        px(x + c, top + 3 + r, 1, 1, ch === 'h' ? w.hair : w.skin);
      }
      return;
    }
    let top = fy - 13, legs = null; const o = { raise: pose === 'raise', closed: blink };
    if (pose === 'walk') { const f = Math.floor(w.step / 3) % 2; if (f) { legs = WALK; top -= 1; } }
    if (pose === 'sit' || pose === 'type' || pose === 'plug') top = fy - 12;
    if (pose === 'lounge') {   // head and shoulders over the couch cushion
      top = fy - 7; o.to = 7;
    }
    let sipPh = 0, hab = null;
    if (pose === 'sit' && w.atSeat) {
      hab = idleHabit(w, t);
      if (hab) {
        if (hab.kind === 'swivel') x += [0, 1, 1, 0, -1, -1, 0][Math.floor(hab.ph * 2.6) % 7] || 0;
        else if (hab.kind === 'look') o.look = hab.ph < 1.3 ? -1 : 1;
        else if (hab.kind === 'stretch' && hab.ph < 1.8) o.arms = true;
        else if (hab.kind === 'sip') { o.sip = true; sipPh = hab.ph < 0.7 ? 1 : hab.ph < 1.9 ? 2 : 1; }
      }
    }
    sprite(w, x, top, legs, o);
    adorn(w, x, top, pose, t);
    if (pose === 'raise') { px(x + 7, top + 3, 1, 3, w.shirt); px(x + 7, top + 1, 1, 2, w.skin); }
    if (o.arms) { px(x - 1, top + 3, 1, 5, w.shirt); px(x - 1, top + 1, 1, 2, w.skin); px(x + 7, top + 3, 1, 5, w.shirt); px(x + 7, top + 1, 1, 2, w.skin); }
    if (o.sip) {
      const my = sipPh === 2 ? top + 3 : top + 7;
      px(x + 7, my + 1, 1, 8 - (my - top) - 2 > 0 ? 2 : 1, w.skin);
      px(x + 7, my, 2, 2, '#e8e2d0'); px(x + 9, my + 1, 1, 1, '#e8e2d0');
      if (sipPh === 2 && Math.floor(t * 3) % 2) px(x + 7, my - 2, 1, 1, '#ffffff99');
    }
    if (pose === 'plug') { const f = Math.floor(t * 4) % 2; px(x - 1, top + 6 - f, 2, 1, w.skin); }
    if (w.carry) { px(x + 6, top + 7, 3, 2, '#ffffff'); px(x + 6, top + 8, 3, 1, '#d6d6d6'); px(x + 7, top + 7, 1, 1, '#c9b24a'); }
    // monitor light on a busy face at night
    if (pose === 'type' && shadeA > 0.2) { const a = Math.min(0.28, shadeA * 0.5); px(x + 2, top + 1, 4, 3, rgba(actColors(w)[1], a)); }
  }

  // ---- the desk: monitor, per-project item, tray, beacon
  // what each screen colour means, in words (hover text, the worker dialog and the legend in the Option view)
  const AW = { edit: 'editing files', shell: 'running a shell command', read: 'reading files', web: 'looking something up on the web', agent: 'handing work to a helper', talk: 'talking to another session', plan: 'making a plan', think: 'thinking', reply: 'writing a reply', tool: 'using a tool' };
  // five screen colours, not ten: the screen says what kind of work, the hover text says exactly what
  const GROUPS = {
    edit: { fill: '#2f7bff', line: '#d6e6ff', name: 'blue', words: 'editing' },
    shell: { fill: '#ff8a00', line: '#fff0d0', name: 'orange', words: 'shell' },
    look: { fill: '#12c8dc', line: '#e0fcff', name: 'cyan', words: 'looking things up' },
    agent: { fill: '#8a4dff', line: '#e8dcff', name: 'purple', words: 'helpers' },
    think: { fill: '#e6ecfa', line: '#6b7aa0', name: 'white', words: 'thinking or writing' },
  };
  const GROUP_OF = { edit: 'edit', shell: 'shell', read: 'look', web: 'look', tool: 'look', agent: 'agent', think: 'think', plan: 'think', talk: 'think', reply: 'think' };
  const ACT_COLOUR = {}, ACTV = {};
  for (const k of Object.keys(GROUP_OF)) { const gp = GROUPS[GROUP_OF[k]]; ACT_COLOUR[k] = gp.name; ACTV[k] = [gp.fill, gp.line]; }
  const GLYPH = {
    edit: ['....x', '...xx', '..xx.', '.xx..', 'xx...'], shell: ['.....', 'x....', '.x...', 'x.xxx', '.....'],
    read: ['xx.xx', 'x.x.x', 'x.x.x', 'xxxxx', '.....'], web: ['.xxx.', 'x.x.x', 'xxxxx', 'x.x.x', '.xxx.'],
    agent: ['..x..', 'xxxxx', 'x.x.x', 'xxxxx', '.x.x.'], think: ['.xxx.', 'x...x', 'x...x', '.xxx.', '..x..'],
    talk: ['xxxxx', 'x...x', 'xxxxx', '.x...', 'x....'], reply: ['xxxxx', 'x...x', 'xxxxx', '.x...', 'x....'],
    plan: ['x.xxx', '.....', 'x.xxx', '.....', 'x.xxx'], tool: ['x.x.x', '.xxx.', 'xx.xx', '.xxx.', 'x.x.x'],
  };
  Object.assign(GLYPH, { web: GLYPH.read, tool: GLYPH.read, plan: GLYPH.think, talk: GLYPH.think, reply: GLYPH.think });   // one glyph per colour group
  // what the session's main thread did last, only while it is busy and the news is fresh
  function actOf(w) {
    if (!w || w.status !== 'busy') return null;
    const a = w.activity;
    return a && a.kind && a.ts && now() - a.ts < 120000 ? a : null;
  }
  const actColors = w => { const a = actOf(w); return a ? (ACTV[a.kind] || ACTV.think) : w && w.status === 'shell' ? ACTV.shell : ACTV.think; };
  function screenState(w) {
    if (!w || w.leaving) return 'off';
    if (w.flashUntil > now()) return 'flash';
    if (isWaiting(w)) return 'need';
    if (w.status === 'busy') return 'busy';
    if (w.status === 'shell') return 'shell';
    if (w.status === 'idle') { const m = idleMin(w); return m >= 45 ? 'off' : m >= 10 ? 'saver' : 'idle'; }
    return 'off';
  }
  const blinkOn = (t, hz) => !MOTION || Math.floor(t * hz) % 2 === 0;
  function drawScreen(sx, sy, w, t) {
    const st = screenState(w), sw = 6, sh = 4;
    if (st === 'busy' || st === 'shell') {   // working: a bright saturated screen, the brightest coloured thing on the desk
      const a = actOf(w), kind = st === 'shell' ? 'shell' : a ? a.kind : '', [bgc, fg] = kind ? ACTV[kind] : ACTV.think, grp = kind ? GROUP_OF[kind] : 'think';
      px(sx, sy, sw, sh, grp === 'think' ? mix(bgc, '#a9b6dc', MOTION ? 0.5 + 0.5 * Math.sin(t * 3) : 0.5) : bgc);
      const k = Math.floor(t * 3);
      if (st === 'shell') { px(sx + 1, sy, 3, 1, fg); px(sx + 1, sy + 1, 2, 1, fg); px(sx, sy + 2, 1, 1, fg); px(sx + 1, sy + 2, 1, 1, fg); if (blinkOn(t, 2)) px(sx + 3, sy + 2, 2, 1, '#3a1d00'); }
      else if (grp === 'think') { const n = 1 + Math.floor(t * 2) % 3; for (let i = 0; i < n; i++) px(sx + 1 + i * 2, sy + 2, 1, 1, fg); }
      else for (let r = 0; r < sh; r++) {
        const len = hash(w.seed + k + r) % 7 - 1;
        if (len > 0) px(sx, sy + r, Math.min(len, sw), 1, fg);
        if (kind === 'edit' && len > 0) px(sx, sy + r, 1, 1, (k + r) % 2 ? '#ff7b7b' : '#7cf0a8');
      }
    } else if (st === 'idle') {   // flat and dark: nothing is happening
      px(sx, sy, sw, sh, '#0a0e13');
    } else if (st === 'need') {
      px(sx, sy, sw, sh, blinkOn(t, 2.5) ? C.alarm : '#5a1410');
      px(sx + 2, sy, 2, 2, '#ffffff'); px(sx + 2, sy + 3, 2, 1, '#ffffff');
    } else if (st === 'saver') {   // idle 10+ minutes: a screensaver at 2 fps, which tells idle from dozing
      px(sx, sy, sw, sh, '#05060c');
      const f = MOTION ? Math.floor(t * 2) : 3;
      if (w.seed % 2) {   // pipes
        const path = [[0, 1], [1, 1], [2, 1], [3, 1], [3, 2], [3, 3], [4, 3], [5, 3], [5, 2], [5, 1], [5, 0], [4, 0], [3, 0], [2, 0], [1, 0], [0, 0]];
        for (let i = 0; i < 6; i++) { const p = path[(f + (w.seed % 16) - i + 32) % path.length]; px(sx + p[0], sy + p[1], 1, 1, i ? mix('#3fd0a0', '#05060c', i * 0.14) : '#aaffe6'); }
      } else {   // flying toasters
        for (const q of [0, 3]) { const m = (f + q + (w.seed % 7)) % 7, tx = 5 - m + 1, ty = m - 1; if (tx >= 0 && tx < sw && ty >= 0 && ty < sh) { px(sx + tx, sy + ty, 1, 1, '#d9dce6'); if (f % 2 && tx + 1 < sw) px(sx + tx + 1, sy + ty - (ty > 0 ? 1 : 0), 1, 1, '#ffffff'); } }
      }
    } else if (st === 'flash') {
      px(sx, sy, sw, sh, blinkOn(t, 8) ? '#ffffff' : '#bfffe0');
    } else px(sx, sy, sw, sh, '#151a17');
    if (st !== 'off') { px(sx, sy + 1, sw, 1, 'rgba(0,0,0,.13)'); px(sx, sy + 3, sw, 1, 'rgba(0,0,0,.13)'); px(sx, sy, 1, 1, 'rgba(255,255,255,.28)'); }   // CRT scanlines and glare
  }
  function slotOwner(i) {
    for (const w of workers.values()) if (w.slot === i && !w.leaving) return w;
    return null;
  }
  const ITEM_PAL = { t: '#8a8a8a', b: '#6e5034', s: '#6fb7e8', w: '#d9c27a', u: '#3b3d46', l: '#4dff7a', k: '#1c1d22', r: '#b3001b', c: '#e23b2e', f: '#f2e8c9',
    g: '#1e7a3a', G: '#2a7038', h: '#63c46a', p: '#b8683e', q: '#8f4a2a', n: '#f4f1e4', m: '#3b7dd8', y: '#f2c94c', o: '#e8892e', e: '#d9d2bd', a: '#c9a96b', v: '#5a7bd0', z: '#ffffff', x: '#222222' };
  // props are decoration: washed toward grey so the lit monitor is the brightest colour on a desk
  const dimHex = c => { const l = Math.round(0.3 * parseInt(c.slice(1, 3), 16) + 0.59 * parseInt(c.slice(3, 5), 16) + 0.11 * parseInt(c.slice(5, 7), 16)); return mix(mix(c, '#' + l.toString(16).padStart(2, '0').repeat(3), 0.62), '#4a4a52', 0.28); };
  const DIM_PAL = {}; for (const k of Object.keys(ITEM_PAL)) DIM_PAL[k] = dimHex(ITEM_PAL[k]);
  const ITEMS = {
    tv: ['.t...t.', '..t.t..', 'bbbbbbb', 'bssssdb', 'bsssswb', 'bbbbbbb'],
    server: ['uuuuuuu', 'ulukkku', 'uuuuuuu', 'ulukkku', 'uuuuuuu', '.x...x.'],
    dart: ['..rrr..', '.rfgfr.', 'rfgcgfr', '.rfgfr.', '..rrr..', '...b...'],
    chart: ['nnnnnnn', 'n....mn', 'n.m..mn', 'nmm.mmn', 'nnnnnnn', '.b...b.'],
    sprout: ['..h.h..', '.hgGgh.', '..gGg..', '...g...', '..ppp..', '..qpq..'],
    game: ['.......', '.......', 'xxxxxxx', 'xvxxxcx', 'xxxxxxx', '.xx.xx.'],
    books: ['.......', '.gggg..', 'mmmmmm.', '.rrrrrr', '.yyyyy.', '.......'],
    mug: ['.......', '.......', '.......', '.eeee..', '.eeeee.', '.eeee..'],
    lamp: ['...yy..', '..yyyy.', '...b...', '...b...', '...b...', '..bbb..'],
    duck: ['.......', '..yy...', '.yyyo..', '.yyyy..', 'yyyyyy.', '.yyyy..'],
    plant: ['..h.h..', '.hgGgh.', '..gGg..', '..ggg..', '..ppp..', '..qpq..'],
  };
  const FLAT = ['mug', 'lamp', 'books', 'duck', 'plant'];
  function itemFor(w) {
    if (FORCE.item) return FORCE.item[(w.seed + w.slot) % FORCE.item.length];
    const f = folder(w.cwd).toLowerCase();
    // a desk prop that hints at the project, from words in its folder's name
    if (/\b(media|plex|movie|video|music|stream|retro|tv)/.test(f)) return 'tv';
    if (/\bdarts?\b/.test(f)) return 'dart';
    if (/\b(quote|report|dashboard|analytics|metrics|chart|crm|sales|stock|finance)/.test(f)) return 'chart';
    if (/\b(sprout|garden|plant)/.test(f)) return 'sprout';
    if (/\b(game|arcade|puzzle)/.test(f)) return 'game';
    if (/\b(guard|proxmox|infra|server|devops|ops\b|docker|k8s|kube|n8n|network|dns)/.test(f)) return 'server';
    if (/^homelab/.test(f)) return w.seed % 3 === 0 ? 'server' : FLAT[w.seed % FLAT.length];
    return FLAT[w.seed % FLAT.length];
  }
  const accentOf = w => { const f = folder(w.cwd); return f ? ['#e8b04a', '#5ab0e0', '#e0705a', '#7cc17c', '#b08ae0', '#e0a0c0', '#c0c0c8'][fnv(f) % 7] : null; };
  function drawDesk(i, t) {
    const s = SLOTS[i], R = ROWS[s.r], x0 = s.x, w = slotOwner(i), n = now();
    // monitor (a CRT, a cheat: it faces you, not its worker), keyboard, phone
    px(x0 + 1, R.top - 8, 10, 7, C.crt); px(x0 + 1, R.top - 2, 10, 1, C.crtLo); px(x0 + 4, R.top - 1, 4, 1, C.crtLo);
    const ac = w ? accentOf(w) : null;
    if (ac) px(x0 + 1, R.top - 8, 10, 1, mix(ac, '#6a6a72', 0.4));   // sessions in one project folder share a colour on the bezel
    drawScreen(x0 + 3, R.top - 7, w, t);
    if (w && w.atSeat && screenState(w) === 'busy' && shadeA > 0.2) { px(x0 + 1, R.top - 1, 10, 1, rgba(actColors(w)[1], 0.35)); }
    const ring = w && w.ringUntil > n, jt = MOTION ? Math.floor(t * 12) % 2 : 0, j = ring && jt ? 1 : 0, jx = ring ? (jt ? 1 : -1) * (MOTION ? 1 : 0) : 0;
    px(x0 + 19 + jx, R.top - 2 - j, 3, 2, '#2b2b2b'); px(x0 + 19 + jx, R.top - 3 - j, 1, 1, '#2b2b2b'); px(x0 + 21 + jx, R.top - 3 - j, 1, 1, '#2b2b2b');
    if (ring) {   // the phone shakes and rings out in arcs
      const ph = MOTION ? Math.floor(t * 6) % 3 : 1;
      for (let a = 0; a <= ph; a++) { px(x0 + 17 - a, R.top - 5 - a, 1, 1, '#ffd23f'); px(x0 + 24 + a, R.top - 5 - a, 1, 1, '#ffd23f'); }
      px(x0 + 19, R.top - 5 - j, 3, 1, '#e23b2e');   // the little red ringer
    }
    px(x0, R.top, DESK_W, 2, C.deskTop);
    px(x0 + 12, R.top, 7, 1, C.key);
    px(x0, R.top + 2, DESK_W, R.bottom - R.top - 2, C.desk);
    px(x0 + 1, R.top + 3, DESK_W - 2, 1, C.deskLo);
    px(x0, R.bottom - 1, DESK_W, 1, C.deskLo);
    px(x0 + 16, R.top + 6, 3, 1, C.deskLo);
    if (w) {
      px(x0 + 2, R.top + 6, 6, 1, w.shirt);   // name strip in the worker's colour
      if (w.status !== 'waiting') art(ITEMS[itemFor(w)], x0 + 2, R.top - 14, DIM_PAL);   // on top of the monitor, clear of the chair
      const sv = S.sessions.find(q => q.sid === w.sid), holds = (sv && sv.holds) || FORCE.holds;
      if (holds) {   // held messages stack up in the in-tray
        const nn = Math.min(4, +holds || 1);
        px(x0 + 12, R.top + 6, 8, 3, '#4a4a52'); px(x0 + 12, R.top + 6, 8, 1, '#6a6a74');
        for (let k = 0; k < nn; k++) { px(x0 + 13, R.top + 5 - k, 6, 1, k % 2 ? '#e9e5d6' : '#fffdf2'); }
        px(x0 + 17, R.top + 5 - nn + 1, 1, 1, C.alarm);
      }
      const ph = poseOf(w);
      if (ph === 'type' && w.atSeat && !w.path.length) {
        const f = MOTION ? Math.floor(t * 7 + w.seed % 3) % 2 : 0;
        px(x0 + 13 + f, R.top, 1, 1, w.skin); px(x0 + 17 - f, R.top, 1, 1, w.skin);
      }
      const a = actOf(w);
      if (a && w.atSeat) {   // the screen carries the activity; the glyph over the head shows for 5 s after it changes, or on hover
        if (a.kind !== w._gk) { w._gk = a.kind; w._gs = n; }
        if (n - w._gs < 5000 || tipKey === w.sid) {
          const gl = GLYPH[a.kind] || GLYPH.tool;
          sprite5(gl, x0 + 14, R.top - 12, 'rgba(0,0,0,.6)'); sprite5(gl, x0 + 13, R.top - 13, (ACTV[a.kind] || ACTV.tool)[1]);
        }
      }
      if (isWaiting(w) && w.atSeat) {   // a red rotating beacon on the monitor
        const k = MOTION ? Math.floor(t * 4) % 4 : 1, cx = x0 + 6;
        px(cx - 2, R.top - 10, 5, 2, '#7a1a14'); px(cx - 1, R.top - 11, 3, 1, '#7a1a14');
        px(cx - 1 + (k === 0 ? 0 : k === 2 ? 2 : 1), R.top - 10, 1, 1, '#ff8a7a');
        px(cx - 1, R.top - 11, 3, 1, k % 2 ? '#ff4a3a' : '#c4180c');
        const beam = k < 2 ? -1 : 1;   // the light cone sweeps side to side
        for (let b = 1; b <= 4; b++) px(beam < 0 ? cx - 2 - b : cx + 2 + b - 0, R.top - 11 - (b >> 1), 1, 1, 'rgba(255,90,70,.55)');
      }
    }
  }
  // ---- helpers: a session's running subagents, small figures standing behind its desk (up to 3, then "+n")
  const DIGITS = { 0: ['xxx', 'x.x', 'x.x', 'x.x', 'xxx'], 1: ['.x.', 'xx.', '.x.', '.x.', 'xxx'], 2: ['xxx', '..x', 'xxx', 'x..', 'xxx'], 3: ['xxx', '..x', 'xxx', '..x', 'xxx'],
    4: ['x.x', 'x.x', 'xxx', '..x', '..x'], 5: ['xxx', 'x..', 'xxx', '..x', 'xxx'], 6: ['xxx', 'x..', 'xxx', 'x.x', 'xxx'], 7: ['xxx', '..x', '.x.', '.x.', '.x.'], 8: ['xxx', 'x.x', 'xxx', 'x.x', 'xxx'], 9: ['xxx', 'x.x', 'xxx', '..x', 'xxx'] };
  const HELPER_HAIR = ['#3a2416', '#1d1d24', '#8a5a2b', '#c9a227', '#6b4a8a', '#a33a2a'];
  const HELPER_SKIN = ['#f2cfa5', '#e5b887', '#c68e5a', '#8d5a36'];
  function drawHelper(h, hx, hy, w, t, k, hairIx) {
    const sd = hash(String(h.name || '') + k), bob = MOTION && Math.floor(t * 2 + k * 1.5) % 3 === 0 ? 1 : 0, y = hy - bob;
    const hair = HELPER_HAIR[hairIx], skin = HELPER_SKIN[(sd >> 3) % HELPER_SKIN.length], shirt = mix(w.shirt, '#a070ff', 0.6);
    px(hx, y, 4, 1, hair); px(hx, y + 1, 4, 1, skin); px(hx + 1, y + 1, 1, 1, C.eye); px(hx + 2, y + 1, 1, 1, C.eye);
    px(hx, y + 2, 4, 3, shirt); px(hx, y + 4, 4, 1, mix(shirt, '#000000', 0.3));
  }
  // At most two helpers stand side by side in the gap right of the worker (x+19..x+27, a pixel apart, each
  // with its own hair so they read as two people); a third or more shows as "+n" above them.
  function drawHelpers(w, t) {
    const s = SLOTS[w.slot], R = ROWS[s.r], hs = w.helpers, x0 = s.x;
    let prev = -1;
    for (let i = 0; i < Math.min(2, hs.length); i++) {
      let hi = (hash(String(hs[i].name || '') + i) + i * 3) % HELPER_HAIR.length;
      if (hi === prev) hi = (hi + 1) % HELPER_HAIR.length;
      prev = hi;
      drawHelper(hs[i], x0 + 19 + i * 5, R.top - 5, w, t, i, hi);
    }
    if (hs.length > 2) {
      const d = String(Math.min(9, hs.length - 2));
      for (const [o, c] of [[1, 'rgba(20,10,40,.7)'], [0, '#d9c8ff']]) {   // a light "+n" with a one-pixel shadow, no box
        px(x0 + 21 + o, R.top - 10 + o, 1, 3, c); px(x0 + 20 + o, R.top - 9 + o, 3, 1, c);
        sprite5(DIGITS[d], x0 + 24 + o, R.top - 11 + o, c);
      }
    }
  }
  function drawOperatorDesk(t) {
    const live = S.relay && S.relay.live, n = now();
    px(19, 76, 15, 14, '#5b3a22'); px(20, 77, 13, 12, '#2a2420');
    for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) {
      const lit = live && (S.opUntil > n ? (i + j + (MOTION ? Math.floor(t * 5) : 0)) % 3 === 0 : (i === 3 && j === 0));
      px(21 + i * 3, 78 + j * 4, 2, 1, lit ? '#ffd23f' : '#4e4230');
      px(21 + i * 3, 79 + j * 4, 2, 1, '#0b0b0b');
    }
    if (S.needs.length && blinkOn(t, 2)) px(30, 78, 2, 1, C.alarm);
    px(17, 90, 27, 2, C.deskTop); px(17, 92, 27, 8, C.desk); px(18, 93, 25, 1, C.deskLo); px(17, 99, 27, 1, C.deskLo);
  }
  function drawChair() {   // the operator's chair, pulled out and empty while the operator is out
    px(36, 85, 7, 5, '#2b2d3a'); px(37, 86, 5, 3, '#3a3d4e'); px(35, 90, 9, 1, '#2b2d3a');
  }
  function drawCooler(t) {
    px(168, 90, 8, 9, '#e4e4e4'); px(168, 98, 8, 1, '#a8a8a8'); px(170, 93, 2, 1, '#4a7bd0');
    px(169, 82, 6, 8, '#8fd0f5'); px(170, 83, 1, 5, '#d8f1ff'); px(170, 81, 4, 1, '#5aa9de');
    if (MOTION && Math.floor(t * 0.4) % 5 === 0) { const k = Math.floor((t * 4) % 6); px(172, 84 + 5 - k, 1, 1, '#ffffffcc'); }   // a bubble rises now and then
  }
  function drawCoffee(t) {
    const { x, y } = COFFEE;
    px(x - 1, y + 9, 12, 2, C.deskTop); px(x - 1, y + 11, 12, 1, C.deskLo); px(x, y + 12, 2, 6, C.desk); px(x + 8, y + 12, 2, 6, C.desk);
    px(x, y, 9, 9, '#3a3a42'); px(x, y, 9, 1, '#55555f'); px(x + 1, y + 2, 7, 2, '#1c1c22'); px(x + 6, y + 1, 1, 1, '#e23b2e');
    px(x + 3, y + 4, 3, 1, '#777'); px(x + 3, y + 6, 3, 3, '#8a5a3a'); px(x + 3, y + 6, 3, 1, '#c4c8d0');
    if (MOTION || true) for (let k = 0; k < 3; k++) {   // steam
      const u = MOTION ? ((t * 0.7 + k * 0.33) % 1) : (k * 0.33 + 0.1);
      px(x + 3 + (k % 2) + Math.round(Math.sin(u * 6 + k) * 1), y - 2 - Math.round(u * 6), 1, 1, `rgba(255,255,255,${(1 - u) * 0.7})`);
    }
  }
  function drawCouchBack() { px(COUCH.x, COUCH.back, COUCH.w, 7, C.couch); px(COUCH.x, COUCH.back, COUCH.w, 1, C.couchHi); px(COUCH.x + 3, COUCH.back + 1, COUCH.w - 6, 1, C.couchLo); }
  function drawCouchFront() {
    const { x, w, front } = COUCH;
    px(x + 3, front, w - 6, 3, '#8a4a47'); px(x + 3, front, w - 6, 1, '#a65e58'); px(x + 3 + 9, front + 1, 1, 2, C.couchLo); px(x + 3 + 18, front + 1, 1, 2, C.couchLo);
    px(x, front - 6, 3, 9, C.couch); px(x, front - 6, 3, 1, C.couchHi); px(x + w - 3, front - 6, 3, 9, C.couch); px(x + w - 3, front - 6, 3, 1, C.couchHi);
    px(x + 1, front + 3, 2, 1, '#222'); px(x + w - 3, front + 3, 2, 1, '#222');
  }
  const DRY_PAL = Object.assign({}, ITEM_PAL, { h: '#a08a4a', g: '#8a7a3c', G: '#7a6a34' });
  function drawPlant(p, t) {
    const sway = MOTION ? Math.round(Math.sin(t * 0.9 + p.x)) : 0;
    const x = p.x - 3, y = p.y - 10;
    px(x + 2, y + 6, 3, 1, C.base);  // pot rim shadow
    if (KIT.dry) { art(ITEMS.plant, x, y, DRY_PAL); return; }   // thirsty: brown, and too tired to sway
    art(ITEMS.plant, x, y, ITEM_PAL);
    // sway the leaf tips
    px(x + 1, y, 1, 1, ITEM_PAL.h); px(x + 5, y, 1, 1, ITEM_PAL.h);
    if (sway) { px(x + 3 + sway, y - 1, 1, 1, ITEM_PAL.h); } else px(x + 3, y - 1, 1, 1, ITEM_PAL.h);
  }
  function drawFan(cx, t) {
    px(cx, 4, 1, 1, '#555'); px(cx - 1, 5, 3, 1, '#6a6a6a');
    const f = MOTION ? Math.floor(t * 6) % 3 : 0;
    const len = [7, 5, 6][f];
    px(cx - len, 6, len * 2 + 1, 1, f === 1 ? '#8b8574' : '#6f6a58'); if (f !== 1) px(cx - len + 1, 7, len * 2 - 1, 1, 'rgba(60,56,48,.35)');
  }
  function drawDoor(t) {
    const { x, w, top, bottom } = DOOR, n = now();
    px(x - 1, top - 1, w + 2, bottom - top + 1, '#e9e3d2');
    if (S.doorUntil > n) {   // ajar: the leaf is swung back and the hall's light spills over the floor
      const night = shadeA > 0.2;
      px(x, top, w, bottom - top, night ? '#3b3a52' : '#efe4b8'); px(x, top, w, 3, night ? '#2a2940' : '#d9cf9f');
      px(x, top, 3, bottom - top, C.doorLo); px(x + 1, top + 2, 1, 7, C.door); px(x + 1, top + 14, 1, 12, C.door); px(x + 2, top + 17, 1, 1, C.knob);
      for (let k = 0; k < 7; k++) { px(x - 1 + k, bottom + 1 + (k >> 1), w + 2 - k * 2 + 0, 1, night ? 'rgba(160,170,255,.14)' : 'rgba(255,240,170,.22)'); }
    } else {
      px(x, top, w, bottom - top, C.door);
      px(x + 2, top + 2, w - 4, 8, C.doorLo); px(x + 3, top + 3, w - 6, 6, shadeA > 0.2 ? '#27304a' : '#a8c6d8');
      px(x + 2, top + 13, w - 4, 15, C.doorLo); px(x + 3, top + 14, w - 6, 13, C.door);
      px(x + w - 3, top + 16, 2, 1, C.knob);
    }
    const lit = S.needs.length && blinkOn(t, 2);
    px(x + 4, top - 6, 6, 1, '#555'); px(x + 5, top - 5, 4, 3, lit ? C.alarm : '#5b2a26');
    if (lit) { px(x + 3, top - 5, 1, 1, '#ff8a7a'); px(x + 10, top - 5, 1, 1, '#ff8a7a'); px(x + 4, top - 2, 6, 1, 'rgba(255,90,70,.35)'); }
  }
  function drawBoard() {
    const n = now();
    openHelps().slice(0, 6).forEach((h, i) => {
      const age = Math.min(1, (n - h.ts) / (6 * 3600000)), sx = BOARD.x + 2 + (i % 3) * 7, sy = BOARD.y + 2 + Math.floor(i / 3) * 8;
      const col = mix(C.sticky, '#cfa642', age), lo = mix(C.stickyLo, '#8a6a2a', age);   // notes yellow with age
      px(sx, sy, 5, 5, col); px(sx + 1, sy + 2, 3, 1, lo); px(sx + 1, sy + 3, 2, 1, lo);
      px(sx + 2, sy, 1, 1, colorFor(h.from.label));
      if (age > 0.35) { px(sx + 4, sy + 4, 1, 1, C.cork); px(sx + 3, sy + 4, 1, 1, lo); }   // the corner curls
    });
  }
  let tallyKey = '', tallyN = 0;
  function drawWhiteboard() {   // one tally mark for each "done" check-in today
    const k = S.events.size + '|' + new Date().getDate();
    if (k !== tallyKey) {
      tallyKey = k;
      const day = new Date(); day.setHours(0, 0, 0, 0);
      tallyN = [...S.events.values()].filter(e => e.kind === 'post' && e.type === 'checkin' && /^done\b/i.test(e.text || '') && e.ts >= day.getTime()).length;
    }
    const B = WHITEBOARD, n = Math.min(tallyN, 20);
    px(B.x + 2, B.y + 2, 6, 1, '#2f5fb0'); px(B.x + 9, B.y + 2, 3, 1, '#2f5fb0');   // a scribbled title
    for (let gI = 0; gI * 5 < n; gI++) {
      const cnt = Math.min(5, n - gI * 5), gx = B.x + 2 + (gI % 2) * 9, gy = B.y + 5 + Math.floor(gI / 2) * 5;
      for (let q = 0; q < Math.min(4, cnt); q++) px(gx + q * 2, gy, 1, 4, '#1b1b1b');
      if (cnt === 5) for (let q = 0; q < 7; q++) px(gx + q, gy + 3 - Math.round(q / 2), 1, 1, '#c93b2e');
    }
    if (!n) px(B.x + 4, B.y + 9, 11, 1, '#d4d8d4');
  }
  // Network Guard on top of the rack: green nothing open (or notices), amber a warning, red a critical, dark unknown.
  // Only when one is set up (PARTY_LINE_GUARD_URL): otherwise no lamp and no word of it. /api/config says; a server
  // too old to have it says the same thing in each poll.
  const guardOn = () => CFG.guard != null ? CFG.guard : !!(S.guard && S.guard.on);
  function guardLevel() {
    const g = S.guard;
    if (!g || !g.on || !g.ok) return 'off';
    return g.worst === 'critical' ? 'critical' : g.worst === 'warning' ? 'warning' : 'ok';
  }
  function guardWords() {
    const g = S.guard, lv = guardLevel();
    if (!g || !g.on) return 'Network Guard: not connected';
    if (!g.ok) return 'Network Guard: unreachable';
    const open = (g.findings || []).filter(f => f.sev !== 'notice').length;
    return 'Network Guard: ' + (lv === 'ok' ? 'nothing open' : open + ' open, worst ' + g.worst);
  }
  function drawGuardLamp(t) {
    const { x, w, top } = RACK, lv = guardLevel();
    const col = { ok: '#4dff7a', warning: C.amber, critical: C.alarm, off: '#3a3d44' }[lv];
    const on = lv !== 'critical' || blinkOn(t, 1.5);
    px(x + 7, top - 3, w - 14, 3, '#1b1c20'); px(x + 8, top - 2, w - 16, 1, on ? col : mix(col, '#1b1c20', 0.6));
    if (lv !== 'off' && on) px(x + 8, top - 3, w - 16, 1, mix(col, '#ffffff', 0.45));
  }
  function drawRack(t) {
    const { x, w, top, bottom } = RACK, n = now();
    if (guardOn()) drawGuardLamp(t);
    px(x, top, w, bottom - top, C.rack); px(x, top, w, 1, C.rackHi); px(x, top, 1, bottom - top, C.rackHi);
    for (let u = 0; u < 6; u++) {
      const uy = top + 3 + u * 6;
      px(x + 2, uy, w - 4, 4, C.unit); px(x + 2, uy + 4, w - 4, 1, '#1a1b1f'); px(x + 10, uy + 1, 6, 2, '#24252a');
      for (let l = 0; l < 3; l++) px(x + 3 + l * 2, uy + 1, 1, 1, hash(u * 31 + l * 7 + (MOTION ? Math.floor(t * 2 + u) : 0)) % 3 ? C.led : C.ledOff);
    }
    if (S.rackFlash > n) {   // a claim was touched: amber outline, hazard tape and sparks
      if (blinkOn(t, 4)) { px(x - 1, top - 1, w + 2, 1, C.amber); px(x - 1, bottom, w + 2, 1, C.amber); px(x - 1, top, 1, bottom - top, C.amber); px(x + w, top, 1, bottom - top, C.amber); }
      for (const ty of [top + 12, top + 27]) for (let k = 0; k < w; k++) px(x + k, ty, 1, 3, ((k + (MOTION ? Math.floor(t * 6) : 0)) >> 1) % 2 ? '#1b1b1b' : '#f2c200');
      for (let k = 0; k < 6; k++) {
        const hh = hash(k * 13 + (MOTION ? Math.floor(t * 10) : 3)), sx = x + 2 + hh % (w - 3), sy = top + 4 + (hh >>> 5) % (bottom - top - 8);
        px(sx, sy, 1, 1, k % 2 ? '#fff6a0' : '#ffb84a'); if (k % 3 === 0) px(sx + 1, sy - 1, 1, 1, '#ffffffbb');
      }
    }
    allClaims().slice(0, 5).forEach((c, i) => {   // a padlock per claim, in the holder's colour, its bar draining to the deadline
      const lx = x - 5, ly = top + 3 + i * 7;
      px(lx + 1, ly, 2, 1, '#cfcfcf'); px(lx, ly + 1, 1, 2, '#cfcfcf'); px(lx + 3, ly + 1, 1, 2, '#cfcfcf');
      px(lx, ly + 3, 4, 3, c.color); px(lx + 1, ly + 4, 2, 1, '#00000055');
      if (c.until) {
        const rem = (c.until - n) / 3600000, f = Math.max(0, Math.min(1, rem)), full = Math.round(4 * f);
        px(lx, ly + 6, 4, 1, '#1b1b1b'); if (full) px(lx, ly + 6, full, 1, rem < 0.1 ? C.alarm : rem < 0.25 ? C.amber : '#7cf0a8');
      }
    });
  }
  function drawZs(t) {
    for (const w of workers.values()) {
      if (w.path.length || !w.atSeat) continue;
      const p = poseOf(w);
      if (p !== 'sleep' && p !== 'lounge') continue;
      if (p === 'lounge' && idleMin(w) < LOUNGE_MIN + 60) continue;   // dozing off on the couch
      const k = MOTION ? (t * 0.8 + (w.seed % 10) / 10) % 1 : 0.3, zx = Math.round(w.x) + 3 + Math.round(k * 3), zy = headTop(w) - 3 - Math.round(k * 6);
      ZED.forEach((r, j) => [...r].forEach((ch, i) => { if (ch === 'x') px(zx + i, zy + j, 1, 1, '#d9e6ff'); }));
    }
  }

  // ---- effects: bursts, paper planes, hearts. Each is a pure function of its age, so a frame costs nothing to keep.
  const FX = [];
  const CONFETTI = ['#ff4d6d', '#ffd23f', '#4dff7a', '#4db8ff', '#c77dff', '#ffffff', '#ff9a3c'];
  const STATIC_FX = { confetti: 3, badge: 1 };
  function fx(kind, o) {
    if (!MOTION && !STATIC_FX[kind]) { if (o && o.done) o.done(); return; }   // reduced motion: only the static badges
    FX.push(Object.assign({ kind, t0: now(), seed: Math.floor(Math.random() * 1e6) }, o));
    if (FX.length > 40) FX.shift();
  }
  function drawFx() {
    const n = now();
    for (let i = FX.length - 1; i >= 0; i--) {
      const f = FX[i], dur = f.dur || ({ confetti: 1.9, badge: 3, plane: 1.2, puff: 0.55, heart: 1.5, sparkle: 0.8, lockpop: 0.9 }[f.kind] || 1);
      const real = (n - f.t0) / 1000 / (f.slow || 1), life = MOTION ? dur : dur * (STATIC_FX[f.kind] || 1);
      if (real >= life) { if (f.done) f.done(); FX.splice(i, 1); continue; }
      const a = MOTION ? real : Math.min(real, 0.7), u = a / dur;
      if (f.kind === 'confetti') {
        for (let k = 0; k < 24; k++) {
          const hh = hash(f.seed + k * 17), ang = (-165 + (hh % 150)) * Math.PI / 180, sp = 14 + (hh >>> 8) % 22;
          if (MOTION && u > 0.8 && k % 2) continue;
          px(Math.round(f.x + Math.cos(ang) * sp * a), Math.round(f.y + Math.sin(ang) * sp * a + 30 * a * a), 1 + (k % 5 === 0 ? 1 : 0), 1, CONFETTI[k % CONFETTI.length]);
        }
      } else if (f.kind === 'badge') {   // a green check that rises over the head
        const bx = Math.round(f.x) - 3, by = Math.round(f.y - 9 - Math.min(3, a * 14));
        px(bx + 1, by, 5, 7, '#0a6a2a'); px(bx, by + 1, 7, 5, '#0a6a2a'); px(bx + 1, by + 1, 5, 5, '#2fd45f');
        px(bx + 1, by + 3, 1, 1, '#fff'); px(bx + 2, by + 4, 1, 1, '#fff'); px(bx + 3, by + 3, 1, 1, '#fff'); px(bx + 4, by + 2, 1, 1, '#fff'); px(bx + 5, by + 1, 1, 1, '#fff');
        if (MOTION && u < 0.25) { px(bx - 2, by - 1, 1, 1, '#ffd23f'); px(bx + 8, by + 1, 1, 1, '#ffd23f'); px(bx + 3, by - 3, 1, 1, '#ffd23f'); }
      } else if (f.kind === 'plane') {
        const pu = Math.min(1, u), x = f.a.x + (f.b.x - f.a.x) * pu, y = f.a.y + (f.b.y - f.a.y) * pu - Math.sin(pu * Math.PI) * 9;
        const dir = f.b.x >= f.a.x ? 1 : -1;
        for (let k = 1; k <= 3; k++) { const q = Math.max(0, pu - k * 0.05); px(Math.round(f.a.x + (f.b.x - f.a.x) * q), Math.round(f.a.y + (f.b.y - f.a.y) * q - Math.sin(q * Math.PI) * 9), 1, 1, `rgba(255,255,255,${0.5 - k * 0.14})`); }
        const X = Math.round(x), Y = Math.round(y);
        px(dir > 0 ? X : X + 1, Y, 4, 1, '#ffffff'); px(dir > 0 ? X + 1 : X + 2, Y + 1, 3, 1, '#d6dbe6'); px(dir > 0 ? X + 3 : X, Y - 1, 1, 1, '#ffffff');
      } else if (f.kind === 'puff') {
        for (let k = 0; k < 6; k++) { const ang = k * 1.047 + (f.seed % 7), r = 1 + a * 9; px(Math.round(f.x + Math.cos(ang) * r), Math.round(f.y + Math.sin(ang) * r * 0.7), 1, 1, `rgba(235,235,235,${0.8 - u * 0.8})`); }
      } else if (f.kind === 'heart') {
        const hx = Math.round(f.x + Math.sin(a * 5) * 1.5), hy = Math.round(f.y - a * 8);
        sprite5(['.x.x.', 'xxxxx', '.xxx.', '..x..'], hx - 2, hy, `rgba(255,107,138,${1 - u * u})`);
      } else if (f.kind === 'sparkle') {
        const r = Math.round(1 + u * 3), c = `rgba(255,240,160,${1 - u})`;
        px(Math.round(f.x) - r, Math.round(f.y), r * 2 + 1, 1, c); px(Math.round(f.x), Math.round(f.y) - r, 1, r * 2 + 1, c);
      } else if (f.kind === 'lockpop') {
        const lx = Math.round(f.x), ly = Math.round(f.y - a * 14 + 22 * a * a - 8 * a);
        px(lx + 1, ly, 2, 1, '#cfcfcf'); px(lx, ly + 1, 1, 2, '#cfcfcf'); px(lx + 3, ly + 1, 1, 2, '#cfcfcf'); px(lx, ly + 3, 4, 3, f.color || '#888');
      }
    }
  }
  const headSpot = w => ({ x: Math.round(w.x), y: headTop(w) });
  function deskSpot(w) {   // where a paper plane lands: the screen, or the worker if it has no desk
    if (w.slot >= 0) { const s = SLOTS[w.slot], R = ROWS[s.r]; return { x: s.x + 6, y: R.top - 5 }; }
    return { x: Math.round(w.x), y: Math.round(w.y) - 6 };
  }

  // ---- the office cat: it moves only when something happens (a session needs you, the longest-idle desk changes)
  const CAT = { x: 100, y: AISLE, stem: null, desk: -1, queue: [], hop: null, key: '', mode: 'sit', face: 1, step: 0, placed: false, until: 0 };
  const CAT_SIT = ['o....o', 'oooooo', 'oeooeo', 'oowwoo', '.oooo.', 'oooooo', 'owoowo'];
  const CAT_LOAF = ['o.o......', 'ooooooo..', 'oeooooooo', '.wwwwww..'];
  const CAT_WALK = ['.....o.o', '.dd.oooo', 'd.oooeoo', 'd.oooooo', '..oooooo'];
  const CAT_LEGS = ['..o.o.o.o', '..oo.oo.o'];
  const CAT_PAL = { o: '#d9822b', d: '#a85a1a', w: '#f4e4c8', e: '#1b1b1b' };
  function catSpot(key) {
    if (key === 'door') return { x: 14, y: 64, stem: 14, mode: 'watch', desk: -1 };
    if (key === 'couch') return { x: 39, y: 108, stem: COUCH_GAP, mode: 'nap', desk: -1 };
    if (key.startsWith('desk:')) { const i = +key.slice(5), s = SLOTS[i], R = ROWS[s.r], gx = s.x + 25; return { x: gx, y: R.bottom - 1, stem: gx, mode: 'sit', desk: -1 }; }   // on the floor in the gap beside the desk, never on its worker
    return { x: 155, y: AISLE, stem: null, mode: 'sit', desk: -1 };   // the open floor by the coffee machine (the switchboard corner is the operator's)
  }
  function catRoute(spot) {
    const q = [], pts = [];
    if (CAT.desk >= 0) { q.push({ k: 'hop', x: CAT.x, y: AISLE, desk: -1 }); }
    else if (CAT.stem != null) pts.push([CAT.stem, CAT.y], [CAT.stem, AISLE]);
    const sx = spot.stem != null ? spot.stem : spot.x;
    pts.push([sx, AISLE]);
    if (spot.desk >= 0) { q.push({ k: 'walk', pts }, { k: 'hop', x: spot.x, y: spot.y, desk: spot.desk }); }
    else { if (spot.stem != null) pts.push([sx, spot.y], [spot.x, spot.y]); else pts.push([spot.x, AISLE]); q.push({ k: 'walk', pts }); }
    return q;
  }
  function catThink() {
    let want = null;
    if (S.needs.length) want = 'door';
    else {
      const idleOn = k => { const m = /^desk:(\d+)/.exec(k || ''); const w = m && slotOwner(+m[1]); return w && w.status === 'idle'; };
      if (idleOn(CAT.key)) want = CAT.key;
      else {
        let best = null, bm = -1;
        for (const w of workers.values()) if (w.slot >= 0 && !w.leaving && w.status === 'idle' && idleMin(w) > bm) { bm = idleMin(w); best = w; }
        if (best) want = 'desk:' + best.slot;
        else if (![...workers.values()].some(w => w.couch === 2 || w.couchTo === 2) && [...workers.values()].some(w => w.couch >= 0)) want = 'couch';
        else want = 'aisle';
      }
    }
    if (want === CAT.key) return;
    CAT.key = want;
    const sp = catSpot(want);
    if (!CAT.placed || !MOTION || !S.loaded) {   // first sight, or reduced motion: it is simply there
      CAT.placed = true; CAT.queue = []; CAT.hop = null; CAT.x = sp.x; CAT.y = sp.y; CAT.stem = sp.stem; CAT.desk = sp.desk; CAT.mode = sp.mode; return;
    }
    CAT.queue = catRoute(sp); CAT.hop = null; CAT.want = sp; CAT.mode = 'walk';
  }
  function updateCat(dt) {
    if (CAT.hop) {
      const h = CAT.hop, u = Math.min(1, (now() - h.t0) / h.dur);
      CAT.x = h.x0 + (h.x - h.x0) * u; CAT.y = h.y0 + (h.y - h.y0) * u; CAT.lift = Math.sin(u * Math.PI) * 5;
      if (u >= 1) { CAT.x = h.x; CAT.y = h.y; CAT.desk = h.desk; CAT.lift = 0; CAT.hop = null; }
      return;
    }
    const st = CAT.queue[0];
    if (!st) { if (CAT.mode === 'walk' && CAT.want) { CAT.stem = CAT.want.stem; CAT.mode = CAT.want.mode; CAT.desk = CAT.want.desk; } return; }
    if (st.k === 'hop') { CAT.hop = { x0: CAT.x, y0: CAT.y, x: st.x, y: st.y, desk: st.desk, t0: now(), dur: 0.45 }; CAT.queue.shift(); CAT.mode = 'walk'; return; }
    let left = 17 * dt;
    while (left > 0 && st.pts.length) {
      const [tx, ty] = st.pts[0], dx = tx - CAT.x, dy = ty - CAT.y, d = Math.hypot(dx, dy);
      if (dx) CAT.face = dx > 0 ? 1 : -1;
      if (d <= left) { CAT.x = tx; CAT.y = ty; st.pts.shift(); left -= d; CAT.step += d; } else { CAT.x += dx / d * left; CAT.y += dy / d * left; CAT.step += left; left = 0; }
    }
    if (!st.pts.length) CAT.queue.shift();
  }
  function catKey() {
    if (CAT.desk >= 0 && !CAT.hop) return ROWS[SLOTS[CAT.desk].r].bottom + 0.2;
    if (CAT.stem === COUCH_GAP && CAT.y > 100) return 108.2;
    return CAT.y + 0.02;
  }
  function drawCat(t) {
    const x = Math.round(CAT.x), y = Math.round(CAT.y - (CAT.lift || 0));
    const flip = (rows) => CAT.face < 0 ? rows.map(r => [...r].reverse().join('')) : rows;
    const moving = CAT.queue.length || CAT.hop;
    if (moving) {
      const rows = CAT_WALK.concat([CAT_LEGS[Math.floor(CAT.step / 3) % 2]]);
      art(flip(rows), x - 4, y - 5, CAT_PAL);
    } else if (CAT.mode === 'nap') {
      const rows = CAT_LOAF.slice();
      art(CAT.face < 0 ? flip(rows) : rows, x - 4, y - 3, CAT_PAL);
      if (MOTION && Math.floor(t * 0.5) % 2) px(x + 3, y - 5, 1, 1, 'rgba(255,255,255,.55)');   // a tiny breath
      const k = MOTION ? (t * 0.6 + 0.2) % 1 : 0.3; sprite5(['xx', '.x', 'x.', 'xx'], x + 2 + Math.round(k * 2), y - 6 - Math.round(k * 4), 'rgba(217,230,255,.8)');
    } else {
      art(CAT_SIT, x - 3, y - 6, CAT_PAL);
      const wag = MOTION ? Math.floor(t * 2) % 2 : 0;   // the tail
      px(x + 3, y - 2 + wag, 1, 2, CAT_PAL.d); px(x + 4, y - 3 + wag, 1, 1, CAT_PAL.d);
      if (CAT.mode === 'watch' && MOTION && Math.floor(t * 0.7) % 4 === 0) px(x - 2, y - 4, 1, 1, '#1b1b1b');
    }
  }

  // ---- ambient window life: rain, snow, pigeons, dust in the sunbeams
  function drawWindowLife(t, d, wx) {
    for (const [wi, w] of WINS.entries()) {
      if (wx === 'rain') {
        for (let k = 0; k < 16; k++) {
          const hh = hash(k * 7 + wi * 91), x = w.x + hh % w.w, y = w.y + ((MOTION ? t * 34 : 0) + hh % w.h + k * 5) % (w.h - 5);
          px(x, Math.round(y), 1, 3, 'rgba(190,215,245,.75)');
        }
      } else if (wx === 'snow') {
        for (let k = 0; k < 14; k++) {
          const hh = hash(k * 11 + wi * 37), y = w.y + ((MOTION ? t * 5 : 0) + hh % w.h) % (w.h - 3), x = w.x + (hh >>> 6) % w.w + Math.round(MOTION ? Math.sin(t * 0.8 + k) : 0);
          px(Math.min(w.x + w.w - 1, Math.max(w.x, x)), Math.round(y), 1, 1, '#ffffff');
        }
      }
      // pigeons on the sill by day, in spells of 25 minutes
      const hr = d.getHours() + d.getMinutes() / 60;
      if (hr > 7 && hr < 18.5 && wx === 'clear') {
        const spell = Math.floor(d.getTime() / 1500000);
        if (hash(spell * 5 + wi) % 100 < 38) {
          const px0 = w.x + 3 + hash(spell + wi * 3) % (w.w - 9), by = w.y + w.h + 1, bob = MOTION && Math.floor(t * 2.2 + wi) % 4 === 0 ? 1 : 0;
          px(px0, by - 3, 5, 3, '#8f94a3'); px(px0 + 3, by - 5 + bob, 2, 2, '#6f7488'); px(px0 + 5, by - 4 + bob, 1, 1, '#e8a83a'); px(px0 + 4, by - 4 + bob, 1, 1, '#1b1b1b');
          px(px0, by - 2, 2, 1, '#6f7488'); px(px0 + 3, by - 2, 1, 1, '#4fa07a'); px(px0 + 1, by, 1, 1, '#c97b8a'); px(px0 + 3, by, 1, 1, '#c97b8a');
        }
      }
    }
    if (MOTION && BEAMS.length) {   // dust drifting through the light
      for (let k = 0; k < 7; k++) {
        const bm = BEAMS[k % BEAMS.length], y = 42 + Math.floor((t * 2.2 + k * 11) % 60), r = bm.rows[y - bm.y0];
        if (r) px(r[0] + 1 + (hash(k * 5) % (r[1] - 2)) + Math.round(Math.sin(t * 0.7 + k)), y, 1, 1, 'rgba(255,255,255,.5)');
      }
    }
  }
  const glows = new Map();   // one small pre-drawn glow per screen colour
  let bgKey = '';
  function draw(ts) {
    const t = MOTION ? ts / 1000 : REDUCED_T, d = clockDate(), n = now();
    const hr = d.getHours() + d.getMinutes() / 60, wx = weatherAt(d);
    const bk = d.getHours() * 60 + d.getMinutes() + '|' + wx + '|' + (FORCE.hr == null ? '' : 'f');
    if (bk !== bgKey) { bgKey = bk; buildBg(d, wx); }
    const ls = lightSig(hr, wx);
    if (ls !== shadeSig) buildShade(hr, wx, ls);
    g = ctx;
    ctx.drawImage(bg, 0, 0);
    drawWindowLife(t, d, wx);
    drawFan(62, t); drawFan(118, t);
    // ceiling tubes: lit over desks in use, dark over empty ones, at night
    if (shadeA > 0.2) for (const [i, tx] of [28, 84, 140].entries()) {
      const lo = [0, 56, 112][i], hi = [56, 112, 180][i];
      const on = [...workers.values()].some(w => !w.leaving && w.slot >= 0 && SLOTS[w.slot].x >= lo && SLOTS[w.slot].x < hi) || (i === 0 && S.relay && S.relay.live);
      if (on) { px(tx, 4, 16, 1, C.tube); px(tx + 1, 5, 14, 1, '#ece6cc'); }
    }
    for (const f of KIT.wall) f(t);
    drawDoor(t); drawBoard(); drawWhiteboard(); drawRack(t);
    const items = [];
    for (const f of KIT.floor) f(t, items);
    SLOTS.forEach((s, i) => items.push([ROWS[s.r].bottom, () => drawDesk(i, t)]));
    items.push([100, () => drawOperatorDesk(t)], [98.5, () => drawCooler(t)], [99.5, () => drawCoffee(t)]);
    for (const p of PLANTS) items.push([p.y - 0.4, () => drawPlant(p, t)]);
    items.push([100.9, drawCouchBack], [108.5, drawCouchFront]);
    const lit = fn => { LIFT = true; fn(); LIFT = false; };
    if (S.relay && S.relay.live) items.push([OP_SEAT.y, () => lit(() => drawWorker(OPW, t))]); else items.push([OP_SEAT.y, drawChair]);
    for (const w of workers.values()) { items.push([w.y + 0.01, () => lit(() => drawWorker(w, t))]); if (w.helpers && w.helpers.length && w.slot >= 0 && !w.leaving) items.push([ROWS[SLOTS[w.slot].r].top - 3, () => lit(() => drawHelpers(w, t))]); }
    items.push([catKey(), () => lit(() => drawCat(t))]);
    items.sort((a, b) => a[0] - b[0]).forEach(it => it[1]());
    drawZs(t);
    drawFx();
    if (shadeA > 0.015 || shadeSig) ctx.drawImage(shade, 0, 0);
    // glows go on top of the shade, so they read at night: a working desk is lit by its screen, in its colour
    for (const w of workers.values()) {
      if (w.slot < 0 || !w.atSeat || w.leaving) continue;
      const st = screenState(w);
      if (st !== 'busy' && st !== 'shell') continue;
      const s = SLOTS[w.slot], R = ROWS[s.r], col = actColors(w)[0], k = shadeA > 0.2 ? 1.5 : 1;
      const gk = col + k;
      let gc = glows.get(gk);
      if (!gc) { gc = mkCanvas(); gc.width = 30; gc.height = 20; const c2 = gc.getContext('2d'); ell(c2, 15, 10, 14, 9, rgba(col, 0.03 * k)); ell(c2, 15, 9, 9, 6, rgba(col, 0.035 * k)); glows.set(gk, gc); }
      ctx.drawImage(gc, s.x - 5, R.top - 9);
    }
    for (const w of workers.values()) {
      if (w.status !== 'waiting' || w.slot < 0 || !w.atSeat || shadeA < 0.15) continue;
      const s = SLOTS[w.slot], R = ROWS[s.r];
      if (blinkOn(t, 2.5)) ell(ctx, s.x + 6, R.top - 3, 9, 6, 'rgba(255,60,40,.10)');
    }
    for (const f of KIT.glow) f(t);
  }

  // ------------------------------------------------------------------ overlay: hit areas, bubbles, tooltip
  const stage = $('stage'), over = $('over'), tipEl = $('tip');
  const hits = new Map(), bubs = new Map(), tags = new Map();
  function setRect(el, r) {
    const v = `${r[0]},${r[1]},${r[2]},${r[3]},${H}`;   // in percent of the room, which can grow
    if (el._r === v) return;
    el._r = v;
    el.style.left = (r[0] / W * 100) + '%'; el.style.top = (r[1] / H * 100) + '%';
    el.style.width = (r[2] / W * 100) + '%'; el.style.height = (r[3] / H * 100) + '%';
  }
  function hitFor(key, label, onClick) {
    let el = hits.get(key);
    if (!el) {
      el = document.createElement('button');
      el.type = 'button'; el.className = 'hit';
      el.addEventListener('click', () => onClick(key));
      el.addEventListener('pointerenter', () => showTip(key, el));
      el.addEventListener('pointerleave', hideTip);
      el.addEventListener('focus', () => showTip(key, el));
      el.addEventListener('blur', hideTip);
      over.appendChild(el);
      hits.set(key, el);
    }
    if (el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label);
    return el;
  }
  function hoverText(w) {
    let t = w.label + ': ' + statusWord(w);
    const a = w.status === 'busy' ? actOf(w) : null;
    if (a && AW[a.kind]) t += ', ' + AW[a.kind] + ' (' + ACT_COLOUR[a.kind] + ' screen)';
    else if (w.status === 'shell') t += ' (orange screen)';
    if (olderTwin(w)) t += '. Another session with this name was active more recently.';
    if (w.helpers && w.helpers.length) {
      const hs = w.helpers, nm = h => String(h.name || h.type || 'helper').slice(0, 40);
      t += (olderTwin(w) ? ' With ' : ', with ') + hs.length + (hs.length === 1 ? ' helper: ' : ' helpers: ') + hs.slice(0, 3).map(nm).join(', ') + (hs.length > 3 ? ' and ' + (hs.length - 3) + ' more' : '');
    }
    return t;
  }
  // Two sessions with one name (a restart, a second window): the one active less recently is greyed on its plate.
  // "release-notes-and-follow-ups" -> "release…w-ups": keep both ends, since names often share a start
  let tagFit = 0;   // bumped when the plate font or scale changes, so each plate re-fits its name
  // The longest middle cut of a name that fits its plate: across it, or, on the two-line plates of a big
  // window, down it (the text wraps, so only its height can overflow). False: not even three letters fit.
  function fitName(nm, full) {
    const two = root.classList.contains('big2');
    const fits = n => { nm.textContent = cutMid(full, n); return !nm.clientWidth || (two ? nm.scrollHeight <= nm.clientHeight + 1 : nm.scrollWidth <= nm.clientWidth); };
    if (fits(full.length)) return true;
    let lo = 2, hi = full.length;   // lo fits (or is too short to try), hi doesn't
    while (hi - lo > 1) { const n = (lo + hi) >> 1; if (fits(n)) lo = n; else hi = n; }
    return lo > 2 && fits(lo);
  }
  function cutMid(t, n) {
    if (t.length <= n) return t;
    const head = Math.ceil((n - 1) * 0.6), tail = n - 1 - head;
    return t.slice(0, head).replace(/[-_\s]+$/, '') + '…' + t.slice(t.length - tail).replace(/^[-_\s]+/, '');
  }
  function plateName(w) { const m = /^(.*\S)\s*\[\d+\]$/.exec(w.label); return m ? m[1] : w.label; }
  function olderTwin(w) {
    const nm = plateName(w);
    for (const o of workers.values()) if (o !== w && !o.leaving && o.slot >= 0 && plateName(o) === nm && (o.updatedAt || 0) > (w.updatedAt || 0)) return true;
    return false;
  }
  function workerRect(w) {
    if (w.atSeat && w.slot >= 0 && !w.path.length) { const s = SLOTS[w.slot], R = ROWS[s.r]; return [s.x, R.top - 9, DESK_W, R.bottom - R.top + 9]; }
    if (w.atSeat && w.couch >= 0 && !w.path.length) return [Math.round(w.x) - 4, Math.round(w.y) - 8, 9, 9];
    return [Math.round(w.x) - 4, Math.round(w.y) - 14, 9, 15];
  }
  function syncOverlay() {
    const n = now(), keep = new Set(['op', 'rack', 'board', 'door', 'cat']);
    setRect(hitFor('door', S.needs.length ? S.needs.length + ' waiting on you' : 'The door', openNeeds), HITS.door);
    setRect(hitFor('board', 'Help board: ' + openHelps().length + ' open', () => openInfo('board')), HITS.board);
    setRect(hitFor('rack', 'Server rack: ' + allClaims().length + ' claims.' + (guardOn() ? ' ' + guardWords() : ''), () => openInfo('rack')), HITS.rack);
    setRect(hitFor('op', 'Message a session', () => openCompose()), HITS.op);
    setRect(hitFor('cat', 'The office cat', petCat), [Math.round(CAT.x) - 5, Math.round(CAT.y - (CAT.lift || 0)) - 8, 10, 9]);
    for (const w of workers.values()) {
      keep.add(w.sid);
      setRect(hitFor(w.sid, hoverText(w), openWorker), workerRect(w));
    }
    for (const h of KIT.hits) if (!h.on || h.on()) { keep.add(h.key); setRect(hitFor(h.key, h.label(), h.click), h.rect()); }
    for (const [k, el] of hits) if (!keep.has(k)) { el.remove(); hits.delete(k); if (tipKey === k) hideTip(); }
    // nameplates: under each desk with someone at it; at 2x a compact tab, below 2x just the status square
    const plated = new Set();
    for (const w of workers.values()) {
      if (w.slot < 0 || w.leaving) continue;
      plated.add(w.sid);
      let t = tags.get(w.sid);
      if (!t) { t = document.createElement('div'); t.className = 'tag'; over.appendChild(t); tags.set(w.sid, t); }

      const st = isWaiting(w) ? 'need' : w.status === 'busy' ? 'busy' : w.status === 'shell' ? 'shell' : 'idle';
      if (t._st !== st) { t.classList.remove('need', 'busy', 'shell', 'idle'); t.classList.add(st); t._st = st; }
      t.classList.toggle('old', olderTwin(w));
      const sl = SLOTS[w.slot], R = ROWS[sl.r];
      setRect(t, [sl.x - 2, R.bottom + 1, DESK_W + 4, 5]);
      if (t._l !== w.label || t._f !== tagFit) {   // the longest middle cut of the name that fits the tab; again when the size changes
        t._l = w.label; t._f = tagFit;
        const nm = el('span', 'n', '');
        t.textContent = '';
        t.append(el('i', 'dot'), nm);
        t.classList.remove('dotonly');
        if (!fitName(nm, plateName(w))) t.classList.add('dotonly');   // no room for a name: the status square alone
      }
    }
    for (const [k, t] of tags) if (!plated.has(k)) { t.remove(); tags.delete(k); }
    // bubbles: a passing remark, or the standing "needs you" on a waiting worker
    const owners = [...workers.values(), OPW];
    const live = new Set(), placed = [];
    for (const w of owners) {
      let b = w.bubble && w.bubble.until > n ? w.bubble : null;
      if (!b && isWaiting(w) && !w.leaving) b = { text: 'Needs you', kind: 'need', who: '', born: 0 };
      if (!b && !w.leaving && S.asks.some(a => a.sid === w.sid)) b = { text: 'Asks you', kind: 'asks', who: '', born: 0 };
      if (!b) continue;
      live.add(w.sid);
      let el = bubs.get(w.sid);
      if (!el) {
        el = document.createElement('div'); el.className = 'bub'; el.innerHTML = '<span class="t"></span>'; over.appendChild(el); bubs.set(w.sid, el);
        el.title = 'Click to open';
        el.addEventListener('click', () => { if (w.sid === 'op') openCompose(); else openWorker(w.sid); });
      }
      const sig = b.kind + '|' + b.who + '|' + b.text;
      if (el._sig !== sig) {
        el._sig = sig;
        el.className = 'bub ' + (b.kind || '') + (REDUCED ? '' : ' pop');
        const span = el.firstChild;
        span.textContent = '';
        if (b.who) { const bb = document.createElement('b'); bb.textContent = b.who; span.appendChild(bb); }
        span.appendChild(document.createTextNode(b.text));
      }
      placeBubble(el, w.x, w.sid === 'op' ? OP_SEAT.y - 12 : headTop(w), placed);
    }
    for (const [k, el] of bubs) if (!live.has(k)) { el.remove(); bubs.delete(k); }
  }
  function placeBubble(el, ax, ay, placed) {
    const sw = stage.clientWidth, sh = stage.clientHeight, kx = sw / W, ky = sh / H;
    const bw = el.offsetWidth, bh = el.offsetHeight;
    const left = Math.max(2, Math.min(sw - bw - 2, ax * kx - bw / 2));
    let top = Math.max(2, ay * ky - bh - 6);
    // neighbours stack upward instead of printing over each other
    for (let k = 0; k < 4; k++) {
      const hit = placed.find(r => left < r.l + r.w && left + bw > r.l && top < r.t + r.h && top + bh > r.t);
      if (!hit) break;
      top = Math.max(2, hit.t - bh - 3);
    }
    placed.push({ l: left, t: top, w: bw, h: bh });
    const v = `${Math.round(left)},${Math.round(top)}`;
    if (el._p === v) return;
    el._p = v;
    el.style.transform = `translate(${Math.round(left)}px,${Math.round(top)}px)`;
    el.style.setProperty('--tail', Math.max(6, Math.min(bw - 6, ax * kx - left)) + 'px');
  }
  function clip(s, n) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function petCat() { for (let k = 0; k < 2; k++) setTimeout(() => fx('heart', { x: CAT.x + (k ? 3 : -2), y: CAT.y - 9 }), k * 250); }
  function say(w, text, o = {}) {
    text = clip(text, 110);
    if (!w || !text) return;
    const n = now();
    w.bubble = { text, who: o.who || '', kind: o.kind || '', born: n, until: n + Math.min(9000, 3800 + text.length * 45) };
    const active = [...workers.values(), OPW].filter(x => x.bubble && x.bubble.until > n).sort((a, b) => a.bubble.born - b.bubble.born);
    while (active.length > 3) active.shift().bubble.until = n;
  }

  let tipKey = null;
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function ago(ms) {
    const m = Math.round((now() - ms) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    const h = Math.round(m / 60);
    return h < 48 ? h + ' h ago' : Math.round(h / 24) + ' days ago';
  }
  function statusWord(w) {
    if (w.status === 'busy') return 'Working';
    if (w.status === 'shell') return 'In a shell';
    if (isWaiting(w)) return 'Waiting on you';
    if (w.status === 'idle') { const m = idleMin(w); return m >= 60 ? 'Idle ' + Math.round(m / 60) + ' h' : m >= 1 ? 'Idle ' + Math.round(m) + ' min' : 'Idle'; }
    return w.status || 'Unknown';
  }
  const folder = p => (p || '').split('/').filter(Boolean).pop() || '';
  function tipContent(key) {
    const box = document.createDocumentFragment();
    if (KIT.tips[key]) { KIT.tips[key](box); return box; }
    if (key === 'op') {
      box.appendChild(el('b', '', 'The operator'));
      box.appendChild(el('div', 'm', S.relay && S.relay.live ? 'Carries your messages, so sessions can answer you by name. Click to message a session.'
        : 'Out: your messages go straight to inboxes. Click to message a session.'));
    } else if (key === 'rack') {
      const cs = allClaims();
      box.appendChild(el('b', '', 'Server rack'));
      if (!cs.length) box.appendChild(el('div', 'm', 'No claims. A session claims a shared system before disruptive work on it.'));
      cs.forEach(c => box.appendChild(el('div', '', `${c.system}: ${c.holder}${c.why ? ' (' + clip(c.why, 50) + ')' : ''}`)));
      if (guardOn()) box.appendChild(el('div', 'm', guardWords()));
    } else if (key === 'board') {
      const hs = openHelps();
      box.appendChild(el('b', '', 'Help board'));
      if (!hs.length) box.appendChild(el('div', 'm', 'No open help requests.'));
      hs.slice(0, 4).forEach(h => box.appendChild(el('div', '', `${h.from.label}: ${clip(h.text, 70)}`)));
    } else if (key === 'cat') {
      box.appendChild(el('b', '', 'The office cat'));
      box.appendChild(el('div', 'm', S.needs.length ? 'Watching the door: someone is waiting on you.' : CAT.key.startsWith('desk:') ? 'Keeping the quietest desk company. Click to pet.' : 'Keeps to itself until something happens. Click to pet.'));
    } else if (key === 'door') {
      box.appendChild(el('b', '', S.needs.length ? (S.needs.length === 1 ? '1 session is' : S.needs.length + ' sessions are') + ' waiting on you' : 'The door'));
      box.appendChild(el('div', 'm', S.needs.length ? S.needs.map(x => x.label).join(', ') : 'New sessions come in here; finished ones leave by it.'));
    } else {
      const w = workers.get(key);
      if (!w) return box;
      const b = el('b', '', w.label); b.style.color = w.shirt; box.appendChild(b);
      box.appendChild(el('div', 'm', [statusWord(w), folder(w.cwd), w.kind === 'bg' ? 'background' : ''].filter(Boolean).join(', ')));
      if (w.checkin && w.checkin.text) box.appendChild(el('div', 'ck', clip(w.checkin.text, 140)));
      for (const c of w.claims || []) box.appendChild(el('div', 'm', 'Holding ' + c.system));
      if (KIT.tips.worker) KIT.tips.worker(box, w);
    }
    return box;
  }
  function showTip(key, anchor) {
    if (S.dlg) return;
    tipKey = key;
    tipEl.textContent = '';
    tipEl.appendChild(tipContent(key));
    tipEl.hidden = false;
    const sw = stage.clientWidth, sh = stage.clientHeight, a = anchor.getBoundingClientRect(), s = stage.getBoundingClientRect();
    const tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
    let left = a.left - s.left + a.width / 2 - tw / 2;
    left = Math.max(2, Math.min(sw - tw - 2, left));
    let top = a.bottom - s.top + 3;
    if (top + th > sh - 2) top = Math.max(2, a.top - s.top - th - 3);
    tipEl.style.left = left + 'px'; tipEl.style.top = top + 'px';
  }
  function hideTip() { tipKey = null; tipEl.hidden = true; }

  // ------------------------------------------------------------------ what the room says, acted out
  function openHelps() {
    const n = now();
    return [...S.events.values()].filter(e => e.kind === 'post' && e.type === 'help' && !e.answers && n - e.ts < 6 * 3600000)
      .sort((a, b) => b.ts - a.ts);
  }
  function allClaims() {
    const out = [];
    for (const s of S.sessions) for (const c of s.claims || []) out.push({ system: c.system, why: c.why, until: c.until, holder: s.label, color: colorFor(s.label) });
    return out.concat(FORCE.claims);
  }
  function act(ev) {
    const from = ev.from && ev.from.sid ? workers.get(ev.from.sid) : null;
    if (ev.kind === 'peer') {
      if (!from) return;
      const text = ev.subject || ev.text, to = ev.to && ev.to[0];
      if (ev.toTaylor) {
        say(from, text, { who: toOwnerWho() });
        native({ type: 'attn', why: 'message', label: from.label });
        errand(from, () => OP_VISIT, () => { S.opUntil = now() + 2500; });
      } else {
        const tw = to && to.sid ? workers.get(to.sid) : null;
        say(from, text, { who: to ? 'To ' + to.label + ':' : '' });
        // a memo to another session folds into a paper plane that sails over to its screen
        if (tw && tw !== from) {
          const land = () => { tw.flashUntil = now() + 900; };
          if (REDUCED) land(); else fx('plane', { a: { x: from.x, y: headTop(from) + 3 }, b: deskSpot(tw), dur: 1.0 + Math.min(0.7, Math.hypot(tw.x - from.x, tw.y - from.y) / 160), done: land });
        }
      }
    } else if (ev.kind === 'taylor') {
      S.opUntil = now() + 3000;
      let any = false;
      for (const t of ev.to || []) {
        const w = t.sid && workers.get(t.sid);
        if (w) { any = true; w.ringUntil = now() + 3500; say(w, ev.text, { who: ownerWho(), kind: 'taylor' }); }
      }
      if (!any) say(OPW, ev.text, { who: ownerWho(), kind: 'taylor' });
    } else if (ev.kind === 'post') {
      if (!from) return;
      const t = ev.type;
      if (t === 'checkin') { const done = /^done\b/i.test(ev.text || ''); if (done) { const h = headSpot(from); fx('confetti', { x: h.x, y: h.y }); fx('badge', { x: h.x, y: h.y }); } say(from, (ev.text || '').replace(/^done:\s*/i, ''), { who: done ? 'Done:' : '', kind: done ? 'done' : '' }); }
      else if (t === 'say') say(from, ev.text);
      else if (t === 'help') { say(from, ev.text, { who: 'Help?', kind: 'help' }); errand(from, () => BOARD_VISIT, null); }
      else if (t === 'answer') say(from, ev.text, { who: 'Answer:' });
      else if (t === 'claim') { say(from, 'Claimed ' + ev.system + (ev.text ? ': ' + ev.text : '')); errand(from, () => RACK_VISIT, () => fx('sparkle', { x: RACK.x - 3, y: RACK.top + 5 + Math.min(4, allClaims().length) * 7 })); }
      else if (t === 'release') { say(from, 'Released ' + ev.system); errand(from, () => RACK_VISIT, () => fx('lockpop', { x: RACK.x - 5, y: RACK.top + 8, color: colorFor(from.label) })); }
      else if (t === 'touch') { say(from, `Touched ${ev.system}, which ${ev.holder || 'another session'} has claimed`, { kind: 'warn' }); S.rackFlash = now() + 2500; }
    }
  }
  // Long-idle sessions take a seat on the couch, which frees their desk; back to a desk as soon as they work again.
  function lounge(w) {
    const long = w.status === 'idle' && idleMin(w) >= LOUNGE_MIN;
    if (w.couch >= 0 && !long) {
      w.couch = -1; w.fromCouch = w.atSeat;
      const s = takeSlot(w.sid);
      if (s >= 0) { w.slot = s; w.queue.push({ k: 'home' }); }
      else { w.slot = -1; w.queue.push({ k: 'home' }); }
      return;
    }
    if (!long || w.couch >= 0 || w.slot < 0 || w.queue.length || w.task) return;
    const used = new Set([...workers.values()].map(o => o.couchTo != null ? o.couchTo : o.couch));
    const i = COUCH_SEATS.findIndex((_, k) => !used.has(k));
    if (i < 0) return;
    const settle = () => { w.couch = i; w.couchTo = null; if (w.slot >= 0) { delete seats[w.sid]; saveSeats(); } w.slot = -1; };
    if (!S.loaded || REDUCED) { settle(); sit(w); return; }
    w.couchTo = i;
    w.queue.push({ k: 'go', dest: () => ({ x: COUCH_SEATS[i].x, y: COUCH_SEATS[i].y, gap: COUCH_GAP }) },
      { k: 'do', fn: () => { settle(); w.atSeat = true; w.fromCouch = false; } });
  }
  function speakReply(ev) {   // answers to you stream in; say one once it has words
    if (S.spoken.has(ev.id) || !(ev.text || '').trim()) return;
    S.spoken.add(ev.id);
    if (!S.loaded) return;
    const w = ev.from && ev.from.sid ? workers.get(ev.from.sid) : null;
    if (w) { say(w, ev.text, { who: toOwnerWho() }); S.opUntil = now() + 2000; native({ type: 'attn', why: 'reply', label: w.label }); toastReply(ev); }
  }
  function syncSessions(list) {
    assignColors(list);
    roomFor(list);
    const live = new Set();
    for (const s of list) {
      live.add(s.sid);
      let w = workers.get(s.sid);
      if (!w) {
        w = makeWorker(s);
        workers.set(s.sid, w);
        if (!S.loaded || REDUCED) sit(w);
        else { S.doorUntil = now() + 1400; w.coat = true; w.queue.push({ k: 'home' }); }
      }
      Object.assign(w, { pid: s.pid, label: s.label, status: s.status, kind: s.kind, cwd: s.cwd, sendable: s.sendable,
        updatedAt: s.updatedAt, checkin: s.checkin, claims: s.claims || [], link: s.link, leaving: false, activity: s.activity || null, helpers: s.helpers || [] });
      if (FORCE.status) w.status = FORCE.status;
      if (FORCE.helpers && w.status === 'busy') w.helpers = Array.from({ length: FORCE.helpers }, (_, i) => ({ name: ['Check the open ports', 'Read the service logs', 'Draft the release notes', 'Verify the build', 'Search old threads'][i % 5], type: 'general-purpose', since: now() - 60000 * (i + 1) }));
      if (FORCE.acts && w.status === 'busy') w.activity = { kind: FORCE.acts[[...workers.keys()].indexOf(w.sid) % FORCE.acts.length], ts: now() };
      w.shirt = colorFor(s.label); w.shirtLo = mix(w.shirt, '#000000', 0.3);
      if (!w.leaving) lounge(w);
    }
    for (const w of workers.values()) {
      if (live.has(w.sid) || w.leaving) continue;
      w.leaving = true; w.queue = []; w.carry = false;
      if (w.task && w.task.k === 'wait') w.task = null;
      if (!S.loaded || REDUCED) { workers.delete(w.sid); delete seats[w.sid]; saveSeats(); }
    }
    // a worker without a desk takes one as soon as one frees up
    for (const w of workers.values()) if (w.slot < 0 && w.couch < 0 && !w.leaving) { const s = takeSlot(w.sid); if (s >= 0) { w.slot = s; w.queue.push({ k: 'home' }); w.atSeat = false; } }
  }

  // ------------------------------------------------------------------ running chat
  const logEl = $('log'), lbar = $('lbar'), tickEl = $('tick');
  const EMPTY = { all: 'Quiet so far. Messages between sessions show up here.', tome: 'Nothing for you yet. Messages to you, and yours, show up here.',
    agents: 'No session has talked to another lately.', checkin: 'No check-ins lately.' };
  let filter = 'all', only = null;   // only: the session a desk click narrowed the chat to (filter 'who')
  try { const f = localStorage.getItem('plOffice.filter'); if (EMPTY[f]) filter = f; } catch (e) { /* ignore */ }
  S.read = new Set();
  const hhmmShort = ts => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?([AP])M$/i, (m, x) => x.toLowerCase());
  function category(ev) {
    if (ev.kind === 'taylor' || ev.kind === 'reply' || (ev.kind === 'peer' && ev.toTaylor)) return 'tome';
    if (ev.kind === 'peer') return 'agents';
    if (ev.kind === 'post' && (ev.type === 'checkin' || ev.type === 'say')) return 'checkin';
    return 'other';
  }
  // sessions write markdown; the chat line is plain text
  const plain = t => String(t || '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/^#+\s*/gm, '').replace(/^\s*[-*]\s+/gm, '• ').replace(/\s+/g, ' ').trim();
  function parts(ev) {   // one running-chat line: who, to whom, what
    const l = line(ev);
    if (!l) return null;
    let to = [];
    if (ev.kind === 'peer') to = ev.toTaylor ? [ME] : (ev.to || []).map(t => t.label);
    else if (ev.kind === 'taylor') to = (ev.to || []).map(t => t.label);
    else if (ev.kind === 'reply') to = [ME];
    return { from: l[0], to, text: plain(l[2]), cat: category(ev), ev };
  }
  function line(ev) {
    const f = ev.from || {}, to = (ev.to || []).map(t => t.label).join(', ');
    if (ev.kind === 'peer') return [f, ev.toTaylor ? ME : to, ev.subject || ev.text];
    if (ev.kind === 'taylor') return [{ label: ME }, to, ev.text];
    if (ev.kind === 'reply') return (ev.text || '').trim() ? [f, ME, ev.text] : null;
    if (ev.kind !== 'post') return null;
    const t = ev.type;
    if (t === 'checkin') return [f, null, (/^done\b/i.test(ev.text) ? '' : 'on: ') + ev.text];
    if (t === 'say') return [f, null, ev.text];
    if (t === 'help') return [f, null, 'needs help: ' + ev.text];
    if (t === 'answer') return [f, null, 'answered: ' + ev.text];
    if (t === 'claim') return [f, null, 'claimed ' + ev.system + (ev.text ? ' (' + ev.text + ')' : '')];
    if (t === 'release') return [f, null, 'released ' + ev.system];
    if (t === 'touch') return [f, null, `touched ${ev.system}, claimed by ${ev.holder || '?'}`];
    if (t === 'join') return f.sid && workers.has(f.sid) ? [f, null, 'came in'] : null;   // not headless one-off runs
    return null;
  }
  // A small person in the worker's own colours: hair, face, shirt.
  function avatar(label, sid, node) {
    const a = node || el('i', 'av');
    a.setAttribute('aria-hidden', 'true');
    const w = (sid && workers.get(sid)) || [...workers.values()].find(x => x.label === label);
    a.style.background = `linear-gradient(${w ? w.hair : '#555'} 0 25%,${w ? w.skin : '#e5b887'} 25% 52%,${colorFor(label)} 52%)`;
    return a;
  }
  function nameSpan(label, lead) { const s = el('span', 'who', nameText(label, lead)); s.style.color = colorFor(label); return s; }
  function sidOf(p) {
    const f = p.ev.from || {};
    return f.sid && workers.has(f.sid) ? f.sid : ((p.ev.to || []).find(t => t.sid && workers.has(t.sid)) || {}).sid;
  }
  let logRows = [], pillEl = null;
  const logAtEnd = () => logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 20;
  function markRead(rows) { for (const p of rows) S.read.add(p.ev.id); }
  function updateBadges() {
    let n = 0;
    for (const ev of S.events.values()) if (ev.kind !== 'taylor' && category(ev) === 'tome' && !S.read.has(ev.id) && line(ev)) n++;
    const b = $('nTome');
    b.hidden = !n; b.textContent = n > 9 ? '9+' : String(n);
    b.setAttribute('aria-label', n + ' new');
  }
  function renderLog() {
    const all = [];
    for (const ev of [...S.events.values()].sort((a, b) => a.ts - b.ts)) { const p = parts(ev); if (p) all.push(p); }
    if (!S.loaded) markRead(all);
    if (filter === 'who' && !workers.has(only)) setFilter('all');
    const about = p => (p.ev.from || {}).sid === only || (p.ev.to || []).some(t => t.sid === only);
    const rows = all.filter(p => filter === 'all' || (filter === 'who' ? about(p) : p.cat === filter)).slice(-40);
    const atEnd = logAtEnd();
    if (atEnd && !document.hidden) markRead(rows);
    logRows = rows;
    const last = all[all.length - 1];
    S.lastLine = last ? { id: last.ev.id, label: last.from.label, sid: sidOf(last), text: last.text } : null;
    const unread = rows.filter(p => !S.read.has(p.ev.id) && p.ev.kind !== 'taylor');
    const firstUnread = unread.length && !atEnd ? rows.indexOf(unread[0]) : -1;
    logEl.textContent = '';
    pillEl = null;
    if (!rows.length) logEl.appendChild(el('li', 'empty', filter === 'who' ? 'Nothing from or to this session lately.' : EMPTY[filter]));
    let prev = null, lastBtn = null;
    rows.forEach((p, i) => {
      const ev = p.ev;
      if (i === firstUnread && i > 0) { const sp = el('li', 'sep'); sp.appendChild(el('span', '', 'New')); logEl.appendChild(sp); prev = null; }
      const same = prev && prev.from.label === p.from.label && prev.cat === p.cat && String(prev.to) === String(p.to) && ev.ts - prev.ev.ts < 600000;
      prev = p;
      const li = el('li', 'k-' + p.cat + (p.cat === 'tome' && ev.kind !== 'taylor' ? ' toyou' : '') + (ev.type ? ' t-' + ev.type : '') + (same ? ' cont' : '') + (!S.read.has(ev.id) && ev.kind !== 'taylor' && !atEnd ? ' unread' : ''));
      const b = el('button'), sid = sidOf(p), full = new Date(ev.ts).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
      b.type = 'button'; b.title = full + '\n' + clip(p.text, 400);
      b.appendChild(el('time', '', hhmmShort(ev.ts)));
      if (same) b.appendChild(el('i', 'av gap')); else b.appendChild(avatar(p.from.label, p.from.sid));
      const bd = el('span', 'bd');
      if (!same) {
        bd.appendChild(nameSpan(p.from.label, true));
        if (p.to.length) {
          bd.appendChild(document.createTextNode(' → '));
          p.to.slice(0, 2).forEach((t, k) => { if (k) bd.appendChild(document.createTextNode(', ')); bd.appendChild(nameSpan(t, false)); });
          if (p.to.length > 2) bd.appendChild(document.createTextNode(' +' + (p.to.length - 2)));
          bd.appendChild(document.createTextNode(':'));
        }
        bd.appendChild(document.createTextNode(' '));
      }
      bd.appendChild(el('span', 'tx', clip(p.text, 400)));
      b.appendChild(bd);
      if (!sid) b.classList.add('nolink');
      b.addEventListener('click', () => { if (sid) openWorker(sid); });
      b.tabIndex = -1; lastBtn = b;
      li.appendChild(b); logEl.appendChild(li);
    });
    if (lastBtn) lastBtn.tabIndex = 0;
    if (atEnd || !S.loaded) logEl.scrollTop = logEl.scrollHeight;
    else if (unread.length) {
      const w = el('li', 'newwrap'), pb = el('button', 'pill', unread.length + ' new ↓');
      pb.type = 'button';
      pb.addEventListener('click', () => { logEl.scrollTop = logEl.scrollHeight; onLogScroll(); });
      w.appendChild(pb); logEl.appendChild(w); pillEl = w;
    }
    updateBadges();
    renderTicker();
  }
  function onLogScroll() {
    if (!logAtEnd()) return;
    if (pillEl) { pillEl.remove(); pillEl = null; }
    if (document.hidden) return;
    markRead(logRows); updateBadges();
    logEl.querySelectorAll('li.unread').forEach(li => li.classList.remove('unread'));
  }
  logEl.addEventListener('scroll', onLogScroll, { passive: true });
  // arrow keys move through the lines, so Tab does not have to walk all of them
  logEl.addEventListener('keydown', e => {
    const k = { ArrowDown: 1, ArrowUp: -1, Home: -9e9, End: 9e9 }[e.key];
    if (!k) return;
    const bs = [...logEl.querySelectorAll('li button:not(.pill)')], i = bs.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const n = bs[Math.max(0, Math.min(bs.length - 1, i + k))];
    bs.forEach(x => { x.tabIndex = -1; }); n.tabIndex = 0; n.focus();
  });
  addEventListener('focus', onLogScroll);
  document.addEventListener('visibilitychange', onLogScroll);
  const whoChip = el('button', 'fl who');
  whoChip.type = 'button'; whoChip.dataset.f = 'who'; whoChip.hidden = true; whoChip.title = 'Show everything again';
  lbar.appendChild(whoChip);
  function setFilter(f, keep = true) {   // keep: remember it for the next visit
    filter = f;
    if (f !== 'who') { only = null; whoChip.hidden = true; if (keep) try { localStorage.setItem('plOffice.filter', f); } catch (x) { /* ignore */ } }
    for (const x of lbar.querySelectorAll('[data-f]')) x.setAttribute('aria-pressed', String(x.dataset.f === filter));
  }
  function showOnly(sid) {
    const w = workers.get(sid);
    if (!w) return;
    only = sid;
    whoChip.textContent = '';
    whoChip.append(avatar(w.label, sid), el('span', 'nm', plateName(w)), el('b', 'x', '×'));
    whoChip.setAttribute('aria-label', 'Showing only ' + w.label + '. Click to show everything.');
    whoChip.hidden = false;
    setFilter('who');
    renderLog();
    logEl.scrollTop = logEl.scrollHeight;
  }
  function pickFilter(f, keep) {
    setFilter(f, keep);
    logEl.scrollTop = logEl.scrollHeight;
    renderLog();
    logEl.scrollTop = logEl.scrollHeight;
  }
  // The "While you were out" card shows what was said to you, and only borrows the filter for it: when
  // the card goes, the chat is back as you had it, unless you picked a filter yourself meanwhile.
  let lent = null;
  function lendFilter(f) {
    if (filter === f) return;
    lent = lent || { f: filter, sid: only };
    pickFilter(f, false);
  }
  function returnFilter() {
    const b = lent;
    lent = null;
    if (!b) return;
    if (b.f === 'who' && workers.has(b.sid)) showOnly(b.sid); else pickFilter(b.f === 'who' ? 'all' : b.f);
  }
  lbar.addEventListener('click', e => {
    const b = e.target.closest('[data-f]');
    if (!b) return;
    const f = b.dataset.f === 'who' ? 'all' : b.dataset.f;   // the chip is the way back
    if (lent) { lent = null; setFilter(filter); }   // your click: whatever is pressed now is your choice
    if (f !== filter) pickFilter(f);
  });
  for (const x of lbar.querySelectorAll('[data-f]')) x.setAttribute('aria-pressed', String(x.dataset.f === filter));

  // What a waiting session is asking for. detail is {kind: permission|question|plan|held, tool, text} or plain text.
  function needText(n) {
    const d = n && n.detail;
    if (d && typeof d === 'object') {
      const head = { permission: 'Wants permission', question: 'Asks', plan: 'Has a plan to approve', held: 'Holds a message for your OK' }[d.kind] || 'Waiting';
      const what = d.text || d.summary || '';
      return head + (d.tool ? ' (' + d.tool + ')' : '') + (what ? ': ' + plain(what) : '');
    }
    return plain(n && (n.notice || d)) || 'Answer it in its terminal.';
  }
  const waited = n => ago(n.since).replace(' ago', '');
  // Small mode: the latest line (or who needs you) as a quiet ticker under the title bar.
  function renderTicker(force) {
    const mini = document.body.classList.contains('mini');
    const need = S.needs[0], L = S.lastLine;
    let label, sid, text, kind = '';
    if (S.lost) { label = ''; text = 'Lost touch with Party Line at ' + $('lostAt').textContent + '. Retrying…'; }
    else if (need) { label = need.label; sid = need.sid; text = (S.needs.length > 1 ? S.needs.length + ' sessions are waiting on you: ' + S.needs.map(x => x.label).join(', ') : needText(need)); kind = 'need'; }
    else if (L) { label = L.label; sid = L.sid; text = L.text; }
    else { label = ''; text = !S.ok ? "Party Line isn't answering." : S.loaded && !S.sessions.length ? 'No sessions yet. Open Claude Code in a terminal.' : 'Quiet so far.'; }
    const sig = [mini, label, text, kind, S.lastLine && S.lastLine.id].join('|');
    if (tickEl._sig === sig && !force) return;
    const fresh = tickEl._sig && tickEl._id !== (L && L.id) && !need;
    tickEl._sig = sig; tickEl._id = L && L.id; tickEl._sid = sid;
    tickEl.classList.toggle('need', kind === 'need');
    avatar(label, sid, tickEl.querySelector('.av')).hidden = !label;
    const t = $('tickT');
    t.textContent = '';
    if (label && !need) t.appendChild(nameSpan(label, true)), t.appendChild(document.createTextNode(': '));
    t.appendChild(document.createTextNode(clip(text, 300).replace(/\s+/g, ' ')));
    tickEl.title = (label ? nameText(label, true) + ': ' : '') + clip(text, 300);
    tickEl.setAttribute('aria-label', (label ? nameText(label, true) + ': ' : '') + clip(text, 120) + '. Click to open.');
    t.classList.remove('run');
    if (fresh && !REDUCED) { tickEl.classList.remove('flash'); void tickEl.offsetWidth; tickEl.classList.add('flash'); }
    if (mini) requestAnimationFrame(() => {
      const over = t.scrollWidth - t.parentNode.clientWidth;
      if (over > 2 && !REDUCED) { t.style.setProperty('--shift', -over + 'px'); t.style.setProperty('--dur', Math.max(5, over / 14 + 3) + 's'); t.classList.add('run'); }
    });
  }
  tickEl.addEventListener('click', () => {
    const sid = tickEl._sid;
    setMini(false);
    if (sid && workers.has(sid)) openWorker(sid); else if (S.needs.length) openNeeds();
  });

  // ------------------------------------------------------------------ toasts: a small Win95 window when a session needs you or writes to you
  const toastBox = $('toasts'), toasts = new Map();
  function dismissToast(key) {
    const t = toasts.get(key);
    if (!t) return;
    clearTimeout(t.timer); toasts.delete(key); t.box.remove();
    if (t.gone) t.gone();
  }
  function openSessionFor(sid) {
    const w = workers.get(sid);
    if (w && w.link) window.open(w.link, '_blank', 'noopener'); else openWorker(sid);
  }
  function arm(t, ms) { clearTimeout(t.timer); if (!t.sticky) t.timer = setTimeout(() => dismissToast(t.key), ms); }
  function toast(o) {   // { key, sid, label, head, text, sticky }
    let t = toasts.get(o.key);
    if (!t) {
      const box = el('div', 'toast out' + (o.sticky ? ' need' : '')), bar = el('div', 'title'), tt = el('span', 'tt'), ctl = el('div', 'ctl'), x = el('button', 'out', '×');
      const body = el('div', 'tbd'), row = el('div', 'row'), reply = el('button', 'b out sm', 'Reply'), open = el('button', 'b out sm', 'Open session');
      t = { key: o.key, sid: o.sid, queue: !!o.queue, box, sticky: !!o.sticky, timer: 0, tt, tx: el('div', 'tx') };
      x.type = reply.type = open.type = 'button'; x.setAttribute('aria-label', 'Dismiss'); x.title = 'Dismiss';
      x.addEventListener('click', () => dismissToast(o.key));
      reply.addEventListener('click', () => { dismissToast(o.key); if (t.queue) openInfo('door'); else openWorker(t.sid); });
      open.addEventListener('click', () => { dismissToast(o.key); openSessionFor(t.sid); });
      t.tx.addEventListener('click', () => { dismissToast(o.key); if (t.queue) openInfo('door'); else openWorker(t.sid); });
      if (o.queue) { reply.textContent = 'Show the queue'; open.hidden = true; }
      t.tx.title = 'Open it';
      ctl.appendChild(x); bar.append(tt, ctl); row.append(reply, open); body.append(t.tx, row); box.append(bar, body);
      box.addEventListener('pointerenter', () => clearTimeout(t.timer));
      box.addEventListener('pointerleave', () => arm(t, 5000));
      box.addEventListener('focusin', () => clearTimeout(t.timer));
      box.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); dismissToast(o.key); } });
      toasts.set(o.key, t);
      toastBox.appendChild(box);
      while (toasts.size > 2) { const old = [...toasts.values()].find(v => !v.sticky) || [...toasts.values()][0]; dismissToast(old.key); }
    }
    t.sid = o.sid; t.sticky = !!o.sticky || t.sticky; t.replyId = o.replyId || null;
    t.tt.textContent = '';
    if (o.queue) t.tt.textContent = o.label; else t.tt.append(avatar(o.label, o.sid), document.createTextNode(' ' + o.label));
    t.tx.textContent = '';
    t.tx.append(el('b', '', o.head + ' '), document.createTextNode(clip(o.text, 200)));
    arm(t, 15000);
  }
  function toastFor(ev) {   // a fresh event that deserves a nudge
    if (ev.kind === 'peer' && ev.toTaylor && ev.from) {
      if (S.dlg && S.dlg.kind === 'worker' && S.dlg.sid === ev.from.sid) return;
      toast({ key: 'm:' + ev.from.sid, sid: ev.from.sid, label: ev.from.label, head: 'Messaged you:', text: ev.subject ? ev.subject + (ev.text ? '. ' + ev.text : '') : ev.text });
      beep('msg');
    }
  }
  function toastReply(ev) {
    if (!ev.from || !ev.from.sid || (S.dlg && S.dlg.kind === 'worker' && S.dlg.sid === ev.from.sid)) return;
    toast({ key: 'm:' + ev.from.sid, sid: ev.from.sid, label: ev.from.label, head: 'Answered you:', text: ev.text, replyId: ev.id });
    beep('msg');
  }
  let prevNeeds = null;
  function syncNeedToasts() {
    const cur = new Set(S.needs.map(n => n.sid));
    const fresh = prevNeeds && S.loaded ? S.needs.filter(n => !prevNeeds.has(n.sid)) : [];
    if (fresh.length) beep('need');
    const queueOpen = S.dlg && S.dlg.kind === 'door';
    if (fresh.length && !queueOpen) {
      if (S.needs.length > 1) {   // the queue already lists them all, so one toast that opens it, not one per session
        for (const k of [...toasts.keys()]) if (k.startsWith('n:') && k !== 'n:*') dismissToast(k);
        const text = S.needs.map(n => plateName({ label: n.label })).join(', ');
        toast({ key: 'n:*', queue: true, label: S.needs.length + ' sessions', head: 'Waiting on you:', text, sticky: true });
        toasts.get('n:*').text = text;
      } else if (!(S.dlg && S.dlg.kind === 'worker' && S.dlg.sid === fresh[0].sid)) {
        const n = fresh[0];
        toast({ key: 'n:' + n.sid, sid: n.sid, label: n.label, head: 'Waiting on you.', text: needText(n), sticky: true });
      }
    }
    const hadQueue = toasts.has('n:*');
    for (const t of [...toasts.values()]) if (t.key.startsWith('n:') && (t.key === 'n:*' ? S.needs.length < 2 : !cur.has(t.key.slice(2)))) dismissToast(t.key);
    if (hadQueue && S.needs.length >= 2) {   // someone was answered: the names and the count follow the queue
      const q = toasts.get('n:*'), text = S.needs.map(n => plateName({ label: n.label })).join(', ');
      if (q && q.text !== text) { q.text = text; q.tt.textContent = S.needs.length + ' sessions'; q.tx.textContent = ''; q.tx.append(el('b', '', 'Waiting on you: '), document.createTextNode(clip(text, 200))); }
    } else if (hadQueue && S.needs.length === 1 && !queueOpen && !(S.dlg && S.dlg.kind === 'worker' && S.dlg.sid === S.needs[0].sid)) {
      const n = S.needs[0];   // down to one: it gets its own toast back
      toast({ key: 'n:' + n.sid, sid: n.sid, label: n.label, head: 'Waiting on you.', text: needText(n), sticky: true });
    }
    prevNeeds = cur;
  }

  // ------------------------------------------------------------------ while you were out, and holding Option for details
  function span(ms) { const m = Math.round(ms / 60000); return m < 60 ? m + ' min' : m < 1440 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' days'; }
  function welcomeBack(awayMs) {
    const since = now() - awayMs;
    let done = 0, msgs = 0;
    const who = new Set();
    for (const ev of S.events.values()) {
      if (ev.ts < since) continue;
      if (ev.kind === 'post' && ev.type === 'checkin' && /^done\b/i.test(ev.text || '')) done++;
      if (ev.kind !== 'taylor' && category(ev) === 'tome' && line(ev)) { msgs++; if (ev.from) who.add(ev.from.label); }
    }
    const waiting = S.needs.length;
    if (!done && !msgs && !waiting) return;
    dismissToast('away');
    const box = el('div', 'toast out away'), bar = el('div', 'title'), ctl = el('div', 'ctl'), x = el('button', 'out', '×');
    const body = el('div', 'tbd'), row = el('div', 'row'), dg = el('button', 'b out sm', 'Digest'), ok = el('button', 'b out sm', 'OK');
    x.type = dg.type = ok.type = 'button'; x.setAttribute('aria-label', 'Dismiss');
    const t = { key: 'away', box, sticky: true, timer: 0, gone: returnFilter };
    const gone = () => dismissToast('away');
    x.addEventListener('click', gone); ok.addEventListener('click', gone);
    dg.addEventListener('click', () => { gone(); openDigest(); });
    ctl.appendChild(x);
    bar.append(el('span', 'tt', '▶▶ While you were out, ' + span(awayMs)), ctl);
    body.appendChild(el('div', 'tx'));
    const lines = [];
    if (done) lines.push(done + (done === 1 ? ' check-in says done' : ' check-ins say done'));
    if (msgs) lines.push(msgs + (msgs === 1 ? ' message' : ' messages') + ' for you from ' + [...who].slice(0, 3).join(', ') + (who.size > 3 ? ' and ' + (who.size - 3) + ' more' : ''));
    if (waiting) lines.push(waiting + (waiting === 1 ? ' session is' : ' sessions are') + ' waiting on you');
    lines.forEach(l => body.firstChild.appendChild(el('div', '', l)));
    row.append(dg, ok); body.appendChild(row); box.append(bar, body);
    toasts.set('away', t); toastBox.appendChild(box);
    if (msgs) lendFilter('tome');   // show them
  }
  const IDLE_AWAY = 20 * 60000;
  let lastActive = now();
  const touch = () => { const n = now(), gap = n - lastActive; lastActive = n; if (gap >= IDLE_AWAY && S.loaded) welcomeBack(gap); };
  for (const t of ['pointermove', 'pointerdown', 'keydown']) addEventListener(t, touch, { passive: true });
  // Hold Option (Alt): labels, wait times and claim times over everyone. body.peek is there for the art to read too.
  const peekBox = el('div', 'peekbox');
  $('over').appendChild(peekBox);
  let peekTimer = 0;
  function paintPeek() {
    peekBox.textContent = '';
    const ws = [...workers.values()].filter(w => !w.leaving);
    if (!ws.length) peekBox.appendChild(el('div', 'm', 'Nobody is in.'));
    for (const w of ws) {
      const row = el('div', 'pr'), need = S.needs.find(n => n.sid === w.sid);
      row.append(avatar(w.label, w.sid), whoSpan(w.label), el('span', need ? 'm need' : 'm', ' ' + (need ? 'waiting ' + waited(need) : statusWord(w).toLowerCase())));
      for (const c of w.claims || []) row.appendChild(el('span', 'm', ', holds ' + c.system + (c.until ? ' until ' + hhmm(c.until) : '')));
      peekBox.appendChild(row);
    }
    peekBox.appendChild(legend);
  }
  // the key to the screens: one swatch per colour, the words from AW
  const legend = el('div', 'legend');
  for (const gp of Object.values(GROUPS)) {
    const sw = el('i', 'sw'); sw.style.background = gp.fill; sw.style.borderColor = gp.line;
    legend.append(sw, el('span', 'm', gp.words + ' '));
  }
  { const sw = el('i', 'sw'); sw.style.background = C.alarm; legend.append(sw, el('span', 'm', 'waiting on you')); }
  function peek(on) {
    if (document.body.classList.contains('peek') === on) return;
    document.body.classList.toggle('peek', on);
    clearInterval(peekTimer);
    if (on) { paintPeek(); peekTimer = setInterval(paintPeek, 1000); }
  }
  addEventListener('keydown', e => { if (e.key === 'Alt' && !e.repeat) peek(true); });
  addEventListener('keyup', e => { if (e.key === 'Alt') peek(false); });
  addEventListener('blur', () => peek(false));

  // ------------------------------------------------------------------ sound: tiny Web Audio blips, made in code, off by default
  const snd = { on: false, ctx: null, last: {} };
  try { snd.on = localStorage.getItem('plOffice.sound') === '1'; } catch (e) { /* ignore */ }
  const SOUNDS = {
    msg: [[1046, 0, 0.05], [1318, 0.06, 0.05], [1046, 0.14, 0.05], [1318, 0.2, 0.05]],   // a short phone ring
    need: [[659, 0, 0.12], [1319, 0.14, 0.22]],   // E5 then E6
    sent: [[660, 0, 0.05], [990, 0.06, 0.08]],
    fail: [[196, 0, 0.12], [147, 0.13, 0.2]],
  };
  function audio() {
    if (!snd.ctx) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; try { snd.ctx = new C(); } catch (e) { return null; } }
    if (snd.ctx.state === 'suspended') snd.ctx.resume().catch(() => {});
    return snd.ctx;
  }
  function beep(name, force) {
    if (!snd.on && !force) return;
    const n = now();
    if (n - (snd.last[name] || 0) < (name === 'msg' || name === 'need' ? 60000 : 700) && !force) return;
    snd.last[name] = n;
    const c = audio();
    if (!c) return;
    for (const [f, at, d] of SOUNDS[name]) {
      const o = c.createOscillator(), v = c.createGain(), t0 = c.currentTime + at;
      o.type = name === 'fail' ? 'sawtooth' : 'square'; o.frequency.value = f;
      v.gain.setValueAtTime(0.0001, t0); v.gain.exponentialRampToValueAtTime(0.045, t0 + 0.008); v.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
      o.connect(v); v.connect(c.destination); o.start(t0); o.stop(t0 + d + 0.02);
    }
  }
  function paintSound() {
    const b = $('bSound');
    b.setAttribute('aria-pressed', String(snd.on));
    b.firstChild.textContent = snd.on ? '🔔' : '🔇';
    b.title = (snd.on ? 'Sound is on. Click to turn it off' : 'Sound is off. Turn on a small blip for messages and requests') + ' (S)';
  }
  function toggleSound() {
    snd.on = !snd.on;
    try { localStorage.setItem('plOffice.sound', snd.on ? '1' : ''); } catch (e) { /* ignore */ }
    paintSound();
    if (snd.on) beep('sent', true);
  }
  // a browser lets sound start only after you have touched the page
  const wake = () => { if (snd.on) audio(); };
  addEventListener('pointerdown', wake, { once: true }); addEventListener('keydown', wake, { once: true });
  paintSound();

  // ------------------------------------------------------------------ dialog: message sessions, find, digest
  const dlg = $('dlg'), dInfo = $('dInfo'), dHist = $('dHist'), dText = $('dText'), dSend = $('dSend'), dNote = $('dNote');
  const dPick = $('dPick'), dList = $('dList'), dAll = $('dAll'), dSum = $('dSum');
  const sendable = () => S.sessions.filter(s => s.sendable).sort((a, b) => (S.needs.some(n => n.sid === b.sid) - S.needs.some(n => n.sid === a.sid)) || a.label.localeCompare(b.label));
  function openWorker(sid) { S.dlg = { kind: 'worker', sid }; showDlg(); }
  function openCompose(sid) {
    const s = sid || lastToOwner();
    S.dlg = { kind: 'compose', pick: new Set(s ? [s] : []), all: false };
    showDlg();
  }
  function openEveryone() { S.dlg = { kind: 'compose', pick: new Set(sendable().map(s => s.sid)), all: true }; showDlg(); }
  function openInfo(kind) { S.dlg = { kind }; showDlg(); }
  function openFind() { S.dlg = { kind: 'find', q: '', days: '30' }; showDlg(); }
  function openDigest(day) { S.dlg = { kind: 'digest', day: day || dayStr(new Date()), text: null, err: null }; showDlg(); loadDigest(); }
  function openNeeds() { if (S.needs.length > 1) openInfo('door'); else if (S.needs.length) openWorker(S.needs[0].sid); else openInfo('door'); }
  function lastToOwner() {   // the session that last wrote to you
    const evs = [...S.events.values()].filter(e => (e.kind === 'reply' || (e.kind === 'peer' && e.toTaylor)) && e.from && e.from.sid && workers.has(e.from.sid));
    evs.sort((a, b) => b.ts - a.ts);
    return evs.length ? evs[0].from.sid : null;
  }
  // A message you started stays with its session (or the Message box) when the dialog closes.
  let drafts = {}, draftKey = null, opener = null;
  try { drafts = JSON.parse(localStorage.getItem('plOffice.drafts') || '{}') || {}; } catch (e) { drafts = {}; }
  function keyOf(d) { return !d ? null : d.kind === 'worker' ? 'w:' + d.sid : d.kind === 'compose' ? 'compose' : null; }
  function saveDraft(key, text) {
    if (!key) return;
    delete drafts[key];
    if (text.trim()) drafts[key] = text;
    for (const k of Object.keys(drafts).slice(0, -30)) delete drafts[k];
    try { localStorage.setItem('plOffice.drafts', JSON.stringify(drafts)); } catch (e) { /* ignore */ }
  }
  const QUICK_ASK = ['Yes, go ahead', 'No, hold off', 'Tell me more', 'Use your best judgment'];
  const QUICK_FYI = ['Thanks', 'Keep going', 'What is your status?', 'Wrap up and report back'];
  const QUICK_ALL = ['Please check in', 'What is your status?', 'Wrap up and report back'];
  function renderQuick() {
    const d = S.dlg, box = $('dQuick');
    let set = [];
    if (d && d.kind === 'compose') set = QUICK_ALL;
    else if (d && d.kind === 'worker' && workers.has(d.sid)) {
      const last = histFor(d.sid).filter(e => e.from && e.from.sid === d.sid && category(e) === 'tome').pop();
      set = S.needs.some(x => x.sid === d.sid) || S.asks.some(x => x.sid === d.sid) || (last && /\?\s*$/.test((last.text || '').trim())) ? QUICK_ASK : QUICK_FYI;
    }
    box.hidden = !set.length;
    const sig = set.join('|');
    if (box._sig !== sig) {
      box._sig = sig; box.textContent = '';
      for (const q of set) {
        const b = el('button', 'q out', q);
        b.type = 'button';
        b.addEventListener('click', () => {
          dText.value = dText.value.trim() ? dText.value.replace(/\s*$/, ' ') + q : q;
          grow(); saveDraft(draftKey, dText.value); dText.focus();
        });
        box.appendChild(b);
      }
    }
    for (const b of box.children) b.disabled = dText.disabled;
  }
  function showDlg() {
    hideTip();
    if (S.dlg && S.dlg.kind === 'door') for (const k of [...toasts.keys()]) if (k.startsWith('n:')) dismissToast(k);   // you are already looking at who waits
    if (draftKey) saveDraft(draftKey, dText.value);
    if (dlg.hidden) opener = document.activeElement;
    if (document.body.classList.contains('mini')) setMini(false);
    dNote.textContent = ''; dNote.className = 'note';
    dlg.hidden = false;
    renderDlg(true);
    draftKey = keyOf(S.dlg);
    if (draftKey) {
      dText.value = drafts[draftKey] || ''; grow();
      if (dText.value) dNote.textContent = 'Your unsent message is back.';
    }
    const k = S.dlg && S.dlg.kind;
    if (k === 'find') { const q = dInfo.querySelector('input'); if (q) q.focus(); }
    else if ((k === 'worker' || k === 'compose') && !dText.disabled) dText.focus();
    else $('dlgX').focus();
    native({ type: 'dlg', open: true });
  }
  function closeDlg() {
    if (!S.dlg) return;
    if (draftKey) saveDraft(draftKey, dText.value);
    draftKey = null; S.dlg = null; dlg.hidden = true; native({ type: 'dlg', open: false });
    if (opener && opener.isConnected && opener !== document.body) opener.focus();
    opener = null;
  }
  function histFor(sid) {
    return [...S.events.values()].filter(e => {
      if (!['peer', 'taylor', 'reply'].includes(e.kind) && !(e.kind === 'post' && ['say', 'help', 'answer', 'checkin'].includes(e.type))) return false;
      if (e.kind === 'reply' && !(e.text || '').trim()) return false;
      return (e.from && e.from.sid === sid) || (e.to || []).some(t => t.sid === sid);
    }).sort((a, b) => a.ts - b.ts).slice(-8);
  }
  const hhmm = ts => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  function whoSpan(label) { const s = el('span', 'who', nameText(label, true)); s.style.color = colorFor(label); return s; }
  function renderDlg(first) {
    const d = S.dlg;
    if (!d) return;
    // Find and the digest have their own inputs and results: build them once, not on every poll.
    if (!first && (d.kind === 'find' || (d.kind === 'digest' && !d.dirty))) return;
    d.dirty = false;
    const form = $('dForm'), links = $('dLinks');
    if (KIT.dlg[d.kind]) {   // the game's dialogs look after their own insides: a poll must not take the plug out of your hand
      if (first) { form.hidden = dHist.hidden = $('dlgSw').hidden = true; dlg.classList.remove('tall'); dInfo.textContent = ''; links.textContent = ''; }
      KIT.dlg[d.kind](d, dInfo, links, first);
      return;
    }
    dInfo.textContent = ''; links.textContent = '';
    form.hidden = !(d.kind === 'worker' || d.kind === 'compose');
    dlg.classList.toggle('tall', d.kind === 'find' || d.kind === 'digest');
    dPick.hidden = dSum.hidden = d.kind !== 'compose';
    dHist.hidden = true;
    const sw = $('dlgSw');
    sw.hidden = d.kind !== 'worker' || !workers.has(d.sid);
    if (!sw.hidden) avatar(workers.get(d.sid).label, d.sid, sw);
    if (d.kind === 'worker' || d.kind === 'compose') queueMicrotask(renderQuick);
    if (d.kind === 'worker') {
      const w = workers.get(d.sid);
      if (!w) { $('dlgT').textContent = 'Gone'; dInfo.appendChild(el('div', 'm', 'That session has ended.')); form.hidden = true; return; }
      $('dlgT').textContent = w.label;
      dInfo.appendChild(el('div', 'm', [statusWord(w), folder(w.cwd), w.kind === 'bg' ? 'background session' : ''].filter(Boolean).join(', ')));
      if (w.checkin && w.checkin.text) dInfo.appendChild(el('div', 'ck', w.checkin.text + ' (' + ago(w.checkin.ts) + ')'));
      const sess = S.sessions.find(x => x.sid === w.sid), act = sess && sess.activity;
      if (act && act.kind) {
        const aw = AW[act.kind] || 'working';
        dInfo.appendChild(el('div', 'm act', aw[0].toUpperCase() + aw.slice(1) + (act.tool ? ' (' + act.tool + ')' : '') + '…' + (act.ts ? ' ' + ago(act.ts) : '')));
      }
      const need = S.needs.find(x => x.sid === w.sid);
      if (need) {
        const a = el('div', 'ask'); a.appendChild(el('b', '', 'Waiting on you since ' + ago(need.since).replace(' ago', '') + '. '));
        a.appendChild(document.createTextNode(needText(need)));
        dInfo.appendChild(a);
      }
      const asked = !need && S.asks.find(x => x.sid === w.sid);
      if (asked) {
        const a = el('div', 'ask'); a.appendChild(el('b', '', 'Asked you ' + ago(asked.since) + '. '));
        a.appendChild(document.createTextNode(asked.text));
        dInfo.appendChild(a);
      }
      if (KIT.tips.worker) KIT.tips.worker(dInfo, w);
      for (const c of w.claims || []) dInfo.appendChild(el('div', 'm', 'Holding ' + c.system + (c.why ? ': ' + c.why : '')));
      const hs = histFor(w.sid);
      dHist.textContent = '';
      if (hs.length) {
        dHist.hidden = false;
        for (const e of hs) {
          const l = line(e); if (!l) continue;
          const li = el('li');
          li.append(el('time', '', hhmm(e.ts)), whoSpan(l[0].label), document.createTextNode((l[1] ? ' → ' + nameText(l[1], false) + ': ' : ' ') + clip(l[2], 300)));
          dHist.appendChild(li);
        }
        dHist.scrollTop = dHist.scrollHeight;
      }
      const s = S.sessions.find(x => x.sid === w.sid);
      dText.disabled = !w.sendable;
      dSend.disabled = !w.sendable || S.sending;
      dText.placeholder = w.sendable ? 'Message ' + w.label : 'This session does not take messages';
      if (s && s.holds) dInfo.appendChild(el('div', 'm hold', 'It holds messages until you OK them in its terminal.'));
      if (w.link) links.appendChild(link('Open the session', w.link));
      if (!(filter === 'who' && only === w.sid)) {
        const narrow = link('Show only this session in the chat', '#');
        narrow.removeAttribute('target');
        narrow.addEventListener('click', e => { e.preventDefault(); closeDlg(); showOnly(w.sid); });
        links.appendChild(narrow);
      }
    } else if (d.kind === 'compose') {
      dInfo.appendChild(el('div', 'm', S.relay && S.relay.live ? 'The operator carries it, so each session can answer you by name.'
        : 'The operator is out, so it goes straight to each inbox.'));
      const list = sendable();
      if (d.all) list.forEach(s => d.pick.add(s.sid));   // "Everyone" takes in sessions that start while you type
      for (const sid of [...d.pick]) if (!list.some(s => s.sid === sid)) d.pick.delete(sid);
      const sig = list.map(s => s.sid + ':' + statusWord(workers.get(s.sid) || s) + ':' + s.holds).join('|');
      if (first || sig !== d.sig) {
        d.sig = sig;
        dList.textContent = '';
        if (!list.length) dList.appendChild(el('div', 'm', 'No session takes messages right now.'));
        for (const s of list) {
          const lab = el('label', 'pk'), cb = el('input');
          cb.type = 'checkbox'; cb.value = s.sid;
          cb.addEventListener('change', () => {
            if (cb.checked) d.pick.add(s.sid); else d.pick.delete(s.sid);
            d.all = d.pick.size > 0 && d.pick.size === sendable().length;
            renderPick();
          });
          lab.append(cb, avatar(s.label, s.sid), whoSpan(s.label), el('span', 'm' + (S.needs.some(n => n.sid === s.sid) ? ' need' : ''), statusWord(workers.get(s.sid) || s).toLowerCase() + (s.holds ? ', holds messages' : '')));
          dList.appendChild(lab);
        }
      }
      renderPick();
    } else if (d.kind === 'find') {
      $('dlgT').textContent = 'Find in history';
      const f = el('form', 'find'), q = el('input', 'in'), days = el('select'), go = el('button', 'b out', 'Find');
      f.setAttribute('role', 'search');
      q.type = 'search'; q.maxLength = 200; q.value = d.q; q.placeholder = 'Words to find, e.g. deploy';
      q.setAttribute('aria-label', 'Search everything said on Party Line');
      for (const [v, t] of [['7', '7 days'], ['30', '30 days'], ['365', '1 year'], ['0', 'All time']]) { const o = el('option', '', t); o.value = v; days.appendChild(o); }
      days.value = d.days; days.setAttribute('aria-label', 'How far back');
      go.type = 'submit';
      f.append(q, days, go);
      const msg = el('div', 'm', 'Searches check-ins, claims, help requests, your messages and the messages sessions send each other.');
      const out = el('ol', 'hits in'); out.hidden = true;
      f.addEventListener('submit', e => { e.preventDefault(); runFind(q.value, days.value, out, msg); });
      dInfo.append(f, msg, out);
    } else if (d.kind === 'digest') {
      const day = new Date(d.day + 'T12:00:00'), today = dayStr(new Date());
      $('dlgT').textContent = 'Digest: ' + (d.day === today ? 'today' : day.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' }));
      const nav = el('div', 'nav'), prev = el('button', 'b out sm', '◀ Day before'), next = el('button', 'b out sm', 'Day after ▶');
      prev.type = next.type = 'button';
      prev.addEventListener('click', () => { day.setDate(day.getDate() - 1); openDigest(dayStr(day)); });
      next.addEventListener('click', () => { day.setDate(day.getDate() + 1); openDigest(dayStr(day)); });
      next.disabled = d.day >= today;
      nav.append(prev, el('span', 'grow m', 'What the sessions did that day'), next);
      dInfo.append(nav, el('div', 'dg in', d.err ? 'No digest: ' + d.err : d.text == null ? 'Loading…' : d.text));
    } else if (d.kind === 'rack') {
      $('dlgT').textContent = 'Server rack';
      const cs = allClaims();
      dInfo.appendChild(el('b', '', 'Claims'));
      if (!cs.length) dInfo.appendChild(el('div', 'm', 'Nothing is claimed. Sessions claim a shared system (a server, a database, a repo) before disruptive work on it, so others hold off.'));
      const ul = el('ul', 'claims');
      cs.forEach(c => ul.appendChild(el('li', '', `${c.system}: ${c.holder}${c.why ? ', ' + c.why : ''}${c.until ? ', until ' + hhmm(c.until) : ''}`)));
      if (cs.length) dInfo.appendChild(ul);
      // the lamp on top of the rack is the Network Guard's worst open finding (only when one is set up)
      const g = S.guard;
      if (guardOn()) {
        dInfo.appendChild(el('b', 'gh', 'Network Guard'));
        if (!g || !g.on) dInfo.appendChild(el('div', 'm', 'Not connected yet. The lamp on the rack lights once it answers.'));
        else if (!g.ok) dInfo.appendChild(el('div', 'm', 'Unreachable right now' + (g.at ? ' (last tried ' + ago(g.at) + ')' : '') + '. The lamp is dark until it answers.'));
        else if (!(g.findings || []).length) dInfo.appendChild(el('div', 'm', 'Nothing open (checked ' + ago(g.at) + ').'));
        else {
          const gl = el('ul', 'claims');
          g.findings.forEach(f => { const li = el('li', f.sev === 'notice' ? 'm' : ''); li.append(el('b', 'sev ' + f.sev, f.sev + ': '), document.createTextNode(f.text)); gl.appendChild(li); });
          dInfo.appendChild(gl);
          dInfo.appendChild(el('div', 'm', 'Checked ' + ago(g.at) + '.'));
        }
        if (g && g.page) links.appendChild(link('Open Network Guard', g.page));
      }
    } else if (d.kind === 'board') {
      $('dlgT').textContent = 'Help board';
      const hs = openHelps();
      if (!hs.length) dInfo.appendChild(el('div', 'm', 'No open help requests. Answered ones come off the board.'));
      for (const h of hs) {
        dInfo.appendChild(whoSpan(h.from.label));
        dInfo.appendChild(el('div', 'ck', h.text + ' (' + ago(h.ts) + ')'));
      }
    } else if (d.kind === 'door') {
      const q = S.needs.slice().sort((a, b) => a.since - b.since);   // longest wait first
      $('dlgT').textContent = q.length ? q.length + ' waiting on you' : 'Nobody is waiting';
      if (!q.length) dInfo.appendChild(el('div', 'm', 'When a session needs you, the lamp over the door flashes and the session stands with its hand up.'));
      else {
        dInfo.appendChild(el('div', 'm', 'Longest wait first. Click one to open it.'));
        const ol = el('ol', 'hits in queue');
        for (const n of q) {
          const b = el('button', 'res'), hd = el('div', 'hd');
          b.type = 'button';
          hd.append(avatar(n.label, n.sid), document.createTextNode(' '), whoSpan(n.label), el('span', 'm', ' waiting ' + waited(n)));
          b.append(hd, el('div', 'tx', needText(n)));
          b.addEventListener('click', () => openWorker(n.sid));
          const li = el('li'); li.appendChild(b); ol.appendChild(li);
        }
        dInfo.appendChild(ol);
      }
    }
    links.appendChild(link('Open Party Line', '/'));
  }
  // The recipients: the Everyone box, the summary line and the Send button follow the ticks.
  function renderPick() {
    const d = S.dlg;
    if (!d || d.kind !== 'compose') return;
    const list = sendable(), picked = list.filter(s => d.pick.has(s.sid));
    for (const cb of dList.querySelectorAll('input')) cb.checked = d.pick.has(cb.value);
    dAll.checked = list.length > 0 && picked.length === list.length;
    dAll.indeterminate = picked.length > 0 && picked.length < list.length;
    dAll.disabled = !list.length;
    $('dAllN').textContent = list.length ? '(' + list.length + ')' : '';
    $('dlgT').textContent = dAll.checked && list.length > 1 ? 'Message every session' : 'Message sessions';
    dSum.textContent = '';
    if (!picked.length) dSum.appendChild(el('i', '', 'Tick the sessions to message.'));
    else if (dAll.checked && list.length > 1) dSum.appendChild(el('b', '', 'To all ' + list.length + ' sessions'));
    else { dSum.appendChild(document.createTextNode('To ')); picked.forEach((s, i) => { if (i) dSum.appendChild(document.createTextNode(', ')); dSum.appendChild(whoSpan(s.label)); }); }
    const holding = picked.filter(s => s.holds).length;
    if (holding) dSum.appendChild(el('div', 'hold', holding === 1 ? '1 of them holds messages until you OK it in its terminal.' : holding + ' of them hold messages until you OK them in their terminals.'));
    dText.disabled = !list.length;
    dSend.disabled = !picked.length || S.sending;
    dText.placeholder = !list.length ? 'No session takes messages right now' : picked.length > 1 ? 'Message ' + picked.length + ' sessions' : 'Message';
  }
  dAll.addEventListener('change', () => {
    const d = S.dlg;
    if (!d || d.kind !== 'compose') return;
    d.pick = new Set(dAll.checked ? sendable().map(s => s.sid) : []);
    d.all = dAll.checked;
    renderPick();
  });
  const POST_VERB = { checkin: 'check-in', say: 'said', help: 'help', answer: 'answer', claim: 'claim', release: 'release', touch: 'touched' };
  const liveByLabel = label => [...workers.values()].find(w => w.label === label && !w.leaving);
  async function runFind(q, days, out, msg) {
    q = q.trim();
    const d = S.dlg;
    if (!q || !d) return;
    d.q = q; d.days = days;
    msg.textContent = 'Searching…';
    try {
      const r = await fetch(`/api/search?q=${encodeURIComponent(q)}&days=${days}`, { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
      if (S.dlg !== d) return;
      const n = j.hits.length;
      msg.textContent = n ? `${n}${n === 100 ? '+' : ''} match${n === 1 ? '' : 'es'}, newest first.` : 'Nothing matches. Every word has to appear.';
      out.textContent = '';
      out.hidden = !n;
      for (const h of j.hits) {
        const w = liveByLabel(h.from) || (h.to || []).map(liveByLabel).find(Boolean);
        const li = el('li'), b = el(w ? 'button' : 'div', 'res');
        const hd = el('div', 'hd');
        hd.appendChild(el('time', '', new Date(h.ts).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })));
        if (h.type) hd.appendChild(el('span', 'chip', (POST_VERB[h.type] || h.type) + (h.system ? ' ' + clip(h.system, 24) : '')));
        hd.appendChild(whoSpan(h.kind === 'taylor' ? ME : h.from));
        if (h.to && h.to.length) hd.appendChild(document.createTextNode(' → ' + h.to.join(', ')));
        b.append(hd, el('div', 'tx', h.text));
        if (w) { b.type = 'button'; b.title = 'Talk to ' + w.label; b.addEventListener('click', () => openWorker(w.sid)); }
        li.appendChild(b); out.appendChild(li);
      }
    } catch (e) {
      if (S.dlg === d) msg.textContent = 'Search failed: ' + (e.message || e);
    }
  }
  function dayStr(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  async function loadDigest() {
    const d = S.dlg;
    try {
      const r = await fetch('/api/digest?day=' + d.day, { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
      d.text = j.text || 'Nothing happened that day.';
    } catch (e) { d.err = e.message || String(e); }
    if (S.dlg === d) { d.dirty = true; renderDlg(false); }
  }
  function link(text, href) { const a = el('a', '', text); a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; }
  async function refreshToken() {
    const r = await fetch('office.html', { cache: 'no-store' });
    const m = (await r.text()).match(/name="party-token" content="([^"]+)"/);
    if (m) TOKEN = m[1];
  }
  const follows = {};   // sid -> what a draft hands over, so that its way can be followed (play.js, "Handed out")
  async function sendTo(pids, text, follow) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await fetch('/api/send', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Party-Token': TOKEN }, body: JSON.stringify({ text, targets: pids, follow }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 403 && /token/.test(j.error || '') && attempt === 0) { await refreshToken(); continue; }   // the server restarted
      if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
      return j;
    }
    throw new Error('The server refused the page token twice. Reload the office.');
  }
  $('dForm').addEventListener('submit', async e => {
    e.preventDefault();
    const d = S.dlg, text = dText.value.trim();
    if (!d || !text || S.sending) return;
    const targets = d.kind === 'compose' ? sendable().filter(s => d.pick.has(s.sid)) : [workers.get(d.sid)].filter(Boolean);
    dNote.className = 'note err';
    if (!targets.length) { dNote.textContent = d.kind === 'compose' ? 'Tick at least one session.' : 'That session has ended.'; return; }
    S.sending = true; dSend.disabled = true; dNote.className = 'note'; dNote.textContent = 'Sending…';
    try {
      const f = d.kind === 'compose' ? null : follows[d.sid];   // still the job, or did other words take its place?
      const j = await sendTo(targets.map(t => t.pid), text, f && text.includes(f.job || f.title) ? f : undefined);
      if (f) delete follows[d.sid];
      const rows = j.targets || [], ok = rows.filter(t => t.status !== 'failed'), bad = rows.filter(t => t.status === 'failed');
      if (!ok.length) throw new Error(bad.map(b => (rows.length > 1 ? b.name + ': ' : '') + (b.error || 'not delivered')).join('; ') || j.error || 'not delivered');
      dText.value = ''; grow(); saveDraft(draftKey, '');
      beep('sent');
      const relay = ok.every(t => t.via === 'relay');
      let msg = ok.length === 1 ? (relay ? 'Sent through the operator. Its answer comes back here.' : 'Sent to its inbox.')
        : `Sent to ${ok.length} sessions${relay ? ' through the operator. Answers show up in the running chat.' : '.'}`;
      const held = targets.filter(t => (S.sessions.find(s => s.sid === t.sid) || {}).holds && ok.some(o => o.pid === t.pid)).length;
      if (held) msg += held === 1 && ok.length === 1 ? ' It waits for your OK in its terminal.' : ` ${held} wait for your OK in their terminals.`;
      if (bad.length) { dNote.className = 'note err'; msg += ' Not delivered to ' + bad.map(b => b.name + (b.error ? ' (' + b.error + ')' : '')).join(', ') + '.'; }
      dNote.textContent = msg;
    } catch (err) {
      dNote.className = 'note err'; dNote.textContent = 'Not sent: ' + String(err.message || err).replace(/[.\s]*$/, '') + '. Your message is still in the box.';
      beep('fail');
    } finally {
      S.sending = false;
      if (S.dlg === d) { if (d.kind === 'compose') renderPick(); else renderDlg(false); dText.focus(); }
    }
  });
  // The message box grows with what you type, up to a point; Enter sends, Shift+Enter is a new line.
  function grow() {
    dText.style.height = 'auto';
    dText.style.height = Math.min(Math.max(dText.scrollHeight + 2, 38), 120) + 'px';
  }
  dText.addEventListener('input', () => { grow(); saveDraft(draftKey, dText.value); if (dNote.className === 'note') dNote.textContent = ''; });
  dText.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('dForm').requestSubmit(); }
  });
  $('dlgX').addEventListener('click', closeDlg);
  const ACT = {
    compose: () => openCompose(), everyone: openEveryone, find: openFind, digest: () => openDigest(),
    room: () => window.open('/', '_blank', 'noopener'),
    sound: toggleSound,
  };
  $('tbar').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && ACT[b.dataset.act]) ACT[b.dataset.act](); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && S.dlg) { e.preventDefault(); closeDlg(); return; }
    if (e.key === 'Escape' && toasts.size && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) { [...toasts.keys()].forEach(dismissToast); return; }
    if (e.key === 'Tab' && S.dlg) {   // keep Tab inside the open dialog
      const f = [...dlg.querySelectorAll('button,input,select,textarea,a[href]')].filter(x => !x.disabled && x.offsetParent !== null);
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (i === f.length - 1 || i < 0)) { e.preventDefault(); f[0].focus(); }
      return;
    }
    if (S.dlg || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const a = { n: 'compose', e: 'everyone', f: 'find', '/': 'find', d: 'digest', s: 'sound' }[e.key.toLowerCase()] || KIT.keys[e.key.toLowerCase()];
    if (a) { e.preventDefault(); ACT[a](); }
  });

  // ------------------------------------------------------------------ who you are, and what is set up (GET /api/config)
  // Fetched at load. If it fails (the server is restarting, or too old to have it) you stay "You" and
  // the polls say whether a Network Guard is set up; a failed fetch is tried again after a good poll, a few times.
  async function loadConfig() {
    if (CFG.loaded || CFG.busy || CFG.tries >= 4) return;
    CFG.busy = true; CFG.tries++;
    try {
      const r = await fetch('/api/config', { cache: 'no-store' });
      if (r.status === 404) CFG.tries = 4;   // a server from before /api/config: no point asking again
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (j && typeof j.owner === 'string' && j.owner.trim()) CFG.owner = j.owner.replace(/\s+/g, ' ').trim().slice(0, 40);
      if (j && typeof j.guard === 'boolean') CFG.guard = j.guard;
      if (j && typeof j.frame === 'string') CFG.frame = j.frame;   // the one site whose page may show the office (play.js tells it a few numbers)
      CFG.loaded = true;
      renderHint();
      if (S.dlg && S.dlg.kind === 'rack') renderDlg(false);
    } catch (e) { /* see above: the owner stays "You" for now */ }
    CFG.busy = false;
  }

  // ------------------------------------------------------------------ the empty office: what to do first
  // With nobody on the line, a note over the empty desks says how people come in. A brand-new room (no
  // sessions and nothing said yet) gets a welcome; an office that has just emptied out, a shorter note.
  const hintEl = el('div', 'ohint');
  hintEl.hidden = true;
  $('over').appendChild(hintEl);
  function renderHint() {
    const empty = S.ok && S.loaded && !S.sessions.length;
    if (hintEl.hidden === empty) hintEl.hidden = !empty;
    if (!empty) return;
    const fresh = !S.events.size, sig = (fresh ? 'new|' : 'out|') + CFG.owner;
    if (hintEl._sig === sig) return;
    hintEl._sig = sig;
    hintEl.textContent = '';
    hintEl.append(
      el('b', '', fresh ? (CFG.owner === 'You' ? 'Welcome to Party Line' : 'Welcome, ' + CFG.owner) : 'Nobody is in right now'),
      el('span', '', fresh ? 'No sessions yet. Open Claude Code in a terminal: each session walks in through the door and takes a desk.'
        : 'Open Claude Code in a terminal and a session walks in through the door.'));
  }

  // ------------------------------------------------------------------ chrome: status bar, small mode, the Mac shell
  const appEl = $('app');
  function counts() {
    const working = S.sessions.filter(s => s.status === 'busy' || s.status === 'shell').length;
    return { working, idle: S.sessions.length - working - S.needs.length, needs: S.needs.length };
  }
  let lastStatus = '';
  function renderStatus() {
    const c = counts(), st1 = $('st1'), st2 = $('st2');
    const k1 = S.ok ? c.working + '|' + Math.max(0, c.idle) : S.failSince ? 'fail' : 'wait';
    if (st1._k !== k1) {   // a little square per count: green working, grey idle, red when the server is away
      st1._k = k1; st1.textContent = '';
      if (!S.ok) { st1.appendChild(el('i', 'sq bad')); st1.appendChild(document.createTextNode(S.failSince ? "Party Line isn't answering. Retrying…" : 'Connecting…')); }
      else {
        st1.appendChild(el('i', 'sq go')); st1.appendChild(document.createTextNode(c.working + ' working'));
        st1.appendChild(el('i', 'sq')); st1.appendChild(document.createTextNode(Math.max(0, c.idle) + ' idle'));
      }
    }
    const clock = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if ($('st3').textContent !== clock) $('st3').textContent = clock;
    // lost touch: the count is from before the server went away, so it says so, not in alarm red
    st2.className = c.needs && !S.lost ? 'need' : '';
    st2.textContent = c.needs ? (S.lost ? c.needs + ' needed you then' : c.needs === 1 ? '1 needs you' : c.needs + ' need you')
      : S.relay && S.relay.live ? 'Operator in' : S.relay && S.relay.on ? 'Operator starting' : 'Operator out';
    st2.title = c.needs ? S.needs.map(x => x.label).join(', ') : 'The operator is the relay session that carries your messages';
    const mini = document.body.classList.contains('mini');
    renderTicker();
    renderHint();
    $('tt').textContent = mini ? (S.lost ? '📞 Lost touch with Party Line' : `📞 ${c.working} working${c.needs ? ', ' + c.needs + ' need' + (c.needs === 1 ? 's' : '') + ' you' : ''}`) : '📞 Party Line office';
    document.title = c.needs && !S.lost ? `(${c.needs}) Party Line office` : 'Party Line office';
    const needList = S.needs.map(x => ({ sid: x.sid, label: x.label }));
    const lostSince = S.lost ? S.okAt || S.failSince : 0;   // as the grey room says: the last time it heard from the server
    const sig = JSON.stringify([c.working, c.needs, S.ok, needList, lostSince, S.version]);
    if (sig !== lastStatus) { lastStatus = sig; native({ type: 'status', working: c.working, needs: c.needs, ok: S.ok, needList, sessions: S.sessions.length, lostSince, version: S.version }); }
  }
  $('st2').addEventListener('click', () => { if (S.needs.length) openNeeds(); });
  // Small mode is body.mini; body.rolled is when it has folded to the title bar. In a browser the two go
  // together. In the Mac app the window first rolls up around the office, and folds when the shell says
  // it has finished (office.live(false)), or after a moment if the shell is too old to say.
  let rollT = 0;
  function rollUp() { clearTimeout(rollT); document.body.classList.toggle('rolled', document.body.classList.contains('mini')); drawSoon(); }
  function setMini(on) {
    document.body.classList.toggle('mini', on);
    clearTimeout(rollT);
    if (on && NATIVE && !document.body.classList.contains('rolled')) rollT = setTimeout(rollUp, 900);
    else document.body.classList.toggle('rolled', on);
    if (!on) fitScale();
    try { localStorage.setItem('plOffice.mini', on ? '1' : ''); } catch (e) { /* ignore */ }
    if (on) closeDlg();
    renderStatus();
    renderTicker(true);
    reportSize();
    drawSoon();   // unfolded: the room is back on screen (folded, the frame loop stops by itself)
  }
  $('bMini').addEventListener('click', () => setMini(!document.body.classList.contains('mini')));
  $('bHide').addEventListener('click', () => native({ type: 'hide' }));
  $('title').addEventListener('dblclick', e => { if (!e.target.closest('.ctl')) setMini(!document.body.classList.contains('mini')); });
  // ------------------------------------------------------------------ sizing
  // The art is 180x112 drawn at k device pixels per art pixel, k whole, so it is always crisp: --s, the
  // scale in CSS pixels, is k / devicePixelRatio (on a Retina screen 2.5 is as sharp as 2). In the Mac
  // app the window is the authority. The page takes the largest k that fits the window's width and
  // centres the art in a box (--sf, the window's own scale, any fraction) that follows the window. The
  // box is bigger than the art only while the window is being resized; the shell then settles on a
  // size with no border. In a browser tab the page picks a whole scale itself.
  // An ordinary Mac window can also be given any size from outside (zoomed, tiled, full screen): with
  // office.free(true) the art is the biggest that fits both ways, centred, and the chat takes the rest.
  // Bigger text (office.textSize) zooms everything around the art: --ui, whole device pixels, 1 to 3.
  const root = document.documentElement, well = stage.parentElement;
  const cssPx = (el, k) => parseFloat(getComputedStyle(el)[k]) || 0;
  const MIN_LOG = 36;   // the least chat to leave room for (the shell has the same), times the text size
  let wantUi = 1, ui = 1, free = false;
  // The box of something the text size zooms, in the window's pixels. Older WebKits measure it in its own,
  // unzoomed pixels instead, so try once which kind this is.
  const zoomMeasured = (() => {
    const t = el('div'); t.style.cssText = 'position:absolute;width:10px;height:1px;zoom:2';
    document.body.appendChild(t);
    const w = t.getBoundingClientRect().width; t.remove();
    return w > 15;
  })();
  function zoomedBox(e) {
    const r = e.getBoundingClientRect(), k = zoomMeasured || document.body.classList.contains('rolled') ? 1 : ui;   // small mode isn't zoomed
    return { bottom: r.bottom * k, width: r.width * k, height: r.height * k };
  }
  // Width around the art: the window's and the well's padding. The Mac app sizes its window to
  // fixedW + 180 * scale, so the scale falls out of the width.
  function fixedW() {
    return cssPx(appEl, 'paddingLeft') + cssPx(appEl, 'paddingRight') + cssPx(well, 'paddingLeft') + cssPx(well, 'paddingRight');
  }
  // Height around the art and the chat: the bars, borders and gaps. Added up from the parts, which
  // overflow the window while it rolls up or down, so not taken from the window's height.
  function chromeH() {
    let h = cssPx(appEl, 'paddingTop') + cssPx(appEl, 'paddingBottom'), n = 0;
    for (const c of appEl.children) {
      if (!c.offsetParent || getComputedStyle(c).position === 'absolute') continue;
      n++;
      if (c === well) h += cssPx(well, 'paddingTop') + cssPx(well, 'paddingBottom');
      else if (c !== logEl) h += zoomedBox(c).height;
    }
    return h + Math.max(0, n - 1) * cssPx(appEl, 'rowGap');
  }
  // artS: the art's scale. boxS: its box's (what would fit, any fraction). wideS: what the width alone would take.
  let artS = 0, boxS = 2, wideS = 2;
  function fitScale() {
    const d = window.devicePixelRatio || 1, was = artS;
    let wellS;
    if (NATIVE) {
      if (document.body.classList.contains('rolled')) return;
      wideS = Math.max(0.25, (innerWidth - fixedW()) / W);
      // never so big that the bars get less room than in the smallest window (they fit 180 pixels)
      ui = Math.max(1, Math.min(Math.round(wantUi * d), Math.floor(innerWidth / 180 * d)) / d);
      root.style.setProperty('--ui', ui);
      root.classList.toggle('slim', wideS / ui < 2 - 0.004);
      root.classList.toggle('narrow', innerWidth / ui <= 430);
      boxS = free ? Math.max(0.25, Math.min(wideS, (innerHeight - chromeH() - MIN_LOG * ui) / H)) : wideS;
      artS = Math.max(1, Math.floor(boxS * d + 0.004)) / d;
      wellS = free && !root.classList.contains('live') ? artS : boxS;
    } else {
      const q = parseInt(new URLSearchParams(location.search).get('scale') || localStorage.getItem('plOffice.scale') || '', 10);
      artS = boxS = wideS = wellS = q >= 1 && q <= 5 ? q : Math.max(2, Math.min(4, Math.floor((innerWidth - 30) / W)));
      root.classList.toggle('slim', artS < 2);
      root.classList.toggle('narrow', innerWidth <= 430);
    }
    root.style.setProperty('--s', artS);
    // Plate text on whole pixels, as crisp as the art. A plate is 5 art pixels high: from 13px type
    // (about 6x) two lines fit in it, and most names show whole.
    const two = Math.floor(artS * 5 / 2.3);
    root.classList.toggle('big2', two >= 13);
    root.style.setProperty('--tag-fs', (two >= 13 ? two : Math.max(9, Math.round(artS * 2.9))) + 'px');
    if (artS !== was) tagFit++;
    root.style.setProperty('--sf', wellS);
    root.classList.toggle('big', artS >= 3);
    root.classList.toggle('tiny', artS < 2);
    place();
    syncOverlay();   // bubbles are placed in pixels: move them now, not at the next frame
  }
  // Centre the art in its box and put it on the device-pixel grid, so the canvas, the bubbles and the
  // nameplates (all placed from the stage's corner in whole art pixels) land on whole device pixels.
  // --gx/--gy are relative offsets of under a pixel; they move what is drawn without changing layout.
  function place() {
    const d = window.devicePixelRatio || 1, snap = v => Math.round(v * d) / d;
    const inWell = parseFloat(root.style.getPropertyValue('--sf')) || artS;
    const bx = NATIVE ? Math.max(0, snap((wideS - artS) * W / 2)) : 0, by = NATIVE ? Math.max(0, snap((inWell - artS) * H / 2)) : 0;
    root.style.setProperty('--bx', bx + 'px');
    root.style.setProperty('--by', by + 'px');
    const gx = parseFloat(root.style.getPropertyValue('--gx')) || 0, gy = parseFloat(root.style.getPropertyValue('--gy')) || 0;
    const x = appEl.getBoundingClientRect().left - gx, y = well.getBoundingClientRect().top - gy;
    root.style.setProperty('--gx', (snap(x) - x) + 'px');
    root.style.setProperty('--gy', (snap(y) - y) + 'px');
  }
  function reportSize() {
    const r = appEl.getBoundingClientRect(), t = zoomedBox($('title'));
    const mini = document.body.classList.contains('mini'), rolled = document.body.classList.contains('rolled');
    // small mode: its size, even while the window is still rolling up to it
    const miniW = parseFloat(getComputedStyle(root).getPropertyValue('--mini-w')) || 250;
    // small mode is the title bar plus the one-line ticker under it (.tick has a fixed height, --tick-h)
    const tickH = (parseFloat(getComputedStyle(root).getPropertyValue('--tick-h')) || 19) + (parseFloat(getComputedStyle(appEl).rowGap) || 0);
    const miniH = Math.ceil(t.height / (rolled ? 1 : ui) + tickH + cssPx(appEl, 'paddingTop') + cssPx(appEl, 'paddingBottom'));
    const m = { type: 'size', mini, rolled, w: mini ? miniW : Math.ceil(r.width), h: mini ? miniH : Math.ceil(r.height),
      drag: Math.ceil(t.bottom - r.top), ctl: Math.ceil(zoomedBox($('ctl')).width + 4 * (rolled ? 1 : ui)),
      artH: H, s: artS, sf: wideS, dpr: window.devicePixelRatio || 1, iw: innerWidth, ih: innerHeight, free, ui };
    if (!rolled) { m.fixedW = fixedW(); m.fixedH = chromeH(); }   // the chrome: the window less the art's box and the chat
    native(m);
  }
  function relaid() { if (!document.body.classList.contains('rolled')) place(); reportSize(); }
  // the log is the slack in the Mac app, so its size changes whenever the chrome around the art does
  const ro = new ResizeObserver(relaid);
  ro.observe(appEl);
  ro.observe(logEl);
  addEventListener('resize', fitScale);
  // a move to a screen with another pixel density (Retina and not) changes what whole pixels are
  (function watchDensity() {
    matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`).addEventListener('change', () => { fitScale(); reportSize(); watchDensity(); }, { once: true });
  })();
  // While the Mac app's window is resized (dragged, or easing to a size) the log stays pinned to the
  // newest line if it was there, instead of showing older lines or hiding the new one.
  let logPinned = true;
  logEl.addEventListener('scroll', () => { logPinned = logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 20; }, { passive: true });
  new ResizeObserver(() => { if (logPinned) logEl.scrollTop = logEl.scrollHeight; }).observe(logEl);
  // What the Mac app sets: { textSize, free, ... }; what it doesn't know, or the page doesn't, is left alone.
  function fromShell(o) {
    if (!o) return;
    if (o.textSize > 0) wantUi = Math.min(3, +o.textSize);
    if (typeof o.free === 'boolean') free = o.free;
  }
  // called by the Mac shell
  window.office = {
    shell(o) { fromShell(o); fitScale(); reportSize(); },
    textSize(z) { this.shell({ textSize: z }); },
    free(on) { this.shell({ free: !!on }); },
    compose() { openCompose(); },
    everyone() { openEveryone(); },
    find() { openFind(); },
    digest() { openDigest(); },
    openSession(sid) { if (workers.has(sid)) openWorker(sid); else openCompose(); },
    welcomeBack(awayMs) { welcomeBack(awayMs); },
        toggleMini() { setMini(!document.body.classList.contains('mini')); },
    setScale(s) { try { localStorage.setItem('plOffice.scale', String(s)); } catch (e) { /* ignore */ } fitScale(); },
    // Test hooks: force the clock (hour), weather, idleness, statuses and activity kinds, or fire an effect.
    set(o) {
      Object.assign(FORCE, o);
      if ('hr' in o || 'weather' in o) bgKey = '';
      syncSessions(S.sessions); catThink(); drawSoon();
    },
    rows(n) { FORCE.rows = n; roomFor(S.sessions); },   // 3: the taller room, whoever is there; 0: as many rows as needed
    peek() { return [...workers.values()].map(w => ({ n: w.label.slice(0, 10), x: Math.round(w.x), y: Math.round(w.y), slot: w.slot, couch: w.couch, coat: w.coat, pose: poseOf(w), q: w.queue.length })).concat([{ cat: CAT.key, x: Math.round(CAT.x), y: Math.round(CAT.y), mode: CAT.mode }]); },
    forget(i = 0) { const w = [...workers.values()][i]; if (w) { workers.delete(w.sid); delete seats[w.sid]; } },   // it walks back in at the next poll
    leave(i = 0) { const w = [...workers.values()][i]; if (w) syncSessions(S.sessions.filter(s => s.sid !== w.sid)); },
    helps(ages) { ages.forEach((h, k) => S.events.set('test' + k, { id: 'test' + k, kind: 'post', type: 'help', ts: now() - h * 3600000, from: { label: [...workers.values()][k % workers.size].label }, text: 'test' })); },
    fx(kind, i = 0, slow = 1) {
      const w = [...workers.values()][i] || [...workers.values()][0]; if (!w) return;
      const h = headSpot(w), o = { x: h.x, y: h.y, slow };
      if (kind === 'plane') { const v = [...workers.values()]; fx('plane', { a: { x: w.x, y: h.y + 3 }, b: deskSpot(v[(i + 1) % v.length]), dur: 1.4, slow }); }
      else if (kind === 'confetti') { fx('confetti', o); fx('badge', o); }
      else if (kind === 'touch') S.rackFlash = now() + 6000;
      else if (kind === 'ring') w.ringUntil = now() + 6000;
      else if (kind === 'door') S.doorUntil = now() + 4000;
      else fx(kind, o);
      drawSoon();
    },
    // Test hook: mean milliseconds one draw() takes over n frames.
    bench(n = 300) { const t0 = performance.now(); for (let i = 0; i < n; i++) draw(performance.now() + i * 80); return (performance.now() - t0) / n; },
    // The shell is resizing the window (a drag, or easing to a size): html.live while it lasts. At the
    // end a pending roll-up to the title bar finishes.
    live(on) { root.classList.toggle('live', !!on); if (!on) { rollUp(); fitScale(); } else drawSoon(); },
    // The window is hidden or covered: the frame loop stops until it shows again. The shell says so at
    // once; WebKit's own document.hidden follows about a second later and holds back animation frames
    // too, so either one stops it. Polling goes on, for the menu bar's count.
    setVisible(on) {
      on = !!on;
      if (on === shown) return;
      shown = on;
      if (on) last = 0;
      drawSoon();   // shown: draws now and the loop goes on; hidden: drops the frame asked for, and it stops
    },
    // The shell has faded the window (the mouse is away from it): the room keeps its quiet rate, 4 frames
    // a second, unless something moves or an effect plays. Back at full strength, the usual rates return.
    dim(on) {
      on = !!on;
      if (on === dimmed) return;
      dimmed = on;
      if (!on) drawSoon();
    },
    // Acts out a short made-up scene with the real workers. Local only: nothing is sent to anyone.
    demo() {
      const ws = [...workers.values()].filter(w => !w.leaving);
      if (!ws.length) return;
      const [a, b = a, c = a] = ws.sort(() => Math.random() - 0.5);
      const me = w => ({ label: w.label, sid: w.sid });
      const fake = (ms, o) => setTimeout(() => { const ev = Object.assign({ id: 'demo' + Math.random(), ts: now() }, o); act(ev); toastFor(ev); }, ms);
      if (document.body.classList.contains('mini')) setMini(false);
      fake(0, { kind: 'peer', from: me(a), to: [me(b)], text: 'Is the staging server safe to restart? I want to deploy.' });
      fake(2600, { kind: 'taylor', from: { label: CFG.owner }, to: [me(c)], text: 'How is it going?' });
      fake(5200, { kind: 'peer', toTaylor: true, from: me(c), to: [{ label: CFG.owner }], text: 'Tests pass, deploying now.' });
      fake(8000, { kind: 'post', type: 'claim', from: me(b), system: 'staging', text: 'restarting the web app' });
      fake(11000, { kind: 'post', type: 'help', from: me(a), text: 'Anyone know why the dev server answers 502?' });
    },
  };

  // ------------------------------------------------------------------ polling and the frame loop
  // A server that takes the connection but never answers (paused, wedged, a sleeping Mac's network)
  // counts as away after 15 s, instead of leaving the last picture up as if it were live. Away for 10 s
  // or more, the room goes grey and says since when (body.lost), and old "needs you" counts lose their red.
  const POLL_LIMIT = 15000, LOST_AFTER = 10000;
  let tickT = 0, inFlight = null;   // the poll under way: { ac, t0, quiet }
  async function tick() {
    clearTimeout(tickT); tickT = 0;
    if (inFlight) return;   // its answer will do
    const ac = window.AbortController ? new AbortController() : null;
    const me = inFlight = { ac, t0: now(), quiet: false };
    const limit = ac ? setTimeout(() => ac.abort(), POLL_LIMIT) : 0;
    try {
      const r = await fetch('/api/poll?since=' + S.rev, { cache: 'no-store', signal: ac ? ac.signal : undefined });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (me.quiet) return;   // given up on (office.wake): a newer poll is under way
      // An upgraded server serves a new page: load it (drafts are kept), but not under an open dialog.
      if (j.version && S.version && j.version !== S.version) S.newVersion = j.version;
      if (S.newVersion && reloadIfIdle()) return;
      // A restarted server numbers its changes, and some message ids, from scratch, so "since" means
      // nothing to it: start over from 0 (a server too old to say its run shows it by going backwards).
      const boot = j.boot || '';
      if ((S.loaded && boot !== S.boot) || j.rev < S.rev) { resyncFrom(boot); tickT = setTimeout(tick, 0); return; }
      S.boot = boot;
      if (j.version && !S.version) S.version = j.version;
      const resync = S.resync; S.resync = null;
      S.ok = true; S.failSince = 0; S.okAt = now(); setLost(false);
      S.needs = j.needs || []; S.asks = j.asks || []; S.relay = j.relay || null; S.guard = j.guard || null; S.sessions = j.sessions || [];
      syncSessions(S.sessions);
      const fresh = [];
      for (const ev of j.events || []) {
        // after a restart, what came before the last good poll was seen already: it stays quiet, and
        // keeps the read mark it had (some ids change, so it is also recognised by what it says)
        const before = resync && ev.ts <= resync.at;
        if (!S.seen.has(ev.id)) { S.seen.add(ev.id); if (S.loaded && !before) fresh.push(ev); }
        if (before) {
          if (!resync.unread.has(ev.id) && !resync.unread.has(evSig(ev))) S.read.add(ev.id);
          if (ev.kind === 'reply') S.spoken.add(ev.id);
        }
        S.events.set(ev.id, ev);
        if (ev.kind === 'reply') {
          speakReply(ev);
          const t = toasts.get('m:' + (ev.from || {}).sid);
          if (t && t.replyId === ev.id) { t.tx.lastChild.textContent = clip(ev.text, 200); }   // the answer is still streaming in
        }
      }
      fresh.sort((a, b) => a.ts - b.ts).forEach(ev => { act(ev); toastFor(ev); });
      syncNeedToasts();
      catThink();
      for (const f of KIT.poll) f(j, fresh);
      if (S.events.size > 800) [...S.events.values()].sort((a, b) => a.ts - b.ts).slice(0, S.events.size - 600).forEach(e => S.events.delete(e.id));
      S.rev = j.rev;
      if ((j.events || []).length || !S.loaded || resync) renderLog();
      S.loaded = true;
      if (S.dlg) renderDlg(false);
      if (!CFG.loaded) loadConfig();   // the first try failed: the server is back, so ask again
    } catch (e) {
      if (me.quiet) return;
      console.error(e); S.ok = false;
      if (!S.failSince) S.failSince = me.t0;   // from when the poll began: a timeout has waited already
      if (now() - S.failSince >= LOST_AFTER) setLost(true);
    } finally {
      clearTimeout(limit);
      if (inFlight === me) inFlight = null;
    }
    renderStatus();
    tickT = setTimeout(tick, !S.ok ? 5000 : document.hidden ? 6000 : 2000);
  }
  // Poll at once (office.wake: the Mac woke from sleep). A poll begun before the sleep may never come
  // back, so one that has run for a while is given up on, quietly, and a new one starts.
  function pollNow() {
    if (inFlight) {
      if (now() - inFlight.t0 < 3000) return;
      inFlight.quiet = true;
      if (inFlight.ac) inFlight.ac.abort();
      inFlight = null;
    }
    tick();
  }
  const evSig = ev => [ev.kind, ev.type || '', ev.ts, (ev.from || {}).label || '', String(ev.subject || ev.text || '').slice(0, 80)].join('|');
  function resyncFrom(boot) {
    const unread = new Set();
    for (const ev of S.events.values()) if (!S.read.has(ev.id)) { unread.add(ev.id); unread.add(evSig(ev)); }
    S.resync = { at: S.okAt || now(), unread };
    S.boot = boot; S.rev = 0;
    S.events.clear(); S.seen.clear(); S.read.clear();
  }
  function reloadIfIdle() {   // not under an open dialog or card; the next poll looks again
    if (S.dlg || document.querySelector('.welcome')) return false;
    location.reload();
    return true;
  }
  function setLost(on) {
    if (S.lost === on) return;
    S.lost = on;
    document.body.classList.toggle('lost', on);
    if (on) $('lostAt').textContent = S.okAt ? new Date(S.okAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : 'the start';
    renderTicker(true);
  }
  // Frame rate follows the room: 12 fps while anything moves or an effect plays, 8 while sessions are working,
  // 4 when the room is quiet or the window is faded (office.dim), 2 in reduced motion (the picture is static;
  // this just catches state changes).
  let last = 0, gap = 80, shown = true, raf = 0, frameTimer = 0, dimmed = false;
  function frameGap() {
    if (REDUCED) return 500;
    const n = now();
    if (FX.length || CAT.queue.length || CAT.hop || S.doorUntil > n || S.rackFlash > n || S.opUntil > n) return 80;
    for (const w of workers.values()) if (w.path.length || w.task || w.queue.length || w.flashUntil > n || w.ringUntil > n) return 80;
    if (dimmed) return 250;
    for (const w of workers.values()) if (w.status === 'busy' || w.status === 'shell' || isWaiting(w)) return 125;
    return S.needs.length || weatherAt(clockDate()) !== 'clear' ? 125 : 250;
  }
  // One frame, then a timer for the gap and a single animation frame at its end. (Asking for an
  // animation frame at every screen refresh, 60 or 120 a second, to draw 4 to 12 of them kept the
  // app, WebKit and the GPU process awake for the frames it skipped.) The animation frame keeps the
  // drawing in step with the screen, and WebKit holds it back while the page is hidden.
  function drawFrame(ts) {
    raf = 0;
    if (!shown || document.body.classList.contains('rolled')) return;   // folded to the title bar: the room isn't on screen
    const live = root.classList.contains('live');   // the shell is resizing the window: follow it at the screen's rate, as before
    if (live && ts - last < gap) { raf = requestAnimationFrame(drawFrame); return; }
    const dt = Math.min(0.25, (ts - last) / 1000);
    last = ts;
    update(dt);
    updateCat(dt);
    draw(ts);
    syncOverlay();
    gap = frameGap();
    if (live) raf = requestAnimationFrame(drawFrame);
    else frameTimer = setTimeout(() => { frameTimer = 0; raf = requestAnimationFrame(drawFrame); }, gap);
  }
  // Draw at the next animation frame rather than at the end of the current gap: at the start, when the
  // window shows or unfolds, and when something starts moving (an effect, a test hook).
  function drawSoon() {
    clearTimeout(frameTimer); cancelAnimationFrame(raf); frameTimer = raf = 0;
    if (shown) raf = requestAnimationFrame(drawFrame);
  }

  Object.assign(KIT, { S, CFG, W, SLOTS, ROWS, DESK_W, PLANTS, WHITEBOARD, AISLE, MOTION, TOKEN: () => TOKEN, workers, px, art, ell, el, link, ago, clip, avatar, whoSpan, fx, beep,
    headTop, act: ACT, sendTo, refreshToken, openWorker, sendable, needText, statusWord, showDlg, closeDlg, drawSoon, blinkOn, height: () => H,
    open(kind, more) { S.dlg = Object.assign({ kind }, more); showDlg(); },
    title(text) { $('dlgT').textContent = text; },
    draft(sid, text, follow) { drafts['w:' + sid] = text; if (follow) follows[sid] = follow; else delete follows[sid]; openWorker(sid); },
    onto(c2, fn) { const keep = g; g = c2; try { fn(); } finally { g = keep; } } });
  window.officeKit = KIT;

  fromShell(window.officeShell);   // the Mac app sets it before the page loads, so the first layout is already right
  fitScale();
  try { if (localStorage.getItem('plOffice.mini')) document.body.classList.add('mini', 'rolled'); } catch (e) { /* ignore */ }
  renderStatus();
  loadConfig();
  tick();
  drawSoon();
})();
