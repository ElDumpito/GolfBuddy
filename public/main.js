'use strict';
// Which screen to draw, taps, notifications, and keeping things up to date. Loaded last.

let lastHtml = '';
function render() {
  const app = $('#app'), { seg, q } = route();
  ui.dirty = false;
  let html;
  if (seg[0] === 'homie' && seg[1]) ui.homieCode = seg[1];
  if (!S) {
    if (ui.homieCode) ui.authMode = ui.authMode || 'register';
    html = ui.noSignal ? viewNoSignal() : viewAuth();
  } else if (seg[0] === 'homie' && seg[1]) {
    ui.homieCode = null; app.innerHTML = lastHtml = '<div class="card empty" style="margin:30vh 16px">Linking…</div>'; linkHomie(seg[1]); return;
  } else {
    // The tee-time notification lands here: the group's card if there is one, else the start screen.
    if (seg[0] === 'b' && seg[2] === 'score') { history.replaceState(null, '', `#/play?b=${seg[1]}`); return render(); }
    html = (screens[seg[0] || ''] || screens[''])(seg, q);
  }
  paint(app, html);
}
// Swap in the new screen, keeping sideways scroll and keyboard focus where they were.
function paint(app, html) {
  const scrolls = $$('.hours, .tees', app).map((e) => e.scrollLeft), a = document.activeElement;
  const key = a && app.contains(a) ? (a.id ? `#${CSS.escape(a.id)}` : a.dataset.act ? `[data-act="${a.dataset.act}"]${['v', 'u', 'id'].filter((k) => a.dataset[k] != null).map((k) => `[data-${k}="${CSS.escape(a.dataset[k])}"]`).join('')}` : null) : null;
  app.innerHTML = lastHtml = html;
  $$('.hours, .tees', app).forEach((e, k) => { if (scrolls[k]) e.scrollLeft = scrolls[k]; });
  if (key && !/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) $(key, app)?.focus({ preventScroll: true });
  afterRender();
}
function afterRender() {
  document.body.classList.toggle('has-sheet', !!ui.sheet);
  if ($('#f-quote')) refreshFormQuote();
  // The hole you're on and the club you're holding are always in view.
  $$('.holebar, .clubs').forEach((strip) => { const on = $('.on', strip); if (on) strip.scrollLeft = on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2; });
  const r = S && onRound(), live = r && isLive(r) && route().seg[2] !== 'card';
  if (live && T.gps === 'on') startGps(); else if (!live) stopGps();
  if (r) updateLive();
  if (route().seg[0] !== 'bag') ui.barcodeStop?.();
  if (!$('#scanbox')) ui.scanStop?.();
}
// Fresh news from the server or the GPS redraws the screen only when that can't get in the way:
// not under your finger, and not over something half typed.
const busyForm = () => !!window.__scanning || ui.dirty || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
let fingerDown = false, wantDraw = null;
function renderSoon() {
  clearTimeout(wantDraw);
  wantDraw = setTimeout(() => {
    if (fingerDown) return renderSoon();
    if (busyForm()) return;
    const { seg, q } = route(), f = S && screens[seg[0] || ''];
    if (f && seg[0] !== 'play' && f(seg, q) === lastHtml) return;   // nothing you'd see has changed
    render();
  }, 60);
}
for (const [ev, v] of [['pointerdown', true], ['pointerup', false], ['pointercancel', false]]) document.addEventListener(ev, () => { fingerDown = v; }, { passive: true, capture: true });

const viewNoSignal = () => `<main class="auth card"><img class="logo" src="/icons/icon-192.png" alt=""><h1>Golf<i class="brass">Homie</i></h1>
  <p class="small-text dim" style="text-align:center">No signal, and nothing saved on this phone yet. Try again when you have a bar or two.</p><button class="primary block" data-act="retry">Try again</button></main>`;
handlers.retry = async () => { await refresh(false); render(); };

// ---------- events ----------
window.addEventListener('hashchange', () => {
  const { seg } = route();
  if (!(seg[0] === 'new' || seg[2] === 'edit')) ui.form = null;
  if (!(seg[0] === 'money' && seg[1] === 'add')) ui.exp = null;
  if (seg[0] !== 'play') ui.setup = null;
  if (seg[0] !== 'me') ui.qr = null;
  ui.sheet = null; ui.pickStart = null; T.pinAsk = false;
  render(); window.scrollTo(0, 0);
});
let lastWide = window.innerWidth >= 700;
window.addEventListener('resize', () => { if (wide() !== lastWide) { lastWide = wide(); T.lastFit = null; render(); } });   // the Fold opening or closing
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ui.sheet) handlers['sheet-close'](); });
document.addEventListener('input', () => { if (S) ui.dirty = true; });

