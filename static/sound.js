/* The sounds of the walk-in office (floor.js), all made in code: steps, keys, the phone, voices, the server room.
   Quiet, and only while you are in the room with the page in front. What is far is quiet, what is to your left comes
   from the left. M turns it off and on, and the choice is kept. */
(function () {
  'use strict';
  let ctx = null, out = null, noise = null, hum = null, inside = false, on = true;
  try { on = localStorage.getItem('plFloor.sound') !== '0'; } catch (e) { /* private mode */ }
  const ear = { x: 0, z: 0, yaw: 0 }, played = {};
  function open() {
    if (ctx) return ctx;
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return null;
    try { ctx = new C(); } catch (e) { return null; }
    out = ctx.createGain(); out.gain.value = 0.5; const soft = ctx.createDynamicsCompressor(); out.connect(soft).connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }
  const awake = () => on && inside && ctx && ctx.state === 'running' && !document.hidden && document.hasFocus();
  /** A place in the room as somewhere to connect a sound to, or null when nobody would hear it. */
  function from(name, x, z, range) {
    if (!awake()) return null;
    const dx = x - ear.x, dz = z - ear.z, d = Math.hypot(dx, dz), near = Math.max(0, 1 - d / range); if (near <= 0) return null;
    played[name] = (played[name] || 0) + 1;
    const g = ctx.createGain(); g.gain.value = near * near;
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.sin(Math.atan2(dx, -dz) - ear.yaw) * Math.min(1, d / 1.5) * 0.8; g.connect(p).connect(out); } else g.connect(out);
    return g;
  }
  function tone(to, f, at, long, vol, type = 'square', f2 = 0) {
    const o = ctx.createOscillator(), v = ctx.createGain(), t = ctx.currentTime + at; o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + long);
    v.gain.setValueAtTime(0.0001, t); v.gain.linearRampToValueAtTime(vol, t + 0.006); v.gain.exponentialRampToValueAtTime(0.0001, t + long); o.connect(v).connect(to); o.start(t); o.stop(t + long + 0.02);
  }
  function hiss(to, f, at, long, vol, q = 0.8, f2 = 0) {
    const s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), v = ctx.createGain(), t = ctx.currentTime + at; s.buffer = noise; b.type = 'bandpass'; b.Q.value = q; b.frequency.setValueAtTime(f, t); if (f2) b.frequency.exponentialRampToValueAtTime(f2, t + long);
    v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.0001, t + long); s.connect(b).connect(v).connect(to); s.start(t, Math.random() * 0.8, long + 0.02);
  }
  const here = name => from(name, ear.x, ear.z, 1);
  const S = {
    get on() { return on; }, played,
    /** Call it from a click: a browser lets sound start only then. */
    enter() { inside = true; if (on && open()) ctx.resume().catch(() => {}); },
    toggle(to = !on) { on = to; try { localStorage.setItem('plFloor.sound', on ? '1' : '0'); } catch (e) { /* fine */ } if (on) { if (inside) S.enter(); } else { quiet(); if (ctx) ctx.suspend().catch(() => {}); } return on; },
    listen(x, z, yaw) { ear.x = x; ear.z = z; ear.yaw = yaw; },
    step(x, z, hard) { const n = from('step', x, z, 6); if (n) { hiss(n, hard ? 1100 : 320, 0, 0.08, hard ? 0.5 : 0.75); if (hard) tone(n, 150, 0, 0.06, 0.14, 'triangle'); } },
    key(x, z) { const n = from('key', x, z, 6.5); if (n) hiss(n, 2200 + Math.random() * 1600, 0, 0.022, 0.32, 1.6); },
    /** The phone on your desk: two rings. You hear it everywhere. */
    ring(x, z) { const n = from('ring', x, z, 34); if (n) for (const a of [0, 0.62]) for (let i = 0; i < 9; i++) tone(n, i % 2 ? 1320 : 1060, a + i * 0.042, 0.05, 0.13); },
    /** A voice without words: one blip per word, everybody in their own pitch. */
    voice(x, z, who, text) { const n = from('voice', x, z, 7.5); if (!n) return; const f = 150 + who % 170, k = Math.min(11, String(text || '').split(/\s+/).length); for (let i = 0; i < k; i++) tone(n, f * (1 + ((who >> (i % 13)) % 5) * 0.06) * (/\?\s*$/.test(text) && i === k - 1 ? 1.35 : 1), i * 0.085, 0.07, 0.17, 'triangle'); },
    paper(x = ear.x, z = ear.z) { const n = from('paper', x, z, 9); if (n) { hiss(n, 2600, 0, 0.12, 0.3, 0.7, 5200); hiss(n, 3800, 0.09, 0.09, 0.16); } },
    door(x, z) { const n = from('door', x, z, 14); if (n) { tone(n, 120, 0, 0.13, 0.4, 'sine', 60); hiss(n, 500, 0, 0.1, 0.35); hiss(n, 1700, 0.3, 0.05, 0.25); } },
    stamp() { const n = here('stamp'); if (n) { tone(n, 150, 0, 0.12, 0.6, 'sine', 48); hiss(n, 700, 0, 0.07, 0.5); tone(n, 880, 0.16, 0.09, 0.1); tone(n, 1175, 0.25, 0.16, 0.1); } },
    cup() { const n = here('cup'); if (n) { tone(n, 2350, 0, 0.16, 0.1, 'sine'); tone(n, 3130, 0.05, 0.12, 0.07, 'sine'); } },
    water() { const n = here('water'); if (n) for (let i = 0; i < 7; i++) { hiss(n, 900 + Math.random() * 900, i * 0.07, 0.12, 0.2, 2); tone(n, 500 + Math.random() * 500, i * 0.07, 0.05, 0.05, 'sine', 1100); } },
    cat(x = ear.x, z = ear.z) { const n = from('cat', x, z, 8); if (n) { tone(n, 620, 0, 0.16, 0.12, 'sawtooth', 860); tone(n, 860, 0.15, 0.3, 0.12, 'sawtooth', 500); } },
    good() { const n = here('good'); if (n) [523, 659, 784, 1047].forEach((f, i) => tone(n, f, i * 0.09, 0.2, 0.09)); },
    light() { const n = here('light'); if (n) { hiss(n, 1900, 0, 0.03, 0.6, 1.5); tone(n, 220, 0, 0.05, 0.2); } },
    /** Something went down: twice two low tones from the server room, once, not until somebody looks. */
    alarm(x, z) { const n = from('alarm', x, z, 40); if (n) for (const a of [0, 0.7]) { tone(n, 620, a, 0.24, 0.45, 'triangle'); tone(n, 466, a + 0.26, 0.3, 0.45, 'triangle'); } },
    tune() { const n = here('tune'); if (!n) return false; [[0, 392], [1, 523], [2, 659], [3, 784], [5, 659], [6, 784], [8, 1047]].forEach(([k, f]) => tone(n, f, 0.05 + k * 0.13, 0.18, 0.12)); return true; },
    /** The fans of the server room, as loud as you are near (0 to 1). They cost a little, so they stop when you leave. */
    fans(near) {
      if (!awake() || near <= 0.02) return quiet();
      if (!hum) { const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), o = ctx.createOscillator(), og = ctx.createGain(); s.buffer = noise; s.loop = true; f.type = 'lowpass'; f.frequency.value = 420; g.gain.value = 0; o.frequency.value = 98; og.gain.value = 0.16; s.connect(f).connect(g); o.connect(og).connect(g); g.connect(out); s.start(); o.start(); hum = { s, o, g }; played.fans = (played.fans || 0) + 1; }
      hum.g.gain.setTargetAtTime(near * 0.2, ctx.currentTime, 0.15);
    },
    /** For a check: how loud it is right now, and whether the fans run. */
    async loud(ms = 300) { if (!ctx) return 0; const a = ctx.createAnalyser(); a.fftSize = 2048; out.connect(a); const d = new Float32Array(2048); let top = 0; for (const end = Date.now() + ms; Date.now() < end;) { await new Promise(r => setTimeout(r, 15)); a.getFloatTimeDomainData(d); for (const v of d) top = Math.max(top, Math.abs(v)); } out.disconnect(a); return top; },
    humming: () => !!hum,
  };
  function quiet() { if (!hum) return; try { hum.s.stop(); hum.o.stop(); hum.g.disconnect(); } catch (e) { /* gone already */ } hum = null; }
  // Out of sight or out of focus the room is silent, and the sound engine rests.
  const rest = () => { if (!ctx || !inside) return; if (on && !document.hidden && document.hasFocus()) ctx.resume().catch(() => {}); else { quiet(); ctx.suspend().catch(() => {}); } };
  document.addEventListener('visibilitychange', rest); addEventListener('blur', () => setTimeout(rest, 0)); addEventListener('focus', rest);
  window.partySound = S;
})();
