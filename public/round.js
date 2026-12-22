'use strict';
// Playing a round, on one screen: Score, Shots and Card are three views of the same hole.
// The hole you're on belongs to you: it never changes unless you tap something.

// ---------- which round, which hole ----------
// A round is "live" until someone finishes it, or it's plainly over.
function isLive(r) {
  const now = Date.now();
  return !r.finishedAt && now - (r.created || r.playedOn) < 10 * HOUR && Math.abs(now - r.playedOn) < 14 * HOUR && r.scores.some((s) => s.userId === S.me.id);
}
const liveRound = () => S.rounds.filter(isLive).sort((a, b) => (b.created || 0) - (a.created || 0))[0] || null;
const roundById = (id) => S.rounds.find((r) => r.id === Number(id));
const holeOf = {};   // round id -> hole number; also kept on the phone, so reopening the app returns to it
const strokesOn = (r, userId, hole) => r.scores.find((s) => s.userId === userId)?.strokes[Holes.indexOf(r, hole)] || null;
function firstOpenHole(r) {
  const mine = r.scores.some((s) => s.userId === S.me.id) ? [S.me.id] : r.scores.map((s) => s.userId);
  return Holes.holesOf(r).find((h) => !mine.every((u) => strokesOn(r, u, h))) || (isLive(r) ? Holes.holeAt(r, r.holes - 1) : r.startHole);
}
function curHole(r) {
  const h = holeOf[r.id] ?? STORE.get(`gh-hole-${r.id}`);
  return h && Holes.indexOf(r, h) >= 0 ? h : firstOpenHole(r);
}
function setHole(r, hole) { holeOf[r.id] = Number(hole); STORE.set(`gh-hole-${r.id}`, Number(hole)); T.pinAsk = false; T.club = null; }
const parAt = (r, hole) => r.pars[Holes.indexOf(r, hole)] || 4;
const allIn = (r, hole) => r.scores.every((s) => strokesOn(r, s.userId, hole));

// ---------- numbers ----------
function totals(r, s) {
  let strokes = 0, par = 0, n = 0;
  s.strokes.forEach((x, i) => { if (x) { strokes += x; par += r.pars[i] || 4; n++; } });
  return { strokes, toPar: strokes - par, n };
}
const toParText = (d) => (d === 0 ? 'E' : d > 0 ? `+${d}` : `−${-d}`);
function orderedScores(r) { return [...r.scores].sort((a, b) => S.users.findIndex((u) => u.id === a.userId) - S.users.findIndex((u) => u.id === b.userId)); }
function roundSummary(r) {
  return `<div class="row">${orderedScores(r).map((s) => { const t = totals(r, s); return `<span class="pill ${t.n && t.toPar < 0 ? 'ok' : ''} num">${esc(first(s.userId))} ${t.n ? `${t.strokes} (${toParText(t.toPar)})${t.n < r.holes ? ` thru ${t.n}` : ''}` : 'no scores yet'}</span>`; }).join('')}</div>`;
}
const SCORE_NAMES = { '-3': 'albatross', '-2': 'eagle', '-1': 'birdie', 0: 'par', 1: 'bogey', 2: 'double', 3: 'triple' };
const scoreName = (x, par) => (x === 1 ? 'ace' : SCORE_NAMES[x - par] || toParText(x - par));
function holeInfo(r, hole) {
  const c = S.courses.find((x) => x.id === r.courseId), h = Holes.groundHole(r, hole) - 1, t = teeOf(c);
  return { yards: t?.holes?.[h] || null, tee: t?.name, hcp: c?.info?.holes?.[h]?.hcp || null };
}
function holeFacts(r, hole) {
  const f = holeInfo(r, hole);
  return [`Par ${parAt(r, hole)}`, f.yards && `${f.yards} yds ${teeDot(f.tee)}`, f.hcp && `hcp ${f.hcp}`].filter(Boolean).join('<span class="sep"></span>');
}

