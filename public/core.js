'use strict';
// GolfHomie client. One page; the part after # in the address picks the screen. No build step: the
// scripts load in order (index.html) and share these names.
//   holes.js   which hole is which (also used by the server)
//   core.js    helpers, talking to the server, icons, the page frame
//   sync.js    scores and shots that keep working without signal
//   home.js, booking.js, round.js, shots.js, game.js, money.js, me.js   one per part of the app;
//              each adds its screens to `screens` and its buttons to `handlers`
//   main.js    picks the screen, wires up taps, notifications, start-up
const TZ = 'America/Los_Angeles';
const HOUR = 3600000, MIN = 60000;
let S = null;            // everything from /api/state
let installEvt = null;   // Chrome's "install this app" prompt, saved for Me › Notifications & install
const ui = { form: null, exp: null, setup: null, sheet: null, pendingPay: null, showPast: false, shareText: null, briefs: {}, tee: {}, practice: null, keys: null };
const screens = {};      // first word of the route -> (seg, query) => html
const handlers = {};     // data-act -> (element, route segments, data-v)

// ---------- helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (c) => (c < 0 ? '-' : '') + '$' + (Math.abs(c) / 100).toFixed(2);
const dollars = (c) => (c ? (c / 100).toFixed(2).replace(/\.00$/, '') : '');
const user = (id) => S.users.find((u) => u.id === id) || { id, name: 'Someone', venmo: '' };
const first = (id) => (id === S.me.id ? 'You' : user(id).name.split(/\s+/)[0]);
const fmt = (t, o) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, ...o }).format(new Date(t));
const fDay = (t) => fmt(t, { weekday: 'short', month: 'short', day: 'numeric' });
const fLongDay = (t) => fmt(t, { weekday: 'long', month: 'long', day: 'numeric' });
const fTime = (t) => fmt(t, { hour: 'numeric', minute: '2-digit' });
const fWhen = (t) => `${fDay(t)}, ${fTime(t)}`;
function laParts(t) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${String(+p.hour % 24).padStart(2, '0')}:${p.minute}` };
}
function laTime(dateStr, timeStr) {
  const [y, mo, d] = dateStr.split('-').map(Number), [h, mi] = (timeStr || '00:00').split(':').map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const off = (t) => { const p = laParts(t); const [Y, M, D] = p.date.split('-').map(Number), [H, Mi] = p.time.split(':').map(Number); return Date.UTC(Y, M - 1, D, H, Mi) - Math.floor(t / 60000) * 60000; };
  let t = wall; for (let i = 0; i < 3; i++) t = wall - off(t);
  return t;
}
function dur(ms) {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h${m % 60 && h < 10 ? ` ${m % 60}m` : ''}`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}
function until(t, holes = 18) {
  const now = Date.now(), days = Math.round((laTime(laParts(t).date, '12:00') - laTime(laParts(now).date, '12:00')) / (24 * HOUR));
  if (t < now) return now - t < (holes === 9 ? 3 : 6) * HOUR ? 'Under way' : 'Played';
  if (days === 0) return t - now < 3 * HOUR ? `In ${dur(t - now)}` : 'Today';
  if (days === 1) return 'Tomorrow';
  return days < 7 ? fmt(t, { weekday: 'long' }) : `In ${days} days`;
}
// ---------- photos (camera reading) ----------
// Take or pick a photo, shrink it to ~1600 px (faster upload, cheaper to read), and return it.
// The file box is never part of the page, so a redraw while the camera is open can't lose the picture.
const pickPhoto = () => new Promise((ok) => {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.capture = 'environment';
  inp.onchange = () => ok(inp.files[0] || null); inp.oncancel = () => ok(null);
  inp.click();
});
async function snapPhoto() { const f = await pickPhoto(); return f && shrinkPhoto(f); }
async function shrinkPhoto(file, max = 1600) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement('canvas'); c.width = Math.round(bitmap.width * k); c.height = Math.round(bitmap.height * k);
  c.getContext('2d').drawImage(bitmap, 0, 0, c.width, c.height);
  return { dataUrl: c.toDataURL('image/jpeg', 0.85), bitmap };
}
// Photo → what the server read from it (nothing is saved until you confirm).
async function readPhoto(kind, extra = {}, photo) {
  const p = photo || await snapPhoto(); if (!p) return null;
  toast('Reading the photo…');
  return (await api('POST', '/api/read', { kind, image: p.dataUrl, ...extra }, 90000)).read;
}
// A short buzz to confirm a tap you made without looking.
const buzz = (ms = 15) => { try { navigator.vibrate?.(ms); } catch { /* not supported */ } };
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2800); }
// Talk to the server. Errors say what kind they are: e.offline (no answer: try again later),
// e.login (the site's outer login has run out), or a plain message to show.
async function api(method, path, body, wait = 25000) {
  let res;
  try {
    res = await fetch(path, { method, credentials: 'include', redirect: 'manual', signal: AbortSignal.timeout(wait),
      headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch { throw Object.assign(new Error('No signal right now. Try again in a moment.'), { offline: true }); }
  if (res.type === 'opaqueredirect') throw Object.assign(new Error('Your login ran out. Reload GolfHomie to log in again.'), { login: true });
  // An answer that isn't JSON didn't come from GolfHomie (a tunnel error page, a wifi login page).
  let data = null;
  try { data = await res.json(); } catch { throw Object.assign(new Error('Can’t reach GolfHomie right now. Try again in a moment.'), { offline: true }); }
  if (res.status === 401 && path !== '/api/login') { const was = S; S = null; forgetState(); if (was) render(); throw Object.assign(new Error(data.error || 'Log in first'), { signedOut: true }); }
  if (!res.ok) throw Object.assign(new Error(data.error || `The server had a problem (${res.status})`), { offline: res.status > 500, status: res.status });
  return data;
}
const go = (h) => { if (location.hash === h) render(); else location.hash = h; };
function route() {
  const [p, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const seg = p.split('/').filter(Boolean);
  return { seg, q: new URLSearchParams(qs || '') };
}
const myBalance = () => (S.balances.find((b) => b.userId === S.me.id) || { balance: 0 }).balance;
// Which tees someone plays at a course: picked today, or their usual, or the second longest.
function teeOf(c) {
  const tees = c?.info?.tees; if (!tees?.length) return null;
  return tees.find((t) => t.name === ui.tee[c.id]) || tees.find((t) => t.name.toLowerCase() === (S.me.tee || '').toLowerCase()) || tees[Math.min(1, tees.length - 1)];
}
const wide = () => window.innerWidth >= 700;   // the Fold's inner screen, tablets, computers
const courseOf = (b) => S.courses.find((x) => x.id === b.courseId) || S.courses.find((x) => x.name === b.course) || {};
const mapsUrl = (b) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(b.address || b.course)}&travelmode=driving`;
const telUrl = (p) => `tel:${String(p).replace(/[^\d+]/g, '')}`;
function gcalUrl(b) {
  const z = (t) => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const end = b.teeAt + (b.holes === 9 ? 2.5 : 4.75) * HOUR;
  const details = [`${b.players} players · ${Holes.describe(b)} · booked by ${user(b.bookerId).name}`, b.confirmation && `Confirmation #${b.confirmation}`,
    b.cancelAt > Date.now() && `Free cancel until ${fWhen(b.cancelAt)}`, `${location.origin}/#/b/${b.id}`].filter(Boolean).join('\n');
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent('⛳ ' + b.course)}&dates=${z(b.teeAt)}/${z(end)}&details=${encodeURIComponent(details)}&location=${encodeURIComponent(b.address || b.course)}`;
}
const venmoUrl = (to, amount, note, txn = 'pay') => `https://venmo.com/${encodeURIComponent(to)}?txn=${txn}&amount=${(amount / 100).toFixed(2)}&note=${encodeURIComponent(note)}`;

// ---------- icons (simple line drawings, so the app looks the same on every phone) ----------
const ICONS = {
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  wallet: '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18"/><circle cx="16.5" cy="14.5" r=".8"/>',
  card: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  nav: '<path d="M3 11l18-8-8 18-2-8z"/>',
  phone: '<path d="M5 4h4l2 5-3 2a12 12 0 0 0 5 5l2-3 5 2v4a2 2 0 0 1-2 2A17 17 0 0 1 3 6a2 2 0 0 1 2-2"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 3 3.5 6 3.5 9s-1 6-3.5 9c-2.5-3-3.5-6-3.5-9s1-6 3.5-9"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  sunset: '<path d="M3 18h18M6.5 18a5.5 5.5 0 0 1 11 0M12 3v6M9 6.5l3 3 3-3"/>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 9.1 4.5 4.5 0 0 0 7 18z"/>',
  rain: '<path d="M7 15h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.1 6.1 4.5 4.5 0 0 0 7 15z"/><path d="M8 21l1-3M12 21l1-3M16 21l1-3"/>',
  wind: '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h8"/>',
  car: '<path d="M4 15l1.6-5.1A2 2 0 0 1 7.5 8.5h9a2 2 0 0 1 1.9 1.4L20 15v3a1 1 0 0 1-1 1h-1.5a1 1 0 0 1-1-1v-1h-9v1a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M4 15h16M7.5 12h.01M16.5 12h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alarm: '<circle cx="12" cy="13" r="7"/><path d="M12 10v3l2 1.5M5 4L3 6M19 4l2 2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  back: '<path d="M15 6l-6 6 6 6"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  bag: '<path d="M8 8V6a4 4 0 0 1 8 0v2"/><rect x="5" y="8" width="14" height="13" rx="3"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3"/>',
  bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  locate: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  dots: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M4 7.5l8 6 8-6"/>',
  people: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20c1-3.6 3.6-5.2 6.5-5.2s5.5 1.6 6.5 5.2"/><path d="M15.5 5.3a3.5 3.5 0 0 1 0 6.4M18 15.2c1.8.8 3 2.4 3.5 4.8"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
};
const icon = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;
const skyIcon = (sky) => (/thunder|rain|shower|drizzle/i.test(sky || '') ? 'rain' : /cloud|overcast|fog|haze|smoke/i.test(sky || '') ? 'cloud' : 'sun');
const TEE_COLORS = { black: '#111', blue: '#3b6fd6', white: '#f4f1e8', red: '#c84a3c', yellow: '#e8c547', gold: '#d4a73c', green: '#3e8a57', orange: '#e58a2b',
  oak: '#6b4a2b', avocado: '#5d7b2f', lime: '#9cc94b', lemon: '#efe26a', combo: '#bdb8a7' };
const teeDot = (name) => { const k = String(name).toLowerCase().split('/')[0].trim(); return `<span class="dot" style="background:${TEE_COLORS[k] || '#888'}"></span>`; };

// ---------- frame ----------
// Five places, in the order of a golf day: plan it, look back on it, PLAY (in the middle, always one
// tap away), square up, and your own settings.
const TABS = [['tee', '#/', 'cal', 'Tee times'], ['game', '#/game', 'trend', 'My game'], ['play', '#/play', 'flag', 'Play'], ['money', '#/money', 'wallet', 'Money'], ['me', '#/me', 'user', 'Me']];
function frame({ title, sub = '', back, right = '', body, tab, wordmark, cls = '' }) {
  const live = liveRound();
  const label = (k, l) => (k === 'play' && live ? `Hole ${curHole(live)}` : l);
  return `<header class="top">${back ? `<a class="btn back" href="${back}" aria-label="Back">${icon('back')}</a>` : ''}
    ${wordmark ? `<span class="wordmark grow">Golf<b>Homie</b></span>` : `<div class="grow"><h1>${esc(title)}</h1>${sub ? `<div class="topsub">${sub}</div>` : ''}</div>`}${right}</header>
  <main class="page ${cls}">${movedBanner()}${body}</main>
  <nav class="nav" aria-label="Main">${TABS.map(([k, h, i, l]) => `<a href="${h}" class="${k === 'play' ? 'play' : ''} ${tab === k ? 'on' : ''}" ${tab === k ? 'aria-current="page"' : ''}><span class="ni">${icon(i)}</span>${label(k, l)}</a>`).join('')}</nav>
  ${ui.sheet ? sheetHtml() : ''}`;
}
// A panel that slides up from the bottom for the things you only need now and then.
const sheets = {};   // name -> (sheet) => { title, body }
function sheetHtml() {
  const x = sheets[ui.sheet.name]?.(ui.sheet); if (!x) return '';
  return `<div class="sheet-back" data-act="sheet-close"></div><section class="sheet" role="dialog" aria-modal="true" aria-label="${esc(x.title)}">
    <div class="card-head"><h2>${esc(x.title)}</h2><button class="quiet" data-act="sheet-close">Close</button></div>${x.body}</section>`;
}
const openSheet = (name, data = {}) => { ui.sheet = { name, ...data }; render(); $('.sheet button')?.focus({ preventScroll: true }); };
handlers['sheet-close'] = () => { ui.sheet = null; render(); };
handlers.sheet = (el) => openSheet(el.dataset.v, el.dataset);
const linkRow = (href, ic, name, note, extra = '') => `<a class="link-row" href="${href}"><span class="ic">${icon(ic)}</span><span class="grow"><b>${name}</b>${note ? `<div class="small-text dim">${note}</div>` : ''}</span>${extra}<span class="faint">${icon('chev')}</span></a>`;
const gone = (title, back, tab, msg) => frame({ title, back, tab, body: `<div class="card empty">${msg}</div>` });
// GolfHomie's permanent address is golfhomie.app. The old one still works, but phones keep their
// login, home-screen icon and notifications per address, so each person has to switch over once.
const NEW_HOME = 'golfhomie.app';
function movedBanner() {
  if (location.hostname === NEW_HOME || /^(localhost|127\.|192\.168\.)/.test(location.hostname)) return '';
  return `<section class="card" style="border-color:var(--brass)"><h2>GolfHomie moved to ${NEW_HOME}</h2>
    <p class="small-text dim" style="margin:6px 0 10px">Same app, same account. Open the new address, log in, add it to your Home screen and turn notifications on there. Then you can delete the old icon.</p>
    <a class="btn primary block" href="https://${NEW_HOME}/" target="_blank" rel="noopener">Open ${NEW_HOME}</a></section>`;
}
function balanceChip() {
  const b = myBalance();
  if (!b) return `<a class="pill ok" href="#/money">All square</a>`;
  return `<a class="pill ${b > 0 ? 'ok' : 'warn'} num" href="#/money">${b > 0 ? `Owed ${money(b)}` : `You owe ${money(-b)}`}</a>`;
}
