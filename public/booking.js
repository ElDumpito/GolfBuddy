'use strict';
// One tee time: its page (in the order you need things on the day) and the form to add or change it.
// ---------- the Round Brief (fetched per tee time, kept for 10 minutes) ----------
function loadBrief(id, force) {
  const cur = ui.briefs[id];
  if (cur && (cur.loading || (!force && Date.now() - cur.at < 10 * MIN))) return cur.data;
  ui.briefs[id] = { ...cur, loading: true, at: Date.now() };
  api('GET', `/api/bookings/${id}/brief`).then((d) => { ui.briefs[id] = { data: d, at: Date.now() }; renderSoon(); })
    .catch(() => { ui.briefs[id] = { data: cur?.data || null, at: Date.now(), failed: true }; });
  return cur?.data;
}

// ---------- tee times ----------
function deadlinePill(b) {
  const now = Date.now();
  if (b.status === 'cancelled') return `<span class="pill bad">Cancelled</span>`;
  if (b.teeAt < now) return `<span class="pill">Played</span>`;
  if (now < b.cancelAt) {
    const left = b.cancelAt - now;
    return `<span class="pill ${left < S.remindHours * HOUR ? 'warn' : 'ok'}">Free cancel · ${dur(left)} left</span>`;
  }
  return `<span class="pill">Locked in</span>`;
}
function rosterChips(b) {
  return b.roster.map((r) => `<span class="pill ${r.rsvp === 'out' ? 'bad' : 'ok'}">${r.rsvp === 'out' ? '✕' : icon('check', 'sm')} ${esc(first(r.userId))}</span>`).join('');
}
function glance(b, br) {
  const w = br?.weather, l = br?.leave, sun = br?.sun;
  const cell = (k, ic, v, s) => `<div><div class="k">${icon(ic, 'sm')}${k}</div><div class="v">${v}</div><div class="s">${s || '&nbsp;'}</div></div>`;
  const wx = !br ? cell('Weather', 'sun', '<span class="faint">…</span>')
    : w?.at ? cell('Weather', skyIcon(w.at.sky), `${w.at.temp}°`, w.at.pop >= 20 ? `${w.at.pop}% rain` : esc(w.at.sky))
    : w?.status === 'later' ? cell('Weather', 'cloud', '<span class="faint">—</span>', `Forecast ${fDay(w.opensAt)}`) : cell('Weather', 'cloud', '<span class="faint">—</span>', 'Unavailable');
  const lv = !br ? cell('Leave by', 'car', '<span class="faint">…</span>')
    : l?.status === 'ok' ? cell('Leave by', 'car', fTime(l.at), `${l.minutes} min drive`)
    : l?.status === 'nohome' ? cell('Leave by', 'car', '<span class="faint">—</span>', 'Add your address')
    : l?.status === 'nokey' ? cell('Leave by', 'car', '<span class="faint">—</span>', 'Needs Google key') : cell('Leave by', 'car', '<span class="faint">—</span>', 'Unavailable');
  const dl = !sun ? cell('Daylight', 'sunset', '<span class="faint">—</span>')
    : sun.beforeSunrise ? cell('Sunrise', 'sun', fTime(sun.sunrise), `Tee ${dur(sun.sunrise - b.teeAt)} before`)
    : cell('Sunset', 'sunset', fTime(sun.sunset), sun.pastDark ? 'Finish after dark' : sun.pastSunset ? 'Finish near dusk' : `Done ~${fTime(sun.finish).replace(/\s?[AP]M$/, '')}`);
  return `<div class="glance">${wx}${lv}${dl}</div>`;
}
// --- the brief sections on a tee time ---
function briefWeather(b, w) {
  if (!w) return `<div class="bline"><span class="ic">${icon('cloud')}</span><div class="grow dim small-text">Checking the forecast…</div></div>`;
  if (w.status === 'later') return `<div class="bline"><span class="ic">${icon('cloud')}</span><div class="grow"><div class="mid">Forecast opens ${fDay(w.opensAt)}</div><div class="small-text dim">The National Weather Service forecasts 7 days out.</div></div></div>`;
  if (w.status === 'error' || !w.at) return `<div class="bline"><span class="ic">${icon('cloud')}</span><div class="grow small-text dim">Weather is unavailable right now.</div></div>`;
  const a = w.at;
  return `<div class="bline"><span class="ic">${icon(skyIcon(a.sky))}</span><div class="grow">
      <div class="row"><span class="big">${a.temp}°</span><span class="dim grow">${esc(a.sky)}</span></div>
      <div class="small-text dim" style="margin-top:4px">${w.lo != null && w.lo !== w.hi ? `${w.lo}–${w.hi}° over the round · ` : ''}${icon('wind', 'sm')} ${w.windMax ?? a.wind ?? '?'} mph ${esc(a.dir || '')} · ${w.popMax ?? a.pop ?? 0}% chance of rain</div></div></div>
    ${w.hours?.length > 1 ? `<div class="hours">${w.hours.slice(0, 6).map((h) => `<div>${fmt(h.s, { hour: 'numeric' })}<b>${h.t}°</b>${h.p >= 20 ? `${h.p}%` : `${h.w ?? ''} mph`}</div>`).join('')}</div>` : ''}
    ${w.text ? `<p class="small-text dim" style="margin:10px 0 0">${esc(w.text)}</p>` : ''}`;
}
function briefDaylight(b, s) {
  if (!s) return '';
  const span = s.lastLight - s.firstLight, pct = (t) => Math.max(0, Math.min(100, ((t - s.firstLight) / span) * 100));
  const warn = s.pastDark ? `A ${b.holes}-hole round from ${fTime(b.teeAt)} runs until about ${fTime(s.finish)}, after dark (${fTime(s.lastLight)}).`
    : s.pastSunset ? `You'll likely finish around sunset; last light is ${fTime(s.lastLight)}.`
    : s.beforeSunrise ? `You tee off ${dur(s.sunrise - b.teeAt)} before sunrise; first light is ${fTime(s.firstLight)}.` : '';
  return `<div class="bline"><span class="ic">${icon('sunset')}</span><div class="grow">
      <div class="row"><span class="mid nowrap" style="margin-right:auto">${fTime(s.sunrise)} – ${fTime(s.sunset)}</span><span class="small-text dim">last light ${fTime(s.lastLight)}</span></div>
      <div class="daybar"><span class="span" style="left:${pct(b.teeAt)}%;width:${Math.max(2, pct(s.finish) - pct(b.teeAt))}%"></span></div>
      <div class="row tiny faint"><span class="grow">First light ${fTime(s.firstLight)}</span><span>Your round ${fTime(b.teeAt)}–${fTime(s.finish)}</span></div>
      ${warn ? `<div class="note ${s.pastDark ? 'warn-note' : ''}" style="margin-top:10px">${warn}</div>` : ''}</div></div>`;
}
function briefLeave(b, l) {
  if (!l) return `<div class="bline"><span class="ic">${icon('car')}</span><div class="grow dim small-text">Working out the drive…</div></div>`;
  if (l.status === 'nohome') return `<div class="bline"><span class="ic">${icon('car')}</span><div class="grow"><div class="mid">When to leave</div><div class="small-text dim"><a href="#/me/travel">Add your home address</a> to see when to leave, with traffic for that time of day.</div></div></div>`;
  if (l.status === 'nokey') return `<div class="bline"><span class="ic">${icon('car')}</span><div class="grow"><div class="mid">When to leave</div><div class="small-text dim">Turns on once the Google key is added in Me › Admin.</div></div></div>`;
  if (l.status !== 'ok') return `<div class="bline"><span class="ic">${icon('car')}</span><div class="grow small-text dim">Drive time unavailable right now.</div></div>`;
  const extra = l.minutes - l.usual;
  return `<div class="bline"><span class="ic">${icon('car')}</span><div class="grow">
    <div class="row"><span class="over grow">Leave home by</span></div>
    <div class="row"><span class="big">${fTime(l.at)}</span><span class="dim small-text grow">to arrive ${fTime(l.arrive)}, ${Math.round((b.teeAt - l.arrive) / MIN)} min early</span></div>
    <div class="small-text dim" style="margin-top:4px">${l.minutes} min · ${l.miles} mi in expected traffic${extra > 4 ? ` (${extra} min more than an empty road)` : ''}. Checked ${fTime(l.checked)}.</div></div></div>`;
}
function briefWake(b, w) {
  if (!w || b.teeAt < Date.now()) return '';
  const people = w.people.filter((p) => !p.out);
  const line = (p) => {
    const nm = p.userId === S.me.id ? 'You' : esc(user(p.userId).name.split(/\s+/)[0]);
    if (!p.ready) return `<div class="small-text dim">${nm}: not set up${p.userId === S.me.id ? ` (<a href="#/me/travel">set it up</a>)` : ''}</div>`;
    const st = p.done === 'answered' ? 'answered ✓' : p.done === 'missed' ? 'didn’t pick up' : p.done === 'push-only' ? 'notified (no call: phone service not set up)'
      : p.skipped ? 'skipped, booked too late' : p.tries ? `called ${p.tries}×` : p.callAt ? `rings at ${fTime(p.callAt)}${p.estimate ? ' (estimate)' : ''}` : 'will ring 30 min before leave-by';
    return `<div class="small-text">${nm}: <span class="dim">${st}</span></div>`;
  };
  return `<div class="bline"><span class="ic">${icon('alarm')}</span><div class="grow">
    <div class="row"><span class="mid grow">Wake-up call</span><button class="switch ${w.on ? 'on' : ''}" data-act="wake-toggle" data-id="${b.id}" data-v="${w.on ? 0 : 1}" aria-label="Wake-up call"></button></div>
    <div class="tiny faint" style="margin:2px 0 8px">${w.auto ? `Automatic: ${w.on ? 'on because it’s before 8 a.m.' : 'off for tee times after 8 a.m.'}` : `Switched ${w.on ? 'on' : 'off'} for this tee time · <a href="#" data-act="wake-auto" data-id="${b.id}">reset</a>`}</div>
    ${w.on ? people.map(line).join('') : ''}${!S.features.calls && w.on ? `<div class="tiny faint" style="margin-top:6px">Until the phone service is set up, this arrives as a notification instead of a call.</div>` : ''}</div></div>`;
}
function scorecardTable(info, tee) {
  const holes = info.holes, t = info.tees.find((x) => x.name === tee) || info.tees[0];
  const n = holes.length, split = n === 18;
  const ys = t?.holes;
  const sum = (arr, a, z) => arr.slice(a, z).reduce((s, x) => s + (x || 0), 0);
  const cols = (fn, out, inn, tot) => holes.map((h, k) => `<td>${fn(h, k)}</td>${split && k === 8 ? `<td class="sum">${out}</td>` : ''}`).join('') + (split ? `<td class="sum">${inn}</td>` : '') + `<td class="sum">${tot}</td>`;
  const pars = holes.map((h) => h.par);
  return `<div class="cardtbl"><table>
    <tr><th>Hole</th>${holes.map((_, k) => `<th>${k + 1}</th>${split && k === 8 ? '<th class="sum">Out</th>' : ''}`).join('')}${split ? '<th class="sum">In</th>' : ''}<th class="sum">Tot</th></tr>
    ${ys ? `<tr><td>${teeDot(t.name)}${esc(t.name)}</td>${cols((h, k) => ys[k], sum(ys, 0, 9), sum(ys, 9, 18), sum(ys, 0, n))}</tr>` : ''}
    <tr><td>Par</td>${cols((h) => h.par, sum(pars, 0, 9), sum(pars, 9, 18), sum(pars, 0, n))}</tr>
    <tr><td class="faint">Hcp</td>${cols((h) => `<span class="faint">${h.hcp ?? ''}</span>`, '', '', '')}</tr>
  </table></div>`;
}
function briefCourse(b, c) {
  const info = c.info;
  if (!info) return `<div class="bline"><span class="ic">${icon('flag')}</span><div class="grow small-text dim">No scorecard on file for this course yet. Add pars and notes from <a href="#/course/${c.id}">the course page</a>.</div></div>`;
  const t = teeOf(c), tee = t?.name;
  const hardest = info.holes.reduce((a, h, k) => (h.hcp === 1 ? k + 1 : a), null);
  return `<div class="bline"><span class="ic">${icon('flag')}</span><div class="grow">
      <div class="row"><span class="mid grow">Par ${info.par}${t ? ` · ${t.yards.toLocaleString()} yds` : ''}</span>${t ? `<span class="small-text dim">${t.rating} / ${t.slope}</span>` : ''}</div>
      <div class="small-text dim">${info.holes.length} holes${info.built ? ` · opened ${info.built}` : ''}${hardest ? ` · hardest: #${hardest}` : ''}</div></div></div>
    ${info.tees.length ? `<div class="tees" style="margin-top:12px">${info.tees.map((x) => `<button class="${x.name === tee ? 'on' : ''}" data-act="pick-tee" data-c="${c.id}" data-v="${esc(x.name)}"><span>${teeDot(x.name)}${esc(x.name)}</span><b class="num">${x.yards.toLocaleString()}</b></button>`).join('')}</div>` : ''}
    <details style="margin-top:8px"><summary>Hole-by-hole scorecard</summary>${scorecardTable(info, tee)}</details>
    ${info.notes?.length ? `<div class="over" style="margin:14px 0 8px">Good to know</div><ul class="fyi">${info.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
    ${info.source ? `<div class="tiny faint">Scorecard: ${esc(info.source)}</div>` : ''}`;
}

function viewBooking(id) {
  const b = S.bookings.find((x) => x.id === id);
  if (!b) return gone('Tee time', '#/', 'tee', "That tee time isn't here any more.");
  const c = courseOf(b), br = loadBrief(b.id);
  const mine = b.roster.find((r) => r.userId === S.me.id);
  const exps = S.expenses.filter((e) => e.bookingId === b.id);
  const round = S.rounds.find((r) => r.bookingId === b.id);
  const ids = b.roster.map((r) => r.userId), due = Math.max(0, b.total - b.deposit);
  const cancelled = b.status === 'cancelled', ahead = !cancelled && b.teeAt > Date.now();
  const upcoming = !cancelled && b.teeAt > Date.now() - 6 * HOUR;
  const website = c.website || c.bookUrl;

  const scoring = cancelled ? '' : round ? `<section class="card"><div class="card-head"><h2>${isLive(round) ? 'Playing now' : 'How it went'}</h2><span class="small-text dim">${Holes.describe(round)}</span></div>${roundSummary(round)}
      <a class="btn ${isLive(round) ? 'primary' : ''} block" style="margin-top:12px" href="#/r/${round.id}">${isLive(round) ? `${icon('flag')} Go to hole ${curHole(round)}` : 'Open the scorecard'}</a></section>`
    : roundDay(b) ? `<a class="btn primary block big-btn" href="#/play?b=${b.id}">${icon('flag')} Start the round</a>`
    : !ahead ? `<a class="btn block" href="#/play?b=${b.id}">${icon('card')} Add the scores for this round</a>` : '';
  const rsvp = ahead ? `<section class="card"><div class="card-head"><h2>Who's in</h2><div class="who">${rosterChips(b)}</div></div>
      <div class="seg"><button data-act="rsvp" data-v="in" class="${mine && mine.rsvp !== 'out' ? 'on' : ''}">I'm in</button><button data-act="rsvp" data-v="out" class="${mine?.rsvp === 'out' ? 'on' : ''}">I'm out</button></div></section>` : '';
  const day = upcoming ? `<section class="card"><div class="card-head"><h2>The day</h2>${br ? `<button class="quiet chip" data-act="brief-refresh" data-id="${b.id}" aria-label="Refresh">↻</button>` : ''}</div>
      ${ahead ? `<div class="brief-sec">${briefLeave(b, br?.leave)}</div>` : ''}
      <div class="brief-sec">${briefWeather(b, br?.weather)}</div>
      ${br?.sun ? `<div class="brief-sec">${briefDaylight(b, br.sun)}</div>` : ''}
      ${briefWake(b, br?.wake) ? `<div class="brief-sec">${briefWake(b, br?.wake)}</div>` : ''}</section>` : '';
  const course = c.id ? `<section class="card"><div class="card-head"><h2>The course</h2></div>${briefCourse(b, c)}</section>` : '';
  const spend = `<section class="card"><div class="card-head"><h2>Spent on this round</h2></div>
      <div class="list">${exps.length ? exps.map(expenseLine).join('') : `<div class="empty">Nothing yet.</div>`}</div>
      <div class="chips" style="margin-top:12px">
        <a class="btn chip" href="#/money/add?b=${b.id}&cat=${encodeURIComponent('Food & drinks')}">${icon('plus', 'sm')} Food &amp; drinks</a>
        <a class="btn chip" href="#/money/add?b=${b.id}&cat=${encodeURIComponent('Pro shop')}">${icon('plus', 'sm')} Pro shop</a>
        <a class="btn chip" href="#/money/add?b=${b.id}">${icon('plus', 'sm')} Other</a></div></section>`;
  const end = `<section class="row">
      ${cancelled ? `<button class="grow" data-act="restore" data-id="${b.id}">Put it back on</button>` : ahead ? `<button class="danger grow" data-act="cancel" data-id="${b.id}">Cancel this tee time</button>` : ''}
      ${b.createdBy === S.me.id || S.me.admin ? `<button class="quiet" data-act="delete-booking" data-id="${b.id}">Delete</button>` : ''}</section>`;

  return frame({
    title: '', back: '#/', tab: 'tee', cls: 'cols', right: `<a class="btn quiet" href="#/b/${b.id}/edit">${icon('edit')} Edit</a>`,
    body: `<div class="full stack-g"><section class="headline">
        <div class="row"><span class="over grow">${esc(until(b.teeAt, b.holes))}</span>${deadlinePill(b)}</div>
        <div class="course">${esc(b.course)}</div>
        <div class="when">${fLongDay(b.teeAt)} · ${fTime(b.teeAt)}</div>
        <div class="small-text dim" style="margin-top:6px">${Holes.describe({ ...b, courseHoles: c.info?.holes?.length })} · ${b.players} player${b.players === 1 ? '' : 's'} · booked by ${b.bookerId === S.me.id ? 'you' : esc(first(b.bookerId))}</div>
      </section>
      <section class="quick">
        <a class="btn" href="${mapsUrl(b)}" target="_blank" rel="noopener">${icon('nav')}Directions</a>
        ${c.phone ? `<a class="btn" href="${telUrl(c.phone)}">${icon('phone')}Call</a>` : `<button disabled>${icon('phone')}Call</button>`}
        ${website ? `<a class="btn" href="${esc(website)}" target="_blank" rel="noopener">${icon('globe')}Website</a>` : `<button disabled>${icon('globe')}Website</button>`}
        <a class="btn" href="${gcalUrl(b)}" target="_blank" rel="noopener">${icon('cal')}Calendar</a>
      </section></div>
    <div class="stack-g">${scoring}${rsvp}${day}${upcoming ? '' : spend}</div>
    <div class="stack-g">${bookingCard(b, ids, due)}${upcoming ? spend : ''}${course}${end}</div>`,
  });
}

// --- the booking: price (with where it comes from), walk or ride, deposit, and who paid the rest ---
const paidButtons = (b) => `<div class="seg" style="margin-top:8px"><button data-act="paid" data-id="${b.id}" data-v="" class="${!b.balanceBy ? 'on' : ''}">Not yet</button>${b.roster.map((r) => `<button data-act="paid" data-id="${b.id}" data-v="${r.userId}" class="${b.balanceBy === r.userId ? 'on' : ''}">${esc(first(r.userId))} paid</button>`).join('')}</div>`;
const RIDES = [['walk', 'Walk'], ['push', 'Push cart'], ['cart', 'Riding cart']];
function bookingCard(b, ids, due) {
  const q = S.quotes?.[b.id];
  const priced = q && !q.unavailable, card = isLaCityName(b.course) && S.me.cardNo;
  const rideNote = { walk: 'walking', push: 'renting push carts', cart: 'riding (a cart seat each)' }[b.ride] || 'walking';
  const upcoming = b.status !== 'cancelled';
  return `<section class="card"><div class="card-head"><h2>At the counter</h2></div>
    <div class="kv">
      ${card ? `<span>Your Player Card</span><span><button class="chip" data-act="copy" data-v="${esc(S.me.cardNo)}">${esc(S.me.cardNo)} ${icon('copy', 'sm')}</button></span>` : ''}
      ${b.cancelAt ? `<span>Free cancel until</span><span>${fWhen(b.cancelAt)}</span>` : ''}
      ${b.confirmation ? `<span>Confirmation</span><span><button class="chip" data-act="copy" data-v="${esc(b.confirmation)}">${esc(b.confirmation)} ${icon('copy', 'sm')}</button></span>` : ''}
      <span>Total cost</span><span class="num">${b.total ? money(b.total) : '<span class="faint">not entered</span>'}${b.priceAuto ? ' <span class="pill ok">L.A. City rate</span>' : ''}</span>
      <span>Deposit</span><span>${b.deposit ? `${money(b.deposit)} by ${esc(first(b.bookerId))}${priced ? ', counts toward the total' : ''}` : '<span class="faint">none</span>'}</span>
      ${b.address ? `<span>Address</span><span>${esc(b.address)}</span>` : ''}
      ${b.source ? `<span>Added from</span><span>${esc(b.source)}</span>` : ''}
    </div>
    ${priced ? `<div class="note" style="margin-top:12px">${esc(q.label)}: <b class="num">${money(q.green)}</b> each${q.rideFee ? ` + ${money(q.rideFee)} ${b.ride === 'cart' ? 'cart seat' : 'push cart'}` : ''}, ${rideNote}${q.players > 1 ? ` × ${q.players}` : ''} = <b class="num">${money(q.total)}</b>.
      ${b.priceAuto ? '' : q.total !== b.total ? ` <button class="chip" data-act="use-rate" data-id="${b.id}">Use ${money(q.total)}</button>` : ''}
      <div class="tiny faint" style="margin-top:4px">From the City's published rates, checked ${esc(q.checked)}. Player Card twilight starts at ${q.twilightAt > 12 ? q.twilightAt - 12 : q.twilightAt} p.m. that day.${q.rideNote ? ' ' + esc(q.rideNote) + '.' : ''}</div></div>` : ''}
    ${upcoming ? `<div class="over" style="margin:16px 0 8px">Getting around</div>
      <div class="seg">${RIDES.map(([k, l]) => `<button data-act="ride" data-id="${b.id}" data-v="${k}" class="${(b.ride || 'walk') === k ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}
    ${b.total > b.deposit ? `<div class="over" style="margin:16px 0 0">Due at the course: ${money(due)}${b.deposit ? ` after the ${money(b.deposit)} deposit` : ''}</div>
      ${paidButtons(b)}
      <div class="tiny faint" style="margin-top:6px">${b.balanceBy ? `In Money as green fees paid by ${esc(first(b.balanceBy))}, split ${ids.length} ways. It follows the total if that changes.` : 'Tap who paid at check-in; it goes into Money split evenly.'}</div>` : ''}
    ${b.notes ? `<p class="small-text dim" style="white-space:pre-wrap;margin:12px 0 0">${esc(b.notes)}</p>` : ''}</section>`;
}

// ---------- add / edit a tee time ----------
// Who's in by default: you and your one Homie; with more Homies, just you (tap to add the group).
const defaultGroup = () => { const h = S.users.filter((u) => u.homie).map((u) => u.id); return h.length === 1 ? [S.me.id, h[0]] : [S.me.id]; };
// People you can put on a tee time or scorecard: you and your Homies (plus anyone already on it).
const pickable = (extra = []) => S.users.filter((u) => u.id === S.me.id || u.homie || extra.includes(u.id));
function blankForm() {
  const tomorrow = laParts(Date.now() + 24 * HOUR).date;
  return { course: '', date: tomorrow, time: '07:00', players: 2, holes: 18, startHole: 1, bookerId: S.me.id, roster: defaultGroup(), total: '', deposit: '',
    cancelHours: 24, confirmation: '', address: '', phone: '', notes: '', source: 'Manual', paste: '', ride: 'walk', balanceBy: '', autoPrice: true };
}
function formFromBooking(b) {
  const p = laParts(b.teeAt);
  return { id: b.id, course: b.course, date: p.date, time: p.time, players: b.players, holes: b.holes, startHole: b.startHole, bookerId: b.bookerId, roster: b.roster.map((r) => r.userId),
    total: dollars(b.total), deposit: dollars(b.deposit), cancelHours: Math.round((b.teeAt - b.cancelAt) / HOUR), confirmation: b.confirmation, address: b.address,
    phone: '', notes: b.notes, source: b.source, ride: b.ride || 'walk', balanceBy: b.balanceBy || '', autoPrice: b.priceAuto };
}
// Ask the server what the City charges for what's in the form (debounced), then show it.
let quoteT = null;
function refreshFormQuote() {
  clearTimeout(quoteT);
  quoteT = setTimeout(async () => {
    const f = ui.form; if (!f || !$('#bf')) return;
    if (!isLaCityName(f.course) || !f.date || !f.time) { f.quote = null; paintQuote(); return; }
    const qs = new URLSearchParams({ course: f.course, teeAt: laTime(f.date, f.time), holes: f.holes, players: f.players, ride: f.ride, roster: f.roster.join(',') });
    try { f.quote = (await api('GET', `/api/quote?${qs}`)).quote; } catch { f.quote = null; }
    paintQuote();
  }, 250);
}
const isLaCityName = (n) => /rancho|wilson|harding|roosevelt/i.test(n || '');
function paintQuote() {
  const el = $('#f-quote'); if (!el) return;
  const q = ui.form.quote;
  el.innerHTML = q && !q.unavailable ? `${esc(q.label)}: ${money(q.green)} each${q.rideFee ? ` + ${money(q.rideFee)}` : ''} × ${q.players} = <b class="num">${money(q.total)}</b>` : '';
  const t = $('#f-total');
  if (t && ui.form.autoPrice && q && !q.unavailable) { t.value = dollars(q.total); }
}
function viewForm(id) {
  const editing = !!id;
  if (!ui.form || (ui.form.id || null) !== (id || null)) {
    const b = editing && S.bookings.find((x) => x.id === id);
    ui.form = b ? formFromBooking(b) : blankForm();
    if (!editing && ui.shareText) { ui.form.paste = ui.shareText; ui.shareText = null; setTimeout(() => readPaste(), 0); }
  }
  const f = ui.form;
  const opt = (v, cur, label = v) => `<option value="${esc(v)}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(label)}</option>`;
  return frame({
    title: editing ? 'Edit tee time' : 'New tee time', back: editing ? `#/b/${id}` : '#/', tab: 'tee',
    body: `${editing ? '' : `<section class="card"><h2>Paste the confirmation</h2>
      <textarea id="paste" placeholder="Paste the confirmation email (L.A. City, GolfNow, foreUP or anything else) and tap Read it.">${esc(f.paste)}</textarea>
      <div class="row" style="margin-top:10px"><button class="primary" data-act="read-paste">Read it</button><button class="outline" data-act="paste-clip">Paste from clipboard</button></div>
      <p class="tiny faint" style="margin:10px 0 0">Tip: in Gmail, long-press the email text › Select all › Share › GolfHomie.</p></section>`}
    <section class="card" id="bf">
      <label for="f-course" style="margin-top:0">Course</label><input id="f-course" list="courses" value="${esc(f.course)}" placeholder="Rancho Park" autocomplete="off">
      <datalist id="courses">${S.courses.map((c) => `<option value="${esc(c.name)}">`).join('')}</datalist>
      <div class="grid2"><div><label for="f-date">Date</label><input id="f-date" type="date" value="${esc(f.date)}"></div>
        <div><label for="f-time">Tee time</label><input id="f-time" type="time" value="${esc(f.time)}"></div></div>
      <div class="grid2"><div><label for="f-players">Players in the booking</label><select id="f-players">${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => opt(n, f.players)).join('')}</select></div>
        <div><label>Holes</label><div class="seg"><button data-act="holes" data-v="18" class="${f.holes === 18 ? 'on' : ''}">18</button><button data-act="holes" data-v="9" class="${f.holes === 9 ? 'on' : ''}">9</button></div></div></div>
      <label for="f-start">Starting hole</label>${startPicker(f.startHole, 'f-start-hole')}
      <label for="f-booker">Booked (and deposit paid) by</label><select id="f-booker">${S.users.map((u) => opt(u.id, f.bookerId, u.name)).join('')}</select>
      <label>Who's splitting it</label><div class="chips">${pickable(f.roster).map((u) => `<button class="chip ${f.roster.includes(u.id) ? 'on' : ''}" data-act="roster" data-v="${u.id}">${esc(u.name)}</button>`).join('')}</div>
      <label>Getting around</label><div class="seg">${RIDES.map(([k, l]) => `<button data-act="f-ride" data-v="${k}" class="${f.ride === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="grid2"><div><label for="f-total">Total cost ($)</label><input id="f-total" inputmode="decimal" value="${esc(f.total)}" placeholder="0" ${f.autoPrice && isLaCityName(f.course) ? 'readonly' : ''}></div>
        <div><label for="f-deposit">Deposit paid ($)</label><input id="f-deposit" inputmode="decimal" value="${esc(f.deposit)}" placeholder="0"></div></div>
      ${isLaCityName(f.course) ? `<div class="row" style="margin-top:8px"><span class="grow tiny faint" id="f-quote"></span><button class="chip ${f.autoPrice ? 'on' : ''}" data-act="f-auto">${f.autoPrice ? 'City rate ✓' : 'Use City rate'}</button></div>` : ''}
      <label for="f-balance">The rest, paid at the course by</label><select id="f-balance"><option value="">Not paid yet</option>${S.users.map((u) => opt(u.id, f.balanceBy, u.name)).join('')}</select>
      <details id="f-more" ${f.more ? 'open' : ''} style="margin-top:14px"><summary>Cancellation, confirmation number, address, notes</summary>
      <div class="grid2"><div><label for="f-cancel">Free cancel (hours before)</label><input id="f-cancel" inputmode="numeric" value="${esc(f.cancelHours)}"></div>
        <div><label for="f-conf">Confirmation #</label><input id="f-conf" value="${esc(f.confirmation)}"></div></div>
      <label for="f-address">Address (for directions)</label><input id="f-address" value="${esc(f.address)}">
      <label for="f-notes">Notes</label><textarea id="f-notes" rows="3">${esc(f.notes)}</textarea></details>
      <button class="primary block" style="margin-top:16px" data-act="save-booking">${editing ? 'Save changes' : 'Add tee time'}</button>
      <p class="tiny faint" style="margin:10px 0 0">The deposit is split evenly among the people above and shows up in Money right away. Everyone else on it gets a notification.</p>
    </section>`,
  });
}
function readFormInputs() {
  const f = ui.form; if (!f || !$('#bf')) return;
  const v = (id) => $('#' + id)?.value ?? '';
  Object.assign(f, { course: v('f-course'), date: v('f-date'), time: v('f-time'), players: Number(v('f-players')), bookerId: Number(v('f-booker')),
    total: v('f-total'), deposit: v('f-deposit'), cancelHours: v('f-cancel'), confirmation: v('f-conf'), address: v('f-address'), notes: v('f-notes'), balanceBy: v('f-balance') });
  f.more = !!$('#f-more')?.open;
  if ($('#paste')) f.paste = $('#paste').value;
}
async function readPaste() {
  readFormInputs();
  const text = ui.form.paste;
  if (!text.trim()) return toast('Paste the email text first');
  try {
    const r = await api('POST', '/api/parse', { text });
    const f = ui.form;
    if (r.course) f.course = r.course;
    if (r.teeAt) { const p = laParts(r.teeAt); f.date = p.date; f.time = p.time; } else if (r.date) f.date = r.date;
    if (r.players) f.players = r.players;
    if (r.holes) f.holes = r.holes;
    if (r.startHole) f.startHole = r.startHole;
    if (r.bookerId) f.bookerId = r.bookerId;
    if (!f.roster.includes(f.bookerId)) f.roster.push(f.bookerId);
    if (r.total != null) { f.total = dollars(r.total); f.autoPrice = false; }
    if (r.deposit != null) f.deposit = dollars(r.deposit);
    if (r.cancelHours != null) f.cancelHours = r.cancelHours;
    if (r.confirmation) f.confirmation = r.confirmation;
    if (r.address) f.address = r.address;
    if (r.notes) f.notes = r.notes;
    f.source = r.source || 'Pasted';
    render();
    toast(r.missing.length ? `Read it. Please fill in: ${r.missing.map((m) => ({ teeAt: 'date/time', course: 'course', players: 'players' }[m])).join(', ')}` : `Read it from ${r.source}. Check it over, then save.`);
  } catch (e) { toast(e.message); }
}
async function saveBooking() {
  readFormInputs();
  const f = ui.form;
  if (!f.date || !f.time) return toast('Pick the date and tee time');
  const auto = f.autoPrice && isLaCityName(f.course);
  const body = { course: f.course, teeAt: laTime(f.date, f.time), players: f.players, holes: f.holes, startHole: f.startHole, bookerId: f.bookerId, roster: f.roster, total: auto ? '' : f.total, deposit: f.deposit,
    cancelHours: Number(f.cancelHours), confirmation: f.confirmation, address: f.address, notes: f.notes, source: f.source, ride: f.ride, balanceBy: f.balanceBy ? Number(f.balanceBy) : null, autoPrice: auto };
  try {
    const r = f.id ? await api('PUT', `/api/bookings/${f.id}`, body) : await api('POST', '/api/bookings', body);
    ui.form = null; delete ui.briefs[r.booking.id];
    await refresh(false);
    toast(f.id ? 'Saved' : 'Tee time added');
    go(`#/b/${r.booking.id}`);
  } catch (e) { toast(e.message); }
}
// Hole 1, hole 10, or any other (shotgun starts).
function startPicker(cur, act, course9) {
  const other = cur !== 1 && (course9 || cur !== 10);
  const max = course9 ? 9 : 18;
  return `<div class="seg"><button data-act="${act}" data-v="1" class="${cur === 1 ? 'on' : ''}">Hole 1</button>${course9 ? '' : `<button data-act="${act}" data-v="10" class="${cur === 10 ? 'on' : ''}">Hole 10</button>`}
    <button data-act="${act}" data-v="other" class="${other ? 'on' : ''}">${other ? `Hole ${cur}` : 'Another'}</button></div>
    ${other || ui.pickStart === act ? `<div class="holegrid" style="margin-top:8px">${Array.from({ length: max }, (_, k) => `<button data-act="${act}" data-v="${k + 1}" class="${cur === k + 1 ? 'on' : ''}">${k + 1}</button>`).join('')}</div>` : ''}`;
}
const pickStart = (act, v, set) => { if (v === 'other') ui.pickStart = ui.pickStart === act ? null : act; else { ui.pickStart = null; set(Number(v)); } render(); };

screens.b = (seg) => (seg[2] === 'edit' ? viewForm(Number(seg[1])) : viewBooking(Number(seg[1])));
screens.new = () => viewForm(null);
Object.assign(handlers, {
  rsvp: async (el, seg, v) => { await api('POST', `/api/bookings/${seg[1]}/rsvp`, { rsvp: v }); delete ui.briefs[seg[1]]; await refresh(); toast(v === 'in' ? "You're in" : "You're out. Your homies know."); },
  'brief-refresh': (el) => { delete ui.briefs[el.dataset.id]; render(); },
  'wake-toggle': (el) => setWake(el.dataset.id, el.dataset.v === '1'),
  'wake-auto': (el) => setWake(el.dataset.id, null),
  'pick-tee': (el, seg, v) => { ui.tee[Number(el.dataset.c)] = v; render(); },
  ride: async (el, seg, v) => { await api('POST', `/api/bookings/${el.dataset.id}/ride`, { ride: v }); await refresh(); },
  'use-rate': async (el) => { await api('POST', `/api/bookings/${el.dataset.id}/price`, { auto: true }); await refresh(); toast('Using the City rate'); },
  paid: async (el, seg, v) => {
    const b = S.bookings.find((x) => x.id === Number(el.dataset.id));
    await api('POST', `/api/bookings/${b.id}/paid`, { by: v ? Number(v) : null }); await refresh();
    toast(v ? `Recorded: ${first(Number(v))} paid ${money(b.total - b.deposit)}` : 'Marked not paid yet');
  },
  cancel: async (el) => { if (confirm('Mark this tee time as cancelled? (Cancel it with the course too. The deposit stays split, since it is usually lost.)')) { await api('POST', `/api/bookings/${el.dataset.id}/cancel`, {}); await refresh(); } },
  restore: async (el) => { await api('POST', `/api/bookings/${el.dataset.id}/restore`, {}); await refresh(); },
  'delete-booking': async (el) => { if (confirm('Delete this tee time and its deposit line completely?')) { await api('DELETE', `/api/bookings/${el.dataset.id}`); await refresh(false); go('#/'); } },
  // the form
  'read-paste': () => readPaste(),
  'paste-clip': async () => { try { readFormInputs(); ui.form.paste = await navigator.clipboard.readText(); $('#paste').value = ui.form.paste; await readPaste(); } catch { toast('Long-press the box and choose Paste'); } },
  holes: (el, seg, v) => { readFormInputs(); ui.form.holes = Number(v); render(); },
  'f-start-hole': (el, seg, v) => { readFormInputs(); pickStart('f-start-hole', v, (n) => { ui.form.startHole = n; }); },
  'f-ride': (el, seg, v) => { readFormInputs(); ui.form.ride = v; render(); },
  'f-auto': () => { readFormInputs(); ui.form.autoPrice = !ui.form.autoPrice; render(); },
  roster: (el, seg, v) => { readFormInputs(); const id = Number(v), r = ui.form.roster; ui.form.roster = r.includes(id) ? r.filter((x) => x !== id) : [...r, id]; render(); },
  'save-booking': () => saveBooking(),
});
async function setWake(id, wake) {
  const r = await api('POST', `/api/bookings/${id}/wake`, { wake }); delete ui.briefs[id]; await refresh();
  toast(r.wake ? 'Wake-up call on' : 'Wake-up call off');
}
