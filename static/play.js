/* Party Line, the game on top of the office (docs/play.md). You run the place: answer the calls, go through
   what got finished, water the plants, hand out jobs, close the day, and spend the coins on the room.
   Every coin is work that happened. There is no clock to beat, and yes and no pay the same.
   office.js draws the room and owns the dialog; this file plugs into it through window.officeKit. */
(function () {
  'use strict';
  const K = window.officeKit;
  if (!K) return;
  const { S, el, px, art, workers, SLOTS, ROWS, MOTION } = K;
  const now = () => Date.now(), $ = id => document.getElementById(id);
  let G = null, full = null;       // the game as the last poll gave it, and with its shop, cards and jobs
  let partyUntil = 0, cheerUntil = 0, drops = [];

  // ------------------------------------------------------------------ talking to the server
  async function load() {
    const r = await fetch('/api/game', { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    full = await r.json(); G = full;
    return full;
  }
  async function play(op, arg) {
    for (let i = 0; i < 2; i++) {
      const r = await fetch('/api/game', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Party-Token': K.TOKEN() }, body: JSON.stringify({ op, arg: arg || '' }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 403 && /token/.test(j.error || '') && i === 0) { await K.refreshToken(); continue; }
      if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
      const before = G ? G.coins : j.game.coins;
      full = j.game; G = full;
      if (j.ok && G.coins > before) K.beep('sent');
      paintBar();
      return j;
    }
    throw new Error('reload the office');
  }
  // Two kinds of calls: a prompt that is open in the session's own window, and a turn that ended with a question.
  // Those a message can answer come first.
  const calls = () => S.asks.concat(S.needs.map(n => Object.assign({}, n, { prompt: true })));

  // ------------------------------------------------------------------ the button in the toolbar
  function todo() { return G ? calls().length + G.pile : 0; }
  function paintBar() {
    const b = $('bPlay'), n = $('nPlay');
    if (!b || !G) return;
    const k = todo();
    n.hidden = !k; n.textContent = k;
    n.classList.toggle('calm', !calls().length);
    b.title = 'Your day at the office (P). ' + G.coins + ' coins.' + (k ? '' : ' All done for now.');
    tell();
  }
  K.act.play = () => K.open('play');
  K.keys.p = 'play';
  K.act.walk = () => { location.href = 'floor.html'; };
  K.keys.w = 'walk';

  // Inside a page of another app (PARTY_LINE_FRAME): tell it the few numbers it may show. Never any text.
  function tell() {
    if (window.parent === window || !K.CFG.frame || !G) return;
    window.parent.postMessage({ type: 'party-line', calls: calls().length, finished: G.pile, live: S.sessions.length,
      working: S.sessions.filter(s => s.status === 'busy' || s.status === 'shell').length, coins: G.coins, level: G.level.n }, K.CFG.frame);
  }
  if (window.parent !== window) document.documentElement.classList.add('framed');

  // ------------------------------------------------------------------ the dialog: today
  const btn = (text, cls, fn) => { const b = el('button', 'b out ' + (cls || ''), text); b.type = 'button'; b.addEventListener('click', fn); return b; };
  const say = (box, text, bad) => { box.textContent = text; box.className = 'note' + (bad ? ' err' : ''); };
  function back(links) {
    const a = K.link('Back to today', '#'); a.removeAttribute('target');
    a.addEventListener('click', e => { e.preventDefault(); K.open('play'); });
    links.appendChild(a);
  }
  function lamp(on, icon, name, line, fn) {
    const b = el('button', 'lampb out' + (on ? ' on' : '')); b.type = 'button';
    b.append(el('i', 'bulb'), el('span', 'ic', icon), el('b', '', name), el('span', 'm', line));
    b.addEventListener('click', fn);
    return b;
  }
  K.dlg.play = (d, box, links, first) => {
    K.title('Today at the office');
    if (first) load().then(() => { if (S.dlg === d) K.dlg.play(d, box, links, false); }).catch(() => {});
    box.textContent = ''; links.textContent = '';
    if (!G) { box.appendChild(el('div', 'm', 'Unlocking the door…')); return; }
    const top = el('div', 'gtop'), bar = el('div', 'gbar in'), fill = el('i');
    const l = G.level, part = l.next ? (G.earned - l.from) / (l.next - l.from) : 1;
    fill.style.width = Math.round(part * 100) + '%'; bar.appendChild(fill);
    bar.title = l.next ? (l.next - G.earned) + ' coins earned until the next level' : 'The top level';
    top.append(el('b', '', 'Level ' + l.n + ', ' + l.name), bar, el('b', 'coins', '🪙 ' + G.coins.toLocaleString()));
    const c = calls().length, note = el('div', 'note'), row = el('div', 'lamps');
    row.append(
      lamp(!c, '📞', 'Calls', c ? c + (c === 1 ? ' waits for you' : ' wait for you') : 'Nobody waits', () => K.open(c ? 'call' : 'play', { at: 0 })),
      lamp(!G.pile, '📥', 'Finished', G.pile ? G.pile + ' to look at' : 'All seen', () => K.open('pile')),
      lamp(G.lights.water, '🪴', 'Plants', G.lights.water ? 'Watered' : G.dry ? 'Thirsty!' : 'Need water', () => water(note)));
    const more = el('div', 'gmore'), jobs = full && full.jobs && full.jobs.on ? full.jobs.list.length : 0;
    more.append(btn('🛒 Shop', '', () => K.open('shop')));
    const given = (G.errands || []).length;
    if ((full && full.jobs && full.jobs.on) || given) more.append(btn('📌 Jobs' + (jobs ? ' (' + jobs + ')' : '') + (given ? ', ' + given + ' handed out' : ''), '', () => K.open('jobs')));
    const lit = Object.values(G.lights).filter(Boolean).length;
    if (G.closed) more.append(el('span', 'grow m', 'Day closed with ' + G.closed.lights + ' of 3 lamps. See you tomorrow.'));
    else more.append(el('span', 'grow'), btn('🔔 Close the day: +' + lit * 10, 'go', () => closeDay(note)));
    box.append(top, row);
    if (G.star) { const s = el('div', 'gstar'); s.append(document.createTextNode('👑 Most done today: '), K.whoSpan(G.star.label || 'a session'), document.createTextNode(' (' + G.star.n + ')')); box.appendChild(s); }
    box.append(more, note);
    if (d.said) { say(note, d.said); d.said = ''; }
  };
  async function water(note) {
    try {
      const j = await play('water');
      if (j.ok) { const t = now(); drops = K.PLANTS.map(p => ({ x: p.x, y: p.y - 16, t })); K.drawSoon(); }
      if (S.dlg && S.dlg.kind === 'play') { S.dlg.said = j.said; K.dlg.play(S.dlg, $('dInfo'), $('dLinks'), false); }
    } catch (e) { say(note, 'That did not work: ' + e.message, true); }
  }
  async function closeDay(note) {
    try {
      const j = await play('close');
      if (j.ok) { partyUntil = now() + 60000; K.closeDlg(); for (const w of workers.values()) if (!w.leaving) K.fx('confetti', { x: w.x, y: K.headTop(w) }); K.drawSoon(); }
      else say(note, j.said, true);
    } catch (e) { say(note, 'That did not work: ' + e.message, true); }
  }

  // ------------------------------------------------------------------ the switchboard: answer who waits
  const RULES = window.partyRules, JACKS = RULES.answers;   // rules.js: what an answer may say
  const NS = 'http://www.w3.org/2000/svg';
  K.dlg.call = (d, box, links, first) => {
    const list = calls();
    if (!first && d.sid && (d.busy || list.some(c => c.sid === d.sid))) { K.title(head(list.length)); return; }   // leave the plug in the hand
    box.textContent = ''; links.textContent = '';
    K.title(head(list.length));
    if (!list.length) {
      d.sid = null;
      box.append(el('div', 'big', '📞 The board is quiet.'), el('div', 'm', 'Nobody waits for you.'));
      back(links); return;
    }
    const c = list[(d.at || 0) % list.length]; d.sid = c.sid;
    const who = el('div', 'caller'); who.append(K.avatar(c.label, c.sid), K.whoSpan(c.label), el('span', 'm', ' waits since ' + K.ago(c.since).replace(' ago', '')));
    box.appendChild(who);
    const paper = el('div', 'paper in');
    if (c.before) paper.appendChild(el('div', 'm', c.before));
    paper.appendChild(el('div', 'q0', c.prompt ? K.needText(c) : c.text));
    box.appendChild(paper);
    paper.scrollTop = paper.scrollHeight;
    const note = el('div', 'note');
    if (c.prompt) {
      box.appendChild(el('div', 'm', 'This is a prompt inside its own window. A message can’t answer it, only you can, there.'));
      const r = el('div', 'gmore');
      if (c.link) { const a = K.link('Open it in Claude', c.link); a.className = 'b out go'; r.appendChild(a); }
      r.append(el('span', 'grow'), btn('Next ▶', '', () => K.open('call', { at: (d.at || 0) + 1 })));
      box.append(r, note);
    } else box.append(board(d, c, note), note);
    back(links);
  };
  const head = n => n ? 'Switchboard: ' + n + (n === 1 ? ' call' : ' calls') : 'Switchboard';
  // The patch cord: drag the plug to an answer, or tap the answer. Nothing goes out until Connect.
  function board(d, c, note) {
    const b = el('div', 'sb in'), svg = document.createElementNS(NS, 'svg'), cord = document.createElementNS(NS, 'path'), shine = document.createElementNS(NS, 'path');
    const plug = el('button', 'plug'), row = el('div', 'jacks');
    plug.type = 'button'; plug.setAttribute('aria-label', 'The plug. Drag it to an answer, or press an answer.');
    svg.append(cord, shine); svg.setAttribute('aria-hidden', 'true'); cord.setAttribute('class', 'cord'); shine.setAttribute('class', 'shine');
    let pick = null, at = null;
    const go = btn('Connect', 'go', send); go.disabled = true;
    const jacks = JACKS.map(([name, text]) => {
      const j = el('button', 'jack'); j.type = 'button'; j._text = text; j.title = 'Sends: ' + text;
      j.append(el('i', 'hole'), el('span', '', name)); j.setAttribute('aria-pressed', 'false');
      j.addEventListener('click', () => put(j)); row.appendChild(j); return j;
    });
    // Places on the board in its own pixels: at a larger text size the whole dialog is zoomed, and the screen's are bigger.
    const here = (x, y) => { const a = b.getBoundingClientRect(), k = a.width / (b.offsetWidth || a.width) || 1; return [(x - a.left) / k, (y - a.top) / k]; };
    const mid = n => { const r = n.getBoundingClientRect(); return here(r.left + r.width / 2, r.top + r.height / 2); };
    function draw() {
      if (!b.isConnected) return;
      const [x0, y0] = [22, b.clientHeight - 12], [x, y] = at || [44, b.clientHeight - 26];
      plug.style.left = x + 'px'; plug.style.top = y + 'px';
      const sag = Math.max(y0, y) + 18, p = `M${x0},${y0} C${x0 + 10},${sag} ${x},${sag} ${x},${y + 6}`;
      cord.setAttribute('d', p); shine.setAttribute('d', p);
    }
    function put(j) {
      pick = j; at = mid(j.firstChild);
      for (const o of jacks) o.setAttribute('aria-pressed', String(o === j));
      go.disabled = false; say(note, 'Will send: “' + j._text + '”'); K.beep('sent'); draw();
    }
    plug.addEventListener('pointerdown', e => {
      e.preventDefault(); plug.setPointerCapture(e.pointerId); b.classList.add('drag');
      const move = m => { at = here(m.clientX, m.clientY); draw(); };
      const up = m => {
        plug.removeEventListener('pointermove', move); plug.removeEventListener('pointerup', up); plug.removeEventListener('pointercancel', up); b.classList.remove('drag');
        const near = jacks.map(j => { const [x, y] = mid(j.firstChild); return [Math.hypot(x - at[0], y - at[1]), j]; }).sort((p, q) => p[0] - q[0])[0];
        if (m.type === 'pointerup' && near[0] < 34) put(near[1]);
        else { at = null; pick = null; go.disabled = true; for (const o of jacks) o.setAttribute('aria-pressed', 'false'); say(note, ''); draw(); }
      };
      at = at || [44, b.clientHeight - 26];
      plug.addEventListener('pointermove', move); plug.addEventListener('pointerup', up); plug.addEventListener('pointercancel', up);
    });
    async function send() {
      if (!pick || d.busy) return;
      if (RULES.covered()) { say(note, 'Something lies over this button, so nothing was sent. Open Party Line in its own window.', true); return; }
      const w = workers.get(c.sid);
      if (!w) { say(note, 'That session has ended.', true); return; }
      d.busy = true; go.disabled = true; say(note, 'Connecting…');
      try {
        const j = await K.sendTo([w.pid], pick._text), t = (j.targets || [])[0];
        if (!t || t.status === 'failed') throw new Error((t && t.error) || j.error || 'not delivered');
        S.asks = S.asks.filter(a => a.sid !== c.sid);
        say(note, 'Connected. ' + c.label + ' has your answer.'); K.beep('sent');
        setTimeout(() => { if (S.dlg === d) K.open(calls().length ? 'call' : 'play', { at: d.at || 0 }); }, 1100);
      } catch (e) { d.busy = false; go.disabled = false; say(note, 'Not connected: ' + e.message, true); K.beep('fail'); }
    }
    const foot = el('div', 'gmore');
    foot.append(btn('Own words…', '', () => K.openWorker(c.sid)), btn('Put aside', '', async () => {
      try { await play('hush', c.sid + ':' + c.since); S.asks = S.asks.filter(a => a.sid !== c.sid); K.open(calls().length ? 'call' : 'play', { at: d.at || 0 }); }
      catch (e) { say(note, 'That did not work: ' + e.message, true); }
    }), el('span', 'grow'), go);
    b.append(svg, row, plug);
    const wrap = el('div', 'sbw'), reach = el('div', 'm', RULES.reach);
    if (c.link) reach.append(K.link('answer in the session', c.link), document.createTextNode('.')); else reach.append(document.createTextNode('answer in the session.'));
    wrap.append(b, reach, foot);
    RULES.watch(go);
    requestAnimationFrame(draw);
    return wrap;
  }

  // ------------------------------------------------------------------ the finished pile: one card at a time
  K.dlg.pile = (d, box, links, first) => {
    if (!first) return;
    K.title('Finished work');
    box.textContent = ''; links.textContent = ''; back(links);
    box.appendChild(el('div', 'm', 'Fetching the pile…'));
    load().then(() => { if (S.dlg === d) card(d, box); }).catch(e => { box.textContent = 'The pile did not come: ' + e.message; });
  };
  function card(d, box) {
    box.textContent = '';
    const cards = full.cards, c = cards[0], note = el('div', 'note');
    K.title(cards.length ? 'Finished work: ' + cards.length + ' left' : 'Finished work');
    if (!c) {
      box.append(el('div', 'big', '📥 The pile is empty.'), el('div', 'm', 'You have seen everything from the last two days.'));
      const r = el('div', 'gmore'); r.append(el('span', 'grow'), btn('Back to today', 'go', () => K.open('play'))); box.appendChild(r); return;
    }
    const w = workers.get(c.sid), deck = el('div', 'deck'), paper = el('div', 'fcard');
    deck.append(...[2, 1].slice(0, Math.min(2, cards.length - 1)).map(i => el('div', 'under u' + i)));
    const hd = el('div', 'caller'); hd.append(K.avatar(c.label, c.sid), K.whoSpan(c.label || 'a session'), el('span', 'm', ' ' + K.ago(c.ts)));
    paper.append(hd, el('div', 'txt', c.text)); deck.appendChild(paper);
    const next = async ask => {
      for (const b of box.querySelectorAll('button')) b.disabled = true;
      try {
        if (!ask) paper.classList.add('stamped');
        const j = await play('stamp', c.id);
        if (ask) { K.openWorker(c.sid); return; }
        setTimeout(() => { if (S.dlg === d) { card(d, box); if (!j.ok) say(box.querySelector('.note') || note, j.said); } }, MOTION ? 420 : 0);
      } catch (e) { paper.classList.remove('stamped'); for (const b of box.querySelectorAll('button')) b.disabled = false; say(note, 'That did not work: ' + e.message, true); }
    };
    const r = el('div', 'gmore');
    if (w && w.sendable && !w.leaving) r.append(btn('Ask about it…', '', () => next(true)));
    r.append(el('span', 'grow'), btn('Seen ✓ +2', 'go', () => next(false)));
    box.append(deck, r, note);
    r.lastChild.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------------ jobs: hand one to somebody
  K.dlg.jobs = (d, box, links, first) => {
    if (!first) return;
    K.title('Job board');
    box.textContent = ''; links.textContent = ''; back(links);
    box.appendChild(el('div', 'm', 'Reading the board…'));
    load().then(() => { if (S.dlg === d) jobs(d, box); }).catch(e => { box.textContent = 'The board did not come: ' + e.message; });
  };
  function jobs(d, box) {
    box.textContent = '';
    const J = full.jobs;
    if (d.job) return hand(d, box);
    out(d, box);
    const yours = J.list.filter(j => j.state === 'yours'), open = J.list.filter(j => j.state !== 'yours');
    if (J.on && !J.ok) box.appendChild(el('div', 'note err', J.at ? 'The list does not answer right now' + (J.list.length ? '. This is the last one.' : '.') : 'Still reading the list.'));
    const part = (name, list, fn) => {
      if (!list.length) return;
      box.appendChild(el('b', '', name));
      const ol = el('ol', 'hits in jobs');
      for (const j of list) {
        const b = el('button', 'res'); b.type = 'button';
        const hd = el('div', 'hd'); hd.append(el('b', '', j.id + ' '), el('span', 'm', j.app)); b.append(hd, el('div', 'tx', j.title));
        b.addEventListener('click', () => fn(j));
        const li = el('li'); li.appendChild(b); ol.appendChild(li);
      }
      box.appendChild(ol);
    };
    part('Waits for you', yours, j => { if (j.url) window.open(j.url, '_blank', 'noopener'); });
    part('Ready to hand out', open, j => { d.job = j; jobs(d, box); });
    if (!J.list.length && J.ok) box.append(el('div', 'big', '📌 Nothing on the board.'));
  }
  /** What you handed out, and how far it is: the wall of the walk-in office, as a list. A click opens whoever has it. */
  const LAMP = { desk: '⚪', works: '🟢', waits: '🔴', back: '🔵', left: '🟠', failed: '🟠', done: '✅' };
  function out(d, box) {
    const l = ((G && G.errands) || []).slice().reverse(); if (!l.length) return;
    box.appendChild(el('b', '', 'Handed out'));
    const ol = el('ol', 'hits in jobs'), note = el('div', 'note');
    for (const e of l) {
      const w = e.who.find(q => workers.has(q.sid)), b = el(w ? 'button' : 'div', 'res'), hd = el('div', 'hd'), said = e.done ? e.done.text : ['back', 'left'].includes(e.state) && e.said ? e.said.text : '';
      hd.append(el('b', '', LAMP[e.state] + ' ' + (e.job ? e.job + ' ' : '')), el('span', 'm', e.who.map(q => q.label).join(', ') + ': ' + RULES.errand(e) + ', ' + K.ago(e.ts)));
      b.append(hd, el('div', 'tx', e.title)); if (said) b.append(el('div', 'm', '“' + said.replace(/\s+/g, ' ').slice(0, 220) + (said.length > 220 ? '…' : '') + '”'));
      if (w) { b.type = 'button'; b.addEventListener('click', () => K.openWorker(w.sid)); }
      const li = el('li', 'outli'), x = btn('Take down', '', async () => { try { await play('down', e.id); if (S.dlg === d) jobs(d, box); } catch (err) { say(note, 'That did not work: ' + err.message, true); } });
      x.title = 'Only the card goes. Nobody hears of it.'; li.append(b, x); ol.appendChild(li);
    }
    box.append(ol, note);
  }
  function hand(d, box) {
    const j = d.job;
    box.append(el('b', '', j.id + ': ' + j.title));
    if (j.why) box.append(el('div', 'ck', j.why));
    const has = ((G && G.errands) || []).filter(e => e.job === j.id && e.state !== 'done').flatMap(e => e.who).filter(w => workers.has(w.sid));
    if (has.length) box.append(el('div', 'note err', has.map(w => w.label).join(' and ') + (has.length > 1 ? ' have' : ' has') + ' this one already.'));
    box.append(el('div', 'm', 'Who takes it? You see the message before it goes out.'));
    const ol = el('ol', 'hits in jobs'), rank = s => ({ idle: 0, shell: 1, busy: 2, waiting: 3 }[s.status]);
    for (const s of K.sendable().slice().sort((a, b) => rank(a) - rank(b))) {
      const b = el('button', 'res'); b.type = 'button';
      const r = G.ranks[s.sid], hd = el('div', 'hd');
      hd.append(K.avatar(s.label, s.sid), document.createTextNode(' '), K.whoSpan(s.label), el('span', 'm', ' ' + K.statusWord(workers.get(s.sid) || s).toLowerCase() + (r && r.stars ? ', ' + '★'.repeat(r.stars) : '')));
      b.append(hd, el('div', 'tx', (s.checkin && s.checkin.text) || 'Has not said what it does.'));
      b.addEventListener('click', () => K.draft(s.sid, RULES.handOver(j), { kind: 'job', title: j.title, job: j.id }));
      const li = el('li'); li.appendChild(b); ol.appendChild(li);
    }
    if (!ol.children.length) ol.appendChild(el('li', 'm', 'Nobody takes messages right now.'));
    const r = el('div', 'gmore'); r.append(btn('◀ Other jobs', '', () => { d.job = null; jobs(d, box); }));
    if (j.url) { const a = K.link('Open the task', j.url); a.className = 'b out'; r.append(a); }
    box.append(ol, r);
  }

  // ------------------------------------------------------------------ the shop
  K.dlg.shop = (d, box, links, first) => {
    if (!first) return;
    K.title('Office shop');
    box.textContent = ''; links.textContent = ''; back(links);
    box.appendChild(el('div', 'm', 'Opening…'));
    load().then(() => { if (S.dlg === d) shop(d, box); }).catch(e => { box.textContent = 'The shop is closed: ' + e.message; });
  };
  function shop(d, box) {
    box.textContent = '';
    const note = el('div', 'note'), grid = el('div', 'shop');
    box.append(el('div', 'm', 'You have 🪙 ' + full.coins.toLocaleString() + '. Finished work, help and your answers bring more.'), grid, note);
    for (const it of full.shop) {
      const b = el('button', 'ware out' + (it.owned ? ' owned' : '')), c = document.createElement('canvas'), th = THINGS[it.id];
      b.type = 'button'; c.width = 26; c.height = 18; c.setAttribute('aria-hidden', 'true');
      if (th) K.onto(c.getContext('2d'), () => th.art(Math.round((26 - th.w) / 2), Math.round((18 - th.h) / 2), 0.3, true));
      b.append(c, el('b', '', it.name), el('span', 'm', it.what), el('span', 'price', it.owned ? '✓ yours' : '🪙 ' + it.price));
      b.disabled = it.owned || it.price > full.coins;
      b.addEventListener('click', async () => {
        try { const j = await play('buy', it.id); if (S.dlg === d) { shop(d, box); say(box.querySelector('.note'), j.ok ? it.name + ': delivered. Look around.' : j.said, !j.ok); } K.drawSoon(); }
        catch (e) { say(note, 'That did not work: ' + e.message, true); }
      });
      grid.appendChild(b);
    }
  }

  // ------------------------------------------------------------------ what the shop delivers, in pixels
  // art(x, y, t, shop) draws the thing at its top left corner; `at` is where it stands in the room.
  const P = { k: '#1c1d22', w: '#f4f1e4', o: '#d9822b', d: '#a85a1a', b: '#2f5fb0', B: '#6e4f2c', g: '#e6c35c', G: '#a8842c', y: '#fff0a8', r: '#c93b2e', p: '#c77dff', s: '#6fb7e8', S: '#4a8fc4', n: '#8c8c94', e: '#4dff7a', v: '#5b2a6e', V: '#7c3f94', c: '#3a3f55' };
  const bright = ['#ff4d6d', '#ffd23f', '#4dff7a', '#4db8ff', '#c77dff'];
  const OPEN = ['xxx.xxx.xxx.x..x', 'x.x.x.x.x...xx.x', 'x.x.xxx.xx..x.xx', 'x.x.x...x...x..x', 'xxx.x...xxx.x..x'];
  const KIT_SIT = ['k....k', 'kkkkkk', 'kekkek', 'kkkkkk', '.kkkk.'];
  const working = () => S.sessions.some(s => s.status === 'busy' || s.status === 'shell');
  const has = id => !!G && G.owned.includes(id);
  const starDesk = () => { const w = G && G.star && workers.get(G.star.sid); return w && w.slot >= 0 && !w.leaving ? w : null; };
  const vacX = t => { const span = 96, u = (t * 5) % (span * 2); return 48 + Math.round(u < span ? u : span * 2 - u); };
  const THINGS = {
    rug: { w: 12, h: 16, at: () => [4, 64], layer: 'wall', art(x, y, t, shop) { const h = shop ? 16 : 20; px(x, y, 12, h, '#9c2f33'); px(x + 1, y, 1, h, P.g); px(x + 10, y, 1, h, P.g); for (let i = 2; i < h; i += 4) px(x + 5, y + i, 2, 1, '#c24a48'); } },
    poster: { w: 11, h: 15, at: () => [85, 18], layer: 'wall', art(x, y) { px(x, y, 11, 15, P.k); px(x + 1, y + 1, 9, 13, '#7fb2d8'); px(x + 1, y + 4, 9, 1, P.B); art(['.o..o.', '.oooo.', '.okok.', '.oooo.', '..oo..', '..oo..', '.o..o.'], x + 2, y + 5, P); px(x + 3, y + 3, 1, 2, P.o); px(x + 6, y + 3, 1, 2, P.o); px(x + 2, y + 13, 7, 1, P.w); } },
    lava: { w: 5, h: 10, at: () => [55, 27], layer: 'wall', art(x, y, t) { px(x + 1, y, 3, 1, P.n); px(x, y + 1, 5, 6, '#ff9a3c'); px(x + 1, y + 7, 3, 1, P.n); px(x, y + 8, 5, 2, P.n); const u = MOTION ? Math.floor(t * 1.5) : 0; px(x + 1, y + 1 + (6 - u % 6) % 6, 2, 1, P.r); px(x + 3, y + 1 + (3 + u) % 6, 1, 1, P.r); px(x + 2, y + 1 + (5 - (u >> 1) % 6 + 6) % 6, 2, 1, '#e2495e'); } },
    lights: { w: 26, h: 5, at: () => [1, 5], layer: 'wall', art(x, y, t, shop) { const n = shop ? 26 : 178, cheer = cheerUntil > now() && MOTION; for (let i = 0; i < n; i += 1) px(x + i, y + [0, 0, 1, 1, 1, 0][i % 6], 1, 1, '#3f5a3a'); for (let i = 2, k = 0; i < n; i += 6, k++) { const on = !cheer || (k + Math.floor(t * 6)) % 2; px(x + i, y + 2, 2, 2, on ? bright[k % 5] : '#54503f'); } } },
    fish: { w: 22, h: 13, at: () => [102, 41], layer: 'wall', art(x, y, t) { px(x, y, 22, 13, P.k); px(x + 1, y + 1, 20, 10, '#3b8fc4'); px(x + 1, y + 1, 20, 1, '#a9dcf2'); px(x + 1, y + 10, 20, 1, P.g); for (const [i, c] of ['#ff9a3c', '#ffd23f', '#ff4d6d'].entries()) { const u = MOTION ? (t * (2 + i) + i * 9) % 32 : i * 6, r = u < 16, fx0 = x + 2 + Math.round(r ? u : 32 - u), fy = y + 3 + i * 2; px(fx0, fy, 3, 1, c); px(r ? fx0 - 1 : fx0 + 3, fy, 1, 1, c); } px(x + 16, y + 6, 1, 4, '#2f8a4a'); px(x + 18, y + 4, 1, 6, '#2f8a4a'); } },
    neon: { w: 20, h: 9, at: () => [23, 30], layer: 'wall', art(x, y, t, shop) { const on = shop || working(), c = on ? '#ff5fa2' : '#6a4a56'; px(x, y, 20, 9, '#2a2230'); OPEN.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === 'x') px(x + 2 + i, y + 2 + j, 1, 1, c); }); } },
    juke: { w: 11, h: 14, at: () => [140, 45], layer: 'wall', art(x, y, t) { px(x + 1, y, 9, 1, P.B); px(x, y + 1, 11, 13, P.B); const k = MOTION ? Math.floor(t * 3) : 0; for (let i = 0; i < 9; i++) px(x + 1 + i, y + 1, 1, 1, bright[(i + k) % 5]); px(x + 1, y + 2, 1, 10, bright[k % 5]); px(x + 9, y + 2, 1, 10, bright[(k + 2) % 5]); px(x + 3, y + 3, 5, 3, P.y); px(x + 4, y + 4, 3, 1, P.r); for (let i = 0; i < 5; i += 2) px(x + 3 + i, y + 8, 1, 4, P.g); } },
    trophy: { w: 13, h: 9, at: () => [160, 7], layer: 'wall', art(x, y, t) { art(['.ggggggggg.', 'gg.......gg', 'gg..ggg..gg', '...gGGGg...', '..gGyyyGg..', '..ggGGGgg..'], x + 1, y, P); px(x, y + 7, 13, 1, P.B); if (MOTION && Math.floor(t) % 5 === 0) px(x + 3, y, 1, 1, '#ffffff'); } },
    disco: { w: 9, h: 11, at: () => [86, 4], layer: 'wall', art(x, y, t) { px(x + 4, y, 1, 3, P.n); const k = MOTION && partyUntil > now() ? Math.floor(t * 6) : 0; ['..xxxxx..', '.xxxxxxx.', 'xxxxxxxxx', 'xxxxxxxxx', 'xxxxxxxxx', '.xxxxxxx.', '..xxxxx..'].forEach((r, j) => { for (let i = 0; i < 9; i++) if (r[i] === 'x') px(x + i, y + 3 + j, 1, 1, ['#dfe6ee', '#9aa6b8', '#c3ccd8'][(i + j * 2 + k) % 3]); }); } },
    vacuum: { w: 8, h: 4, at: t => [MOTION ? vacX(t) : 60, 78], layer: 'floor', art(x, y, t) { px(x + 1, y, 6, 1, '#e8e8ee'); px(x, y + 1, 8, 2, '#c8c8d2'); px(x + 1, y + 3, 6, 1, P.k); px(x + 3, y + 1, 1, 1, K.blinkOn(t, 1) ? P.e : '#1f5130'); } },
    kitten: { w: 6, h: 5, at: () => { const w = starDesk(); return w ? [SLOTS[w.slot].x + 3, ROWS[SLOTS[w.slot].r].top - 14] : [150, 101]; }, layer: 'floor', z: () => { const w = starDesk(); return w ? ROWS[SLOTS[w.slot].r].bottom + 0.3 : 106; }, art(x, y, t) { art(KIT_SIT, x, y, Object.assign({}, P, { k: '#26262e', e: MOTION && t % 6 < 0.3 ? '#26262e' : '#9be26b' })); } },
  };
  K.wall.push(t => { for (const [id, th] of Object.entries(THINGS)) if (th.layer === 'wall' && has(id)) { const [x, y] = th.at(t); th.art(x, y, t); } });
  K.floor.push((t, items) => {
    for (const [id, th] of Object.entries(THINGS)) if (th.layer === 'floor' && has(id)) { const [x, y] = th.at(t); items.push([th.z ? th.z() : y + th.h, () => th.art(x, y, t)]); }
    const w = starDesk();   // the crown of whoever got the most done today
    if (w && w.atSeat && !w.path.length) items.push([ROWS[SLOTS[w.slot].r].bottom + 0.2, () => art(['g.g.g', 'ggggg'], Math.round(w.x) - 2, K.headTop(w) - 3, P)]);
    if (G) for (const v of workers.values()) {      // stars on the desk for what a session has done so far
      const r = G.ranks[v.sid];
      if (v.slot < 0 || v.leaving || !r || !r.stars) continue;
      const s = SLOTS[v.slot], y = ROWS[s.r].bottom - 3;
      items.push([ROWS[s.r].bottom + 0.1, () => { for (let i = 0; i < r.stars; i++) { px(s.x + 2 + i * 4, y, 3, 1, P.g); px(s.x + 3 + i * 4, y - 1, 1, 3, P.g); } }]);
    }
  });
  K.glow.push(t => {
    const n = now();
    drops = drops.filter(d => n - d.t < 1500);
    for (const d of drops) { const u = (n - d.t) / 1500; for (let i = 0; i < 5; i++) px(d.x - 3 + i * 2 - (i > 2 ? 1 : 0), Math.round(d.y + ((u * 3 + i * 0.37) % 1) * 9), 1, 2, P.s); px(d.x + 3, d.y - 3, 5, 3, P.n); px(d.x + 1, d.y - 2, 2, 1, P.n); }
    if (has('disco') && partyUntil > n) for (let i = 0; i < 16; i++) { const a = (MOTION ? t * 0.7 : 0) + i * 0.8, x = Math.round(90 + Math.cos(a) * (18 + i * 5)), y = Math.round(76 + Math.sin(a * 1.3) * 34); if (x > 0 && x < 178 && y > 8 && y < K.height()) px(x, y, 2, 2, bright[i % 5] + 'b0'); }
  });
  if (THINGS.juke) K.hits.push({ key: 'g:juke', on: () => has('juke'), label: () => 'The jukebox', rect: () => [140, 45, 11, 14], click: tune });
  function tune() {   // eight notes, made here, only when you ask
    try {
      const a = new (window.AudioContext || window.webkitAudioContext)(), at = a.currentTime + 0.05;
      [[0, 392], [1, 523], [2, 659], [3, 784], [5, 659], [6, 784], [8, 1047]].forEach(([k, f]) => { const o = a.createOscillator(), v = a.createGain(); o.type = 'square'; o.frequency.value = f; v.gain.setValueAtTime(0.03, at + k * 0.13); v.gain.exponentialRampToValueAtTime(0.0001, at + k * 0.13 + 0.16); o.connect(v).connect(a.destination); o.start(at + k * 0.13); o.stop(at + k * 0.13 + 0.18); });
      setTimeout(() => a.close(), 2500);
    } catch (e) { /* no sound here */ }
    cheerUntil = now() + 2000; K.drawSoon();
  }

  // ------------------------------------------------------------------ things to click in the room, and what they say
  for (const [i, p] of K.PLANTS.entries()) K.hits.push({ key: 'g:plant' + i, on: () => !!G, label: () => G.lights.water ? 'A plant, watered' : 'Water the plants', rect: () => [p.x - 4, p.y - 12, 9, 12], click: () => { if (!G.lights.water) water(el('div')); } });
  const wb = K.WHITEBOARD;
  K.hits.push({ key: 'g:done', on: () => !!G, label: () => G.pile + ' finished to look at', rect: () => [wb.x - 1, wb.y - 1, wb.w + 2, wb.h + 3], click: () => K.open('pile') });
  K.tips['g:juke'] = b => b.append(el('b', '', 'The jukebox'), el('div', 'm', 'Click for a tune.'));
  K.PLANTS.forEach((p, i) => { K.tips['g:plant' + i] = b => b.append(el('b', '', G.dry ? 'A thirsty plant' : 'A plant'), el('div', 'm', G.lights.water ? 'Had water today.' : 'Click to water them all.')); });
  K.tips['g:done'] = b => b.append(el('b', '', 'Finished work'), el('div', 'm', G.pile ? G.pile + ' you have not looked at. Click to go through them.' : 'You have seen it all.'));
  K.tips.worker = (box, w) => {
    const r = G && G.ranks[w.sid];
    if (r) box.appendChild(el('div', 'm rank', (r.stars ? '★'.repeat(r.stars) + ' ' : '') + r.name + (r.done || r.helps ? ': ' + r.done + ' finished' + (r.helps ? ', ' + r.helps + ' helped' : '') : '')));
  };

  // ------------------------------------------------------------------ every poll
  const asked = () => /^#(play|call|pile|shop|jobs)$/.exec(location.hash);   // office.html#call opens the switchboard
  let wanted = asked();
  addEventListener('hashchange', () => { const m = asked(); if (m && G) K.open(m[1]); });
  K.poll.push((j, fresh) => {
    if (!j.game) return;
    if (wanted) { const kind = wanted[1]; wanted = null; setTimeout(() => { if (!S.dlg) K.open(kind); }, 0); }
    G = full && S.dlg ? Object.assign(full, j.game) : j.game;
    K.dry = G.dry;
    if (fresh.some(e => e.kind === 'post' && e.type === 'checkin' && /^done\b/i.test(e.text || ''))) cheerUntil = now() + 5000;
    paintBar();
    if (S.dlg && S.dlg.kind === 'play') K.dlg.play(S.dlg, $('dInfo'), $('dLinks'), false);
  });
  window.officePlay = { party(ms) { partyUntil = now() + (ms || 60000); K.drawSoon(); }, own(ids) { K.poll.push(() => { G.owned = ids; }); if (G) G.owned = ids; K.drawSoon(); } };   // test hooks
})();