// ---------- starting ----------
function setupFor(q) {
  const key = `${q.get('b') || ''}:${q.get('past') || ''}`;
  if (ui.setup?.key === key) return ui.setup;
  const b = q.get('b') ? S.bookings.find((x) => x.id === Number(q.get('b')))
    : q.get('past') ? null : S.bookings.filter((x) => roundDay(x) && !S.rounds.some((r) => r.bookingId === x.id)).sort((a, z) => Math.abs(a.teeAt - Date.now()) - Math.abs(z.teeAt - Date.now()))[0];
  const going = b?.roster.filter((x) => x.rsvp !== 'out').map((x) => x.userId);
  ui.pickStart = null;
  return (ui.setup = b
    ? { key, bookingId: b.id, course: b.course, teeAt: b.teeAt, holes: b.holes, startHole: b.startHole || 1, players: going.length ? going : b.roster.map((x) => x.userId) }
    : { key, past: !!q.get('past'), course: '', date: laParts(Date.now() - (q.get('past') ? 24 * HOUR : 0)).date, holes: 18, startHole: 1, players: defaultGroup() });
}
const courseNamed = (n) => S.courses.find((c) => c.name.toLowerCase() === String(n || '').trim().toLowerCase());
function viewStart(q) {
  const f = setupFor(q), c = courseNamed(f.course), nine = c?.info?.holes?.length === 9;
  if (nine && f.startHole > 9) f.startHole = 1;
  const r = { holes: f.holes, startHole: f.startHole, courseHoles: c?.info?.holes?.length };
  const list = Holes.holesOf(r), last = list[list.length - 1];
  const covers = nine && f.holes === 18 ? 'Twice round: the second time shows as 10 to 18.' : f.startHole + f.holes - 1 > (nine ? 9 : 18) ? `Holes ${f.startHole} to ${nine ? 9 : 18}, then 1 to ${last}.` : `Holes ${f.startHole} to ${last}.`;
  // Places you've played lately come first, one tap away.
  const recent = [...new Set([...S.rounds.map((x) => x.course), ...S.bookings.map((x) => x.course)])].filter((n) => courseNamed(n)).slice(0, 4);
  const ready = f.course.trim() && f.players.length;
  return frame({
    title: f.past ? 'Add a past round' : f.bookingId && f.teeAt < Date.now() - 12 * HOUR ? 'Add the scores' : 'Start a round', tab: 'play', back: f.past ? '#/game' : f.bookingId && q.get('b') ? `#/b/${f.bookingId}` : undefined,
    body: `<section class="card" id="sf">
      ${f.bookingId ? `<div class="course-pick"><div class="course">${esc(f.course)}</div><div class="when">${fDay(f.teeAt)}, ${fTime(f.teeAt)} tee time</div><button class="quiet chip" data-act="s-other">Playing somewhere else?</button></div>`
      : `<label for="s-course" style="margin-top:0">${f.past ? 'Where did you play?' : 'Where are you playing?'}</label>
        ${recent.length ? `<div class="chips" style="margin-bottom:8px">${recent.map((n) => `<button class="chip ${c?.name === n ? 'on' : ''}" data-act="s-course" data-v="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : ''}
        <input id="s-course" list="s-courses" value="${esc(f.course)}" placeholder="${recent.length ? 'Or type another course' : 'Course name'}" autocomplete="off"><datalist id="s-courses">${S.courses.map((x) => `<option value="${esc(x.name)}">`).join('')}</datalist>
        ${f.past ? `<label for="s-date">When</label><input id="s-date" type="date" value="${esc(f.date)}" max="${laParts(Date.now()).date}">` : ''}`}
      <label>How many holes?</label><div class="seg"><button data-act="s-holes" data-v="9" class="${f.holes === 9 ? 'on' : ''}">9 holes</button><button data-act="s-holes" data-v="18" class="${f.holes === 18 ? 'on' : ''}">18 holes</button></div>
      <label>Which hole ${f.past ? 'did you start' : 'are you starting'} on?</label>${startPicker(f.startHole, 's-start', nine)}
      <p class="small-text dim" style="margin:8px 2px 0" id="covers">${covers}</p>
      <label>${f.past ? 'Who played?' : "Who's playing?"}</label><div class="chips">${pickable(f.players).map((u) => `<button class="chip ${f.players.includes(u.id) ? 'on' : ''}" data-act="s-player" data-v="${u.id}">${f.players.includes(u.id) ? icon('check', 'sm') : ''}${esc(u.id === S.me.id ? 'You' : u.name)}</button>`).join('')}</div>
      <button class="primary block big-btn" style="margin-top:20px" data-act="s-go" ${ready ? '' : 'data-missing="1"'}>${f.past || f.teeAt < Date.now() - 12 * HOUR ? 'Enter the scores' : `${icon('flag')} Start on hole ${f.startHole}`}</button></section>
    ${f.past || f.bookingId ? '' : `<a class="btn quiet" href="#/play?past=1">Adding a round you already played?</a>`}`,
  });
}
function readSetup() { const f = ui.setup; if (f && $('#s-course')) f.course = $('#s-course').value; if (f && $('#s-date')) f.date = $('#s-date').value; }
async function startRound() {
  readSetup();
  const f = ui.setup;
  if (!f.course.trim()) return toast('Which course?');
  if (!f.players.length) return toast('Who’s playing?');
  const today = !f.date || f.date === laParts(Date.now()).date;
  const x = await api('POST', '/api/rounds', { bookingId: f.bookingId, course: f.course, holes: f.holes, startHole: f.startHole, players: f.players, playedOn: f.bookingId ? f.teeAt : today ? Date.now() : laTime(f.date, '12:00') });
  await refresh(false);
  if (!roundById(x.round.id)) adoptRound(x.round);
  ui.setup = null;
  setHole(x.round, firstOpenHole(roundById(x.round.id)));
  location.replace(`#/r/${x.round.id}/score`);
  if (x.joined) toast('Your group already started this card, so you’re on it now');
}

// ---------- the round screen ----------
const TAB_NAMES = { score: 'Score', shots: 'Shots', card: 'Card' };
function roundTab(r, seg) { return TAB_NAMES[seg[2]] ? seg[2] : isLive(r) ? 'score' : 'card'; }
function holeStrip(r, cur) {
  return `<div class="holebar" role="group" aria-label="Holes">${Holes.holesOf(r).map((h) => `<button class="${h === cur ? 'on' : allIn(r, h) ? 'done' : ''}" ${h === cur ? 'aria-current="true"' : ''} data-act="hole" data-v="${h}" aria-label="Hole ${h}">${h}</button>`).join('')}</div>`;
}
function viewRound(seg) {
  const r = roundById(seg[1]);
  if (!r) return gone('Scorecard', '#/game', 'game', 'That scorecard isn’t here any more.');
  const live = isLive(r), tab = roundTab(r, seg), two = wide() && tab !== 'card';
  const hole = curHole(r);
  if (live && holeOf[r.id] == null) holeOf[r.id] = hole;   // from here on it only moves when you say so
  if (tab === 'shots' || (live && tab === 'score')) needShots(r);
  const tabs = two || wide() ? [['score', 'Score & shots'], ['card', 'Card']] : Object.entries(TAB_NAMES);
  const on = two ? 'score' : tab;
  const body = tab === 'card' ? cardTab(r, live)
    : two ? `<div class="stack-g">${scorePane(r, hole, live)}</div><div class="stack-g">${shotsPane(r, hole, live, true)}</div>`
    : tab === 'shots' ? shotsPane(r, hole, live, false) : scorePane(r, hole, live);
  return frame({
    title: r.course, sub: `${Holes.describe(r)}${live ? '' : ` · ${fDay(r.playedOn)}`}`, back: live ? '#/' : '#/game', tab: live ? 'play' : 'game',
    cls: two ? 'cols round' : 'round',
    right: `<button class="quiet iconbtn" data-act="sheet" data-v="round" data-id="${r.id}" aria-label="Round options">${icon('dots')}</button>`,
    body: `<div class="full stack-s"><div class="seg tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${k === on}" class="${k === on ? 'on' : ''}" data-act="r-tab" data-v="${k}">${l}</button>`).join('')}</div>
      ${syncLine()}${tab === 'card' ? '' : `${holeStrip(r, hole)}<div id="suggest"></div>`}</div>${body}`,
  });
}

// ---------- Score ----------
function scorePane(r, hole, live) {
  const i = Holes.indexOf(r, hole), par = parAt(r, hole), sc = orderedScores(r);
  const prev = i > 0 ? Holes.holeAt(r, i - 1) : null, next = i < r.holes - 1 ? Holes.holeAt(r, i + 1) : null;
  const picks = Array.from({ length: 5 }, (_, k) => Math.max(1, par - 1) + k);
  const row = (s) => {
    const x = strokesOn(r, s.userId, hole), t = totals(r, s), odd = x && !picks.includes(x);
    return `<div class="player"><div class="row"><b class="grow">${esc(s.userId === S.me.id ? 'You' : user(s.userId).name)}</b>
        <span class="small-text dim num">${x ? `<span class="${x < par ? 'tag-under' : x > par ? 'tag-over' : ''}">${scoreName(x, par)}</span> · ` : ''}${t.n ? `${toParText(t.toPar)} thru ${t.n}` : ''}</span></div>
      <div class="picks">${picks.map((n) => `<button class="num ${x === n ? 'on' : ''} ${n === par ? 'par' : ''}" data-act="score" data-u="${s.userId}" data-v="${n}" aria-pressed="${x === n}" aria-label="${n}, ${scoreName(n, par)}">${n}</button>`).join('')}
        <button class="num ${odd ? 'on' : ''}" data-act="sheet" data-v="strokes" data-id="${r.id}" data-u="${s.userId}" data-hole="${hole}" aria-label="Another number">${odd ? x : '…'}</button></div></div>`;
  };
  const done = allIn(r, hole), left = Holes.holesOf(r).filter((h) => !allIn(r, h));
  return `<section class="card scorecard"><div class="holehead"><div><div class="h">Hole ${hole}</div><div class="facts">${holeFacts(r, hole)}</div></div>
      ${live ? `<div class="togreen" id="green-box" hidden><b class="num" data-live="green">–</b><span class="tiny dim">to green</span></div>` : ''}</div>
      <div class="list">${sc.map(row).join('')}</div>
      <div class="row nextrow">${prev ? `<button class="outline" data-act="hole" data-v="${prev}" aria-label="Back to hole ${prev}">${icon('back')}${prev}</button>` : ''}
        ${next ? `<button class="grow big-btn ${done ? 'primary' : ''}" data-act="hole" data-v="${next}">Next: hole ${next} ${icon('chev')}</button>`
        : live ? `<button class="grow big-btn ${done ? 'primary' : ''}" data-act="r-finish" data-id="${r.id}">${icon('check')} Finish the round</button>`
        : `<button class="grow big-btn" data-act="r-tab" data-v="card">See the card</button>`}</div>
      ${!next && live && left.length && left.some((h) => h !== hole) ? `<p class="small-text dim" style="margin:10px 0 0">Still blank: ${left.map((h) => `<button class="chip" data-act="hole" data-v="${h}">${h}</button>`).join(' ')}</p>` : ''}
    </section>`;
}

// ---------- Card ----------
function nineTable(r, from, to, label) {
  const holes = Holes.holesOf(r), idx = holes.map((_, k) => k).slice(from, to), cur = curHole(r);
  const add = (arr) => idx.reduce((t, k) => t + (arr[k] || 0), 0) || '';
  const cell = (s, k) => { const x = s.strokes[k], d = x - (r.pars[k] || 4); return `<td data-act="r-cell" data-v="${holes[k]}">${x ? `<span class="${d < 0 ? 'birdie tag-under' : d > 0 ? 'tag-over' : ''}">${x}</span>` : '<span class="faint">·</span>'}</td>`; };
  return `<table class="nine"><tr><th></th>${idx.map((k) => `<th class="${isLive(r) && holes[k] === cur ? 'now' : ''}" data-act="r-cell" data-v="${holes[k]}">${holes[k]}</th>`).join('')}<th class="sum">${label}</th></tr>
    <tr class="parrow"><td>Par</td>${idx.map((k) => `<td>${r.pars[k]}</td>`).join('')}<td class="sum">${add(r.pars)}</td></tr>
    ${orderedScores(r).map((s) => `<tr><td>${esc(first(s.userId))}</td>${idx.map((k) => cell(s, k)).join('')}<td class="sum">${add(s.strokes)}</td></tr>`).join('')}</table>`;
}
function cardTab(r, live) {
  const nineName = (k) => { const h = Holes.holeAt(r, k); return r.holes === 9 ? 'Tot' : h === 1 ? 'Out' : h === 10 ? 'In' : k ? '2nd' : '1st'; };
  const sc = orderedScores(r).map((s) => ({ s, t: totals(r, s) }));
  const full = sc.every((x) => x.t.n === r.holes), low = Math.min(...sc.map((x) => x.t.strokes));
  const lead = full && sc.length > 1 ? sc.filter((x) => x.t.strokes === low) : [];
  return `${cardReview(r)}<div class="full stack-g">
    <section class="card"><div class="results">${sc.map(({ s, t }) => `<div><div class="small-text dim">${esc(first(s.userId))}${lead.length === 1 && lead[0].s === s ? ' <span class="brass">won</span>' : ''}</div><div class="balance num">${t.n ? t.strokes : '–'}</div><div class="small-text dim num">${t.n ? toParText(t.toPar) : 'no scores yet'}${t.n && t.n < r.holes ? ` thru ${t.n}` : ''}</div></div>`).join('')}</div></section>
    <section class="card nines">${nineTable(r, 0, 9, nineName(0))}${r.holes === 18 ? nineTable(r, 9, 18, nineName(9)) : ''}
      <p class="tiny faint" style="margin:10px 0 0">Tap a score to change it.</p></section>
    ${live ? `<button class="big-btn block ${full ? 'primary' : ''}" data-act="r-finish" data-id="${r.id}">${icon('check')} Finish the round</button>`
    : `<section class="card flush list">${r.scores.some((s) => s.userId === S.me.id) ? linkRow(`#/r/${r.id}/post`, 'flag', 'Post to GHIN', 'Your adjusted score, hole by hole, ready to enter') : ''}
        ${linkRow(`#/money/add?${r.bookingId ? `b=${r.bookingId}&` : ''}cat=${encodeURIComponent('Food & drinks')}`, 'wallet', 'Split what you spent', 'Food, drinks, balls, carts')}
        ${r.bookingId ? linkRow(`#/b/${r.bookingId}`, 'cal', 'The tee time', 'Who paid at the counter, and what it cost') : ''}
        <button class="link-row" data-act="r-tab" data-v="shots"><span class="ic">${icon('target')}</span><span class="grow"><b>Shots</b><div class="small-text dim">What you hit on each hole, on the map</div></span><span class="faint">${icon('chev')}</span></button></section>`}</div>`;
}

// ---------- the ⋯ panel: things you need once in a while ----------
sheets.round = (sh) => {
  const r = roundById(sh.id); if (!r) return null;
  const hole = curHole(r), par = parAt(r, hole), f = sh.layout || (sh.layout = { holes: r.holes, startHole: r.startHole });
  const changed = f.holes !== r.holes || f.startHole !== r.startHole, nine = r.courseHoles === 9;
  return { title: 'Round options', body: `
    <h3>Which holes did you play?</h3>
    <div class="seg"><button data-act="l-holes" data-v="9" class="${f.holes === 9 ? 'on' : ''}">9 holes</button><button data-act="l-holes" data-v="18" class="${f.holes === 18 ? 'on' : ''}">18 holes</button></div>
    <label>Started on</label>${startPicker(f.startHole, 'l-start', nine)}
    ${changed ? `<p class="small-text dim">This becomes ${Holes.describe({ ...f, courseHoles: r.courseHoles }).toLowerCase()}. Your scores and shots stay, in the order you played them.</p><button class="primary block" data-act="l-save" data-id="${r.id}">Change the holes</button>` : ''}
    <h3>Par for hole ${hole}</h3>
    <div class="seg">${[3, 4, 5, 6].map((n) => `<button data-act="par" data-id="${r.id}" data-hole="${hole}" data-v="${n}" class="${n === par ? 'on' : ''}">${n}</button>`).join('')}</div>
    <p class="tiny faint" style="margin:6px 0 0">Only if the card is wrong: this corrects it for everyone who plays here.</p>
    <div class="list" style="margin-top:14px">
    ${S.features.vision ? `<button class="link-row" data-act="r-read" data-id="${r.id}"><span class="ic">${icon('camera')}</span><span class="grow"><b>Read a paper scorecard</b><div class="small-text dim">Snap it, check it, and the scores fill in</div></span></button>` : ''}
    ${r.finishedAt ? `<button class="link-row" data-act="r-reopen" data-id="${r.id}"><span class="ic">${icon('back')}</span><span class="grow"><b>Not finished yet</b><div class="small-text dim">Opens the round again</div></span></button>` : ''}
    <button class="link-row neg" data-act="del-round" data-id="${r.id}"><span class="ic">✕</span><span class="grow"><b>Delete this scorecard</b><div class="small-text dim">For everyone on it</div></span></button></div>` };
};
sheets.strokes = (sh) => {
  const r = roundById(sh.id); if (!r) return null;
  const x = strokesOn(r, Number(sh.u), Number(sh.hole));
  return { title: `${first(Number(sh.u))}, hole ${sh.hole}`, body: `<div class="picks many">${Array.from({ length: 15 }, (_, k) => k + 1).map((n) => `<button class="num ${x === n ? 'on' : ''}" data-act="score" data-u="${sh.u}" data-id="${r.id}" data-hole="${sh.hole}" data-v="${n}">${n}</button>`).join('')}</div>
    ${x ? `<button class="outline block" style="margin-top:12px" data-act="score" data-u="${sh.u}" data-id="${r.id}" data-hole="${sh.hole}" data-v="">Clear this score</button>` : ''}` };
};

// After a scorecard photo: who each written row belongs to, then fill the card.
function cardReview(r) {
  const R = ui.cardRead?.[r.id]; if (!R) return '';
  const opts = (k) => `<option value="">Skip this row</option>${r.scores.map((s) => `<option value="${s.userId}" ${R.map[k] === s.userId ? 'selected' : ''}>${esc(user(s.userId).name)}</option>`).join('')}`;
  return `<section class="card"><div class="card-head"><h2>From the photo</h2></div>
    ${R.read.players.length ? R.read.players.map((p, k) => `<label for="cr-${k}">“${esc(p.name || `Row ${k + 1}`)}” <span class="num faint">${p.strokes.map((x) => x ?? '·').join(' ')}</span></label><select id="cr-${k}" data-cr="${k}" data-rid="${r.id}">${opts(k)}</select>`).join('')
      : '<div class="empty">No scores could be read. Try a flatter, brighter photo.</div>'}
    ${R.read.pars ? `<div class="row" style="margin-top:12px"><span class="grow small-text">Use the pars printed on the card <span class="num faint">${R.read.pars.map((x) => x ?? '·').join(' ')}</span></span><button class="switch ${R.pars ? 'on' : ''}" data-act="cr-pars" data-id="${r.id}"></button></div>` : ''}
    <p class="tiny faint" style="margin:10px 0 0">Blank or unreadable holes keep what's already on the card. Check a few numbers before you fill it in.</p>
    <div class="row" style="margin-top:12px"><button class="grow outline" data-act="cr-cancel" data-id="${r.id}">Cancel</button>${R.read.players.length ? `<button class="grow primary" data-act="cr-fill" data-id="${r.id}">Fill in the card</button>` : ''}</div></section>`;
}
// Match written names to players by first name; anyone left over goes in order.
function matchRows(r, rows) {
  const left = r.scores.map((s) => s.userId), map = {};
  rows.forEach((p, k) => {
    const n = (p.name || '').toLowerCase().trim(); if (!n) return;
    const u = left.find((id) => { const f = user(id).name.toLowerCase().split(/\s+/)[0]; return f && (n.startsWith(f) || f.startsWith(n.split(/\s+/)[0])); });
    if (u) { map[k] = u; left.splice(left.indexOf(u), 1); }
  });
  rows.forEach((_, k) => { if (!(k in map) && left.length) map[k] = left.shift(); });
  return map;
}
async function fillFromCard(r) {
  const R = ui.cardRead[r.id];
  $$('[data-cr]').forEach((el) => { R.map[el.dataset.cr] = el.value ? Number(el.value) : null; });
  const cells = [];
  R.read.players.forEach((p, k) => { const uid = R.map[k]; if (uid) p.strokes.forEach((x, i) => { if (x) cells.push({ user: uid, hole: Holes.holeAt(r, i), strokes: x }); }); });
  if (R.pars && R.read.pars) await api('PUT', `/api/rounds/${r.id}`, { pars: r.pars.map((x, i) => R.read.pars[i] ?? x) });
  if (cells.length) adoptRound((await api('POST', `/api/rounds/${r.id}/scores`, { cells })).round); else await refresh(false);
  delete ui.cardRead[r.id]; render(); toast('Scorecard filled in');
}

// ---------- posting to GHIN ----------
// World Handicap System: each hole counts for at most net double bogey (par + 2 + any strokes you get
// there); with no Handicap Index yet, at most par + 5. Course handicap = index × slope / 113 + (rating − par).
function postingCalc(r, userId, teeName) {
  const c = S.courses.find((x) => x.id === r.courseId);
  const info = c?.info;
  const s = r.scores.find((x) => x.userId === userId);
  const u = userId === S.me.id ? S.me : user(userId);
  const index = userId === S.me.id ? S.me.hcp : null;
  const tee = info?.tees?.find((t) => t.name === teeName) || info?.tees?.[Math.min(1, (info?.tees?.length || 1) - 1)];
  const nine = r.holes === 9;
  const holes = r.pars.map((par, k) => ({ no: Holes.holeAt(r, k), par, hcp: info?.holes?.[Holes.groundHole(r, Holes.holeAt(r, k)) - 1]?.hcp ?? k + 1, strokes: s?.strokes[k] || null }));
  const par = holes.reduce((a, h) => a + h.par, 0);
  const rating = tee ? (nine && info.holes.length === 18 ? tee.rating / 2 : nine ? tee.rating / 2 : tee.rating) : null;
  const slope = tee?.slope || null;
  let ch = null;
  if (index != null && rating != null) ch = Math.round((nine ? index / 2 : index) * (slope / 113) + (rating - par));
  // Strokes received per hole: the hardest holes first (lowest handicap number).
  const order = [...holes].sort((a, b) => a.hcp - b.hcp);
  for (const h of holes) h.get = 0;
  if (ch != null) {
    if (ch >= 0) for (let i = 0; i < ch; i++) order[i % order.length].get++;
    else for (let i = 0; i < -ch; i++) order[order.length - 1 - (i % order.length)].get--;
  }
  for (const h of holes) {
    h.max = ch != null ? h.par + 2 + h.get : h.par + 5;
    h.adj = h.strokes ? Math.min(h.strokes, h.max) : null;
  }
  const done = holes.every((h) => h.strokes);
  const gross = holes.reduce((a, h) => a + (h.strokes || 0), 0), ags = holes.reduce((a, h) => a + (h.adj || 0), 0);
  const diff = done && !nine && rating != null ? Math.round(((113 / slope) * (ags - rating)) * 10) / 10 : null;
  return { u, tee, index, ch, holes, par, gross, ags, done, diff, rating, slope, info };
}
function viewPost(id) {
  const r = roundById(id);
  if (!r) return gone('Post to GHIN', '#/game', 'game', 'That scorecard isn’t here any more.');
  if (!r.scores.some((s) => s.userId === S.me.id)) return gone('Post to GHIN', `#/r/${id}`, 'game', 'You’re not on this card.');
  const c = S.courses.find((x) => x.id === r.courseId) || {};
  const teeName = teeOf(c)?.name;
  const p = postingCalc(r, S.me.id, teeName);
  return frame({
    title: 'Post to GHIN', back: `#/r/${id}/card`, tab: 'game',
    body: `<section class="card">
      <div class="over">${esc(r.course)} · ${fDay(r.playedOn)}${p.tee ? ` · ${esc(p.tee.name)} tees` : ''}</div>
      <div class="row" style="margin-top:10px">
        <div class="grow"><div class="over">Adjusted gross</div><div class="big num">${p.done ? p.ags : '–'}</div></div>
        <div class="grow"><div class="over">Gross</div><div class="big num">${p.gross || '–'}</div></div>
        <div class="grow"><div class="over">Course hcp</div><div class="big num">${p.ch ?? '–'}</div></div>
      </div>
      ${p.diff != null ? `<div class="small-text dim" style="margin-top:8px">Score differential about <b class="num">${p.diff}</b> (${p.rating} / ${p.slope}). GHIN works out the official one.</div>` : ''}
      ${p.index == null ? `<div class="note" style="margin-top:12px">No <a href="#/me/golf">Handicap Index</a> set, so each hole is capped at par + 5, the rule for golfers without an index.</div>` : ''}
      ${!p.done ? `<div class="note warn-note" style="margin-top:12px">Some holes have no score yet.</div>` : ''}
      ${p.info?.tees?.length ? `<div class="tees" style="margin-top:12px">${p.info.tees.map((t) => `<button class="${t.name === p.tee?.name ? 'on' : ''}" data-act="pick-tee" data-c="${c.id}" data-v="${esc(t.name)}"><span>${teeDot(t.name)}${esc(t.name)}</span><b class="num">${t.rating}/${t.slope}</b></button>`).join('')}</div>` : ''}
    </section>
    <section class="card cardtbl"><table>
      <tr><th>Hole</th><th>Par</th><th>Hcp</th><th>Score</th><th>Max</th><th class="sum">Post</th></tr>
      ${p.holes.map((h) => `<tr><td>${h.no}</td><td class="faint">${h.par}</td><td class="faint">${h.hcp}${h.get > 0 ? ` <span class="brass">${'•'.repeat(h.get)}</span>` : ''}</td><td>${h.strokes || '<span class="faint">·</span>'}</td><td class="faint">${h.max}</td><td class="sum ${h.adj != null && h.adj < (h.strokes || 0) ? 'brass' : ''}">${h.adj ?? ''}</td></tr>`).join('')}
    </table><div class="tiny faint" style="margin-top:8px">Dots: strokes you get on that hole. Gold numbers were capped.</div></section>
    <section class="card"><h2>In the GHIN app</h2>
      <ol class="small-text dim" style="margin:0 0 12px;padding-left:18px"><li>Post Score › pick ${esc(r.course)} and the ${esc(p.tee?.name || 'right')} tees.</li><li>Choose <b>Hole-by-Hole</b> and enter the Score column; GHIN applies the same caps.</li></ol>
      <div class="row"><button class="outline grow" data-act="ghin-copy" data-id="${r.id}">${icon('copy', 'sm')} Copy scores</button><a class="btn primary grow" href="https://www.ghin.com/" target="_blank" rel="noopener">Open GHIN</a></div></section>`,
  });
}

// ---------- buttons ----------
const here = (seg) => roundById(seg[1]);
function openPlay(q) {
  // Play goes straight to the round you're in; a tee time with a card goes to that card.
  const r = q.get('past') ? null : q.get('b') ? S.rounds.find((x) => x.bookingId === Number(q.get('b'))) : liveRound();
  if (!r) return viewStart(q);
  history.replaceState(null, '', `#/r/${r.id}`);
  return viewRound(['r', String(r.id)]);
}
screens.play = (seg, q) => openPlay(q);
screens.r = (seg) => (seg[2] === 'post' ? viewPost(Number(seg[1])) : viewRound(seg));
Object.assign(handlers, {
  // starting
  's-other': () => { const p = ui.setup; ui.setup = { key: p.key, course: '', holes: p.holes, startHole: 1, players: p.players }; render(); },
  's-course': (el, seg, v) => { readSetup(); ui.setup.course = v; render(); },
  's-holes': (el, seg, v) => { readSetup(); ui.setup.holes = Number(v); render(); },
  's-start': (el, seg, v) => { readSetup(); pickStart('s-start', v, (n) => { ui.setup.startHole = n; }); },
  's-player': (el, seg, v) => { readSetup(); const id = Number(v), p = ui.setup.players; ui.setup.players = p.includes(id) ? p.filter((x) => x !== id) : [...p, id]; render(); },
  's-go': () => startRound(),
  // playing
  'r-tab': (el, seg, v) => { history.replaceState(null, '', `#/r/${seg[1]}/${v}`); render(); window.scrollTo(0, 0); },
  hole: (el, seg, v) => { setHole(here(seg), v); T.suggest = null; render(); if (window.scrollY > 200) window.scrollTo(0, 0); },
  'r-cell': (el, seg, v) => { setHole(here(seg), v); history.replaceState(null, '', `#/r/${seg[1]}/score`); render(); window.scrollTo(0, 0); },
  score: (el, seg, v) => {
    const r = here(seg), hole = Number(el.dataset.hole) || curHole(r);
    ui.sheet = null; buzz();
    setScore(r, Number(el.dataset.u), hole, v ? Number(v) : null); render();
  },
  'r-finish': (el) => {
    const r = roundById(el.dataset.id), left = Holes.holesOf(r).filter((h) => !allIn(r, h));
    if (left.length && !confirm(`${left.length === 1 ? `Hole ${left[0]} has` : `${left.length} holes have`} a blank score. Finish anyway? You can fill it in later.`)) return;
    finishRound(r, true); history.replaceState(null, '', `#/r/${r.id}/card`); render(); window.scrollTo(0, 0);
  },
  'r-reopen': (el) => { ui.sheet = null; finishRound(roundById(el.dataset.id), false); render(); },
  par: async (el) => {
    const r = roundById(el.dataset.id), i = Holes.indexOf(r, el.dataset.hole);
    const x = await api('PUT', `/api/rounds/${r.id}`, { pars: r.pars.map((p, k) => (k === i ? Number(el.dataset.v) : p)) });
    ui.sheet = null; adoptRound(x.round); render(); toast(`Hole ${el.dataset.hole} is a par ${el.dataset.v} now`);
  },
  'l-holes': (el, seg, v) => { ui.sheet.layout.holes = Number(v); render(); },
  'l-start': (el, seg, v) => pickStart('l-start', v, (n) => { ui.sheet.layout.startHole = n; }),
  'l-save': async (el) => {
    if (waiting(Number(el.dataset.id)).length) return toast('Some scores are still waiting for signal. Try again once they’re sent.');
    const x = await api('PUT', `/api/rounds/${el.dataset.id}/layout`, ui.sheet.layout);
    const r = x.round, was = curHole(roundById(r.id)), to = x.moved?.find((m) => m[0] === was)?.[1];
    ui.sheet = null; adoptRound(r); T.data = null; T.roundId = null;
    delete holeOf[r.id]; STORE.drop(`gh-hole-${r.id}`); setHole(r, to || (Holes.indexOf(r, was) >= 0 ? was : firstOpenHole(r)));
    render(); toast(`Changed to ${Holes.describe(r).toLowerCase()}`);
  },
  'del-round': async (el) => { if (!confirm('Delete this scorecard for everyone on it?')) return; await api('DELETE', `/api/rounds/${el.dataset.id}`); ui.sheet = null; await refresh(false); go('#/game'); },
  // a photo of the paper card
  'r-read': async (el) => {
    const r = roundById(el.dataset.id);
    const read = await readPhoto('scorecard', { roundId: r.id }); if (!read) return;
    (ui.cardRead ||= {})[r.id] = { read, map: matchRows(r, read.players), pars: !!read.pars && !S.courses.find((c) => c.id === r.courseId)?.info };
    ui.sheet = null; history.replaceState(null, '', `#/r/${r.id}/card`); window.scrollTo(0, 0); render();
  },
  'cr-pars': (el) => { const R = ui.cardRead[el.dataset.id]; R.pars = !R.pars; el.classList.toggle('on'); },
  'cr-cancel': (el) => { delete ui.cardRead[el.dataset.id]; render(); },
  'cr-fill': (el) => fillFromCard(roundById(el.dataset.id)),
  'ghin-copy': async (el) => {
    const r = roundById(el.dataset.id), s = r.scores.find((x) => x.userId === S.me.id), t = totals(r, s);
    await navigator.clipboard.writeText(`${r.course} · ${fDay(r.playedOn)} · ${Holes.describe(r)}\n${Holes.holesOf(r).map((h, k) => `${h}: ${s.strokes[k] || '-'}`).join('  ')}\nTotal ${t.strokes} (${toParText(t.toPar)})`);
    toast('Copied your scores');
  },
});
// Keep the scorecard-photo row choices when the live refresh redraws the page.
document.addEventListener('change', (e) => { const el = e.target.closest?.('[data-cr]'), R = el && ui.cardRead?.[el.dataset.rid]; if (R) R.map[el.dataset.cr] = el.value ? Number(el.value) : null; });
