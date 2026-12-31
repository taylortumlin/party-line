/* The floor: the office of Party Line, walked through with your own eyes (docs/floor.md). You are the boss.
   Things are carried by hand, and that is how work moves: a folder from the job board, put on somebody's desk, is a
   job handed over; the folder on a desk is something finished; a ringing phone is a question to you.
   world.js draws boxes. This file builds the room, moves you and the others, and talks to the same server as the flat
   office. Nothing is sent to a session without a button that says so. */
(function () {
  'use strict';
  const { World, Boxes, place, stride } = window.partyWorld, RULES = window.partyRules, SND = window.partySound;
  const $ = id => document.getElementById(id), now = () => Date.now();
  const Q = new URLSearchParams(location.search), CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let TOKEN = (document.querySelector('meta[name="party-token"]') || {}).content || '';
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  const ago = ms => { const m = Math.max(0, Math.round((now() - ms) / 60000)); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 2880 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };

  // ------------------------------------------------------------------ who they are: the same faces and shirts as in the flat office
  const SKIN = ['#f3cfa6', '#e5b887', '#c98e5c', '#9a643c', '#6e4527', '#fde0c4'], HAIR = ['#2a1b0f', '#4b2e1a', '#8a4b22', '#c99a4f', '#141414', '#6f6a66', '#a33b20'];
  const PANTS = ['#2f3140', '#3a3f55', '#4a3b32', '#2d3b36', '#44444c'];
  const PALETTE = ['#b3001b', '#087a2a', '#1f4fa3', '#8a4b00', '#7b1fa2', '#00727a', '#a1196d', '#5e6600', '#4b3aa8', '#006d8f', '#6d4c41', '#455a64'];
  const fnv = s => { let h = 0x811c9dc5; for (const c of s || '') { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h; };
  const baseName = l => (l || '').replace(/ \[\d+\]$/, '');
  const shirts = new Map();
  function assignShirts(list) {
    shirts.clear(); const used = new Set();
    for (const n of [...new Set(list.map(s => baseName(s.label)))].sort()) { let i = fnv(n) % PALETTE.length; for (let k = 0; k < PALETTE.length && used.has(i); k++) i = (i + 1) % PALETTE.length; used.add(i); shirts.set(n, PALETTE[i]); }
  }
  const dark = (c, f) => '#' + [1, 3, 5].map(i => Math.round(parseInt(c.slice(i, i + 2), 16) * (1 - f)).toString(16).padStart(2, '0')).join('');
  const U = 0.125;   // one pixel of a person, in metres
  /** pose: stand, hail, walk1, walk2, sit, type, raise, sleep. Looks towards +z, feet (or chair) at y 0. */
  function person(sid, shirt, pose) {
    const h = fnv(sid), skin = SKIN[h % SKIN.length], hair = HAIR[(h >>> 8) % HAIR.length], pants = PANTS[(h >>> 4) % PANTS.length], style = (h >>> 14) % 7;
    const B = new Boxes(), low = !['stand', 'hail', 'walk1', 'walk2'].includes(pose), y0 = low ? 0.3 - 3 * U : 0;
    const v = (c, r, w, n, z, d, col, g) => B.b((c - 3.5) * U, y0 + (13 - r - n) * U, z * U, w * U, n * U, d * U, col, 0, g || 0);   // column, row from the top, width, rows
    v(1, 0, 5, 5, -2.5, 5, skin); v(1, 0, 5, 1, -2.6, 5.2, hair); v(0.9, 0, 5.2, 4, -2.7, 1.6, hair); v(0.9, 0.9, 0.6, 1.3, -1.2, 2.6, hair); v(5.5, 0.9, 0.6, 1.3, -1.2, 2.6, hair);
    if (pose === 'sleep') { v(2, 2.4, 1, 0.3, 2.5, 0.15, dark(skin, 0.4)); v(4, 2.4, 1, 0.3, 2.5, 0.15, dark(skin, 0.4)); }
    else { v(2, 2, 1, 1, 2.5, 0.15, '#1b1b1b'); v(4, 2, 1, 1, 2.5, 0.15, '#1b1b1b'); }
    if (style === 1) { v(0.6, 1, 0.8, 5, -2, 3, hair); v(5.6, 1, 0.8, 5, -2, 3, hair); }
    else if (style === 3) { v(1, -1, 1, 1, -1, 1, hair); v(3, -1.6, 1, 1.6, -1, 1, hair); v(5, -1, 1, 1, -1, 1, hair); }
    else if (style === 4) v(2.7, -1.6, 1.6, 1.6, -1.4, 1.8, hair);
    else if (style === 5) { v(0.5, -0.6, 6, 1, -3, 5.6, hair); v(0.5, 0, 1, 3, -2.6, 4, hair); v(5.5, 0, 1, 3, -2.6, 4, hair); }
    else if (style === 6) { v(0.8, -0.5, 5.4, 1, -2.8, 5.4, dark(shirt, 0.3)); v(1.2, 0.3, 4.6, 0.3, 2.5, 1.6, dark(shirt, 0.3)); }
    if ((h >>> 20) % 10 < 3) { v(1.7, 1.8, 1.6, 1.4, 2.65, 0.12, '#2a2a33'); v(3.7, 1.8, 1.6, 1.4, 2.65, 0.12, '#2a2a33'); v(2, 2.1, 1, 0.8, 2.72, 0.1, '#bfe3f2'); v(4, 2.1, 1, 0.8, 2.72, 0.1, '#bfe3f2'); }
    if ((h >>> 24) % 7 === 0) v(1.4, 3.4, 4.2, 1.7, 1.6, 1.2, hair);
    v(1, 5, 5, 4, -1.5, 3, shirt); v(3, 5, 1, 3.4, 1.5, 0.12, dark(shirt, 0.35));
    const sleeve = (c, up, fwd) => {
      if (up) { v(c, 1.4, 1, 4.6, -0.6, 1.2, shirt); v(c, 0.2, 1, 1.2, -0.6, 1.2, skin); }
      else if (fwd) { v(c, 5.3, 1, 1.2, -0.6, 4.2, shirt); v(c, 5.3, 1, 1.2, 3.6, 1.2, skin); }
      else { v(c, 5, 1, 3, -0.6, 1.2, shirt); v(c, 8, 1, 1, -0.6, 1.2, skin); }
    };
    sleeve(0, false, pose === 'type'); sleeve(6, pose === 'raise' || pose === 'hail', pose === 'type');
    if (low) { v(1.4, 9, 1.7, 1.4, -1, 4.6, pants); v(3.9, 9, 1.7, 1.4, -1, 4.6, pants); }
    else { const a = pose === 'walk1' ? 1.3 : pose === 'walk2' ? -1.3 : 0; v(1.4, 9, 4.2, 1, -1.2, 2.4, pants); v(1.4, 10, 1.7, 2.2, -1 + a, 2, pants); v(3.9, 10, 1.7, 2.2, -1 - a, 2, pants); v(1.4, 12.2, 1.7, 0.8, -1 + a, 2.7, '#191919'); v(3.9, 12.2, 1.7, 0.8, -1 - a, 2.7, '#191919'); }
    return B;
  }

  // ------------------------------------------------------------------ the room, in metres. North is -z, you begin in the south
  const W = 20, D = 16, HIGH = 3.2;
  const DESKS = []; for (const z of [3.4, 6.5, 9.6]) for (const x of [5, 8.4, 11.8, 15.2]) DESKS.push({ x, z });
  const PLANTS = [[3, 0.8], [17, 0.8], [0.9, 14.9]], COUCH = [[18.9, 11.6], [18.9, 12.5], [18.9, 13.4]], DOOR = { x: 0.7, z: 12 };
  // the meeting room, through the doorway in the east wall: x 20.2 to 27.2, z 6.5 to 13.5
  const MR = { x0: 20.2, x1: 27.2, z0: 6.5, z1: 13.5, door0: 9.1, door1: 10.4, x: 23.7, z: 10 };
  const CHAIRS = [[23.7 - 0.8, 8.75, 0], [23.7 + 0.8, 8.75, 0], [23.7 - 0.8, 11.25, Math.PI], [23.7 + 0.8, 11.25, Math.PI], [21.95, 10, Math.PI / 2], [25.45, 10, -Math.PI / 2]];
  // the server room, north of it, through a doorway of its own
  const SR = { x0: 20.2, x1: 27.2, z0: 0, z1: 6.3, door0: 2.3, door1: 3.6 }, RACK_N = 12;
  const RACKS = []; for (const [z, yaw] of [[0.62, 0], [5.68, Math.PI]]) for (let i = 0; i < 5; i++) RACKS.push({ x: 21.55 + i * 1.18, z, yaw });
  const inRoom = x => x > 20.1;
  const LINE = [10, 8.8, 11.2];   // in front of your desk: whoever wants you comes and waits here, three at most
  const solids = [];   // [x0, z0, x1, z1]: what you can't walk through
  const solid = (x, z, w, d) => solids.push([x, z, x + w, z + d]);
  const walls = [];
  function buildRoom() {
    const B = new Boxes(), wall = '#cbc2a8', oak = '#8f6b45', top = '#b48c5c';
    B.b(0, -0.1, 0, W, 0.1, D, '#25706b', 1); B.b(0, HIGH, 0, W, 0.1, D, '#d9d3c0');
    B.b(-0.2, 0, -0.2, W + 0.4, HIGH, 0.2, wall, 2); B.b(-0.2, 0, D, W + 0.4, HIGH, 0.2, wall, 2); B.b(-0.2, 0, 0, 0.2, HIGH, D, wall, 2);
    B.b(W, 0, 0, 0.2, HIGH, SR.door0, wall, 2); B.b(W, 0, SR.door1, 0.2, HIGH, MR.door0 - SR.door1, wall, 2); B.b(W, 2.25, SR.door0, 0.2, HIGH - 2.25, SR.door1 - SR.door0, wall, 2);
    for (const z of [SR.door0 - 0.07, SR.door1 - 0.01]) B.b(W - 0.04, 0, z, 0.28, 2.33, 0.08, '#3a3c44'); B.b(W - 0.04, 2.24, SR.door0, 0.28, 0.08, SR.door1 - SR.door0, '#3a3c44'); B.b(W, 0, MR.door1, 0.2, HIGH, D - MR.door1, wall, 2); B.b(W, 2.25, MR.door0, 0.2, HIGH - 2.25, MR.door1 - MR.door0, wall, 2);
    for (const z of [MR.door0 - 0.07, MR.door1 - 0.01]) B.b(W - 0.04, 0, z, 0.28, 2.33, 0.08, oak, 3); B.b(W - 0.04, 2.24, MR.door0, 0.28, 0.08, MR.door1 - MR.door0, oak, 3); B.b(W - 0.05, 2.42, 9.35, 0.04, 0.26, 0.8, '#0b2b29');
    { // the meeting room
      const w = '#b7c3c0', L = MR.x1 - MR.x0, T = MR.z1 - MR.z0; B.b(MR.x0 - 0.2, -0.1, MR.z0, L + 0.2, 0.1, T, '#7a4038', 1); B.b(MR.x0, HIGH, MR.z0, L, 0.1, T, '#e4e2d8');
      B.b(MR.x0, 0, MR.z0 - 0.2, L, HIGH, 0.2, w, 2); B.b(MR.x0, 0, MR.z1, L, HIGH, 0.2, w, 2); B.b(MR.x1, 0, MR.z0, 0.2, HIGH, T, w, 2);
      B.b(22.4, 0.68, 9.25, 2.6, 0.08, 1.5, top, 3); B.b(22.7, 0.68, 9.05, 2, 0.08, 1.9, top, 3); B.b(23.4, 0, 9.7, 0.6, 0.68, 0.6, '#5e3820', 3); solid(22.4, 9.05, 2.6, 1.9);
      for (const [x, z, yaw] of CHAIRS) { const bx = -Math.sin(yaw), bz = -Math.cos(yaw); B.b(x - 0.24, 0.3, z - 0.24, 0.48, 0.07, 0.48, '#33353c'); B.b(x - 0.04, 0, z - 0.04, 0.08, 0.3, 0.08, '#8c8c94'); B.b(x + bx * 0.3 - (Math.abs(bx) > 0.5 ? 0.03 : 0.24), 0.37, z + bz * 0.3 - (Math.abs(bz) > 0.5 ? 0.03 : 0.24), Math.abs(bx) > 0.5 ? 0.06 : 0.48, 0.55, Math.abs(bz) > 0.5 ? 0.06 : 0.48, '#33353c'); }
      B.b(22.5, 1.05, MR.z0, 2.4, 1.4, 0.05, '#1c1d22'); for (const z of [8.6, 11.2]) B.b(23, HIGH - 0.05, z, 1.4, 0.05, 0.3, '#fffbe6', 0, 0.8);
    }
    for (const [x, z, w, d] of [[0, 0, W, 0.05], [0, D - 0.05, W, 0.05], [0, 0, 0.05, D], [W - 0.05, 0, 0.05, SR.door0], [W - 0.05, SR.door1, 0.05, MR.door0 - SR.door1], [W - 0.05, MR.door1, 0.05, D - MR.door1]]) { B.b(x, 0, z, w, 0.14, d, '#7d745f'); B.b(x, 0.95, z, w, 0.05, d, '#a89d7f'); }
    for (const z of [3, 7, 11]) for (const x of [4, 9, 14]) B.b(x, HIGH - 0.05, z, 2.2, 0.05, 0.3, '#fffbe6', 0, 0.8);
    // desks: they sit north of theirs and look at you
    for (const { x, z } of DESKS) {
      B.b(x - 0.85, 0.68, z - 0.38, 1.7, 0.07, 0.8, top, 3); B.b(x - 0.85, 0, z + 0.3, 1.7, 0.68, 0.06, oak, 3); B.b(x - 0.85, 0, z - 0.38, 0.06, 0.68, 0.7, oak, 3); B.b(x + 0.79, 0, z - 0.38, 0.06, 0.68, 0.7, oak, 3);
      B.b(x - 0.72, 0.75, z - 0.12, 0.3, 0.06, 0.26, '#a9a28c'); B.b(x - 0.84, 0.81, z - 0.16, 0.56, 0.44, 0.36, '#d9d2bd'); B.b(x - 0.74, 0.9, z + 0.2, 0.36, 0.26, 0.1, '#c4bda8');
      B.b(x - 0.16, 0.75, z - 0.26, 0.42, 0.03, 0.16, '#ece7d8'); B.b(x + 0.42, 0.75, z - 0.18, 0.34, 0.03, 0.44, '#5a5f6e');
      B.b(x - 0.24, 0.3, z - 0.95, 0.48, 0.07, 0.46, '#33353c'); B.b(x - 0.24, 0.37, z - 0.97, 0.48, 0.6, 0.06, '#33353c'); B.b(x - 0.04, 0, z - 0.76, 0.08, 0.3, 0.08, '#8c8c94');
      solid(x - 0.85, z - 0.38, 1.7, 0.8);
    }
    // your desk
    B.b(8.5, 0.74, 12.7, 3, 0.09, 1, '#7a4a2a', 3); B.b(8.5, 0, 12.7, 3, 0.74, 0.08, '#5e3820', 3); B.b(8.5, 0, 12.7, 0.5, 0.74, 1, '#5e3820', 3); B.b(11, 0, 12.7, 0.5, 0.74, 1, '#5e3820', 3); solid(8.5, 12.7, 3, 1);
    B.b(8.75, 0.83, 13, 0.42, 0.1, 0.34, '#b3001b'); B.b(8.7, 0.93, 13.06, 0.52, 0.09, 0.14, '#d2142c');                      // the phone
    B.b(10.75, 0.83, 12.95, 0.5, 0.03, 0.6, '#5a5f6e'); B.b(10.75, 0.86, 12.95, 0.03, 0.08, 0.6, '#5a5f6e'); B.b(11.22, 0.86, 12.95, 0.03, 0.08, 0.6, '#5a5f6e');   // the tray
    B.b(9.45, 0.83, 13.05, 0.34, 0.03, 0.46, '#e0c04a'); B.b(9.5, 0.86, 13.1, 0.24, 0.005, 0.1, '#c93b2e');                     // the catalogue
    B.b(10.12, 0.83, 13.12, 0.1, 0.1, 0.2, '#d8dbe2'); B.b(10.06, 0.83, 12.9, 0.22, 0.2, 0.22, '#e23b2e'); B.b(10.09, 0.86, 12.86, 0.16, 0.14, 0.04, '#7a1610');                    // the megaphone
    // the walls: jobs in the west, the servers in the east
    const W0 = 0.03;
    B.b(0, 1, 5, W0, 1.4, 3, '#6e4f2c'); B.b(0, 1.07, 5.07, W0 + 0.01, 1.26, 2.86, '#b98a52'); walls.push('jobs');
    B.b(0, 1, 8.6, W0, 1.3, 2, '#8c8c94'); B.b(0, 1.05, 8.65, W0 + 0.01, 1.2, 1.9, '#f4f6f4');
    B.b(0, 0.96, 1.5, W0, 1.5, 3.27, '#6e4f2c'); B.b(0, 1.02, 1.56, W0 + 0.01, 1.38, 3.15, '#2f5f52');                          // what you handed out
    B.b(0, 0, DOOR.z - 0.6, W0, 2.2, 1.2, '#6b4429', 3); B.b(0, 0.05, DOOR.z - 0.52, W0 + 0.02, 2.05, 1.04, '#8a5a3a', 3); B.b(0.05, 1, DOOR.z + 0.35, 0.05, 0.06, 0.08, '#e6c35c'); B.b(0.02, 0, DOOR.z - 0.6, 1.1, 0.015, 1.2, '#4b3a2a');
    B.b(0, 1.2, 13, W0, 0.24, 0.16, '#f4f1e4'); B.b(W0, 1.28, 13.05, 0.03, 0.08, 0.06, '#c93b2e');                              // the light switch
    { // the server room: grey, cool, with a raised floor
      const w = '#465264', L = SR.x1 - SR.x0, T = SR.z1; B.b(SR.x0 - 0.2, -0.1, 0, L + 0.2, 0.1, T, '#39424f'); for (let i = 1; i < 12; i++) B.b(SR.x0, 0, i * 0.6 - 0.31, L, 0.004, 0.02, '#2b323d'); for (let i = 1; i < 12; i++) B.b(SR.x0 + i * 0.6, 0, 0, 0.02, 0.004, T, '#2b323d');
      B.b(SR.x0, HIGH, 0, L, 0.1, T, '#2f3641'); B.b(SR.x0, 0, -0.2, L, HIGH, 0.2, w); B.b(SR.x1, 0, 0, 0.2, HIGH, T, w); B.b(SR.x0, 0, SR.z1, L, HIGH, 0.02, w); B.b(SR.x0, 2.75, 2.9, L, 0.12, 0.5, '#59616d'); B.b(SR.x0 + 0.3, 2.68, 3.05, L - 0.6, 0.04, 0.06, '#7ab8ff', 0, 1);
      B.b(23.2, 0, 2.95, 1.3, 0.95, 0.5, '#33363e'); B.b(23.25, 0.95, 2.95, 1.2, 0.04, 0.5, '#5a5f6e'); B.b(23.5, 0.99, 3.1, 0.7, 0.45, 0.06, '#1c1d22'); solid(23.2, 2.95, 1.3, 0.5);   // the console: who works on what
    }
    B.b(18.8, 0, 6.8, 1.2, 0.9, 1.7, '#efeadb'); B.b(18.8, 0.9, 6.8, 1.2, 0.05, 1.7, '#7d745f', 3); B.b(19.2, 0.95, 7, 0.5, 0.55, 0.5, '#2b2d3a'); B.b(19.14, 1.02, 7.1, 0.1, 0.1, 0.3, '#8c8c94'); solid(18.8, 6.8, 1.2, 1.7);
    for (let i = 0; i < 3; i++) B.b(19.15, 0.95, 7.75 + i * 0.2, 0.12, 0.13, 0.12, ['#f4f1e4', '#6fb7e8', '#e8892e'][i]);
    B.b(18.6, 0, 11, 1.1, 0.42, 3, '#6f3d3b'); B.b(19.55, 0, 11, 0.4, 0.95, 3, '#8f5450'); B.b(18.6, 0, 10.8, 1.3, 0.6, 0.22, '#8f5450'); B.b(18.6, 0, 14, 1.3, 0.6, 0.22, '#8f5450'); solid(18.6, 10.8, 1.4, 3.4);
    B.b(17.1, 0, 12, 0.7, 0.36, 1.1, oak, 3); solid(17.1, 12, 0.7, 1.1);
    for (const [x, z] of PLANTS) { B.b(x - 0.2, 0, z - 0.2, 0.4, 0.42, 0.4, '#b8683e'); solid(x - 0.2, z - 0.2, 0.4, 0.4); }
    return B;
  }
  const leaves = dry => { const B = new Boxes(), g = dry ? ['#8a7a3c', '#a08a4a'] : ['#1e7a3a', '#63c46a']; for (const [x, z] of PLANTS) { B.b(x - 0.06, 0.42, z - 0.06, 0.12, dry ? 0.25 : 0.5, 0.12, g[0]); for (let i = 0; i < 7; i++) { const a = i * 0.9, r = 0.14 + (i % 3) * 0.07; B.b(x + Math.cos(a) * r - 0.12, (dry ? 0.5 : 0.75) + (i % 4) * (dry ? 0.06 : 0.15), z + Math.sin(a) * r - 0.12, 0.24, 0.16, 0.24, g[i % 2]); } } return B; };
  function sky(hr) {
    const mixc = (a, b, f) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - f) + parseInt(b.slice(i, i + 2), 16) * f).toString(16).padStart(2, '0')).join('');
    const night = hr < 6 || hr >= 19.5, dusk = !night && (hr < 8 || hr > 17), [t, b] = night ? ['#141a3a', '#2a3260'] : dusk ? ['#5a7ab8', '#f2b27a'] : ['#5aa6e8', '#cfe9fb'], B = new Boxes();
    for (const x0 of [3.8, 11.2]) {
      B.b(x0 - 0.1, 0.95, 0, 5.2, 1.95, 0.04, '#efeadb');
      for (let i = 0; i < 8; i++) B.b(x0, 1.05 + i * 0.22, 0.02, 5, 0.22, 0.03, mixc(b, t, i / 7), 0, 1);
      for (let i = 0; i < 20; i++) { const h = fnv(x0 + 'h' + i), y = 0.15 + (h % 9) * 0.07; B.b(x0 + i * 0.25, 1.05, 0.03, 0.25, y, 0.025, night ? '#1b2142' : mixc('#7b8aa8', b, 0.25), 0, 1); if (night && h % 3) B.b(x0 + i * 0.25 + 0.08, 1.1 + (h >>> 4) % 4 * 0.05, 0.04, 0.06, 0.05, 0.02, '#ffd86b', 0, 1); }
      for (const x of [1.62, 3.32]) B.b(x0 + x, 1.05, 0.04, 0.06, 1.76, 0.04, '#efeadb'); B.b(x0 - 0.2, 0.93, 0, 5.4, 0.08, 0.22, '#e2dccb');
    }
    B.b(MR.x1 - 0.04, 0.95, 7.9, 0.04, 1.95, 4.2, '#efeadb');   // and the window of the meeting room
    for (let i = 0; i < 8; i++) B.b(MR.x1 - 0.05, 1.05 + i * 0.22, 8, 0.03, 0.22, 4, mixc(b, t, i / 7), 0, 1);
    for (let i = 0; i < 16; i++) { const h = fnv('m' + i); B.b(MR.x1 - 0.055, 1.05, 8 + i * 0.25, 0.025, 0.15 + (h % 9) * 0.07, 0.25, night ? '#1b2142' : mixc('#7b8aa8', b, 0.25), 0, 1); }
    B.b(MR.x1 - 0.08, 1.05, 9.97, 0.04, 1.76, 0.06, '#efeadb');
    return B;
  }
  // what the shop delivered
  const GOODS = {
    rug: B => { B.b(1.1, 0, 11.5, 7.2, 0.02, 1, '#9c2f33'); B.b(1.1, 0, 11.56, 7.2, 0.025, 0.07, '#e6c35c'); B.b(1.1, 0, 12.37, 7.2, 0.025, 0.07, '#e6c35c'); },
    poster: B => { B.b(9.4, 1.2, 0, 1.1, 1.4, 0.04, '#1c1d22'); B.b(9.46, 1.26, 0.02, 0.98, 1.28, 0.03, '#7fb2d8'); B.b(9.46, 2.2, 0.04, 0.98, 0.07, 0.03, '#6e4f2c'); B.b(9.78, 1.75, 0.05, 0.34, 0.42, 0.04, '#d9822b'); B.b(9.84, 1.4, 0.05, 0.22, 0.36, 0.04, '#d9822b'); B.b(9.85, 1.95, 0.08, 0.05, 0.05, 0.02, '#1b1b1b'); B.b(10, 1.95, 0.08, 0.05, 0.05, 0.02, '#1b1b1b'); },
    lava: B => { B.b(4.1, 1.01, 0.06, 0.14, 0.1, 0.14, '#8c8c94'); B.b(4.1, 1.11, 0.06, 0.14, 0.32, 0.14, '#ff7a3c', 0, 0.9); B.b(4.12, 1.43, 0.08, 0.1, 0.05, 0.1, '#8c8c94'); },
    lights: B => { const c = ['#ff4d6d', '#ffd23f', '#4dff7a', '#4db8ff', '#c77dff']; for (let i = 0; i < 38; i++) B.b(0.4 + i * 0.52, 2.86 - Math.abs((i % 8) - 4) * 0.03, 0.05, 0.09, 0.12, 0.09, c[i % 5], 0, 1); for (let i = 0; i < 28; i++) B.b(W - 0.14, 2.86 - Math.abs((i % 8) - 4) * 0.03, 0.5 + i * 0.54, 0.09, 0.12, 0.09, c[i % 5], 0, 1); },
    fish: B => { B.b(17.9, 0, 5, 0.5, 0.7, 1.2, '#5e3820', 3); B.b(17.9, 0.7, 5, 0.5, 0.7, 1.2, '#3b8fc4', 0, 0.55); B.b(17.88, 1.38, 4.98, 0.54, 0.05, 1.24, '#1c1d22'); for (const [i, k] of ['#ff9a3c', '#ffd23f', '#ff4d6d'].entries()) B.b(17.87, 0.85 + i * 0.16, 5.15 + i * 0.3, 0.02, 0.07, 0.16, k, 0, 1); },
    neon: B => { B.b(0, 2.5, 5.6, 0.05, 0.5, 1.8, '#2a2230'); ['xxx.xxx.xxx.x..x', 'x.x.x.x.x...xx.x', 'x.x.xxx.xx..x.xx', 'x.x.x...x...x..x', 'xxx.x...xxx.x..x'].forEach((r, j) => [...r].forEach((ch, i) => { if (ch === 'x') B.b(0.05, 2.85 - j * 0.07, 7.28 - i * 0.1, 0.02, 0.07, 0.1, '#ff5fa2', 0, 1); })); },
    juke: B => { B.b(16.6, 0, 14.9, 1, 1.5, 0.7, '#6e4f2c', 3); for (const [i, k] of ['#ff4d6d', '#ffd23f', '#4dff7a', '#4db8ff'].entries()) B.b(16.55 + i * 0.05, 0.3 + i * 0.03, 14.87 - i * 0.004, 1.1 - i * 0.1, 1.15 - i * 0.06, 0.03, k, 0, 0.9); B.b(16.8, 0.4, 14.83, 0.6, 0.85, 0.05, '#3a2416'); B.b(16.85, 1, 14.81, 0.5, 0.2, 0.03, '#fff0a8', 0, 0.9); },
    disco: B => { B.b(9.97, 2.9, 7.97, 0.06, 0.3, 0.06, '#8c8c94'); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) if ([i, j, k].filter(q => q === 0 || q === 3).length < 3) B.b(9.76 + i * 0.12, 2.42 + j * 0.12, 7.76 + k * 0.12, 0.115, 0.115, 0.115, ['#dfe6ee', '#9aa6b8', '#c3ccd8'][(i + j + k) % 3], 0, 0.4); },
    trophy: B => { B.b(9.2, 1.5, D - 0.3, 1.6, 0.05, 0.3, '#6e4f2c', 3); B.b(9.7, 1.55, D - 0.28, 0.6, 0.2, 0.2, '#e6c35c', 0, 0.3); B.b(9.55, 1.75, D - 0.26, 0.9, 0.12, 0.16, '#ffe08a', 0, 0.3); },
  };
  const GOODS_SOLID = { fish: [17.9, 5, 0.5, 1.2], juke: [16.6, 14.9, 1, 0.7] };

  // ------------------------------------------------------------------ state
  const S = { rev: 0, boot: '', loaded: false, okAt: 0, sessions: [], needs: [], asks: [], game: null, full: null, owner: 'boss', version: '', log: new Map(), racks: { on: false, ok: false, rev: -1, groups: [] }, calls: new Set(), cards: null, read: new Map() };
  const you = { x: 10, z: 14.9, yaw: 0, pitch: -0.08, step: 0, fast: 0 };
  let hold = null;                 // what you carry: {kind: 'job'|'done'|'mug'|'can'|'cat', …}
  let playing = false, target = null, closing = 0, party = 0;
  const people = new Map(), bits = [], planes = [], wet = new Set();
  const cat = { x: 4, z: 12, yaw: 1, held: false, next: 0, to: null };
  const guard = () => S.guard && S.guard.on && S.guard.ok ? ((S.guard.findings || []).some(f => f.sev === 'critical') ? '#e23b2e' : (S.guard.findings || []).some(f => f.sev === 'warning') ? '#ffb000' : '#4dff7a') : '#33353c';

  let world;
  try { world = new World($('cv')); } catch (e) { $('news').textContent = 'The walk-in office can’t start here: ' + e.message; $('go').disabled = true; return; }
  const M = {}, set = (k, boxes) => { world.drop(M[k]); M[k] = world.mesh(boxes); };
  const hourNow = () => { const d = new Date(); return Q.has('hr') ? +Q.get('hr') : d.getHours() + d.getMinutes() / 60; };
  let hour = hourNow();
  set('room', buildRoom()); set('leaves', leaves(false)); set('sky', sky(hour));
  { const c = (o, d, sit) => { const B = new Boxes(); B.b(-0.09, sit ? 0 : 0.1, -0.2, 0.18, 0.16, 0.4, o); B.b(-0.11, sit ? 0.14 : 0.2, 0.14, 0.22, 0.2, 0.2, o); B.b(-0.1, sit ? 0.34 : 0.4, 0.2, 0.06, 0.07, 0.05, o); B.b(0.04, sit ? 0.34 : 0.4, 0.2, 0.06, 0.07, 0.05, o); B.b(-0.07, sit ? 0.24 : 0.3, 0.34, 0.04, 0.04, 0.01, '#1b1b1b'); B.b(0.03, sit ? 0.24 : 0.3, 0.34, 0.04, 0.04, 0.01, '#1b1b1b'); B.b(-0.03, sit ? 0.05 : 0.22, -0.4, 0.06, 0.06, 0.22, d); if (!sit) for (const [x, z] of [[-0.08, -0.17], [0.03, -0.17], [-0.08, 0.1], [0.03, 0.1]]) B.b(x, 0, z, 0.05, 0.12, 0.05, d); return B; };
    set('cat', c('#d9822b', '#a85a1a')); set('catsit', c('#d9822b', '#a85a1a', true)); set('kitten', c('#26262e', '#1a1a20', true)); }
  const folder = (B, x, y, z, c) => { B.b(x, y, z, 0.3, 0.025, 0.4, c); B.b(x + 0.02, y + 0.025, z + 0.02, 0.26, 0.008, 0.36, '#fffdf2'); return B; };
  set('folder', folder(new Boxes(), -0.15, 0, -0.2, '#d9b45c')); set('green', folder(new Boxes(), -0.15, 0, -0.2, '#5fae6a'));
  set('mug', new Boxes().b(-0.05, 0, -0.05, 0.1, 0.12, 0.1, '#f4f1e4').b(-0.04, 0.115, -0.04, 0.08, 0.01, 0.08, '#4b2e1a').b(0.05, 0.03, -0.015, 0.03, 0.06, 0.03, '#f4f1e4'));
  set('can', new Boxes().b(-0.09, 0, -0.12, 0.18, 0.2, 0.24, '#4a8fc4').b(-0.02, 0.1, -0.34, 0.04, 0.04, 0.24, '#4a8fc4').b(-0.05, 0.13, -0.4, 0.1, 0.06, 0.07, '#6fb7e8').b(-0.02, 0.2, -0.05, 0.04, 0.09, 0.16, '#33607f'));
  set('plane', new Boxes().b(-0.16, 0, -0.14, 0.32, 0.01, 0.28, '#ffffff', 0, 0.7).b(-0.01, 0, -0.18, 0.02, 0.07, 0.36, '#dfe6ee', 0, 0.7));
  for (const c of ['#ff4d6d', '#ffd23f', '#4dff7a', '#4db8ff', '#c77dff', '#6fb7e8', '#ffffff']) set('bit' + c, new Boxes().b(-0.025, -0.025, -0.025, 0.05, 0.05, 0.05, c, 0, 0.9));

  // ------------------------------------------------------------------ the server: the same few calls as the flat office
  async function post(path, body) {
    for (let i = 0; i < 2; i++) {
      const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Party-Token': TOKEN }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 403 && /token/.test(j.error || '') && i === 0) { const t = /name="party-token" content="([^"]+)"/.exec(await (await fetch('/floor.html', { cache: 'no-store' })).text()); if (t) TOKEN = t[1]; continue; }
      if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
      return j;
    }
    throw new Error('reload the page');
  }
  async function move(op, arg) { const j = await post('/api/game', { op, arg: arg || '' }); S.game = S.full = j.game; dress(); return j; }
  async function full() { const r = await fetch('/api/game', { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); S.game = S.full = await r.json(); return S.full; }
  async function tell(list, text, follow) {
    const j = await post('/api/send', { text, targets: list.map(p => p.s.pid), follow }), bad = (j.targets || []).filter(t => t.status === 'failed');
    if (!(j.targets || []).length || bad.length === j.targets.length) throw new Error((bad[0] && bad[0].error) || j.error || 'not delivered');
    return bad;
  }
  async function poll() {
    try {
      const r = await fetch('/api/poll?since=' + S.rev, { cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (S.loaded && (j.boot !== S.boot || j.rev < S.rev)) { S.boot = j.boot; S.rev = 0; S.resync = S.okAt; setTimeout(poll, 0); return; }
      if (S.version && j.version !== S.version && !box.open && !hold) { location.reload(); return; }
      const first = !S.loaded, since = S.resync || S.okAt; S.resync = 0;
      Object.assign(S, { boot: j.boot, version: j.version, rev: j.rev, okAt: now(), sessions: j.sessions || [], needs: j.needs || [], asks: j.asks || [], guard: j.guard, loaded: true });
      if (j.game) S.game = Object.assign({}, S.full || {}, j.game);
      staff(first); dress(); if (box.open && box.tick) box.tick(); if (!first) turned(); S.cards = new Map(errands().map(e => [e.id, e.state]));
      const calls = new Set([...S.asks, ...S.needs].map(c => c.sid)); if (!first && [...calls].some(c => !S.calls.has(c))) SND.ring(8.95, 13.15); S.calls = calls;
      if (j.racks && j.racks.on && (j.racks.rev !== S.racks.rev || j.racks.ok !== S.racks.ok)) loadRacks();
      for (const ev of j.events || []) if (['post', 'peer', 'reply'].includes(ev.kind) && ev.from && ev.from.sid) S.log.set(ev.id, ev);
      if (S.log.size > 900) for (const k of [...S.log.keys()].slice(0, 300)) S.log.delete(k);
      if (!first) for (const ev of j.events || []) if (ev.ts > since - 1500) happen(ev);
      $('lost').hidden = true;
      if (first) full().then(dress).catch(() => {});
      if (first) $('news').textContent = news();
    } catch (e) { if (now() - S.okAt > 10000) $('lost').hidden = false; }
    clearTimeout(poll.t); poll.t = setTimeout(poll, document.hidden ? 6000 : 2000);
  }
  function news() {
    const c = S.asks.length + S.needs.length, n = S.sessions.length, p = S.game ? S.game.pile : 0;
    let was = 0; try { was = +(localStorage.getItem('plFloor.seen') || 0); } catch (e) { /* private mode */ }
    const fresh = was ? [...S.log.values()].filter(e => e.kind === 'post' && e.type === 'checkin' && /^done\b/i.test(e.text || '') && e.ts > was) : [];
    try { localStorage.setItem('plFloor.seen', String(now())); } catch (e) { /* fine */ }
    const since = fresh.length && now() - was > 1800000 ? `Since you were last here, ${ago(was)}, ${fresh.length} ${fresh.length === 1 ? 'thing' : 'things'} got finished. ` : '';
    return since + `${n} ${n === 1 ? 'person is' : 'people are'} in. ` + (c ? `${c} ${c === 1 ? 'wants' : 'want'} a word with you. ` : 'Nobody needs you right now. ') + (p ? `${p} finished ${p === 1 ? 'folder waits' : 'folders wait'} for a look.` : '') + handed();
  }

  function handed() {
    const l = errands(), n = (...k) => l.filter(e => k.includes(e.state)).length, part = [[n('works', 'desk'), 'under way'], [n('waits'), n('waits') === 1 ? 'waits for you' : 'wait for you'], [n('back'), 'reported back or stopped'], [n('left', 'failed'), 'without anybody'], [n('done'), 'finished']].filter(q => q[0]).map(q => q.join(' '));
    return part.length ? ' Of what you handed out: ' + part.join(', ') + '.' : '';
  }

  // ------------------------------------------------------------------ the people: who sits where, and how they get there
  const SEATS = 'plFloor.seats'; let seats = {}; try { seats = JSON.parse(localStorage.getItem(SEATS) || '{}') || {}; } catch (e) { /* private mode */ }
  const stateOf = p => S.needs.some(n => n.sid === p.sid) || p.s.status === 'waiting' ? 'need' : S.asks.some(a => a.sid === p.sid) ? 'asks' : p.s.status === 'busy' ? 'busy' : p.s.status === 'shell' ? 'shell' : 'idle';
  function spotFor(p) {
    if (p.line < 0 && p.meet >= 0) return { x: CHAIRS[p.meet][0], z: CHAIRS[p.meet][1], yaw: CHAIRS[p.meet][2], y: 0 };
    if (p.line >= 0) return { x: LINE[p.line], z: 11.95, yaw: 0, y: 0, stand: true };
    if (p.couch >= 0) return { x: COUCH[p.couch][0], z: COUCH[p.couch][1], yaw: -Math.PI / 2, y: 0.16 };
    if (p.desk >= 0) return { x: DESKS[p.desk].x, z: DESKS[p.desk].z - 0.68, yaw: 0, y: 0 };
    return { x: 16.6 - (fnv(p.sid) % 5) * 0.8, z: 10.9, yaw: Math.PI, y: 0, stand: true };
  }
  const meeting = () => (S.game && S.game.meeting) || null;
  /** The status page's groups, twelve services to a rack, ten racks at most. */
  function racks() {
    const out = [];
    for (const g of S.racks.groups) for (let i = 0; i < g.items.length; i += RACK_N) if (out.length < RACKS.length) out.push({ at: RACKS[out.length], name: g.name + (g.items.length > RACK_N ? ' ' + (i / RACK_N + 1) : ''), items: g.items.slice(i, i + RACK_N) });
    return out;
  }
  /** What you handed out: twelve cards on the wall at most, the newest first (game.py says how far each one is). */
  const errands = () => ((S.game && S.game.errands) || []).slice(-12).reverse();
  const spotOf = i => ({ y: 2.16 - Math.floor(i / 4) * 0.45, z: 4.62 - (i % 4) * 0.77 });   // the upper left corner of a card is at y + .17, z
  const jobName = e => e.job || clip(e.title, 40);
  /** Something on the wall came to an end while you were in: say so once. A stop is no end, so it says nothing. */
  function turned() {
    for (const e of errands()) { const was = S.cards && S.cards.get(e.id); if (!was || was === e.state || !['done', 'left', 'failed'].includes(e.state)) continue; if (e.state === 'done') SND.good(); note(e.state === 'done' ? jobName(e) + ' is finished. The card on the wall says how.' : `${jobName(e)}: ${e.who[0].label} ${RULES.errand(e)}. The folder is back on the wall.`, 6000); }
  }
  const downs = () => S.racks.ok ? S.racks.groups.flatMap(g => g.items.filter(i => i.state === 'down')) : [];
  async function loadRacks() { try { const r = await fetch('/api/racks', { cache: 'no-store' }); if (!r.ok) return; const j = await r.json(), before = downs().length, known = S.racks.rev >= 0; Object.assign(S.racks, j); dressed = ''; dress(); const d = downs(); if (known && d.length > before) SND.alarm(23.7, 3.1); if (known && d.length > before) note(d[0].name + ' went down. The server room is red.', 7000); } catch (e) { /* the next poll asks again */ } }
  function staff(first) {
    assignShirts(S.sessions);
    const here = new Set(S.sessions.map(s => s.sid));
    for (const s of S.sessions) {
      let p = people.get(s.sid);
      if (!p) { people.set(s.sid, p = { sid: s.sid, desk: -1, couch: -1, line: -1, meet: -1, x: DOOR.x, z: DOOR.z, y: 0, yaw: Math.PI / 2, path: [], meshes: {}, step: 0, words: null }); p.fresh = first; if (!first) SND.door(DOOR.x, DOOR.z); }
      p.s = s; p.leaving = false;
      const act = s.activity || {}; if (!p.feed) p.feed = [0, 1, 2, 3, 4].map(i => ({ kind: act.kind, seed: fnv(s.sid + i) })); else if (act.ts !== p.actAt) { p.feed.push({ kind: act.kind, seed: fnv(s.sid + act.ts) }); p.feed.shift(); } p.actAt = act.ts;
      const shirt = shirts.get(baseName(s.label)); if (shirt !== p.shirt) { p.shirt = shirt; for (const m of Object.values(p.meshes)) world.drop(m); p.meshes = {}; }
      const rest = !(meeting() && meeting().sids.includes(s.sid)) && s.status === 'idle' && now() - (s.updatedAt || now()) > 7200000 && stateOf(p) === 'idle', was = p.meet + ':' + p.line + ':' + p.couch + ':' + p.desk;
      const others = [...people.values()].filter(o => o !== p && !o.leaving);
      if (!rest) p.couch = -1; else if (p.couch < 0) p.couch = [0, 1, 2].find(i => !others.some(o => o.couch === i)) ?? -1;
      if (p.couch >= 0) p.desk = -1;
      else if (p.desk < 0) {
        const free = i => i >= 0 && i < DESKS.length && !others.some(o => o.desk === i);
        p.desk = free(seats[s.sid]) ? seats[s.sid] : [4, 5, 6, 7, 8, 9, 10, 11, 0, 1, 2, 3].find(free) ?? -1;
        if (p.desk >= 0) { seats[s.sid] = p.desk; try { localStorage.setItem(SEATS, JSON.stringify(seats)); } catch (e) { /* fine */ } }
      }
      const wants = ['need', 'asks'].includes(stateOf(p));
      if (!wants) p.line = -1; else if (p.line < 0) p.line = [0, 1, 2].find(i => !others.some(o => o.line === i)) ?? -1;
      p.meet = meeting() ? meeting().sids.indexOf(s.sid) : -1;
      if (was !== p.meet + ':' + p.line + ':' + p.couch + ':' + p.desk || p.fresh) go(p, spotFor(p), p.fresh || CALM);
      p.fresh = false;
    }
    for (const p of people.values()) if (!here.has(p.sid) && !p.leaving) { p.leaving = true; delete seats[p.sid]; if (CALM) people.delete(p.sid); else go(p, { x: DOOR.x - 0.4, z: DOOR.z, yaw: -Math.PI / 2, y: 0, stand: true, out: true }); }
  }
  /** Along the aisles: out of the row, down the west or east side of it, and in again. */
  function go(p, to, atOnce) {
    p.goal = to; p.face = to.yaw; if (!to.visit) p.errand = null;
    if (atOnce) { Object.assign(p, { x: to.x, z: to.z, y: to.y || 0, yaw: to.yaw, path: [], sits: !to.stand }); return; }
    const lane = z => z < 2 ? 2 : z < 5 ? 2.05 : z < 8.2 ? 5.15 : z < 11 ? 8.25 : 11.2, outer = z => z > 10 ? 12.1 : 7.9, pre = [];
    let x0 = p.x, a = p.sits ? lane(p.z) : p.z;
    if (inRoom(to.x)) {
      const o = outer(to.z), far = to.x > 25 ? [[26.4, o], [26.4, to.z]] : [[to.x, o]];
      p.path = inRoom(p.x) ? [[p.x, outer(p.z)], [21.1, outer(p.z)]] : [[p.x, a], [16.7, a], [16.7, 9.75], [21.1, 9.75]];
      p.path.push(...(to.x < 22 ? [[21.1, to.z]] : [[21.1, o], ...far]), [to.x, to.z]); p.sits = false; p.y = 0; return;
    }
    if (inRoom(p.x)) { const o = outer(p.z); pre.push(...(p.x > 25 ? [[26.4, p.z], [26.4, o]] : p.x < 22 ? [] : [[p.x, o]]), [21.1, p.x < 22 ? p.z : o], [21.1, 9.75], [16.7, 9.75]); x0 = 16.7; a = 9.75; }
    const b = to.stand && !to.visit ? to.z : to.x > 18 ? to.z : lane(to.z);
    const side = (x0 + to.x) / 2 < 10 ? 3.4 : 16.7;
    p.path = [...pre, [x0, a], ...(Math.abs(a - b) > 0.6 ? [[side, a], [side, b]] : []), [to.x > 18 ? 18.2 : to.x, b], [to.x, to.z]]; p.sits = false; p.y = 0;
  }
  /** You stand near enough to be noticed. Somebody at a desk doesn't see you behind their back, and works on. */
  const notices = p => playing && Math.hypot(you.x - p.x, you.z - p.z) < 2.6 && !(p.sits && p.desk >= 0 && p.meet < 0 && you.z < p.z + 0.35);
  function walkPeople(dt) {
    for (const p of [...people.values()]) {
      const steps = p.step; stride(p, dt * 1.9);
      if (Math.floor(steps / 0.7) !== Math.floor(p.step / 0.7)) SND.step(p.x, p.z, p.x > SR.x0 && p.z < SR.z1);
      if (!p.path.length && !p.sits && p.goal) { if (p.goal.out) { SND.door(DOOR.x, DOOR.z); for (const m of Object.values(p.meshes)) world.drop(m); people.delete(p.sid); continue; } p.x = p.goal.x; p.z = p.goal.z; p.y = p.goal.y || 0; p.yaw = p.goal.yaw; p.sits = !p.goal.stand; if (!p.sits) p.goal = null; if (p.errand) arrive(p); }
      if (p.errand && p.errand.until && now() > p.errand.until) go(p, spotFor(p));
      // somebody who wants you, or whom you stand next to, turns to you
      if (!p.path.length) { const want = notices(p) ? Math.atan2(you.x - p.x, you.z - p.z) : p.guest && p.guest.until > now() ? Math.atan2(p.guest.p.x - p.x, p.guest.p.z - p.z) : p.face ?? spotFor(p).yaw; let t = want - p.yaw; t = Math.atan2(Math.sin(t), Math.cos(t)); p.yaw += t * Math.min(1, dt * 6); }
    }
  }
  function poseOf(p, t) {
    if (p.path.length) return Math.floor(p.step * 3) % 2 ? 'walk1' : 'walk2';
    if (!p.sits) return p.line >= 0 && (CALM || (t + p.line) % 3 < 1.2) ? 'hail' : 'stand';
    const st = stateOf(p), close = notices(p);
    if (p.five > now()) return 'raise';
    if (st === 'need' || st === 'asks') return CALM || t % 2.4 < 1.5 ? 'raise' : 'sit';
    if ((st === 'busy' || st === 'shell') && !close) return 'type';
    return st === 'idle' && now() - (p.s.updatedAt || now()) > 2700000 && !close ? 'sleep' : 'sit';
  }

  // ------------------------------------------------------------------ what happens in the room
  function happen(ev) {
    const from = ev.from && people.get(ev.from.sid);
    if (ev.kind === 'peer' && from) for (const t of ev.to || []) { const b = people.get(t.sid); if (b && b !== from && !visit(from, b, clip(ev.text, 90))) { SND.paper(from.x, from.z); planes.push({ a: from, b, t: now() }); words(from, clip(ev.text, 90)); } }
    if (from && ev.kind === 'post' && ev.type === 'checkin') { words(from, clip(ev.text, 110)); if (/^done\b/i.test(ev.text || '')) { confetti(from.x, 1.8, from.z); full().then(dress).catch(() => {}); } }
    if (from && ev.kind === 'reply' && (ev.text || '').trim()) words(from, clip(ev.text, 160), 12000);
  }
  /** A message from one to another: walk over, say it, listen, walk back. Whoever can't get up throws a paper plane. */
  function visit(a, b, text) {
    if (CALM || a.errand || a.path.length || a.line >= 0 || a.couch >= 0 || b.desk < 0 || a.meet >= 0 || b.meet >= 0 || a.leaving || b.leaving || !b.sits || (b.guest && b.guest.until > now() - 500)) return false;
    a.errand = { b, text, until: 0 }; b.guest = { p: a, until: now() + 30000 };
    go(a, { x: DESKS[b.desk].x + 1.2, z: DESKS[b.desk].z - 0.6, yaw: -Math.PI / 2, y: 0, stand: true, visit: true });
    return true;
  }
  function arrive(p) { const e = p.errand; words(p, e.text, 5000); e.until = now() + 5200; e.b.guest = { p, until: e.until }; }
  const words = (p, text, ms = 7000) => { p.words = { text, until: now() + ms }; SND.voice(p.x, p.z, fnv(p.sid), text); };
  function confetti(x, y, z, colours = ['#ff4d6d', '#ffd23f', '#4dff7a', '#4db8ff', '#c77dff'], n = 36, v = 2.2) { if (CALM) return; for (let i = 0; i < n; i++) bits.push({ x, y, z, vx: (Math.random() - 0.5) * v, vy: 1 + Math.random() * v, vz: (Math.random() - 0.5) * v, c: colours[i % colours.length], t: now() + 1600 }); }
  const KIND = { edit: '#4db8ff', shell: '#ffa63a', agent: '#c77dff', read: '#5fe3e3', web: '#5fe3e3', tool: '#5fe3e3' };   // what kind of work a line on a screen is
  let dressed = '';
  /** Everything that changes now and then: folders, papers on the board, screens, lamps, what the shop brought. */
  function dress() {
    const g = S.game, sig = JSON.stringify([g && g.owned, g && g.dry, wet.size, S.full && S.full.cards.map(c => c.id), hold && hold.id, g && g.today, S.racks.rev, S.full && S.full.jobs && S.full.jobs.list.length, [...people.values()].map(p => [p.desk, stateOf(p), p.actAt]), guard(), S.game && S.game.closed && 1, hour | 0, meeting() && meeting().ts, errands().map(e => [e.id, e.state, !!e.read])]);
    if (sig === dressed) return; dressed = sig;
    const B = new Boxes(), G = new Boxes(), D2 = new Boxes(), t = trays();
    for (const [i, d] of DESKS.entries()) {
      const p = [...people.values()].find(o => o.desk === i && !o.leaving), st = p ? stateOf(p) : 'off', act = p && (p.s.activity || {}).kind;
      const c = st === 'need' ? '#e23b2e' : st === 'asks' ? '#ffb000' : st === 'busy' || st === 'shell' ? KIND[act] || '#f4f6ff' : '#10141c';
      B.b(d.x - 0.79, 0.87, d.z - 0.175, 0.46, 0.32, 0.02, c === '#10141c' ? c : dark(c, 0.72), 0, 1);
      if (c !== '#10141c') p.feed.forEach((q, r) => { const w = 0.1 + (q.seed % 5) * 0.045, in_ = ((q.seed >> 5) % 3) * 0.03; B.b(d.x - 0.36 - in_ - w, 1.12 - r * 0.055, d.z - 0.182, w, 0.025, 0.01, st === 'need' || st === 'asks' ? c : KIND[q.kind] || '#f4f6ff', 0, 1); });   // one line for each of the last steps, the newest below
      if (p) B.b(d.x - 0.62, 1.25, d.z - 0.03, 0.12, 0.07, 0.12, st === 'idle' ? '#5a5f6e' : st === 'busy' ? '#4dff7a' : c, 0, st === 'idle' ? 0 : 1);
    }
    for (const [k, list] of t) list.forEach((c, i) => { const [x, z] = k === 'you' ? [10.85, 13.02] : [DESKS[k].x + 0.44, DESKS[k].z - 0.16]; folder(B, x + (i % 2) * 0.02, (k === 'you' ? 0.87 : 0.79) + i * 0.036, z, '#5fae6a'); });
    const jobs = S.full && S.full.jobs && S.full.jobs.on ? S.full.jobs.list : [];
    jobs.slice(0, 40).forEach((j, i) => { const c = j.state === 'yours' ? '#ff9a8a' : ['#f7e36b', '#ffffff', '#bfe3f2'][i % 3]; B.b(0.045, 2.02 - Math.floor(i / 10) * 0.3, 7.62 - (i % 10) * 0.275, 0.008, 0.22, 0.2, c, 0, 0.35); B.b(0.05, 2.21 - Math.floor(i / 10) * 0.3, 7.71 - (i % 10) * 0.275, 0.015, 0.03, 0.03, '#c93b2e'); });
    const lying = {};
    errands().forEach((e, i) => {
      const { y, z } = spotOf(i), gone = e.state === 'left' || e.state === 'failed', p = people.get(e.who[0].sid), h = fnv(e.who[0].sid), shirt = (p && p.shirt) || '#7d8494', on = (dy, dz, h2, w, c, g, x = 0.053) => B.b(x, y + dy, z - dz - w, 0.006, h2, w, c, 0, g || 0.35);
      on(-0.19, 0, 0.38, 0.69, e.state === 'done' ? '#c4ecb0' : gone ? '#b9b7ae' : '#fffdf2', 0.4, 0.045);
      on(0.05, 0.05, 0.05, 0.15, HAIR[(h >>> 8) % HAIR.length]); on(-0.06, 0.05, 0.11, 0.15, gone ? '#9a988f' : SKIN[h % SKIN.length]); on(-0.15, 0.03, 0.09, 0.19, gone ? '#8c8a82' : shirt);
      for (let r = 0; r < 3; r++) on(0.08 - r * 0.055, 0.27, 0.022, 0.16 + (fnv(e.id + r) % 5) * 0.035, gone ? '#8c8a82' : '#6a665a');
      const far = e.state === 'done' ? 3 : e.read ? 2 : 1; for (let r = 0; r < 3; r++) on(-0.14, 0.27 + r * 0.09, 0.05, 0.065, r < far ? '#2f9a4a' : '#cfcabb', 0.6);
      on(0.08, 0.6, 0.06, 0.06, { works: '#1fd655', waits: '#ff3b2e', done: '#1f8a3c', desk: '#5a5f6e', back: '#2f7fe0' }[e.state] || '#ff8a1f', 1);
      if (e.state !== 'done') for (const w of e.who) { const q = people.get(w.sid); if (!q || q.desk < 0 || q.leaving) continue; const k = lying[q.desk] = (lying[q.desk] || 0) + 1; if (k < 4) folder(B, DESKS[q.desk].x + 0.04 + (k % 2) * 0.03, 0.72 + k * 0.036, DESKS[q.desk].z - 0.02, '#d9b45c'); }   // the folder you gave them lies on their desk
    });
    const n = Math.min(25, doneToday()); for (let i = 0; i < n; i++) B.b(0.045, 1.95 - Math.floor(i / 10) * 0.3, 10.35 - (i % 10) * 0.16, 0.006, 0.2, 0.03, i % 5 === 4 ? '#c93b2e' : '#1b1b1b');
    B.b(19.9, 2.42, 2.8, 0.12, 0.16, 0.3, guard(), 0, 0.9);   // over the door: Network Guard
    B.b(23.56, 1.04, 3.16, 0.58, 0.34, 0.01, '#0f2a3a', 0, 1); for (let i = 0; i < 4; i++) B.b(23.62, 1.3 - i * 0.07, 3.17, 0.12 + (fnv('c' + i) % 5) * 0.07, 0.025, 0.01, '#8fd0e8', 0, 1);
    for (const r of racks()) {   // one case per rack, one slot per service
      const s = r.at.yaw ? -1 : 1, f = r.at.z + s * 0.36; B.b(r.at.x - 0.5, 0, r.at.z - 0.36, 1, 2.2, 0.72, '#24262c'); if (!r.at.in) { r.at.in = true; solid(r.at.x - 0.5, r.at.z - 0.36, 1, 0.72); }
      r.items.forEach((it, i) => { const y = 1.98 - i * 0.162, down = it.state === 'down', c = down ? '#ff3b2e' : it.state === 'up' ? '#4dff7a' : '#5a5f6e', z = f + (s > 0 ? 0 : -0.02); B.b(r.at.x - 0.44, y, z, 0.88, 0.13, 0.02, down ? '#5a2420' : '#3a3d47'); B.b(r.at.x - 0.38, y + 0.045, f + (s > 0 ? 0.02 : -0.03), 0.05, 0.04, 0.01, c, 0, 1); for (let k = 0; k < 4; k++) B.b(r.at.x + 0.05 + k * 0.08, y + 0.05, f + (s > 0 ? 0.02 : -0.03), 0.05, 0.03, 0.01, it.state === 'up' && fnv(it.name + k) % 3 ? '#2f7a4a' : '#22252c', 0, it.state === 'up' ? 0.8 : 0); });
    }
    if (meeting()) { B.b(22.58, 1.12, MR.z0 + 0.05, 2.24, 1.26, 0.01, '#0f2a3a', 0, 1); for (let i = 0; i < 6; i++) B.b(22.7, 2.2 - i * 0.17, MR.z0 + 0.06, 0.5 + (fnv('s' + i) % 9) * 0.16, 0.06, 0.008, i ? '#8fd0e8' : '#ffd23f', 0, 1); folder(B, 23.55, 0.77, 9.8, '#d9b45c'); }
    set('stuff', B);
    set('leaves', leaves(g && g.dry && wet.size < PLANTS.length));
    for (const k of (g && g.owned) || []) if (GOODS[k]) { GOODS[k](G); if (GOODS_SOLID[k] && !GOODS_SOLID[k].in) { solid(...GOODS_SOLID[k]); GOODS_SOLID[k].in = true; } }
    set('goods', G);
    if (g) $('money').textContent = '🪙 ' + g.coins.toLocaleString() + ' · ' + g.level.name;
  }
  const doneToday = () => (S.game && S.game.today) || 0;
  /** Finished folders lie on the desk of whoever did it, or on yours when that person has left. */
  function trays() {
    const out = new Map();
    for (const c of (S.full && S.full.cards) || []) { if (hold && hold.id === c.id) continue; const p = people.get(c.sid), k = p && p.desk >= 0 && !p.leaving ? p.desk : 'you'; if (!out.has(k)) out.set(k, []); out.get(k).push(c); }
    return out;
  }

  // ------------------------------------------------------------------ what you can do: things, where they are, and what E does with them
  function things() {
    const out = [], add = (x, y, z, r, text, use, reach) => out.push({ x, y, z, r, text, use, reach: reach || 2.4 });
    const calls = S.asks.length + S.needs.length, g = S.game;
    for (const p of people.values()) {
      if (p.leaving) continue;
      const name = p.s.label, st = stateOf(p);
      const what = hold && hold.kind === 'job' ? 'Give ' + hold.job.id + ' to ' + name : hold && hold.kind === 'mug' ? 'Bring ' + name + ' a coffee' : hold && hold.kind === 'cat' ? 'Show ' + name + ' the cat' : (st === 'need' || st === 'asks' ? name + ' wants a word' : 'Talk to ' + name);
      add(p.x, p.sits ? 1.2 : 1.35, p.z, 0.5, what, () => meet(p), 2.7);
      if (!hold && p.desk >= 0 && p.meet < 0 && you.z < DESKS[p.desk].z) add(DESKS[p.desk].x - 0.56, 1.03, DESKS[p.desk].z - 0.18, 0.34, 'Look at ' + name + '’s screen', () => shoulder(p), 2.6);
    }
    for (const [k, list] of trays()) if (!hold) { const [x, y, z] = k === 'you' ? [11, 0.95, 13.2] : [DESKS[k].x + 0.6, 0.85, DESKS[k].z + 0.04]; add(x, y, z, 0.24, `Pick up what is finished (${list.length})`, () => take({ kind: 'done', id: list[list.length - 1].id, card: list[list.length - 1] })); }
    if (hold && hold.kind === 'done') add(11, 0.95, 13.2, 0.4, 'Stamp it: seen', stamp, 2.8);
    add(8.95, 0.95, 13.15, 0.3, calls ? `Pick up the phone: ${calls} waiting` : 'The phone is quiet', phone);
    if (!hold) add(9.62, 0.9, 13.28, 0.24, 'Open the shop catalogue', shop);
    if (!hold) add(10.17, 0.93, 13.05, 0.22, 'Take the megaphone: talk to everybody', () => talkAll());
    if (S.full && S.full.jobs && S.full.jobs.on) add(0.05, 1.7, 6.5, 1.15, hold && hold.kind === 'job' ? 'Pin the folder back' : `The job board (${S.full.jobs.list.length})`, jobs, 3);
    if (!hold) { const l = errands(); add(0.05, 1.7, 3.13, 1.25, l.length ? `What you handed out (${l.length})` : 'What you hand out will hang here', out_, 3.4); l.forEach((e, i) => { const { y, z } = spotOf(i); add(0.05, y, z - 0.35, 0.3, `${jobName(e)}: ${e.who[0].label} ${RULES.errand(e)}`, () => card(e.id), 3.4); }); }
    if (!hold) add(0.05, 1.8, 9.6, 0.8, `Finished today (${doneToday()})`, wall, 3);
    if (!hold) add(19.2, 1.2, 7.5, 0.55, 'Take a cup of coffee', () => take({ kind: 'mug' }));
    if (hold && hold.kind === 'mug') add(19.2, 1.2, 7.5, 0.55, 'Put the cup back', drop);
    PLANTS.forEach(([x, z], i) => { if (g && g.lights.water) return; if (hold && hold.kind === 'can') { if (!wet.has(i)) add(x, 0.8, z, 0.45, 'Water it', () => water(i)); } else if (!hold) add(x, 0.8, z, 0.45, 'Take the watering can', () => take({ kind: 'can' })); });
    if (!cat.held && !hold) add(cat.x, 0.25, cat.z, 0.35, 'Pick up the cat', () => { cat.held = true; take({ kind: 'cat' }); });
    const mt = meeting();
    if (!hold || hold.kind === 'job') add(MR.x, 0.85, MR.z, 1.05, hold ? `Put ${hold.job.id} on the table: call a meeting` : mt ? 'The meeting: ' + clip(mt.topic, 50) : 'Call a meeting', () => hold || !mt ? callMeeting() : minutes(), 3.3);
    if (mt) add(23.7, 1.7, MR.z0, 1.1, 'What came out so far', minutes, 4);
    add(23.85, 1.15, 3.2, 0.7, 'The console: who works on what', rack);
    for (const r of racks()) { const d = r.items.filter(i => i.state === 'down').length; add(r.at.x, 1.25, r.at.z, 0.62, r.name + (d ? `: ${d} down` : !S.racks.ok ? ': no news' : ': all fine'), () => openRack(r)); }
    add(0.05, 1.3, 13.08, 0.24, g && g.closed ? 'The day is closed' : 'Lights out: close the day', closeDay);
    if (g && (g.owned || []).includes('juke')) add(17.1, 0.9, 14.9, 0.5, 'Play a tune', tune);
    if (!hold && ((g && g.owned) || []).includes('fish')) add(17.9, 1, 5.6, 0.5, 'Tap the glass', () => note('Three fish look at you. They have no questions.'));
    return out;
  }
  /** The thing you look at (or point at): nearest to the line of sight, and near enough to touch. */
  function aim(dir) {
    let best = null, bs = 1;
    const ex = you.x, ey = eyeY(), ez = you.z;
    for (const t of reachable()) {
      const dx = t.x - ex, dy = t.y - ey, dz = t.z - ez, d = Math.hypot(dx, dy, dz); if (Math.hypot(dx, dz) > t.reach) continue;
      const along = (dx * dir[0] + dy * dir[1] + dz * dir[2]); if (along <= 0) continue;
      const off = Math.sqrt(Math.max(0, d * d - along * along)) / t.r; if (off < bs) { bs = off; best = t; }
    }
    return best;
  }
  const NAMES = { mug: 'A cup of coffee', can: 'The watering can', cat: 'The cat' };
  function take(h) { hold = h; handyAt = 0; dressed = ''; dress(); if (h.kind === 'mug') SND.cup(); else if (h.kind === 'cat') SND.cat(); else SND.paper(); if (h.kind === 'done') readCard(); }
  function drop() {
    if (!hold) return;
    if (hold.kind === 'cat') { cat.held = false; cat.x = you.x + Math.sin(you.yaw) * 0.8; cat.z = you.z - Math.cos(you.yaw) * 0.8; if (blocked(cat.x, cat.z, 0.2)) { cat.x = you.x; cat.z = you.z; } cat.next = now() + 9000; }
    hold = null; handyAt = 0; dressed = ''; dress();
  }
  let noteT = 0;
  function note(text, ms = 3600) { $('say').textContent = text; $('say').hidden = false; clearTimeout(noteT); noteT = setTimeout(() => { $('say').hidden = true; }, ms); }
  const oops = e => note('That did not work: ' + e.message, 6000);

  // ------------------------------------------------------------------ the window for words
  const box = { open: false, busy: false };
  function show(title, ...nodes) {
    box.tick = null; $('boxT').textContent = title; const i = $('boxIn'); i.textContent = ''; i.append(...nodes.filter(Boolean)); i.scrollTop = 0;
    $('box').hidden = false; box.open = true; $('hint').textContent = ''; $('hint')._t = ''; box.busy = false; keys.clear(); if (document.pointerLockElement) document.exitPointerLock();
    const f = i.querySelector('.go:not(:disabled)') || i.querySelector('textarea,button') || $('boxX'); f.focus({ preventScroll: true });
  }
  function hide() { if (!box.open) return; $('box').hidden = true; box.open = false; box.tick = null; if (hold && hold.kind === 'done') note('Stamp it at your desk, or press Q to put it back.'); $('cv').focus(); lock(); }
  $('boxX').addEventListener('click', hide);
  const btn = (text, fn, cls) => { const b = el('button', cls || '', text); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const row = (...n) => { const r = el('div', 'row'); r.append(...n.filter(Boolean)); return r; };
  const link = (text, href) => { const a = el('a', 'b', text); a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; };
  /** A button that sends: once, never while something covers it, and it says what became of it. */
  function sender(text, list, words2, out, after, follow) {
    const b = btn(text, async () => {
      const t = typeof words2 === 'function' ? words2() : words2; if (box.busy || !t) return;
      if (RULES.covered()) { out.textContent = 'Something lies over this button, so nothing was sent. Open Party Line in its own window.'; out.className = 'err'; return; }
      box.busy = true; b.disabled = true; out.className = 'm'; out.textContent = 'Sending…';
      try { const bad = await tell(typeof list === 'function' ? list() : list, t, follow && follow()); if (bad.length) note('Not delivered to ' + bad.map(x => x.name).join(', ') + '.', 6000); box.busy = false; after(); }
      catch (e) { box.busy = false; b.disabled = false; out.className = 'err'; out.textContent = 'Not sent: ' + e.message; }
    }, 'go');
    RULES.watch(b); return b;
  }
  const rankLine = p => { const r = S.game && S.game.ranks && S.game.ranks[p.sid]; return r ? (r.stars ? '★'.repeat(r.stars) + ' ' : '') + r.name + (r.done || r.helps ? `: ${r.done} finished${r.helps ? ', ' + r.helps + ' helped' : ''}` : '') : ''; };

  function meet(p) {
    if (hold && hold.kind === 'job') return give(p);
    if (hold && hold.kind === 'mug') { hold = null; handyAt = 0; dressed = ''; dress(); confetti(p.x, 1.7, p.z, ['#ffffff', '#c99a4f'], 14, 1); words(p, ['Oh, thank you!', 'Just how I like it.', 'You remembered!', 'That will keep me going.'][fnv(p.sid + now()) % 4]); return; }
    if (hold && hold.kind === 'cat') { words(p, ['Who is this?', 'Hello, you.', 'Can it stay here?'][fnv(p.sid) % 3]); confetti(p.x, 1.7, p.z, ['#ff4d6d'], 8, 1); return; }
    const need = S.needs.find(n => n.sid === p.sid), ask = S.asks.find(a => a.sid === p.sid), out = el('div', 'm');
    const head = el('div', 'm', rankLine(p)), says = p.s.checkin && p.s.checkin.text;
    if (need) {
      const d = need.detail || {}, paper = el('div', 'paper'); paper.append(document.createTextNode(d.text || d.summary || d.question || need.notice || 'A prompt is open in this session’s own window.'));
      return show(p.s.label, head, paper, el('p', 'm', 'This is a prompt inside its own window. A message can’t answer it, only you can, there.'), row(need.link && link('Open it in Claude', need.link), el('span', 'sp'), btn('Close', hide)));
    }
    if (ask) {
      const paper = el('div', 'paper'); if (ask.before) paper.append(document.createTextNode(clip(ask.before, 900))); paper.append(el('b', '', ask.text));
      const r = row(), reach = el('div', 'm', RULES.reach); reach.append(ask.link ? link('answer in the session', ask.link) : document.createTextNode('answer in the session.'));
      let pick = '';
      const send = sender('Say it', [p], () => pick, out, () => { S.asks = S.asks.filter(a => a.sid !== p.sid); words(p, 'Got it, boss.'); hide(); }); send.disabled = true;
      for (const [name, text] of RULES.answers(ask.text)) r.append(btn(name, () => { pick = text; send.disabled = false; out.className = 'm'; out.textContent = 'You will say: “' + text + '”'; send.focus(); }));
      return show(p.s.label + ' asks you', head, paper, r, reach, out, row(btn('In your own words…', () => speak(p)), btn('Not now', async () => { try { await move('hush', p.sid + ':' + ask.since); S.asks = S.asks.filter(a => a.sid !== p.sid); hide(); } catch (e) { oops(e); } }), el('span', 'sp'), send));
    }
    show(p.s.label, head, el('div', 'paper', says ? '“' + says + '”' + '\n' + ago(p.s.checkin.ts) : 'Has not said yet what this is about.'),
      row(btn('High five', () => { hide(); p.five = now() + 1300; confetti((p.x + you.x) / 2, 1.6, (p.z + you.z) / 2); words(p, 'Yes!'); }), btn('Good work!', () => { hide(); words(p, ['Thanks, boss.', 'Means a lot.', 'It was a team effort.'][fnv(p.sid + now()) % 3]); confetti(p.x, 1.8, p.z, ['#ffd23f'], 12, 1.2); })),
      el('p', 'm', 'These two stay between you and the room. Below is what really reaches the session.'),
      row(p.s.sendable && btn('Say something…', () => speak(p), 'go'), btn('Look at the screen', () => shoulder(p)), p.s.link && link('Open the session', p.s.link), el('span', 'sp'), btn('Walk on', hide)));
  }
  /** Over somebody's shoulder: their last steps, in words, and what they said last. It keeps up while you look. */
  function shoulder(p) {
    const when = el('div', 'm', 'A moment…'), ol = el('ol', 'scr'), said = el('div', 'paper'); let shown = '', timer = 0;
    ol.setAttribute('aria-label', 'The last steps'); ol.hidden = said.hidden = true;
    const draw = j => {
      const st = stateOf(p), run = j.steps.filter(q => q.state === 'running'), live = st === 'busy' || st === 'shell', s = Math.max(0, Math.round((now() - (run.length ? run[0].ts : 0)) / 1000));
      when.textContent = st === 'need' ? 'Waits for you: a prompt is open in their own window.' : st === 'asks' ? 'Waits for an answer from you.' : live ? run.length && s > 20 ? `At this step for ${s < 120 ? s + ' s' : Math.round(s / 60) + ' min'}.` : 'At work.' : 'Not at work right now. The last steps were:';
      const sig = JSON.stringify([j.steps, j.said, live]); if (sig === shown) return; shown = sig; ol.textContent = '';
      for (const q of j.steps) { const li = el('li', q.state === 'running' && live ? 'on' : ''), t = el('span', '', q.text); t.style.color = KIND[q.kind] || '#f4f6ff'; li.append(t); if (q.state === 'failed') { const x = el('i', '', '✗'); x.title = 'This step ended with an error'; li.append(x); } const a = ago(q.ts); li.append(el('small', '', a === 'just now' ? '' : a)); ol.append(li); }
      if (!j.steps.length) ol.append(el('li', '', 'Nothing on it yet.')); ol.hidden = false; ol.scrollTop = ol.scrollHeight;
      said.textContent = j.said ? j.said.text : ''; said.hidden = !j.said; if (j.said) said.prepend(el('div', 'm', 'Said last, ' + ago(j.said.ts) + ':'));
    };
    show(p.s.label + '’s screen', when, ol, said, row(p.s.sendable && btn('Say something…', () => speak(p)), p.s.link && link('Open the session', p.s.link), el('span', 'sp'), btn('Walk on', hide, 'go')));
    const load = async () => {
      if (!box.open || !ol.isConnected) return;
      try { const r = await fetch('/api/screen?sid=' + encodeURIComponent(p.sid), { cache: 'no-store' }); if (r.status === 404) { when.textContent = 'They have gone home.'; return; } if (!r.ok) throw new Error('HTTP ' + r.status); const j = await r.json(); if (ol.isConnected) draw(j); }
      catch (e) { when.textContent = 'The screen flickers: no answer from Party Line.'; }
      clearTimeout(timer); timer = setTimeout(load, document.hidden ? 8000 : 2000);
    };
    load();
  }
  /** The wall beside the job board: what got finished today, and by whom. */
  function wall() {
    const ol = el('ol'), d0 = new Date().setHours(0, 0, 0, 0), l = [...S.log.values()].filter(e => e.kind === 'post' && e.type === 'checkin' && /^done\b/i.test(e.text || '') && e.ts >= d0).sort((a, b) => b.ts - a.ts);
    for (const e of l) { const li = el('li'), p = people.get(e.from.sid); li.append(el('b', '', p ? p.s.label : e.from.label || 'Somebody'), el('span', 'm', ', ' + ago(e.ts)), el('div', '', clip(e.text.replace(/^done\b\W*/i, ''), 400))); li.style.padding = '5px 9px'; ol.append(li); }
    show('Finished today', l.length ? ol : el('div', 'paper', 'Nothing yet. The day is young.'), row(el('span', 'sp'), btn('Walk on', hide, 'go')));
  }
  function speak(p, text = '', kind = '', title = '') {
    const t = el('textarea'), out = el('div', 'm'), r = row(), keep = el('input'), keepL = el('label', 'keep m'); keep.type = 'checkbox'; keep.checked = !!kind; keepL.append(keep, document.createTextNode(' Follow it: a card on the wall says how far they are')); t.maxLength = 8000; t.value = text; t.placeholder = 'Message ' + p.s.label; t.setAttribute('aria-label', t.placeholder);
    if (!p.s.sendable) return show(p.s.label, el('p', '', 'This session does not take messages.'), row(btn('Close', hide)));
    if (!text) for (const q of ['What is your status?', 'Keep going.', 'Wrap up and report back.']) r.append(btn(q, () => { t.value = q; t.focus(); }));
    show('To ' + p.s.label, t, r, keepL, out, row(el('span', 'sp'), btn('Never mind', hide), sender('Say it', [p], () => t.value.trim(), out, () => { words(p, 'On it.'); hide(); }, () => keep.checked ? { kind: kind || 'word', title: title || clip(t.value, 160) } : undefined))); t.focus();
  }
  function give(p) {
    const j = hold.job, t = el('textarea'), out = el('div', 'm'); t.value = j.words || RULES.handOver(j); t.maxLength = 8000; t.setAttribute('aria-label', 'What you say with it');
    const has = holders(j).filter(w => w.sid !== p.sid);
    if (!p.s.sendable) return note(p.s.label + ' does not take messages.');
    show('Hand ' + j.id + ' to ' + p.s.label, el('div', 'paper', j.title), el('p', 'm', p.s.status === 'busy' ? 'They are in the middle of something.' : 'They have time.'), has.length && el('p', 'err', `${has.map(w => w.label).join(' and ')} ${has.length > 1 ? 'have' : 'has'} this one already. Take it back first, on the wall, or two people do the same work.`), t, out,
      row(btn('Keep it', hide), el('span', 'sp'), sender('Put it on the desk', [p], () => t.value.trim(), out, () => { hold = null; handyAt = 0; dressed = ''; dress(); confetti(p.x, 1.4, p.z, ['#d9b45c', '#ffffff'], 16, 1); words(p, 'I’ll take it from here.'); hide(); }, () => ({ kind: j.kind || 'job', title: j.title, job: j.free ? '' : j.id, again: j.again }))));
  }
  /** Who of those still here has this job from you, and isn't finished with it. */
  const holders = j => j.free ? [] : ((S.game && S.game.errands) || []).filter(e => e.job === j.id && e.state !== 'done').flatMap(e => e.who).filter(w => people.has(w.sid) && !['left', 'failed'].includes(w.state));
  /** The wall of what you handed out: all of it, then one card. A card keeps up while you read it. */
  function out_() {
    const l = errands(), ol = el('ol'); if (!l.length) return show('What you handed out', el('div', 'paper', 'Nothing yet. Take a folder from the job board and put it on somebody’s desk: a card here says whether it was read, who is at work on it, and what came out.'), row(el('span', 'sp'), btn('Walk on', hide, 'go')));
    for (const e of l) { const b = btn('', () => card(e.id)); b.append(el('b', '', e.job ? e.job + ' ' : ''), document.createTextNode(clip(e.title, 90)), el('div', 'm', `${LAMP[e.state]} ${e.who.map(w => w.label).join(', ')}: ${RULES.errand(e)}, handed over ${ago(e.ts)}`)); const li = el('li'); li.append(b); ol.append(li); }
    show('What you handed out', ol, row(el('span', 'sp'), btn('Walk on', hide)));
  }
  const LAMP = { desk: '⚪', works: '🟢', waits: '🔴', back: '🔵', left: '🟠', failed: '🟠', done: '✅' };
  function card(id) {
    const body = el('div', 'errand'), find = () => ((S.game && S.game.errands) || []).find(e => e.id === id), e0 = find(); if (!e0) return note('That card is off the wall.');
    S.read.set(id, e0.state); let drawn2 = '';
    const down = async (e, then) => { try { const j = await move('down', e.id); if (then) then(); else { hide(); note(j.said); } } catch (x) { oops(x); } };
    const folderOf = e => ({ kind: 'job', id: 'job:' + e.id, job: { id: e.job || 'the folder', again: e.id, free: !e.job, title: e.title, kind: e.kind === 'meet' ? 'job' : e.kind, words: e.kind === 'meet' ? '' : e.text + (e.said ? RULES.before(e) : '') } });
    const draw = () => {
      const e = find(); if (!e) { body.textContent = ''; body.append(el('div', 'paper', 'This card is off the wall.')); return; }
      const lead = people.get(e.who[0].sid), here = lead && !lead.leaving, live = e.who.map(w => people.get(w.sid)).filter(Boolean), now2 = live.filter(p => p.s.checkin && p.s.checkin.ts > e.ts).map(p => [p.s.label, p.s.checkin]);
      const sig = JSON.stringify([e, now2, Math.floor(now() / 60000)]); if (sig === drawn2) return; drawn2 = sig; S.read.set(id, e.state);
      const ol = el('ol', 'way'), step = (on, text, more) => { const li = el('li', on ? 'on' : ''); li.append(el('b', '', on ? '✓ ' : '○ '), document.createTextNode(text)); if (more) li.append(el('span', 'm', ', ' + more)); ol.append(li); };
      step(true, 'Handed to ' + e.who.map(w => w.label).join(', '), ago(e.ts)); step(!!e.read, e.read ? 'Read' : 'Not read yet', e.read ? ago(e.read) : '');
      if (e.started && !e.done) step(true, 'Marked as begun on the project list');
      step(!!e.done, e.done ? 'Finished' + (e.done.label ? ' by ' + e.done.label : '') : 'Not finished yet', e.done ? ago(e.done.ts) : '');
      const st = el('div', '', LAMP[e.state] + ' '); if (!e.done) st.append(...(e.who.length > 1 ? e.who.flatMap((w, i) => [el('b', '', (i ? ', ' : '') + w.label), document.createTextNode(' ' + RULES.errand({ state: w.state, said: i ? null : e.said }))]) : [el('b', '', e.who[0].label), document.createTextNode(' ' + RULES.errand(e))]));
      const said = e.done ? e.done.text : e.said && ['back', 'left', 'waits'].includes(e.state) ? e.said.text : '', paper = said && el('div', 'paper', said);
      if (paper && !e.done) paper.prepend(el('div', 'm', 'Said last, ' + ago(e.said.ts) + ':'));
      const news2 = !e.done && now2.map(([l, c]) => el('div', 'm', `${l} on the board, ${ago(c.ts)}: “${clip(c.text, 220)}”`));
      const filed = e.done && e.done.post && S.full && S.full.cards.some(c => c.id === e.done.post), r = row();
      if (e.done) r.append(el('span', 'sp'), filed ? btn('Seen ✓ +2', async () => { try { const j = await move('stamp', e.done.post); hide(); if (j.ok) SND.stamp(); note(j.said); } catch (x) { oops(x); } }, 'go') : btn('Take the card down', () => down(e), 'go'));
      else if (!here || e.state === 'failed') r.append(btn('Take the card down', () => down(e)), el('span', 'sp'), hold ? '' : btn('Take the folder', () => { take(folderOf(e)); hide(); note('Put it on somebody’s desk, and the old card goes.'); }, 'go'));
      else {
        r.append(btn('Card down', () => down(e)), lead.s.sendable ? btn('Take it back…', () => back(e, lead, folderOf)) : '', btn('Their screen', () => shoulder(lead)), el('span', 'sp'));
        r.append(e.state === 'waits' ? btn('Hear them out', () => { const w = e.who.find(q => q.state === 'waits'); meet(people.get(w.sid) || lead); }, 'go') : lead.s.sendable ? btn('Ask how far…', () => speak(lead, RULES.howFar(e)), 'go') : '');
      }
      const had = body.contains(document.activeElement); body.textContent = ''; body.append(...[el('div', '', e.title), ol, !e.done && st, ...(news2 || []), paper, r].filter(Boolean)); if (had) { const f = body.querySelector('.go,button'); if (f) f.focus({ preventScroll: true }); }
    };
    draw(); show(e0.job || 'What you handed out', body); box.tick = draw;
  }
  function back(e, p, folderOf) {
    const t = el('textarea'), out = el('div', 'm'); t.value = RULES.takeBack(e); t.maxLength = 8000; t.setAttribute('aria-label', 'What you tell them');
    show('Take it back from ' + p.s.label, el('p', 'm', 'They hear that they should stop, and you have the folder in your hands again.'), t, out, row(btn('Leave it with them', hide), el('span', 'sp'), sender('Take it back', [p], () => t.value.trim(), out, async () => {
      const f = folderOf(e); try { await move('down', e.id); } catch (x) { oops(x); } hide(); if (!hold) take(f); words(p, 'All right. It’s yours again.');
    }))); t.focus();
  }
  function talkAll() {
    const all = [...people.values()].filter(p => p.s.sendable && !p.leaving), t = el('textarea'), out = el('div', 'm'); t.maxLength = 8000; t.placeholder = 'To all ' + all.length; t.setAttribute('aria-label', t.placeholder);
    if (!all.length) return note('Nobody takes messages right now.');
    show('Megaphone: all ' + all.length, el('p', 'm', all.map(p => p.s.label).join(', ')), t, out, row(el('span', 'sp'), btn('Never mind', hide), sender('Tell everybody', all, () => t.value.trim(), out, () => { for (const p of all) words(p, 'Heard you, boss.', 4000); hide(); }))); t.focus();
  }
  /** Several people on one job. The first one ticked leads. You read and change the invitation before it goes out. */
  function callMeeting() {
    const job = hold && hold.kind === 'job' ? hold.job : null, rank = { idle: 0, shell: 1, busy: 2, waiting: 3 };
    const all = [...people.values()].filter(p => p.s.sendable && !p.leaving).sort((a, b) => rank[a.s.status] - rank[b.s.status]); if (all.length < 2) return note('A meeting needs two people who take messages.');
    const pick = [], topic = el('input'), t = el('textarea'), out = el('div', 'm'), ol = el('ol'); let mine = false;
    topic.maxLength = 160; topic.value = job ? job.title : ''; topic.placeholder = 'What is it about?'; topic.setAttribute('aria-label', topic.placeholder); t.maxLength = 8000; t.setAttribute('aria-label', 'The invitation');
    const paint = () => {
      for (const b of ol.querySelectorAll('button')) { const k = pick.indexOf(b._p); b.setAttribute('aria-pressed', k >= 0); b.firstChild.textContent = k === 0 ? '★ ' : k > 0 ? '✓ ' : '\u00a0\u00a0 '; b.lastChild.textContent = (k === 0 ? ' leads' : '') + ', ' + (b._p.s.status === 'busy' ? 'working' : b._p.s.status === 'waiting' ? 'waiting' : 'has time'); }
      if (!mine) t.value = pick.length > 1 && topic.value.trim() ? RULES.meeting(topic.value.trim(), pick.map(p => p.s.label), job && !job.free ? job : null) : '';
      go.disabled = pick.length < 2 || !topic.value.trim();
    };
    for (const p of all) { const b = btn('', () => { const k = pick.indexOf(p); if (k >= 0) pick.splice(k, 1); else if (pick.length < CHAIRS.length) pick.push(p); else { out.textContent = 'Six chairs, six people.'; } paint(); }); b._p = p; b.append(el('b', '', ''), el('b', '', p.s.label), el('span', 'm', '')); const li = el('li'); li.append(b); ol.append(li); }
    topic.addEventListener('input', paint); t.addEventListener('input', () => { mine = !!t.value.trim(); });
    const go = sender('Call them in', () => pick, () => t.value.trim(), out, async () => {
      const label = (job && !job.free ? job.id + ': ' : '') + topic.value.trim(), sids = pick.map(p => p.sid); if (job) hold = null; hide();
      try { const j = await move('meet', JSON.stringify({ topic: label, sids })); staff(false); dressed = ''; dress(); note(j.said); } catch (e) { oops(e); }
    }, () => ({ kind: 'meet', title: topic.value.trim(), job: job && !job.free ? job.id : '', again: job ? job.again : undefined }));
    show(job ? 'A meeting about ' + job.id : 'Call a meeting', topic, el('div', 'm', 'Who comes? The first one leads.'), ol, t, out, row(el('span', 'sp'), btn('Never mind', hide), go)); paint(); topic.focus();
  }
  function minutes() {
    const m = meeting(); if (!m) return note('No meeting is on.');
    const who = id => { const p = people.get(id); return p ? p.s.label : 'somebody who has left'; }, lead = people.get(m.sids[0]), ol = el('ol'), out = el('div', 'm');
    const said = [...S.log.values()].filter(e => e.ts >= m.ts && m.sids.includes(e.from.sid) && (e.text || '').trim() && (e.kind !== 'post' || ['checkin', 'say', 'help', 'answer'].includes(e.type))).sort((a, b) => b.ts - a.ts).slice(0, 25);
    for (const e of said) { const li = el('li'); li.append(el('b', '', who(e.from.sid)), el('span', 'm', (e.kind === 'peer' ? ' to ' + ((e.to || [])[0] || {}).label : '') + ', ' + ago(e.ts)), el('div', '', clip(e.text, 320))); li.style.padding = '5px 9px'; ol.append(li); }
    show(m.topic, el('div', 'm', m.sids.map((s, i) => (i ? '' : '★ ') + who(s)).join(', ') + ' · since ' + ago(m.ts).replace(' ago', '')), said.length ? ol : el('div', 'paper', 'Nobody has said anything yet.'), out,
      row(btn('End the meeting', async () => { try { const j = await move('meet', ''); hide(); staff(false); dressed = ''; dress(); note(j.said + ' Everybody goes back to work.'); } catch (e) { oops(e); } }), el('span', 'sp'), lead && lead.s.sendable && sender('Ask ' + clip(lead.s.label, 24) + ' for the result', [lead], 'Please tell me in a few sentences what the meeting about “' + m.topic + '” has brought so far, and what is still open.', out, () => { hide(); note('Asked. The answer comes as a word over ' + lead.s.label + '’s head, and on the screen here.'); })));
  }

  function phone() {
    const c = S.asks[0] || S.needs[0]; if (!c) return note('No calls. Nobody waits for you.');
    const p = people.get(c.sid); if (p) meet(p);
  }
  function readCard() {
    const c = hold.card, p = people.get(c.sid);
    show('Finished by ' + (c.label || 'somebody'), el('div', 'paper', c.text), el('p', 'm', ago(c.ts)), row(p && p.s.sendable && btn('Ask about it…', () => speak(p)), el('span', 'sp'), btn('Carry it', hide), btn('Seen ✓ +2', stamp, 'go')));
  }
  async function stamp() {
    if (!hold || hold.kind !== 'done') return; const id = hold.id;
    try { const j = await move('stamp', id); hold = null; hide(); dressed = ''; dress(); if (j.ok) SND.stamp(); note(j.ok ? 'SEEN. ' + (S.game.pile ? S.game.pile + ' to go.' : 'That was the last one.') : j.said, 2200); } catch (e) { oops(e); }
  }
  async function water(i) {
    wet.add(i); SND.water(); const [x, z] = PLANTS[i]; confetti(x, 1.4, z, ['#6fb7e8', '#ffffff'], 22, 0.8); dressed = ''; dress();
    if (wet.size < PLANTS.length) return note(PLANTS.length - wet.size + ' more to go.');
    try { const j = await move('water'); wet.clear(); hold = null; handyAt = 0; dressed = ''; dress(); note(j.said); } catch (e) { oops(e); }
  }
  async function jobs() {
    if (hold && hold.kind === 'job') { hold = null; handyAt = 0; dressed = ''; dress(); return note('Back on the board.'); }
    if (hold) return note('Your hands are full.');
    try { await full(); } catch (e) { return oops(e); }
    const J = S.full.jobs, part = (name, list, fn) => { if (!list.length) return []; const ol = el('ol'); for (const j of list) { const b = btn('', () => fn(j)); b.append(el('b', '', j.id + ' '), el('span', 'm', j.app), el('div', '', j.title)); const w = holders(j); if (w.length) b.append(el('div', 'm', '🟢 ' + w.map(q => q.label).join(', ') + (w.length > 1 ? ' have it' : ' has it'))); const li = el('li'); li.append(b); ol.append(li); } return [el('b', '', name), ol]; };
    show('The job board', !J.ok && el('p', 'err', 'The list does not answer right now. This is the last one.'),
      ...part('Take one down and carry it to somebody', J.list.filter(j => j.state !== 'yours'), j => { take({ kind: 'job', id: 'job:' + j.id, job: j }); hide(); note(`${j.id} is in your hands. Put it on somebody’s desk.`); }),
      ...part('Only you can do these (opens the task)', J.list.filter(j => j.state === 'yours'), j => { if (j.url) window.open(j.url, '_blank', 'noopener'); }), !J.list.length && el('p', '', 'Nothing on the board.'));
  }
  async function shop() {
    try { await full(); } catch (e) { return oops(e); }
    const ol = el('ol'), out = el('div', 'm', 'You have 🪙 ' + S.full.coins.toLocaleString() + '.');
    for (const it of S.full.shop) { const b = btn('', async () => { try { const j = await move('buy', it.id); if (j.ok) { hide(); confetti(you.x, 2, you.z - 1.5); note(it.name + ': delivered. Look around.'); } else { out.className = 'err'; out.textContent = j.said; } } catch (e) { oops(e); } }); b.append(el('b', '', it.name + ' '), el('span', 'm', it.owned ? '✓ yours' : '🪙 ' + it.price), el('div', '', it.what)); b.disabled = it.owned || it.price > S.full.coins; const li = el('li'); li.append(b); ol.append(li); }
    show('Office shop', out, ol);
  }
  function rack() {
    const list = S.sessions.flatMap(s => (s.claims || []).map(c => `${c.system}: ${s.label}${c.why ? ', ' + c.why : ''}`)), g = S.guard || {}, f = (g.on && g.findings) || [];
    show('The servers', el('b', '', 'Reserved right now'), el('div', 'paper', list.join('\n') || 'Nothing. Nobody has reserved a system.'), g.on && el('b', '', 'Network Guard'), g.on && el('div', 'paper', !g.ok ? 'Does not answer right now.' : f.length ? f.map(x => x.sev + ': ' + x.text).join('\n') : 'Nothing open.'), row(g.page && link('Open the guard', g.page), el('span', 'sp'), btn('Close', hide)));
  }
  function openRack(r) {
    const ol = el('ol'), word = { up: 'runs', down: 'is down', off: 'not watched right now' }, bad = r.items.filter(i => i.state === 'down'), out = el('div', 'm');
    for (const i of [...bad, ...r.items.filter(i => i.state !== 'down')]) { const li = el('li'); li.style.padding = '4px 9px'; li.append(document.createTextNode(i.state === 'down' ? '🔴 ' : i.state === 'up' ? '🟢 ' : '⚪ '), el('b', '', i.name), el('span', 'm', ' ' + word[i.state] + (i.since ? ', since ' + ago(i.since).replace(' ago', '') : ''))); ol.append(li); }
    const free = [...people.values()].filter(p => p.s.sendable && !p.leaving).sort((a, b) => (a.s.status === 'busy') - (b.s.status === 'busy')), who = el('select'); who.setAttribute('aria-label', 'Who goes'); for (const p of free) { const o = el('option', '', p.s.label + (p.s.status === 'busy' ? ' (working)' : '')); o.value = p.sid; who.append(o); }
    S.looked = S.racks.rev;
    show(r.name, !S.racks.ok && el('p', 'err', 'The status page does not answer right now. This is the last I know.'), ol, bad.length && free.length && el('div', 'm', 'Send somebody to look. You read the words before they go out.'),
      row(bad.length && free.length && who, el('span', 'sp'), btn('Close', hide), bad.length && free.length && btn('Send them…', () => speak(people.get(who.value), RULES.lookAt(bad.map(i => i.name)), 'look', 'Have a look at ' + bad.map(i => i.name).join(', ')), 'go')), out);
  }
  function closeDay() {
    const g = S.game; if (!g) return; if (g.closed) return note('Today is closed. See you tomorrow.');
    const l = g.lights, n = Object.values(l).filter(Boolean).length, line = (ok, t) => el('div', ok ? '' : 'm', (ok ? '🟢 ' : '🟠 ') + t);
    show('Close the day?', line(l.calls, l.calls ? 'Nobody waits for you.' : 'Somebody still waits for you.'), line(l.pile, l.pile ? 'You have seen everything that got finished.' : g.pile + ' finished folders are unseen.'), line(l.water, l.water ? 'The plants had water.' : 'The plants are dry.'),
      row(btn('Not yet', hide), el('span', 'sp'), btn('Lights out: +' + n * 10, async () => { try { const j = await move('close'); hide(); if (j.ok) { SND.light(); setTimeout(SND.good, 350); party = now() + 9000; for (const p of people.values()) { confetti(p.x, 1.8, p.z); words(p, 'Good night, boss!'); } } note(j.said); } catch (e) { oops(e); } }, 'go')));
  }
  function tune() {
    if (!SND.tune()) note('The jukebox is silent: the sound is off (M).');
    party = now() + 3000;
  }

  // ------------------------------------------------------------------ you
  const keys = new Set(), stick = { x: 0, y: 0 }; let touch = false, mouse = null, drag = null;
  const eyeY = () => 1.62 + (CALM ? 0 : Math.sin(you.step * 5.2) * 0.022);
  const roomy = (x, z, r) => (x > r + 0.05 && z > r + 0.05 && x < W - r - 0.05 && z < D - r - 0.05) || (x > W - 1 && x < MR.x0 + 1 && ((z > MR.door0 + r && z < MR.door1 - r) || (z > SR.door0 + r && z < SR.door1 - r))) || (x > SR.x0 + r + 0.05 && x < SR.x1 - r - 0.05 && z > r + 0.05 && z < SR.z1 - r - 0.05) || (x > MR.x0 + r + 0.05 && x < MR.x1 - r - 0.05 && z > MR.z0 + r + 0.05 && z < MR.z1 - r - 0.05);
  const blocked = (x, z, r = 0.27) => !roomy(x, z, r) || solids.some(s => x > s[0] - r && x < s[2] + r && z > s[1] - r && z < s[3] + r) || (r > 0.25 && [...people.values()].some(p => Math.hypot(x - p.x, z - p.z) < r + 0.2 && Math.hypot(x - p.x, z - p.z) < Math.hypot(you.x - p.x, you.z - p.z)));
  function walk(dt) {
    if (!playing || box.open) return;
    const on = (...k) => k.some(c => keys.has(c)) ? 1 : 0;
    let f = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown') - stick.y, r = on('KeyD') - on('KeyA') + stick.x;
    you.yaw += (on('ArrowRight') - on('ArrowLeft')) * dt * 2.2;
    const n = Math.hypot(f, r); if (n < 0.08) return; const v = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 5 : 3) * dt / Math.max(1, n);
    const dx = (Math.sin(you.yaw) * f + Math.cos(you.yaw) * r) * v, dz = (-Math.cos(you.yaw) * f + Math.sin(you.yaw) * r) * v;
    if (!blocked(you.x + dx, you.z)) you.x += dx; if (!blocked(you.x, you.z + dz)) you.z += dz; const was = you.step; you.step += Math.hypot(dx, dz); if (Math.floor(was / 0.75) !== Math.floor(you.step / 0.75)) SND.step(you.x, you.z, you.x > SR.x0 && you.z < SR.z1);
  }
  const look = (dx, dy) => { you.yaw += dx; you.pitch = Math.max(-1.35, Math.min(1.2, you.pitch - dy)); };
  function lock() { if (touch || !playing || Q.has('nolock')) return; const c = $('cv'); try { const p = c.requestPointerLock && c.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* drag to look instead */ } }
  const locked = () => document.pointerLockElement === $('cv');
  function use() { if (box.open || !playing) return; const t = aimNow(); if (t) t.use(); }
  let handy = [], handyAt = 0;
  const reachable = () => { if (performance.now() - handyAt > 100) { handy = things(); handyAt = performance.now(); } return handy; };
  const aimNow = () => aim(locked() || touch || !mouse ? world.fwd : world.ray(mouse[0], mouse[1]));
  addEventListener('keydown', e => {
    if (e.code === 'Escape' && box.open) { e.preventDefault(); hide(); return; }
    if (box.open || !playing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^(Key[WASD]|Arrow|Shift|Space)/.test(e.code)) { keys.add(e.code); e.preventDefault(); }
    if (e.repeat) return;
    if (e.code === 'KeyE' || e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); use(); } else if (e.code === 'KeyQ') drop(); else if (e.code === 'KeyM') note(sound() ? 'Sound on.' : 'Sound off.', 1500);
  });
  addEventListener('keyup', e => keys.delete(e.code)); addEventListener('blur', () => keys.clear());
  /** How far the mouse went since the last event. A page gets one event for each picture, and WebKit (Safari, the Mac
      app) tells only the last bit of the way in it: half of it is lost with an ordinary mouse. The rest is in the list. */
  const went = e => { const l = e.getCoalescedEvents ? e.getCoalescedEvents() : []; return l.length > 1 ? [l.reduce((s, q) => s + q.movementX, 0), l.reduce((s, q) => s + q.movementY, 0)] : [e.movementX, e.movementY]; };
  $('cv').addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return; const [mx, my] = went(e); if (locked()) look(mx * 0.0023, my * 0.0023); else { mouse = [e.clientX / innerWidth, e.clientY / innerHeight]; if (drag) { drag.far += Math.abs(mx) + Math.abs(my); look(-mx * 0.004, -my * 0.004); } } });
  $('cv').addEventListener('mousedown', e => { if (!playing || touch || e.button) return; if (locked()) use(); else drag = { far: 0 }; });
  addEventListener('mouseup', () => { if (!drag) return; const d = drag; drag = null; if (d.far < 5 && playing && !box.open) { if (aimNow()) use(); else lock(); } });
  // a phone: the left half walks, the right half looks, a tap uses
  const fingers = new Map();
  $('cv').addEventListener('touchstart', e => { e.preventDefault(); if (!playing) return; for (const t of e.changedTouches) fingers.set(t.identifier, { x: t.clientX, y: t.clientY, x0: t.clientX, y0: t.clientY, walk: t.clientX < innerWidth * 0.42 && t.clientY > innerHeight * 0.4 }); }, { passive: false });
  $('cv').addEventListener('touchmove', e => { e.preventDefault(); for (const t of e.changedTouches) { const f = fingers.get(t.identifier); if (!f) continue; if (f.walk) { const dx = (t.clientX - f.x0) / 52, dy = (t.clientY - f.y0) / 52, n = Math.max(1, Math.hypot(dx, dy)); stick.x = dx / n; stick.y = dy / n; knob(); } else look(-(t.clientX - f.x) * 0.0062, -(t.clientY - f.y) * 0.0052); f.x = t.clientX; f.y = t.clientY; } }, { passive: false });
  const lift = e => { for (const t of e.changedTouches) { const f = fingers.get(t.identifier); fingers.delete(t.identifier); if (f && f.walk) { stick.x = stick.y = 0; knob(); } } };
  $('cv').addEventListener('touchend', lift); $('cv').addEventListener('touchcancel', lift);
  const knob = () => { const i = $('stick').firstElementChild; i.style.left = 36 + stick.x * 36 + 'px'; i.style.top = 36 + stick.y * 36 + 'px'; };
  $('act').addEventListener('click', use); $('put').addEventListener('click', drop);
  function begin() { playing = true; SND.enter(); $('start').hidden = true; $('cv').focus(); if (touch) { $('stick').hidden = false; } lock(); }
  if (matchMedia('(pointer: coarse)').matches) { touch = true; $('keys').textContent = 'The left thumb walks, the right one looks around. The round button uses what you look at.'; $('dot').hidden = false; }
  $('go').addEventListener('click', () => { round = false; begin(); });
  $('goround').addEventListener('click', () => { round = true; begin(); });

  // ------------------------------------------------------------------ your round: from one thing to the next, and then it is over
  let round = false, rounds = 0;
  function nextStop() {
    const c = S.asks[0] || S.needs[0], g = S.game; if (!g) return null;
    if (c && people.get(c.sid)) { const p = people.get(c.sid); return { x: p.x, z: p.z, text: p.s.label + ' wants a word' }; }
    if (downs().length) { const r = racks().find(k => k.items.some(i => i.state === 'down')); if (r && !(S.looked === S.racks.rev)) return { x: r.at.x, z: r.at.z, text: downs()[0].name + ' is down' }; }
    const u = unseen(); if (u.length && !hold) return { x: 0.6, z: 3.1, text: u.length === 1 ? `${jobName(u[0])}: ${u[0].who[0].label} ${RULES.errand(u[0])}` : `${u.length} cards on the wall need a look` };
    if (hold && hold.kind === 'done') return { x: 11, z: 13.2, text: 'stamp it at your desk' };
    const t = [...trays()].map(([k, l]) => ({ x: k === 'you' ? 11 : DESKS[k].x + 0.6, z: k === 'you' ? 13.2 : DESKS[k].z, n: l.length, k })).sort((a, b) => Math.hypot(a.x - you.x, a.z - you.z) - Math.hypot(b.x - you.x, b.z - you.z))[0];
    if (t) return { x: t.x, z: t.z, text: `${t.n} finished ${t.n === 1 ? 'folder' : 'folders'}` + (t.k === 'you' ? ' on your desk' : '') };
    if (!g.lights.water) { const i = [0, 1, 2].filter(k => !wet.has(k)).sort((a, b) => Math.hypot(PLANTS[a][0] - you.x, PLANTS[a][1] - you.z) - Math.hypot(PLANTS[b][0] - you.x, PLANTS[b][1] - you.z))[0]; return { x: PLANTS[i][0], z: PLANTS[i][1], text: 'the plants need water' }; }
    return null;
  }
  /** Cards that need a decision from you and that you haven't opened since: somebody stopped or left, or it is finished without a folder. */
  const unseen = () => errands().filter(e => (['back', 'left', 'failed'].includes(e.state) || (e.state === 'done' && !(e.done.post && S.full && S.full.cards.some(c => c.id === e.done.post)))) && S.read.get(e.id) !== e.state);
  function endRound() { round = false; SND.good(); confetti(you.x + Math.sin(you.yaw) * 1.6, 1.7, you.z - Math.cos(you.yaw) * 1.6); note('That was your round. Everybody was heard, everything is seen. The rest of the day is yours.', 7000); }

  // ------------------------------------------------------------------ names over heads, hints, and the thing in your hand
  const tags = new Map();
  function overlay() {
    const near = [];
    for (const p of people.values()) {
      const st = p.leaving ? 'idle' : stateOf(p), d = Math.hypot(p.x - you.x, p.z - you.z), w = p.words && p.words.until > now() ? p.words.text : '', at = world.spot(p.x, (p.sits ? 1.72 : 1.85) + (p.y || 0), p.z);
      let t = tags.get(p.sid);
      if (!at || at[0] < -0.2 || at[0] > 1.2 || (d > 9 && st !== 'need' && st !== 'asks' && !w)) { if (t) t.hidden = true; continue; }
      if (!t) { t = el('div', 'tag'); t.append(el('i'), el('span'), el('small')); $('tags').append(t); tags.set(p.sid, t); }
      t.hidden = false; const cls = 'tag ' + st + (d > 5.5 ? ' far' : ''); if (t.className !== cls) t.className = cls;
      if (t.children[1].textContent !== p.s.label) t.children[1].textContent = p.s.label;
      const extra = w || (p.line >= 0 && d > 4 ? 'waits at your desk' : st === 'asks' && d < 5.5 ? 'wants to ask you something' : st === 'need' && d < 5.5 ? 'needs you' : ''); if (t.children[2].textContent !== extra) t.children[2].textContent = extra; t.children[2].hidden = !extra;
      near.push([d, t, at]);
    }
    for (const [id, t] of tags) if (!people.has(id)) { t.remove(); tags.delete(id); }
    near.sort((a, b) => b[0] - a[0]).forEach(([, t, at], i) => { t.style.zIndex = i; t.style.transform = `translate(${Math.round(at[0] * innerWidth)}px,${Math.round(at[1] * innerHeight)}px) translate(-50%,-100%)`; });
    target = playing && !box.open ? aimNow() : null;
    $('dot').classList.toggle('on', !!target); $('dot').hidden = !playing || box.open || (!locked() && !touch && !!mouse);
    const h = $('hint'), text = target ? target.text : ''; if (h._t !== text) { h._t = text; h.textContent = ''; if (text) { if (!touch) h.append(el('kbd', '', 'E')); h.append(document.createTextNode(text)); } }
    if (touch) { $('act').hidden = !target; $('put').hidden = !hold || box.open; }
    const what = hold ? hold.kind === 'job' ? hold.job.id + ': ' + clip(hold.job.title, 60) : hold.kind === 'done' ? 'Finished: ' + clip(hold.card.text, 60) : NAMES[hold.kind] : ''; $('held').hidden = !what; $('held').textContent = what;
    const c = [...S.asks, ...S.needs]; let where = '', stop = null;
    if (round && playing && S.full) { stop = nextStop(); if (!stop && !hold && !box.open) endRound(); }
    if (c.length || stop) { const p = stop || people.get(c[0].sid); if (p) { const a = Math.atan2(p.x - you.x, -(p.z - you.z)) - you.yaw, k = Math.atan2(Math.sin(a), Math.cos(a)); where = Math.abs(k) < 0.5 ? '▲' : Math.abs(k) > 2.4 ? '▼' : k > 0 ? '▶' : '◀'; } }
    const ct = stop ? `${where} ${stop.text}` : c.length ? `${where} ${c.length === 1 ? '1 wants a word' : c.length + ' want a word'}` : ''; if ($('calls').textContent !== ct) $('calls').textContent = ct;
  }

  // ------------------------------------------------------------------ the picture
  function size() { const k = Q.has('px') ? +Q.get('px') : Math.max(2, Math.round(Math.min(innerWidth, innerHeight * 1.6) / 420)); $('cv').width = Math.max(160, Math.ceil(innerWidth / k)); $('cv').height = Math.max(120, Math.ceil(innerHeight / k)); }
  addEventListener('resize', size); size();
  let last = 0, skyAt = 0;
  function frame(ts) {
    const dt = Math.min(0.13, (ts - last) / 1000 || 0.016), t = ts / 1000; last = ts; drawn++; if (keys.size || stick.x || stick.y) stirred = now();
    if (ts - skyAt > 60000) { skyAt = ts; const h = hourNow(); if (Math.abs(h - hour) > 0.2) { hour = h; set('sky', sky(h)); dressed = ''; dress(); } }
    walk(dt); walkPeople(dt); prowl(dt); if (playing) murmur(dt);
    if (!playing && !CALM) you.yaw = Math.sin(t * 0.12) * 0.35;
    render(t); overlay();
    schedule();
  }
  /** What you hear without anybody doing something for you: keys around you, and the fans when you come near them. */
  function murmur(dt) {
    SND.listen(you.x, you.z, you.yaw); if (!SND.on) return;
    for (const p of people.values()) if (p.sits && !p.path.length && ['busy', 'shell'].includes(stateOf(p)) && !notices(p) && Math.random() < dt * 7) SND.key(p.x, p.z);
    const dx = Math.max(SR.x0 - you.x, 0), dz = Math.max(you.z - SR.z1, 0); SND.fans(S.racks.on ? 1 - Math.hypot(dx, dz) / 5 : 0);
  }
  function sound(to) { const on = SND.toggle(to); $('snd').textContent = on ? '🔊' : '🔇'; $('snd').title = (on ? 'Sound is on' : 'Sound is off') + ' (M)'; $('snd').setAttribute('aria-pressed', on); $('sndOn').checked = on; return on; }
  $('snd').addEventListener('click', () => sound()); $('sndOn').addEventListener('change', e => sound(e.target.checked)); sound(SND.on);
  // How often a picture is drawn: 60 a second at most, while you walk or look about; 30 while others walk or something
  // flies; about 8 when all is quiet, also with you standing there; none while the page is hidden. A key, a mouse
  // movement or a finger brings it back at once (stir). A page left open must not keep a computer busy.
  let stirred = 0, waiting = 0, asked = 0, drawn = 0;
  function schedule() {
    if (document.hidden) return;
    const mine = playing && !box.open && document.hasFocus() && now() - stirred < 1500;
    const others = bits.length || planes.length || party > now() || [...people.values()].some(p => p.path.length);
    const gap = mine ? 15 : others ? 31 : 125;
    waiting = setTimeout(() => { waiting = 0; asked = requestAnimationFrame(frame); }, Math.max(0, gap - (performance.now() - last) - 2));
  }
  function stir() { const late = now() - stirred > 1500; stirred = now(); if (late && waiting) { clearTimeout(waiting); waiting = 0; asked = requestAnimationFrame(frame); } }
  for (const k of ['keydown', 'mousemove', 'mousedown', 'touchstart', 'touchmove', 'wheel']) addEventListener(k, stir, { passive: true, capture: true });
  document.addEventListener('visibilitychange', () => { clearTimeout(waiting); cancelAnimationFrame(asked); waiting = 0; if (!document.hidden) { last = performance.now(); asked = requestAnimationFrame(frame); poll(); } });
  function prowl(dt) {
    if (cat.held) return;
    if (!cat.to && now() > cat.next && !CALM) { for (let i = 0; i < 8; i++) { const x = 1 + Math.random() * 16.5, z = [2.1, 5.1, 8.2, 11.4][Math.floor(Math.random() * 4)]; if (!blocked(x, z, 0.2)) { cat.to = [[cat.x > 9 ? 17.2 : 3.4, cat.z], [cat.x > 9 ? 17.2 : 3.4, z], [x, z]]; break; } } }
    if (cat.to) { const [x, z] = cat.to[0], dx = x - cat.x, dz = z - cat.z, d = Math.hypot(dx, dz), k = Math.min(1, dt * 1.1 / (d || 1)); if (d < 0.05) { cat.to.shift(); if (!cat.to.length) { cat.to = null; cat.next = now() + 8000 + Math.random() * 20000; } } else { cat.x += dx * k; cat.z += dz * k; cat.yaw = Math.atan2(dx, dz); } }
  }
  function render(t) {
    const night = hour < 6.5 || hour >= 19, dusk = !night && (hour < 8 || hour > 17), closed = S.game && S.game.closed && party < now();
    const amb = closed ? [0.3, 0.32, 0.46] : night ? [0.52, 0.49, 0.52] : dusk ? [0.86, 0.76, 0.68] : [0.98, 0.97, 0.93];
    const lights = [];
    if (night && !closed) for (const z of [3.1, 7.1, 11.1]) for (const x of [5.1, 10.1, 15.1]) lights.push([x, 2.7, z, 1.7, '#ffe2b0']);
    if (night && !closed) for (const z of [8.7, 11.3]) lights.push([23.7, 2.7, z, 1.7, '#ffe2b0']);
    for (const p of people.values()) { if (p.desk < 0 || p.path.length || p.meet >= 0) continue; const st = stateOf(p), d = DESKS[p.desk]; if (st === 'busy' || st === 'shell') lights.push([d.x - 0.4, 1.1, d.z - 0.5, night ? 0.9 : 0.35, '#9fd4ff']); else if ((st === 'need' || st === 'asks') && (CALM || t % 1.2 < 0.7)) lights.push([d.x - 0.5, 1.5, d.z, 0.9, st === 'need' ? '#ff4a38' : '#ffb000']); }
    if (S.racks.on) { const red = downs().length > 0; if (red) { if (CALM || t % 1.4 < 0.8) lights.push([23.7, 2.4, 3.1, 2.4, '#ff2a1a'], [19.4, 2.3, 2.95, 1.1, '#ff2a1a']); } for (const x of [21.8, 25.4]) lights.push([x, 2.3, 3.1, red ? 0.4 : 1.7, '#6fb0ff']); }
    if (party > now()) ['#ff4d6d', '#4db8ff', '#4dff7a', '#c77dff'].forEach((c, i) => lights.unshift([10 + Math.cos(t * 1.4 + i * 1.6) * 5, 1.5, 7 + Math.sin(t * 1.4 + i * 1.6) * 4, 2.2, c]));
    world.begin({ x: you.x, y: eyeY(), z: you.z, yaw: you.yaw, pitch: you.pitch }, innerWidth < innerHeight ? 1.45 : 1.15, amb, lights, [0.08, 0.07, 0.06]);
    for (const k of ['room', 'sky', 'leaves', 'goods', 'stuff']) world.draw(M[k]);
    for (const p of people.values()) { const pose = poseOf(p, t); world.draw(p.meshes[pose] || (p.meshes[pose] = world.mesh(person(p.sid, p.shirt || '#455a64', pose))), place(p.x, (p.y || 0) + (pose === 'sleep' && !CALM ? Math.sin(t * 1.3 + p.x) * 0.008 : 0), p.z, p.yaw)); }
    for (const p of people.values()) if (p.desk >= 0 && !p.leaving) (p.s.helpers || []).slice(0, 3).forEach((h, i) => {
      const k = 'helper' + i; if (!M[k]) set(k, person('helper' + i * 7, ['#8c92a8', '#a88c92', '#92a88c'][i], 'stand')); const d = DESKS[p.desk];
      world.draw(M[k], place(d.x + 1.15 + (i % 2) * 0.45, CALM ? 0 : Math.abs(Math.sin(t * 3 + i)) * 0.015, d.z - 0.75 + i * 0.28, -1.2, 0.62));
    });
    if (!cat.held) world.draw(cat.to ? M.cat : M.catsit, place(cat.x, cat.to && !CALM ? Math.abs(Math.sin(t * 9)) * 0.02 : 0, cat.z, cat.yaw));
    if (S.game && (S.game.owned || []).includes('kitten')) { const p = S.game.star && people.get(S.game.star.sid), d = p && p.desk >= 0 ? DESKS[p.desk] : null; world.draw(M.kitten, d ? place(d.x - 0.56, 1.25, d.z + 0.02, 0, 0.8) : place(18.9, 0.42, 11.6, -1.2)); }
    if (S.game && (S.game.owned || []).includes('vacuum') && M.mug) { const u = CALM ? 0.3 : (t * 0.06) % 2, x = 4 + (u < 1 ? u : 2 - u) * 12.5; if (!M.vac) set('vac', new Boxes().b(-0.2, 0.02, -0.2, 0.4, 0.09, 0.4, '#c8c8d2').b(-0.05, 0.11, -0.05, 0.1, 0.03, 0.1, '#4dff7a', 0, 1)); world.draw(M.vac, place(x, 0, 11.1)); }
    for (let i = planes.length - 1; i >= 0; i--) { const q = planes[i], u = (now() - q.t) / 1500; if (u >= 1 || !people.has(q.b.sid)) { planes.splice(i, 1); continue; } const x = q.a.x + (q.b.x - q.a.x) * u, z = q.a.z + (q.b.z - q.a.z) * u; world.draw(M.plane, place(x, 1.5 + Math.sin(u * Math.PI) * 0.8, z, Math.atan2(q.b.x - q.a.x, q.b.z - q.a.z), 1, (u - 0.5) * 0.7)); }
    for (let i = bits.length - 1; i >= 0; i--) { const b = bits[i]; b.vy -= 0.09; b.x += b.vx * 0.016; b.y += b.vy * 0.016; b.z += b.vz * 0.016; if (b.t < now() || b.y < 0) bits.splice(i, 1); else world.draw(M['bit' + b.c] || M['bit#ffffff'], place(b.x, b.y, b.z, b.x * 20)); }
    if (hold && !box.open) { const sway = CALM ? 0 : Math.sin(you.step * 5.2) * 0.012; const at = { job: [0.2, -0.27, -0.55, 0.25, 0.7], done: [0.2, -0.27, -0.55, 0.25, 0.7], mug: [0.24, -0.27, -0.5, 0.4, 0], can: [0.26, -0.34, -0.6, 0.15, 0], cat: [0.05, -0.42, -0.62, 2.7, 0] }[hold.kind]; world.hand(M[{ job: 'folder', done: 'green', mug: 'mug', can: 'can', cat: 'catsit' }[hold.kind]], place(at[0], at[1] + sway, at[2], at[3], 1, at[4])); }
  }

  fetch('/api/config').then(r => r.json()).then(c => { S.owner = c.owner || 'boss'; if (c.owner) document.querySelector('#start b').textContent = 'Good to see you, ' + c.owner + '.'; }).catch(() => {});
  // Test hooks, and handy in the console.
  window.floor = { S, SND, shoulder, errands, card, you, people, racks, loadRacks, drawn: () => drawn, fresh() { handyAt = 0; }, happen, stop: nextStop, onRound: () => round, meeting, chairs: CHAIRS, begin, use, drop, things, hide, holding: () => hold, target: () => target && target.text, stand(x, z, yaw = 0, pitch = 0) { Object.assign(you, { x, z, yaw, pitch }); }, face(x, y, z) { you.yaw = Math.atan2(x - you.x, -(z - you.z)); you.pitch = Math.atan2(y - 1.62, Math.hypot(x - you.x, z - you.z)); }, blocked };
  poll(); requestAnimationFrame(frame);
})();