const running = new Set();
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  if (act !== 'venmo') e.preventDefault();   // the Venmo link itself should open
  const key = `${act}|${el.dataset.v || ''}|${el.dataset.id || ''}`;
  if (!handlers[act] || running.has(key)) return;   // a second tap while the first is still going
  running.add(key);
  try { await handlers[act](el, route().seg, el.dataset.v); } catch (err) { toast(err.message); } finally { running.delete(key); }
});
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'authf') return;
  e.preventDefault();
  const reg = ui.authMode === 'register';
  try {
    const r = await api('POST', reg ? '/api/register' : '/api/login', { username: $('#u').value, password: $('#pw').value, name: $('#n')?.value, invite: $('#inv')?.value || undefined, homie: ui.homieCode || undefined });
    if (r.pending) { ui.signedUp = $('#n')?.value || $('#u').value; ui.homieCode = null; if (location.hash.startsWith('#/homie')) location.hash = '#/'; render(); return; }
    if (!reg && ui.homieCode) { const c = ui.homieCode; ui.homieCode = null; await refresh(false); await linkHomie(c); }
    ui.homieCode = null; if (location.hash.startsWith('#/homie')) location.hash = '#/';
    await refresh(); syncPush();
  } catch (err) { toast(err.message); }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (['f-date', 'f-time', 'f-players', 'f-course'].includes(t.id) && ui.form) { readFormInputs(); refreshFormQuote(); }
  if (t.id === 'f-course') {
    const c = courseNamed(t.value);
    if (c) { ui.form.address = c.address || ui.form.address; ui.form.cancelHours = c.cancelHours; render(); }
  }
  if (t.id === 's-course' || t.id === 's-date') { readSetup(); if (t.id === 's-course') setTimeout(render, 0); }
});

// ---------- push ----------
function keyBytes(b64) { const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4)); return Uint8Array.from(s, (c) => c.charCodeAt(0)); }
async function swReady() {
  if (!('serviceWorker' in navigator)) return null;
  await navigator.serviceWorker.register('/sw.js');
  return navigator.serviceWorker.ready;
}
async function subscribe(reg) {
  const key = keyBytes(S.push.key);
  let sub = await reg.pushManager.getSubscription();
  // A subscription made for a different server key cannot be reused.
  if (sub && sub.options.applicationServerKey && new Uint8Array(sub.options.applicationServerKey).join() !== key.join()) { await sub.unsubscribe(); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await api('POST', '/api/push/subscribe', { subscription: sub.toJSON() });
}
async function enablePush() {
  const reg = await swReady();
  if (!reg || !('PushManager' in window)) return toast('This browser cannot do push notifications');
  const p = await Notification.requestPermission();
  if (p !== 'granted') return toast('Notifications are blocked for this site');
  await subscribe(reg); await refresh(false); render(); toast('Notifications are on');
}
// Every visit, make sure the server still has this device's subscription.
async function syncPush() {
  try { if (S && 'Notification' in window && Notification.permission === 'granted') { const reg = await swReady(); if (reg) await subscribe(reg); } else await swReady(); } catch { /* not fatal */ }
}

// ---------- keeping up ----------
// During a round, everyone's scores refresh every few seconds instead of once a minute, and their
// shots a little less often.
let ticks = 0;
setInterval(async () => {
  const r = S && onRound();
  if (!r || document.visibilityState !== 'visible' || Out.items.length) return;
  if (++ticks % 4 === 0 && isLive(r) && $('#shotmap')) loadShots(r.id);
  const rev = Out.rev;
  try {
    const { round } = await api('GET', `/api/rounds/${r.id}`, undefined, 8000);
    if (rev !== Out.rev || !S) return;   // you tapped something meanwhile: this answer is already old
    if (JSON.stringify(roundById(r.id)) === JSON.stringify(round)) return;
    adoptRound(round); renderSoon();
  } catch { /* no signal; scores wait in the outbox */ }
}, 5000);
setInterval(() => { if (S && document.visibilityState === 'visible') refresh(); }, 60000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { sendOut(); refresh(); } else stopGps(); });
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });
navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.go) { ui.signups = null; const h = e.data.go.replace(/^\//, ''); location.hash = h.startsWith('#') ? h : '#/'; refresh(); } });
window.addEventListener('DOMContentLoaded', async () => {
  // Something shared into the app from another app's Share menu arrives at /share?text=...
  if (location.pathname === '/share') {
    const q = new URLSearchParams(location.search);
    ui.shareText = [q.get('title'), q.get('text'), q.get('url')].filter(Boolean).join('\n');
    history.replaceState(null, '', '/#/new');
  }
  checkGps();
  await refresh(false);
  render();
  syncPush();
});
