'use strict';
// Party Line front end. All message text goes into the page with textContent, never as HTML.
(function () {
  const TOKEN = document.querySelector('meta[name="party-token"]').content;
  const $ = id => document.getElementById(id);
  const room = $('room'), sessEl = $('sessions'), textEl = $('text'), sendBtn = $('send');
  const appEl = document.querySelector('.app');
  const narrow = window.matchMedia('(max-width:760px)');   // phone layout: Log / Sessions tabs

  // The room's owner (GET /api/config). The server labels the owner's own messages with an internal
  // name and no session id; show the configured owner instead. Until config loads, or if it can't: "You".
  let OWNER = 'You';
  const CFG = { version: '', loaded: false };
  let ownerSeen = null;   // the label this server puts on them (learned from the owner's own messages)
  function isOwnerLabel(label, sid) { return !sid && !!label && (label === OWNER || label === ownerSeen); }
  function shownName(label, sid) { return isOwnerLabel(label, sid) ? OWNER : label; }

  const S = {
    rev: 0,
    events: new Map(),
    sessions: [],
    needs: [],
    stats: {},
    selected: new Set(JSON.parse(localStorage.getItem('pl.sel') || '[]')), // session ids
    focus: null,                       // session id
    show: Object.assign({ peer: true, mine: true, posts: true, joins: true }, JSON.parse(localStorage.getItem('pl.show') || '{}')),
    expanded: new Set(),
    seen: new Set(),
    unread: 0,
    lastOk: 0,
    failSince: 0,                      // when polls began failing (0 while they work)
    boot: '', version: '', newVersion: '', resyncAt: 0,   // the server's run and version (see tick)
    sending: false,
    first: true,
  };

  // ---------------------------------------------------------------- helpers
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  // Distinct dark colours that all read on white and on the yellow "mine" background.
  const PALETTE = ['#b3001b', '#087a2a', '#1f4fa3', '#8a4b00', '#7b1fa2', '#00727a', '#a1196d',
    '#5e6600', '#4b3aa8', '#006d8f', '#6d4c41', '#455a64']; // neighbours differ in hue, so probing keeps contrast
  function fnv(s) {
    let h = 0x811c9dc5;
    for (const c of s || '') { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
    return h;
  }
  const liveColor = new Map();   // live sessions: unique colours, each kept near its hash slot
  function assignColors(sessions) {
    liveColor.clear();
    const used = new Set();
    const names = [...new Set(sessions.map(s => s.label.replace(/ \[\d+\]$/, '')))].sort();
    for (const n of names) {
      let i = fnv(n) % PALETTE.length;
      for (let k = 0; k < PALETTE.length && used.has(i); k++) i = (i + 1) % PALETTE.length;
      used.add(i);
      liveColor.set(n, PALETTE[i]);
    }
  }
  function colorFor(label) {
    if (label === OWNER || (ownerSeen && label === ownerSeen)) return '#000080';
    const n = label.replace(/ \[\d+\]$/, '');
    return liveColor.get(n) || PALETTE[fnv(n) % PALETTE.length];
  }
  function fmtTime(ms) {
    return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  function fmtDay(ms) {
    return new Date(ms).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
  }
  function agoText(ms) {
    const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
    return m < 1 ? 'just now' : m < 60 ? m + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + 'd ago';
  }
  function base(p) { return (p || '').split('/').filter(Boolean).pop() || p; }
  function saveSel() { localStorage.setItem('pl.sel', JSON.stringify([...S.selected])); }
  function liveBySid(sid) { return S.sessions.find(s => s.sid === sid); }

  function whoEl(part) {
    const w = el('span', 'who', shownName(part.label, part.sid));
    w.style.color = isOwnerLabel(part.label, part.sid) ? '#000080' : colorFor(part.label);
    if (part.sid) {
      w.title = 'Show only this session';
      w.addEventListener('click', () => setFocus(part.sid));
    } else {
      w.style.cursor = 'default';
    }
    return w;
  }

  // Pictures put in the room with `party-line shot` travel as /shots/<name>.png in a message's text.
  const SHOT_RE = /\/shots\/([A-Za-z0-9][A-Za-z0-9._-]{0,80}\.png)/g;
  function shotStrip(text) {
    const names = [...new Set([...text.matchAll(SHOT_RE)].map(m => m[1]))].slice(0, 12);
    if (!names.length) return null;
    const box = el('div', 'shots');
    for (const n of names) {
      const a = el('a');
      a.href = '/shots/' + n;
      a.target = '_blank';
      a.rel = 'noopener';
      a.title = 'Open ' + n + ' full size';
      const img = el('img');
      img.src = '/shots/' + n;
      img.alt = 'Picture: ' + n.replace(/\.png$/, '').replace(/[-_]+/g, ' ');
      img.loading = 'lazy';
      a.appendChild(img);
      box.appendChild(a);
    }
    return box;
  }

  function textBlock(parent, id, text) {
    const t = el('div', 'txt', text);
    parent.appendChild(t);
    const pics = shotStrip(text);
    if (pics) parent.appendChild(pics);
    const long = text.length > 600 || text.split('\n').length > 6;
    if (long && !S.expanded.has(id)) {
      t.classList.add('clamp');
      const b = el('button', 'b out sm more', 'More…');
      b.addEventListener('click', () => { S.expanded.add(id); render(); });
      parent.appendChild(b);
    } else if (long) {
      const b = el('button', 'b out sm more', 'Less');
      b.addEventListener('click', () => { S.expanded.delete(id); render(); });
      parent.appendChild(b);
    }
  }

  const STATUS_TEXT = { sent: 'sent', held: 'waiting for your OK', queued: 'in its inbox', read: 'read', replied: 'replied', failed: 'not delivered' };
  const HELD_TIP = "This session bypasses permission prompts, so Claude Code holds messages that don't come from another Claude session until you approve them in that session's terminal. Help explains the setting that changes this.";

  // ---------------------------------------------------------------- room rendering
  function involves(ev, sid) {
    if (ev.from && ev.from.sid === sid) return true;
    return (ev.to || []).some(t => t.sid === sid);
  }

  function visibleEvents() {
    const all = [...S.events.values()];
    const replies = new Map();
    const nested = ev => (ev.kind === 'reply' || ev.kind === 'peer' || (ev.kind === 'post' && ev.type === 'answer')) && ev.re && S.events.has(ev.re);
    for (const ev of all) {
      if (nested(ev)) {
        if (!replies.has(ev.re)) replies.set(ev.re, []);
        replies.get(ev.re).push(ev);
      }
    }
    const top = all.filter(ev => {
      if (nested(ev)) return false;
      if (ev.kind === 'peer' && ev.toTaylor) { if (!S.show.mine) return false; }
      else if (ev.kind === 'peer' && !S.show.peer) return false;
      if (ev.kind === 'post' && (ev.type === 'join' || ev.type === 'leave') && !S.show.joins) return false;
      if (ev.kind === 'post' && ev.type !== 'join' && ev.type !== 'leave' && !S.show.posts) return false;
      if ((ev.kind === 'taylor' || ev.kind === 'reply') && !S.show.mine) return false;
      if (S.focus && !involves(ev, S.focus)) return false;
      return true;
    });
    top.sort((a, b) => (a.ts - b.ts) || a.id.localeCompare(b.id));
    return { top, replies };
  }

  const POST_VERB = { checkin: 'checked in', say: 'says', help: 'is asking for help', answer: 'answered', join: 'joined', leave: 'left',
    claim: 'claimed', release: 'released', touch: 'touched' };
  const POST_ICON = { checkin: '📋', say: '💬', help: '🆘', answer: '↳', claim: '🔒', release: '🔓', touch: '⚠️' };

  function nestedEl(r) {
    const rb = el('div', 'reply');
    const rh = el('div', 'hdr');
    rh.appendChild(el('span', 'arrow', '↳'));
    rh.appendChild(whoEl(r.from));
    if (r.kind === 'peer') {
      rh.appendChild(el('span', 'arrow', r.toTaylor ? 'replied by message' : 'answered by message'));
    } else if (r.kind === 'post') {
      rh.appendChild(el('span', 'arrow', 'answered'));
      if (r.delivered === false) rh.appendChild(Object.assign(el('span', 'chip failed', 'asker gone'), { title: 'The asking session had left; the answer is only in the room' }));
    } else if (r.done) {
      rh.appendChild(el('span', 'arrow', 'replied'));
    } else {
      rh.appendChild(el('span', 'arrow typing', r.text ? 'is still working' : 'is reading'));
    }
    if (r.ts) rh.appendChild(el('time', null, fmtTime(r.ts)));
    rb.appendChild(rh);
    if (r.text) textBlock(rb, r.id, r.text);
    return rb;
  }

  function postEl(ev, replies) {
    const t = ev.type;
    if (t === 'join' || t === 'leave') {
      const line = el('div', 'msg sys');
      const h = el('div', 'hdr');
      h.appendChild(el('time', null, fmtTime(ev.ts)));
      h.appendChild(el('span', null, t === 'join' ? '→' : '←'));
      h.appendChild(whoEl(ev.from));
      h.appendChild(el('span', null, POST_VERB[t] + (t === 'join' && ev.cwd ? ' in ' + base(ev.cwd) : '') + (t === 'join' && ev.text === 'resume' ? ' (resumed)' : '')));
      line.appendChild(h);
      return line;
    }
    const box = el('div', 'msg post ' + t);
    box.dataset.id = ev.id;
    const h = el('div', 'hdr');
    h.appendChild(el('time', null, fmtTime(ev.ts)));
    h.appendChild(el('span', 'icon-s', POST_ICON[t] || '•'));
    h.appendChild(whoEl(ev.from));
    h.appendChild(el('span', 'arrow', POST_VERB[t] || t));
    if (t === 'claim' || t === 'release' || t === 'touch') h.appendChild(el('b', 'sysname', ev.system || '?'));
    if (t === 'claim') {
      h.appendChild(el('span', 'arrow', `for ${ev.minutes}m`));
      if (ev.until) h.appendChild(Object.assign(el('span', 'chip ' + (ev.until > Date.now() ? 'queued' : 'sent'), (ev.until > Date.now() ? 'until ' : 'ended ') + fmtTime(ev.until)), { title: 'Claims end on release, at this time, or when the session ends' }));
      if (ev.took) h.appendChild(el('span', 'chip failed', 'took it over from ' + ev.took));
    }
    if (t === 'touch') h.appendChild(el('span', 'arrow', `claimed by ${ev.holder || '?'}`));
    if (t === 'help') {
      h.appendChild(Object.assign(el('span', 'chip ' + (ev.pushed ? 'queued' : 'sent'), ev.pushed ? `pinged ${ev.pushed}` : 'room only'), { title: ev.pushed ? 'Pushed to the sessions that accept Party Line messages' : 'Not pushed (cooldown, or no session that accepts Party Line messages)' }));
      if (ev.held_by && ev.held_by.length) h.appendChild(Object.assign(el('span', 'chip held', `held by ${ev.held_by.length}`), { title: 'Waiting for your OK in: ' + ev.held_by.join(', ') }));
      const n = ev.answers || 0;
      h.appendChild(el('span', 'chip ' + (n ? 'replied' : 'failed'), n ? `${n} answer${n === 1 ? '' : 's'}` : 'no answers yet'));
      h.appendChild(Object.assign(el('span', 'small', '#' + ev.id.slice(2)), { title: 'Agents answer with: party-line answer ' + ev.id.slice(2) + ' "..."' }));
    }
    box.appendChild(h);
    textBlock(box, ev.id, ev.text || '');
    for (const r of (replies.get(ev.id) || []).sort((a, b) => a.ts - b.ts)) box.appendChild(nestedEl(r));
    return box;
  }

  function msgEl(ev, replies) {
    if (ev.kind === 'post') return postEl(ev, replies);
    const box = el('div', 'msg');
    box.dataset.id = ev.id;
    if (ev.kind === 'taylor') box.classList.add('mine');
    if (ev.kind === 'peer' && !ev.local) box.classList.add('out');
    if (ev.kind === 'peer' && ev.toTaylor) box.classList.add('tome');
    const h = el('div', 'hdr');
    h.appendChild(el('time', null, fmtTime(ev.ts)));
    h.appendChild(whoEl(ev.from));
    h.appendChild(el('span', 'arrow', '→'));
    (ev.to || []).forEach((t, i) => {
      if (i) h.appendChild(el('span', 'arrow', ','));
      h.appendChild(whoEl(t));
      if (ev.kind === 'taylor') {
        const c = el('span', 'chip ' + (t.status || 'sent'), STATUS_TEXT[t.status] || t.status);
        if (t.error) c.title = t.error;
        else if (t.status === 'held') c.title = HELD_TIP;
        else if (t.via === 'relay') c.title = 'Carried by the Party Line relay, so it can SendMessage back to you';
        else if (t.via === 'direct') c.title = 'Sent straight to its inbox (the relay was not available), so it can only answer in its own session';
        h.appendChild(c);
      }
    });
    if (ev.kind === 'peer') {
      if (!ev.local) h.appendChild(Object.assign(el('span', 'chip ext', 'not on this Mac'), { title: 'Sent to a session or subagent this Mac has no transcript for' }));
      else if (ev.read) h.appendChild(el('span', 'chip read', 'read'));
      else if (ev.delivered) h.appendChild(el('span', 'chip queued', 'in its inbox'));
    }
    if (ev.kind === 'reply') h.appendChild(el('span', 'chip replied', 'answering you'));
    box.appendChild(h);
    if (ev.subject) box.appendChild(el('div', 'subj', ev.subject));
    textBlock(box, ev.id, ev.text || '');
    for (const r of (replies.get(ev.id) || []).sort((a, b) => a.ts - b.ts)) box.appendChild(nestedEl(r));
    return box;
  }

  function render() {
    const atBottom = room.scrollHeight - room.scrollTop - room.clientHeight < 40;
    const prevTop = room.scrollTop;
    const { top, replies } = visibleEvents();
    const frag = document.createDocumentFragment();
    let day = '';
    for (const ev of top) {
      const d = fmtDay(ev.ts);
      if (d !== day) {
        day = d;
        const sep = el('div', 'day');
        sep.appendChild(el('span', null, d));
        frag.appendChild(sep);
      }
      frag.appendChild(msgEl(ev, replies));
    }
    room.replaceChildren(frag);
    if (!top.length) {
      if (S.focus) room.appendChild(el('div', 'empty', 'No messages to or from this session in the last few days.'));
      else room.appendChild(emptyRoom());
    }
    if (atBottom || S.first) {
      room.scrollTop = room.scrollHeight;
      // The session list renders right after and can resize the room (phone layout): pin again once laid out.
      requestAnimationFrame(() => { room.scrollTop = room.scrollHeight; });
    } else room.scrollTop = prevTop;
    S.first = false;

    $('focusbar').hidden = !S.focus;
    if (S.focus) {
      const s = liveBySid(S.focus);
      let label = s ? s.label : null;
      if (!label) {
        for (const ev of S.events.values()) {
          const p = [ev.from, ...(ev.to || [])].find(x => x && x.sid === S.focus);
          if (p) { label = p.label; break; }
        }
      }
      $('focusname').textContent = label || S.focus.slice(0, 8);
    }
    document.querySelectorAll('[data-check]').forEach(c => {
      c.style.visibility = S.show[c.dataset.check] ? 'visible' : 'hidden';
    });
  }

  // First run and quiet days: say what this room is and how to get sessions into it.
  function emptyRoom() {
    const box = el('div', 'empty howto');
    if (!S.sessions.length) {
      box.appendChild(el('b', null, 'Welcome to Party Line.'));
      box.appendChild(el('p', null, 'This room shows what the Claude Code sessions on this Mac say to each other, and lets you message them.'));
      box.appendChild(el('p', null, 'To start, open Terminal and run claude. Every Claude Code session joins the line by itself and shows up in the session list within a few seconds.'));
    } else {
      box.appendChild(el('b', null, 'No messages yet.'));
      box.appendChild(el('p', null, 'Messages between sessions, check-ins and help requests show up here as they happen.'));
      box.appendChild(el('p', null, narrow.matches ? 'Tap Sessions, tick a session, and say hi.' : 'Tick a session in the list on the right and say hi.'));
    }
    return box;
  }

  // ---------------------------------------------------------------- sessions + composer
  const LED = { idle: 'ok', busy: 'due-soon', waiting: 'overdue' };
  const STATUS_WORD = { waiting: 'waiting on you' };

  function renderSessions() {
    const live = new Set(S.sessions.map(s => s.sid));
    for (const sid of [...S.selected]) if (!live.has(sid)) S.selected.delete(sid);
    saveSel();
    const frag = document.createDocumentFragment();
    for (const s of S.sessions) {
      const row = el('div', 'srow');
      if (S.focus === s.sid) row.classList.add('focus');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = S.selected.has(s.sid);
      cb.disabled = !s.sendable;
      cb.setAttribute('aria-label', 'Message ' + s.label);
      cb.title = s.sendable ? 'Include in your next message' : 'This session has no inbox (messaging is off there)';
      cb.addEventListener('change', () => {
        cb.checked ? S.selected.add(s.sid) : S.selected.delete(s.sid);
        saveSel(); updateTo();
      });
      row.appendChild(cb);
      const info = el('div');
      const led = el('span', 'led ' + (LED[s.status] || 'grey'));
      led.title = s.status;
      const nm = el('span', 'nm', s.label);
      nm.style.color = S.focus === s.sid ? '#fff' : colorFor(s.label);
      nm.style.cursor = 'pointer';
      nm.title = 'Show only this session';
      nm.addEventListener('click', () => { setFocus(S.focus === s.sid ? null : s.sid); if (narrow.matches) setTab('log'); });
      info.appendChild(led);
      info.appendChild(nm);
      info.appendChild(el('span', 'small meta', [STATUS_WORD[s.status] || s.status, base(s.cwd), s.kind === 'bg' ? 'background' : ''].filter(Boolean).join(' · ')));
      for (const c of s.claims || []) {
        const k = el('span', 'claimrow', `🔒 ${c.system} until ${fmtTime(c.until)}`);
        if (c.why) k.appendChild(el('span', 'small', ' · ' + c.why));
        k.title = 'Claimed: other sessions are warned off until it is released or expires';
        info.appendChild(k);
      }
      if (s.holds) info.appendChild(Object.assign(el('span', 'holds', 'bypass mode: your messages wait for your OK in its terminal'), { title: HELD_TIP }));
      if (s.checkin) {
        const c = el('span', 'checkin', '📋 ' + s.checkin.text);
        c.title = 'Checked in ' + new Date(s.checkin.ts).toLocaleString();
        c.appendChild(el('span', 'small', ' · ' + agoText(s.checkin.ts)));
        info.appendChild(c);
      } else {
        info.appendChild(el('span', 'checkin none', 'hasn’t checked in'));
      }
      row.appendChild(info);
      frag.appendChild(row);
    }
    sessEl.replaceChildren(frag);
    if (!S.sessions.length) {
      const how = el('div', 'empty howto');
      how.appendChild(el('b', null, 'Nobody is on the line yet.'));
      how.appendChild(el('p', null, 'Open Terminal and run claude. Each Claude Code session on this Mac joins automatically and appears here.'));
      how.appendChild(el('p', 'small', 'Cloud and Remote Control sessions have no inbox on this Mac, so they are not listed.'));
      sessEl.appendChild(how);
    }
    $('legend').textContent = `On the line (${S.sessions.length})`;
    $('tabsess').textContent = `Sessions (${S.sessions.length})`;
    updateTo();
  }

  // ---------------------------------------------------------------- needs you
  function needLine(n) {
    const d = n.detail;
    if (d && d.kind === 'question') return '❓ ' + d.text + (d.options && d.options.length ? '  (' + d.options.join(' / ') + ')' : '');
    if (d && d.kind === 'permission') return '🔐 ' + (d.tool === 'Bash' ? 'wants to run: ' : `wants to use ${d.tool}: `) + d.text + (d.more ? `  (+${d.more} more)` : '');
    if (d && d.kind === 'plan') return '📝 ' + d.text;
    if (d && d.kind === 'held') return '✉️ A message is held for your review: ' + d.text;
    return n.notice ? '⏳ ' + n.notice : '⏳ Waiting for you in its terminal.';
  }

  function renderNeeds() {
    const box = $('needs');
    const list = S.needs || [];
    box.hidden = !list.length;
    box.replaceChildren();
    // Phones: the banner lives on the Log tab and the status bar's count is hidden, so the tab carries it.
    $('tablog').textContent = list.length ? `Log (⚠ ${list.length})` : 'Log';
    if (!list.length) return;
    const h = el('div', 'needhdr');
    h.appendChild(el('b', null, `⚠ Needs you (${list.length})`));
    h.appendChild(el('span', 'small', 'Answer in its terminal, or open it in the Claude app.'));
    box.appendChild(h);
    for (const n of list) {
      const row = el('div', 'needrow');
      const top = el('div', 'hdr');
      top.appendChild(el('span', 'led overdue'));
      top.appendChild(whoEl({ label: n.label, sid: n.sid }));
      top.appendChild(el('span', 'arrow', 'waiting ' + agoText(n.since).replace(' ago', '').replace('just now', 'just now')));
      const acts = el('span', 'needacts');
      if (n.link) {
        const a = el('a', 'b out sm', 'Open in Claude ↗');
        a.href = n.link; a.target = '_blank'; a.rel = 'noopener noreferrer';
        a.title = 'Remote Control: answer it from the Claude app or claude.ai';
        acts.appendChild(a);
      }
      if (n.sendable) {
        const m = el('button', 'b out sm', 'Message');
        m.title = 'Address your next message to this session only';
        m.addEventListener('click', () => { S.selected = new Set([n.sid]); saveSel(); renderSessions(); textEl.focus(); });
        acts.appendChild(m);
      }
      top.appendChild(acts);
      row.appendChild(top);
      row.appendChild(el('div', 'needwhy', needLine(n)));
      box.appendChild(row);
    }
  }

  function setTitle() {
    const w = (S.needs || []).length;
    document.title = (w ? '⚠ ' : '') + (S.unread ? `(${S.unread}) ` : '') + 'Party Line';
  }

  // ---------------------------------------------------------------- find + digest
  async function find(q, days) {
    q = (q || '').trim();
    if (!q) return;
    try {
      const r = await fetch(`/api/search?q=${encodeURIComponent(q)}&days=${days}`, { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
      const wrap = el('div', 'results');
      if (!j.hits.length) wrap.appendChild(el('div', 'empty', 'Nothing matches.'));
      for (const h of j.hits) {
        const row = el('div', 'hit');
        const hd = el('div', 'hdr');
        hd.appendChild(el('time', null, new Date(h.ts).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })));
        const w = el('b', null, shownName(h.from)); w.style.color = colorFor(h.from); hd.appendChild(w);
        if (h.to && h.to.length) hd.appendChild(el('span', 'arrow', '→ ' + h.to.map(x => shownName(x)).join(', ')));
        if (h.type) hd.appendChild(el('span', 'chip sent', (POST_VERB[h.type] || h.type) + (h.system ? ' ' + h.system : '')));
        row.appendChild(hd);
        row.appendChild(el('div', 'txt', h.text));
        if (S.events.has(h.id)) {
          row.classList.add('go');
          row.title = 'Show it in the room';
          row.addEventListener('click', () => { $('modal').style.display = 'none'; setTab('log'); jumpTo(h.id); });
        }
        wrap.appendChild(row);
      }
      modal(`“${q}”: ${j.hits.length}${j.hits.length === 100 ? '+' : ''} match${j.hits.length === 1 ? '' : 'es'}`, wrap, '🔎');
    } catch (e) {
      modal('Search failed', String(e.message || e), '❌');
    }
  }

  function jumpTo(id) {
    S.focus = null;
    const ev = S.events.get(id);
    if (ev && ev.kind === 'post' && !S.show.posts) { S.show.posts = true; localStorage.setItem('pl.show', JSON.stringify(S.show)); }
    if (ev && ev.kind === 'peer' && !S.show.peer) { S.show.peer = true; localStorage.setItem('pl.show', JSON.stringify(S.show)); }
    if (ev && (ev.kind === 'taylor' || ev.kind === 'reply') && !S.show.mine) { S.show.mine = true; localStorage.setItem('pl.show', JSON.stringify(S.show)); }
    render(); renderSessions();
    const target = room.querySelector(`[data-id="${CSS.escape(id)}"]`) || (ev && ev.re && room.querySelector(`[data-id="${CSS.escape(ev.re)}"]`));
    if (target) { target.scrollIntoView({ block: 'center' }); target.classList.remove('flash'); void target.offsetWidth; target.classList.add('flash'); }
  }

  function dayStr(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  async function digest(day) {
    try {
      const r = await fetch('/api/digest?day=' + day, { cache: 'no-store' });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
      const wrap = el('div');
      wrap.appendChild(el('div', 'txt digest', j.text));
      const nav = el('div', 'row');
      const d = new Date(day + 'T12:00:00');
      const prev = el('button', 'b out sm', '◀ Day before');
      prev.addEventListener('click', () => { d.setDate(d.getDate() - 1); digest(dayStr(d)); });
      nav.appendChild(prev);
      if (day < dayStr(new Date())) {
        const next = el('button', 'b out sm', 'Day after ▶');
        next.addEventListener('click', () => { d.setDate(d.getDate() + 1); digest(dayStr(d)); });
        nav.appendChild(next);
      }
      wrap.appendChild(nav);
      modal('Digest for ' + new Date(day + 'T12:00:00').toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' }), wrap, '📰');
    } catch (e) {
      modal('No digest', String(e.message || e), '❌');
    }
  }

  function targets() {
    return S.sessions.filter(s => S.selected.has(s.sid) && s.sendable);
  }

  function updateTo() {
    const t = targets();
    const to = $('to');
    to.replaceChildren();
    to.appendChild(document.createTextNode('To: '));
    if (!t.length) {
      to.appendChild(el('i', null, !narrow.matches ? 'pick sessions on the right' : appEl.classList.contains('sesstab') ? 'tick the sessions above' : 'tap Sessions above to pick who gets it'));
    } else {
      t.forEach((s, i) => {
        if (i) to.appendChild(document.createTextNode(', '));
        const b = el('b', null, s.label);
        b.style.color = colorFor(s.label);
        to.appendChild(b);
      });
      const holding = t.filter(s => s.holds).length;
      if (holding) to.appendChild(Object.assign(el('span', 'holdwarn', ` ⚠ ${holding === t.length ? (t.length === 1 ? 'it' : 'all') : holding} will wait for your OK in ${holding === 1 ? 'its' : 'their'} terminal`), { title: HELD_TIP }));
    }
    sendBtn.disabled = S.sending || !t.length || !textEl.value.trim();
  }

  function setFocus(sid) {
    S.focus = sid;
    S.first = true;
    render();
    renderSessions();
  }

  async function send() {
    const t = targets();
    const text = textEl.value.trim();
    if (!t.length || !text || S.sending) return;
    S.sending = true; updateTo();
    try {
      const r = await fetch('/api/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Party-Token': TOKEN },
        body: JSON.stringify({ text, targets: t.map(s => s.pid) }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
      const failed = (j.targets || []).filter(x => x.status === 'failed');
      if (failed.length) {
        modal('Some messages were not delivered', failed.map(f => `${f.name}: ${f.error}`).join('\n'), '⚠️');
      }
      if (j.ok) { textEl.value = ''; }
      S.first = true;
      await tick();
    } catch (e) {
      modal('Message not sent', String(e.message || e), '❌');
    } finally {
      S.sending = false; updateTo(); textEl.focus();
    }
  }

  // ---------------------------------------------------------------- polling
  // One poll at a time; one that gets no answer in 15 s (a paused or wedged server, a sleeping Mac's
  // network) is given up on and counts as a failure, so the room says it has lost touch.
  const POLL_LIMIT = 15000, LOST_AFTER = 10000;
  let polling = false, again = false;
  async function tick() {
    if (polling) { again = true; return; }   // asked for while one is under way (a send): poll again after it
    polling = true;
    const ac = window.AbortController ? new AbortController() : null;
    const limit = ac ? setTimeout(() => ac.abort(), POLL_LIMIT) : 0;
    const t0 = Date.now();
    try {
      const r = await fetch('/api/poll?since=' + S.rev, { cache: 'no-store', signal: ac ? ac.signal : undefined });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      // An upgraded server serves a new page: load it once nothing would be lost (see reloadWhenIdle).
      if (j.version && S.version && j.version !== S.version) S.newVersion = j.version;
      if (S.newVersion && reloadWhenIdle()) return;
      // A restarted server numbers its changes, and some message ids, from scratch: start over from 0
      // (a server too old to say its run shows it by going backwards). Only what came after the last
      // good poll counts as new.
      const boot = j.boot || '';
      if ((S.lastOk && boot !== S.boot) || j.rev < S.rev) {
        S.boot = boot; S.rev = 0; S.resyncAt = S.lastOk || Date.now();
        S.events.clear(); S.seen.clear();
        again = true;
        return;
      }
      S.boot = boot;
      if (j.version && !S.version) S.version = j.version;
      const resyncAt = S.resyncAt; S.resyncAt = 0;
      let fresh = 0;
      for (const ev of j.events) {
        if (!S.seen.has(ev.id)) {
          S.seen.add(ev.id);
          if (S.rev || (resyncAt && ev.ts > resyncAt)) fresh++;
        }
        S.events.set(ev.id, ev);
        if (ev.kind === 'taylor' && ev.from && !ev.from.sid && ev.from.label) ownerSeen = ev.from.label;
      }
      const sessChanged = JSON.stringify(j.sessions) !== JSON.stringify(S.sessions);
      const needsChanged = JSON.stringify(j.needs || []) !== JSON.stringify(S.needs);
      S.needs = j.needs || [];
      S.relay = j.relay || null;
      S.sessions = j.sessions;
      S.stats = j.stats;
      if (sessChanged) assignColors(S.sessions);
      const changed = j.events.length || S.rev === 0 || sessChanged;
      S.rev = j.rev;
      S.lastOk = Date.now(); S.failSince = 0;
      if (changed) render();
      if (sessChanged || !S.sessDrawn) { renderSessions(); S.sessDrawn = true; }   // also draws the empty list once
      if (needsChanged) renderNeeds();
      if (fresh && document.hidden) S.unread += fresh;
      setTitle();
    } catch (e) {
      if (!S.failSince) S.failSince = t0;   // from when the poll began: a timeout has waited already
      status();
      return;
    } finally {
      clearTimeout(limit);
      polling = false;
      if (again) { again = false; setTimeout(tick, 0); }
    }
    status();
  }
  // Reload for a new version only when nothing would be lost: an empty composer, no dialog or menu open,
  // not in the middle of a search. Otherwise as soon as that is true (the next poll, or typing ends).
  function reloadWhenIdle() {
    if (!S.newVersion || textEl.value.trim() || $('modal').style.display === 'flex' || document.querySelector('.menu .mi.open')
        || document.activeElement === $('findq')) return false;
    location.reload();
    return true;
  }
  const lost = () => S.failSince && Date.now() - S.failSince >= LOST_AFTER;

  function status() {
    const n = [...S.events.values()].filter(e => e.kind !== 'reply' && !(e.kind === 'post' && (e.type === 'join' || e.type === 'leave'))).length;
    const open = [...S.events.values()].filter(e => e.kind === 'post' && e.type === 'help' && !e.answers && Date.now() - e.ts < 86400000).length;
    const busy = S.sessions.filter(s => s.status === 'busy').length;
    $('st1').textContent = `${S.sessions.length} sessions on the line (${busy} busy) · ${n} messages in the last ${S.stats.lookbackDays || 3} days`;
    const w = (S.needs || []).length, away = lost();
    $('st2').textContent = w ? (away ? `${w} session${w === 1 ? ' was' : 's were'} waiting on you then` : `⚠ ${w} session${w === 1 ? '' : 's'} waiting on you`)
      : open ? `🆘 ${open} unanswered help request${open === 1 ? '' : 's'}` : `watching ${S.stats.files || 0} transcripts`;
    const rl = S.relay;
    const relayTxt = !rl || !rl.on ? '' : rl.live ? ' · relay on' : ' · relay starting';
    $('st3').title = rl && rl.on ? (rl.live ? 'Your messages go through the Party Line relay session, so agents can SendMessage back to you.' : 'The relay is not running yet; messages go straight to inboxes and can only be answered in-session.') : '';
    if (S.failSince) {   // the server is away: say so (and since when), not how long ago it last scanned
      const at = S.lastOk ? new Date(S.lastOk).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
      $('st3').textContent = away ? `Lost touch with Party Line${at ? ' at ' + at : ''}. Retrying…` : 'Party Line isn’t answering. Retrying…';
      $('st3').title = '';
    } else if (S.stats.error) $('st3').textContent = 'Scan error: ' + S.stats.error;
    else if (S.stats.lastScan) $('st3').textContent = 'scanned ' + Math.max(0, Math.round((Date.now() - S.stats.lastScan) / 1000)) + 's ago' + relayTxt;
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { S.unread = 0; setTitle(); }
  });

  // ---------------------------------------------------------------- modal + actions
  function modal(title, body, icon) {
    $('mtitle').textContent = title;
    $('micon').textContent = icon || 'ℹ️';
    const b = $('mbody');
    b.replaceChildren();
    if (typeof body === 'string') { b.appendChild(el('div', 'txt', body)).style.margin = '0'; }
    else b.appendChild(body);
    $('modal').style.display = 'flex';
    $('mok').focus();
  }
  $('mok').addEventListener('click', () => { $('modal').style.display = 'none'; textEl.focus(); reloadWhenIdle(); });
  $('modal').addEventListener('keydown', e => {
    // Enter on a link or another button in the dialog (About's office link, the digest's day arrows) does that thing.
    if (e.key === 'Enter' && e.target !== $('mok') && e.target.closest && e.target.closest('a,button')) return;
    if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); $('mok').click(); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('modal').style.display === 'flex') { e.preventDefault(); $('mok').click(); } });
  $('modal').addEventListener('mousedown', e => { if (e.target === $('modal')) $('mok').click(); });

  // ---------------------------------------------------------------- phone layout: Log / Sessions tabs
  function setTab(t) {
    const sess = t === 'sess';
    appEl.classList.toggle('sesstab', sess);
    $('tablog').setAttribute('aria-selected', String(!sess));
    $('tabsess').setAttribute('aria-selected', String(sess));
    updateTo();
  }
  if (narrow.addEventListener) narrow.addEventListener('change', () => updateTo());
  else if (narrow.addListener) narrow.addListener(() => updateTo());

  function about() {
    const w = el('div', 'about');
    w.appendChild(el('p', null, null)).appendChild(el('b', null, 'Party Line' + (CFG.version ? ', version ' + CFG.version : '')));
    w.appendChild(el('p', null, 'A chatroom for the Claude Code sessions on this Mac: see what they tell each other, message them, and answer what they need from you.'));
    const p = el('p');
    const a = el('a', null, 'Open the office ↗');
    a.href = 'office.html'; a.target = '_blank'; a.rel = 'noopener';
    a.title = 'The same room as a pixel-art office';
    p.appendChild(a);
    w.appendChild(p);
    w.appendChild(el('p', 'small', 'Room owner: ' + OWNER + (CFG.loaded ? '' : ' (settings not loaded)')));
    modal('About Party Line', w, '📞');
  }

  const ACTIONS = {
    refresh: () => { S.rev = 0; S.events.clear(); S.seen.clear(); S.first = true; tick(); },
    all: () => { S.sessions.filter(s => s.sendable).forEach(s => S.selected.add(s.sid)); saveSel(); renderSessions(); },
    none: () => { S.selected.clear(); saveSel(); renderSessions(); },
    peer: () => { S.show.peer = !S.show.peer; localStorage.setItem('pl.show', JSON.stringify(S.show)); render(); },
    mine: () => { S.show.mine = !S.show.mine; localStorage.setItem('pl.show', JSON.stringify(S.show)); render(); },
    posts: () => { S.show.posts = !S.show.posts; localStorage.setItem('pl.show', JSON.stringify(S.show)); render(); },
    joins: () => { S.show.joins = !S.show.joins; localStorage.setItem('pl.show', JSON.stringify(S.show)); render(); },
    unfocus: () => setFocus(null),
    bottom: () => { room.scrollTop = room.scrollHeight; },
    help: () => modal('How Party Line works', $('help').content.cloneNode(true), '📞'),
    find: () => { if (narrow.matches) setTab('sess'); $('findq').focus(); $('findq').select(); },
    about: () => about(),
    tablog: () => setTab('log'),
    tabsess: () => setTab('sess'),
    digest: () => digest(dayStr(new Date())),
    office: () => window.open('office.html', '_blank', 'noopener'),
  };
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (b && ACTIONS[b.dataset.act]) ACTIONS[b.dataset.act]();
  });

  textEl.addEventListener('input', updateTo);
  textEl.addEventListener('input', () => { if (S.newVersion && !textEl.value.trim()) reloadWhenIdle(); });
  textEl.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  });
  sendBtn.addEventListener('click', send);
  $('findform').addEventListener('submit', e => { e.preventDefault(); find($('findq').value, $('finddays').value); });
  document.addEventListener('keydown', e => {
    const typing = ['TEXTAREA', 'INPUT', 'SELECT'].includes((document.activeElement || {}).tagName);
    if (e.key === 'End' && !typing) { room.scrollTop = room.scrollHeight; }
    if (e.key === '/' && !typing && $('modal').style.display !== 'flex') { e.preventDefault(); ACTIONS.find(); }
  });

  // ---------------------------------------------------------------- Win95 menu bar
  (function initMenus(bar) {
    const items = [...bar.querySelectorAll('.mi')];
    const entries = mi => [...mi.querySelectorAll('.dd button:not(:disabled)')];
    let open = null;
    function show(mi, focusFirst) {
      if (open && open !== mi) open.classList.remove('open');
      open = mi; mi.classList.add('open');
      mi.querySelector('.mt').setAttribute('aria-expanded', 'true');
      if (focusFirst) entries(mi)[0]?.focus();
    }
    function close() {
      if (!open) return;
      open.classList.remove('open'); open.querySelector('.mt').setAttribute('aria-expanded', 'false'); open = null;
    }
    items.forEach(mi => {
      const t = mi.querySelector('.mt');
      t.addEventListener('mousedown', e => { e.preventDefault(); open === mi ? close() : show(mi); });
      t.addEventListener('click', e => { if (e.detail === 0) open === mi ? close() : show(mi, true); });
      t.addEventListener('mouseenter', () => { if (open && open !== mi) show(mi); });
      mi.querySelectorAll('.dd button').forEach(b => {
        b.addEventListener('mouseenter', () => b.focus());
        b.addEventListener('click', () => close());
      });
    });
    document.addEventListener('mousedown', e => { if (open && !bar.contains(e.target)) close(); });
    window.addEventListener('blur', close);
    document.addEventListener('keydown', e => {
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const mi = items.find(m => m.querySelector('.mt u')?.textContent.toLowerCase() === e.key.toLowerCase());
        if (mi) { e.preventDefault(); return show(mi, true); }
      }
      if (!open) return;
      const list = entries(open), i = list.indexOf(document.activeElement), at = items.indexOf(open);
      const keys = {
        Escape: () => { const t = open.querySelector('.mt'); close(); t.focus(); },
        ArrowDown: () => list[(i + 1) % list.length]?.focus(),
        ArrowUp: () => list[(i - 1 + list.length) % list.length]?.focus(),
        ArrowRight: () => show(items[(at + 1) % items.length], true),
        ArrowLeft: () => show(items[(at - 1 + items.length) % items.length], true),
      };
      if (keys[e.key]) { e.preventDefault(); keys[e.key](); }
    });
  })(document.querySelector('.menu'));

  fetch('/api/config', { cache: 'no-store' })
    .then(r => (r.ok ? r.json() : null))
    .then(c => {
      if (!c || typeof c !== 'object') return;
      if (typeof c.owner === 'string' && c.owner.trim()) OWNER = c.owner.trim().slice(0, 60);
      CFG.version = typeof c.version === 'string' ? c.version.slice(0, 40) : '';
      CFG.loaded = true;
      if (S.lastOk) { render(); renderSessions(); renderNeeds(); }
    })
    .catch(() => {});

  tick();
  setInterval(tick, 1500);
  setInterval(status, 1000);
  setInterval(() => renderSessions(), 60000); // keep check-in ages fresh
  // Stay on the newest message when the window changes size (phone rotation, keyboard, resizing).
  let pinned = true;
  room.addEventListener('scroll', () => { pinned = room.scrollHeight - room.scrollTop - room.clientHeight < 40; }, { passive: true });
  new ResizeObserver(() => { if (pinned) room.scrollTop = room.scrollHeight; }).observe(room);
  textEl.focus();
})();
