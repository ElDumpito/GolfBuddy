'use strict';
// Tee times (the first screen): what's next, what's after that, what's been.
function teeRow(b) {
  const off = b.status === 'cancelled' || b.teeAt < Date.now() - 5 * HOUR;
  return `<a class="tee ${off ? 'off' : ''}" href="#/b/${b.id}">
    <div class="date"><div class="wd">${fmt(b.teeAt, { weekday: 'short' })}</div><div class="d">${fmt(b.teeAt, { day: 'numeric' })}</div><div class="m">${fmt(b.teeAt, { month: 'short' })}</div></div>
    <div class="grow"><div class="name">${esc(b.course)}</div>
      <div class="meta">${fTime(b.teeAt)} · ${Holes.describe({ ...b, courseHoles: courseOf(b).info?.holes?.length })} · ${b.roster.filter((r) => r.rsvp !== 'out').map((r) => esc(first(r.userId))).join(' & ')}</div></div>
    <span class="chev">${icon('chev')}</span></a>`;
}
// Round day: from 2 hours before the tee time until the round should be over.
const roundDay = (b) => b.status === 'active' && Date.now() > b.teeAt - 2 * HOUR && Date.now() < b.teeAt + (b.holes === 9 ? 3 : 6) * HOUR;

function viewTeeTimes() {
  const now = Date.now(), live = liveRound();
  const up = S.bookings.filter((b) => b.status === 'active' && b.teeAt > now - 5 * HOUR && !(S.rounds.some((r) => r.bookingId === b.id && r.finishedAt))).sort((a, b) => a.teeAt - b.teeAt);
  const past = S.bookings.filter((b) => !up.includes(b)).sort((a, b) => b.teeAt - a.teeAt);
  // While a round is on, it takes the top spot and its own tee time steps aside.
  const ahead = live ? up.filter((b) => b.id !== live.bookingId) : up;
  const next = live ? null : ahead[0], rest = live ? ahead : ahead.slice(1);
  const br = next && loadBrief(next.id);
  const pushHint = !S.push.mine && 'Notification' in window ? `<section class="card row"><span class="ic brass">${icon('bell')}</span><span class="grow small-text">Get a nudge for new tee times and cancellation deadlines.</span><button class="chip" data-act="push-on">Turn on</button></section>` : '';
  const hero = live ? liveHero(live) : next ? nextHero(next, br)
    : `<section class="card hero"><div class="over">Nothing on the books</div><div class="course">Where to next?</div><div class="when">Paste a confirmation and the rest fills itself in.</div>
        <a class="btn primary block over-hero" href="#/new">${icon('plus')} Add a tee time</a></section>`;
  return frame({
    wordmark: true, tab: 'tee', cls: 'cols', right: balanceChip(),
    body: `<div class="stack-g">${hero}${live || next ? `<a class="btn block" href="#/new">${icon('plus')} Add a tee time</a>` : ''}${pushHint}</div>
    <div class="stack-g">${rest.length ? `<section class="card"><div class="card-head"><h2>${live ? 'Coming up' : 'After that'}</h2></div><div class="list">${rest.map(teeRow).join('')}</div></section>` : ''}
    ${past.length ? `<section class="card"><div class="card-head"><h2>Past &amp; cancelled</h2><button class="quiet chip" data-act="toggle-past">${ui.showPast ? 'Hide' : `Show ${past.length}`}</button></div>
      ${ui.showPast ? `<div class="list">${past.slice(0, 40).map(teeRow).join('')}</div>` : ''}</section>` : ''}</div>`,
  });
}
function liveHero(r) {
  return `<section class="card hero"><div class="row"><span class="over grow">Playing now</span><span class="pill">${Holes.describe(r)}</span></div>
    <div class="course">${esc(r.course)}</div>
    <div class="over-hero">${roundSummary(r)}</div>
    <a class="btn primary block big-btn over-hero" href="#/play">${icon('flag')} Go to hole ${curHole(r)}</a></section>`;
}
function nextHero(b, br) {
  const today = roundDay(b), nine = Holes.describe({ ...b, courseHoles: courseOf(b).info?.holes?.length });
  return `<section class="card hero"><a class="hero-link" href="#/b/${b.id}">
      <div class="row"><span class="over grow">${today ? '' : 'Next up · '}${esc(until(b.teeAt, b.holes))}</span>${today ? `<span class="pill">${nine}</span>` : deadlinePill(b)}</div>
      <div class="course">${esc(b.course)}</div>
      <div class="when">${today ? fTime(b.teeAt) : `${fLongDay(b.teeAt)} at ${fTime(b.teeAt)}`}</div>
      ${glance(b, br)}</a>
    ${today ? `<a class="btn primary block big-btn over-hero" href="#/play?b=${b.id}">${icon('flag')} Start the round</a>` : ''}
    <a class="hero-more" href="#/b/${b.id}">Directions, check-in and details ${icon('chev', 'sm')}</a></section>`;
}
screens[''] = () => viewTeeTimes();
handlers['toggle-past'] = () => { ui.showPast = !ui.showPast; render(); };
