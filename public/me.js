'use strict';
// Me: a short list, each line opening one small screen that saves on its own. Plus the look, homies,
// courses, admin and the login screen.
// ---------- looks ----------
const THEMES = [['augusta', 'Augusta', '#0b100e'], ['ivory', 'Ivory', '#f3eee2'], ['onyx', 'Onyx', '#0b0b0c']];
function applyTheme(t) {
  const th = THEMES.find((x) => x[0] === t) || THEMES[0];
  if (th[0] === 'augusta') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = th[0];
  $('meta[name="theme-color"]')?.setAttribute('content', th[2]);
  try { localStorage.setItem('theme', th[0]); } catch { /* private mode */ }
}
const themePicker = () => `<section class="card"><div class="swatches">${THEMES.map(([k, l]) => `<button class="swatch ${(S.me.theme || 'augusta') === k ? 'on' : ''}" data-act="theme" data-v="${k}"><i class="sw-${k}"></i><span>${l}</span></button>`).join('')}</div></section>`;


// ---------- homies ----------
// Your QR code links whoever scans it with you (and lets someone new sign up without the invite code).
// Scanning uses Chrome's built-in reader; a phone's own camera app works too, since the code is a link.
const homieUrl = (code) => `${location.origin}/#/homie/${code}`;
let qrLoading = null;
const loadQr = () => window.qrcode ? Promise.resolve() : (qrLoading ||= new Promise((ok, no) => { const s = document.createElement('script'); s.src = '/vendor/qrcode.js'; s.onload = ok; s.onerror = no; document.head.appendChild(s); }));
function homiesCard() {
  const homies = S.users.filter((u) => u.homie);
  return `<section class="card"><div class="card-head"><h2>Your people</h2><button class="chip" data-act="homie-qr">${icon('card', 'sm')} My code</button><button class="chip" data-act="homie-scan">${icon('camera', 'sm')} Scan</button></div>
    ${ui.qr ? `<div style="text-align:center;margin:4px 0 12px"><div id="qrbox" style="display:inline-block;background:#fff;padding:12px;border-radius:16px">${ui.qr}</div>
      <div class="tiny faint" style="margin-top:8px">Have them scan this with their camera or GolfHomie. Someone new can sign up from it too; you’ll get a notification to approve them.</div>
      <button class="chip" style="margin-top:6px" data-act="homie-newcode">New code</button></div>` : ''}
    <div id="scanbox"></div>
    <div class="list">${homies.length ? homies.map((u) => `<div class="line"><span class="grow"><b>${esc(u.name)}</b> <span class="tiny faint">@${esc(u.username)}</span></span><button class="x" data-act="homie-drop" data-id="${u.id}" aria-label="Remove">✕</button></div>`).join('') : '<div class="empty">No Homies yet. Show your code or scan theirs.</div>'}</div></section>`;
}
async function showQr(fresh) {
  const { code } = await api(fresh ? 'POST' : 'GET', '/api/homies/code', fresh ? { fresh: true } : undefined);
  await loadQr();
  const qr = qrcode(0, 'M'); qr.addData(homieUrl(code)); qr.make();
  ui.qr = qr.createSvgTag({ cellSize: 5, margin: 0, scalable: false });
  render();
}
async function scanQr() {
  if (!('BarcodeDetector' in window)) return toast('Use your phone’s camera app to scan their code');
  const box = $('#scanbox');
  const det = new BarcodeDetector({ formats: ['qr_code'] });
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
  box.innerHTML = '<div style="position:relative;margin:4px 0 12px"><video playsinline muted style="width:100%;border-radius:14px;display:block"></video><button class="chip" style="position:absolute;right:8px;top:8px" data-act="homie-scan-stop">Stop</button></div>';
  const v = box.querySelector('video'); v.srcObject = stream; await v.play();
  window.__scanning = true;
  const stop = () => { stream.getTracks().forEach((t) => t.stop()); box.innerHTML = ''; window.__scanning = false; ui.scanStop = null; };
  ui.scanStop = stop;
  const t0 = Date.now();
  while (ui.scanStop && Date.now() - t0 < 45000) {
    const codes = await det.detect(v).catch(() => []);
    const m = codes.map((c) => c.rawValue.match(/#\/homie\/([\w-]+)/)).find(Boolean);
    if (m) { stop(); return linkHomie(m[1]); }
    await new Promise((ok) => setTimeout(ok, 250));
  }
  ui.scanStop?.();
}
async function linkHomie(code) {
  try { const r = await api('POST', '/api/homies', { code }); await refresh(false); toast(r.added ? `${r.homie.name} is your Homie now` : `You and ${r.homie.name} are already Homies`); go('#/me/homies'); }
  catch (e) { toast(e.message); go('#/me/homies'); }
}

// ---------- the list ----------
function viewMe() {
  const me = S.me, homies = S.users.filter((u) => u.homie).length;
  return frame({
    title: 'Me', tab: 'me',
    body: `${pendingCard()}
    <section class="card flush list">
      ${linkRow('#/me/homies', 'people', 'Homies', homies ? S.users.filter((u) => u.homie).map((u) => esc(u.name)).slice(0, 4).join(', ') : 'Add the people you play with')}
      ${linkRow('#/me/travel', 'car', 'Getting there', `${me.homeSet || me.home ? `Leave-by times on, arriving ${me.arriveMins} min early` : 'Add your address for leave-by times'}${me.wakeOk ? ' · wake-up calls on' : ''}`)}
      ${linkRow('#/me/golf', 'flag', 'Handicap, tees &amp; Player Card', [me.hcp != null ? `Index ${me.hcp < 0 ? `+${-me.hcp}` : me.hcp}` : 'No index yet', me.tee && `${esc(me.tee)} tees`, me.card && 'Player Card'].filter(Boolean).join(' · '))}
      ${linkRow('#/me/alerts', 'bell', 'Notifications', S.push.mine ? 'On' : 'Off on this phone')}
    </section>
    <section class="card flush list">
      ${linkRow('#/courses', 'info', 'Courses', `${S.courses.length} on file: pars, phone numbers, notes`)}
      ${linkRow('#/me/look', 'sun', 'Look', THEMES.find((x) => x[0] === (me.theme || 'augusta'))[1])}
      ${linkRow('#/me/account', 'user', 'Account', `${esc(me.name)}${me.venmo ? ` · Venmo @${esc(me.venmo)}` : ' · add your Venmo'}`)}
      ${me.admin ? linkRow('#/me/admin', 'key', 'Admin', 'Invite code, service keys, booking emails, passwords') : ''}
    </section>
    <button class="quiet" data-act="logout">Log out</button>`,
  });
}
const page = (title, body) => frame({ title, back: '#/me', tab: 'me', body });
const saveBtn = (act) => `<button class="primary block" style="margin-top:18px" data-act="${act}">Save</button>`;
const mePages = {
  homies: () => page('Homies', homiesCard()),
  look: () => page('Look', themePicker()),
  admin: () => (S.me.admin ? page('Admin', adminCard()) : viewMe()),
  travel: () => page('Getting there', `<section class="card" id="mf">
      <label for="m-home" style="margin-top:0">Home address <span class="faint">(only you see it)</span></label><input id="m-home" value="${esc(S.me.home)}" placeholder="Street, city, ZIP" autocomplete="street-address">
      <label for="m-arrive">How early do you like to arrive? (minutes)</label><input id="m-arrive" inputmode="numeric" value="${esc(S.me.arriveMins)}">
      <div class="row" style="margin-top:20px"><span class="grow"><b>Wake-up calls</b><div class="small-text dim">Your phone rings 30 minutes before you need to leave, for tee times before 8 a.m. You can switch it off for any one tee time.</div></span>
        <button class="switch ${S.me.wakeOk ? 'on' : ''}" data-act="flip" id="m-wake" aria-label="Wake-up calls"></button></div>
      <label for="m-phone">Mobile number</label><input id="m-phone" inputmode="tel" value="${esc(S.me.phone)}" placeholder="(310) 555-0123" autocomplete="tel">
      ${saveBtn('save-travel')}
      ${S.features.calls && S.me.phone ? `<button class="outline block" style="margin-top:10px" data-act="test-call">${icon('phone')} Call me now to test it</button>` : ''}</section>`),
  golf: () => {
    const me = S.me, tees = [...new Set(S.courses.flatMap((c) => c.info?.tees?.map((t) => t.name.split('/')[0]) || []))];
    return page('Handicap, tees & Player Card', `<section class="card" id="mf">
      <label for="m-hcp" style="margin-top:0">Handicap Index <span class="faint">(leave blank if you don't have one)</span></label><input id="m-hcp" value="${me.hcp == null ? '' : me.hcp < 0 ? `+${-me.hcp}` : me.hcp}" placeholder="14.2, or +1.5">
      <label for="m-tee">Tees you usually play</label><select id="m-tee"><option value="">No preference</option>${tees.map((t) => `<option ${t === me.tee ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>
      <div class="row" style="margin-top:22px"><span class="grow"><b>L.A. City Player Card</b><div class="small-text dim">Twilight rates start an hour earlier for you.</div></span>
        <button class="switch ${me.card ? 'on' : ''}" data-act="flip" id="m-card" aria-label="I have a Player Card"></button></div>
      <button class="chip" style="margin-top:10px" data-act="me-card-scan">${icon('camera', 'sm')} Scan my card</button>
      <div class="grid2"><div><label for="m-cardno">Card number</label><input id="m-cardno" value="${esc(me.cardNo)}" autocomplete="off" inputmode="numeric"></div>
      <div><label for="m-cardexp">Renews on</label><input id="m-cardexp" type="date" value="${esc(me.cardExp)}"></div></div>
      <p class="tiny faint" style="margin:8px 0 0">Only you see the number. It shows up on City tee times, ready for the counter.</p>
      ${saveBtn('save-golf')}</section>`);
  },
  alerts: () => {
    const perm = 'Notification' in window ? Notification.permission : 'unsupported';
    return page('Notifications', `<section class="card">
      <p style="margin-top:0">${S.push.mine ? `On for ${S.push.mine} device${S.push.mine > 1 ? 's' : ''}.` : perm === 'denied' ? 'Blocked. Allow notifications for this site in Chrome (the icon beside the address, then Permissions) and come back.' : perm === 'unsupported' ? 'This browser can’t show notifications.' : 'Off on this phone.'}</p>
      <p class="small-text dim">You'll hear about new or changed tee times, “still in?” ${S.remindHours} hours before free cancellation ends, the evening before a round, and new expenses.</p>
      <div class="row"><button class="primary" data-act="push-on">${S.push.mine ? 'Reconnect this phone' : 'Turn on'}</button>${S.push.mine ? '<button class="outline" data-act="push-test">Send a test</button>' : ''}</div></section>
    <section class="card"><h2>On your home screen</h2>${installEvt ? `<button class="block" data-act="install">Install GolfHomie</button>` : `<p class="small-text dim" style="margin:0">Chrome menu ⋮, then Add to Home screen. After that GolfHomie is in Android's Share menu, so you can share a confirmation email straight into it.</p>`}</section>`);
  },
  account: () => page('Account', `<section class="card" id="mf">
      <label for="m-name" style="margin-top:0">Name</label><input id="m-name" value="${esc(S.me.name)}" autocomplete="name">
      <label for="m-venmo">Venmo username</label><input id="m-venmo" value="${esc(S.me.venmo)}" placeholder="without the @" autocapitalize="off">
      <label for="m-fwd">Email you forward confirmations from <span class="faint">(so emailed tee times are yours)</span></label><input id="m-fwd" type="email" value="${esc(S.me.fwd || '')}" placeholder="you@gmail.com" autocapitalize="off">
      ${saveBtn('save-account')}</section>
    <section class="card"><h2>Change password</h2><label for="p-old">Current password</label><input id="p-old" type="password" autocomplete="current-password"><label for="p-new">New password (6 or more characters)</label><input id="p-new" type="password" autocomplete="new-password">
      <button class="block outline" style="margin-top:14px" data-act="change-pass">Change password</button></section>
    <button class="quiet" data-act="logout">Log out</button>`),
};
// New sign-ups waiting for an admin, at the top of Me (where the push notification lands).
function pendingCard() {
  if (!S.me.admin) return '';
  if (!ui.signups) api('GET', '/api/admin/signups').then((r) => { ui.signups = r.signups; if (r.signups.length) renderSoon(); }).catch(() => {});
  const W = ui.signups || [];
  return W.length ? `<section class="card"><h2>Waiting for approval</h2><div class="list">${W.map((u) => `<div class="line"><span class="grow"><b>${esc(u.name)}</b> <span class="tiny faint">@${esc(u.username)}${u.viaName ? ` · from ${esc(u.viaName)}'s code` : ''} · ${fWhen(u.created)}</span></span>
    <button class="chip" data-act="signup" data-id="${u.id}" data-v="1">Approve</button><button class="x" data-act="signup" data-id="${u.id}" data-v="0" aria-label="Decline">✕</button></div>`).join('')}</div></section>` : '';
}
// ---------- admin ----------
function adminCard() {
  const K = ui.keys;
  if (!K) api('GET', '/api/admin/keys').then((r) => { ui.keys = r.keys; renderSoon(); }).catch(() => {});
  const row = (k, label, hint, type = 'text') => `<label for="k-${k}">${label} ${K?.[k] ? `<span class="pill ok">set ${esc(K[k])}</span>` : '<span class="pill">not set</span>'}</label>
    <input id="k-${k}" data-key="${k}" type="${type}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${K?.[k] ? 'Paste a new one to replace it' : esc(hint)}">`;
  return `<section class="card">
    <div class="kv"><span>Invite code <span class="tiny faint">(skips approval)</span></span><span><button class="chip" data-act="copy" data-v="${esc(S.invite)}">${esc(S.invite)} ${icon('copy', 'sm')}</button></span></div>
    <div class="over" style="margin:20px 0 0">Service keys</div>
    <p class="tiny faint" style="margin:6px 0 0">Pasted here, stored on the NAS and never shown again (only the last 4 characters). Leave a box empty to keep what's there.</p>
    ${row('google_server_key', 'Google server key', 'Routes API + Places API (New)', 'password')}
    ${row('google_browser_key', 'Google browser key', 'Maps JavaScript API, limited to golfhomie.app/*', 'password')}
    ${row('twilio_sid', 'Twilio Account SID', 'AC…')}
    ${row('twilio_token', 'Twilio Auth Token', '', 'password')}
    ${row('twilio_from', 'Twilio phone number', '+13105550123')}
    ${row('anthropic_key', 'Anthropic API key', 'sk-ant-… for reading photos (console.anthropic.com)', 'password')}
    <div class="row" style="margin-top:14px"><button class="primary grow" data-act="save-keys">Save keys</button><button class="outline" data-act="test-google" ${S.features.google ? '' : 'disabled'}>Test Google</button></div>
    ${inboundAdmin()}
    <label for="a-user" style="margin-top:22px">Reset someone's password</label><div class="row"><select id="a-user" class="grow">${S.users.filter((u) => u.id !== S.me.id).map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select>
      <input id="a-pass" class="grow" placeholder="new password"><button class="outline" data-act="admin-pass">Set</button></div></section>`;
}
// Bookings by email: the worker key (copy it into the Cloudflare worker), Gmail's confirmation code, recent mail.
function inboundAdmin() {
  const I = ui.inbound;
  if (!I) api('GET', '/api/admin/inbound').then((r) => { ui.inbound = r; renderSoon(); }).catch(() => {});
  return `<div class="over" style="margin:22px 0 6px">Bookings by email</div>
    <div class="small-text dim">Forward confirmations to <b>bookings@juno.nexus</b> and they become tee times. Setup steps are in the README.</div>
    ${I ? `<div class="row" style="margin-top:8px"><button class="chip" data-act="copy" data-v="${esc(I.key)}">${icon('copy', 'sm')} Copy worker key</button><button class="chip" data-act="inbound-rotate">New key</button></div>
    ${I.gmail?.code ? `<div class="note" style="margin-top:10px">Gmail forwarding code: <b class="num">${esc(I.gmail.code)}</b> <span class="tiny faint">(${fWhen(I.gmail.at)})</span></div>` : ''}
    ${I.log?.length ? `<div class="list" style="margin-top:8px">${I.log.slice(0, 5).map((l) => `<div class="line tiny"><span class="grow">${esc(l.subject || '(no subject)')}</span><span class="faint">${esc(l.result)} · ${fDay(l.at)}</span></div>`).join('')}</div>` : '<div class="tiny faint" style="margin-top:6px">Nothing received yet.</div>'}` : ''}`;
}
// ---------- courses ----------
function viewCourses() {
  return frame({
    title: 'Courses', back: '#/me', tab: 'me', right: `<a class="btn quiet" href="#/course/new" aria-label="Add">${icon('plus')}</a>`,
    body: `<section class="card flush list">${S.courses.map((c) => `<a class="link-row" href="#/course/${c.id}"><span class="ic">${icon('flag')}</span><span class="grow"><b>${esc(c.name)}</b><div class="small-text dim">${c.info ? `Par ${c.info.par} · ${c.info.holes.length} holes · ` : c.pars ? `Par ${c.pars.reduce((a, x) => a + x, 0)} · ` : ''}free cancel ${c.cancelHours}h before</div></span><span class="faint">${icon('chev')}</span></a>`).join('')}</section>`,
  });
}
function viewCourse(id) {
  const c = id ? S.courses.find((x) => x.id === id) : { name: '', address: '', phone: '', cancelHours: 24, bookUrl: '', website: '', pars: null, notes: '' };
  if (!c) return frame({ title: 'Course', back: '#/courses', tab: 'me', body: '<div class="card empty">That course isn’t here any more.</div>' });
  const pars = c.pars || Array(18).fill(''), card = c.info?.holes?.map((h) => h.par);
  const off = card?.length === 18 && c.pars ? card.map((p, k) => (p !== c.pars[k] ? k + 1 : 0)).filter(Boolean) : [];
  return frame({
    title: id ? c.name : 'New course', back: '#/courses', tab: 'me',
    body: `${c.info ? `<section class="card">${briefCourse({}, c)}</section>` : ''}
    <section class="card" id="cf"><h2>Details</h2>
      <label for="c-name">Name</label><input id="c-name" value="${esc(c.name)}">
      <label for="c-address">Address</label><input id="c-address" value="${esc(c.address)}">
      <div class="grid2"><div><label for="c-phone">Phone</label><input id="c-phone" value="${esc(c.phone)}" inputmode="tel"></div>
      <div><label for="c-cancel">Free cancel (hours before)</label><input id="c-cancel" value="${esc(c.cancelHours)}" inputmode="numeric"></div></div>
      <label for="c-web">Website</label><input id="c-web" value="${esc(c.website || '')}" placeholder="https://">
      <label for="c-url">Booking website</label><input id="c-url" value="${esc(c.bookUrl)}" placeholder="https://">
      <label>Pars, holes 1–18 (fills in new scorecards)</label>
      <div class="pars">${pars.map((p, k) => `<input data-par="${k}" value="${esc(p)}" inputmode="numeric" maxlength="1" aria-label="Hole ${k + 1} par">`).join('')}</div>
      ${off.length ? `<div class="note row" style="margin-top:8px"><span class="grow">${off.length === 1 ? `Hole ${off[0]} doesn’t` : `Holes ${off.join(', ')} don’t`} match the official card.</span><button class="chip" data-act="c-reset">Use the official pars</button></div>` : ''}
      <label for="c-notes">Your notes</label><textarea id="c-notes" rows="2">${esc(c.notes)}</textarea>
      <button class="primary block" style="margin-top:14px" data-act="save-course" data-id="${id || ''}">Save</button></section>`,
  });
}

// ---------- login ----------
function viewAuth() {
  const reg = ui.authMode === 'register';
  if (ui.signedUp) return `<main class="auth card"><img class="logo" src="/icons/icon-192.png" alt=""><h1>Golf<i class="brass">Homie</i></h1>
    <p style="margin:18px 0 6px"><b>Thanks, ${esc(ui.signedUp)}.</b> Your account is waiting for approval.</p>
    <p class="small-text dim" style="margin:0">Once you're approved, come back and log in with the username and password you just picked.</p>
    <button class="outline block" style="margin-top:18px" data-act="auth-mode" data-v="login">Back to log in</button></main>`;
  return `<main class="auth card"><img class="logo" src="/icons/icon-192.png" alt=""><h1>Golf<i class="brass">Homie</i></h1>
    <div class="seg" style="margin:18px 0 4px"><button data-act="auth-mode" data-v="login" class="${reg ? '' : 'on'}">Log in</button><button data-act="auth-mode" data-v="register" class="${reg ? 'on' : ''}">Create account</button></div>
    <form id="authf"><label for="u">Username</label><input id="u" autocomplete="username" autocapitalize="off" required>
    ${reg ? '<label for="n">Your name</label><input id="n" placeholder="Mike">' : ''}
    <label for="pw">Password</label><input id="pw" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" required>
    ${reg ? (ui.showInvite ? '<label for="inv">Invite code</label><input id="inv" autocapitalize="off">'
      : `<p class="tiny faint" style="margin:10px 0 0">${ui.homieCode ? 'You’ll be linked with the Homie whose code you scanned. ' : ''}New accounts are approved by the admin. <a href="#" data-act="auth-invite" style="color:var(--brass)">Have an invite code?</a></p>`) : ''}
    <button class="primary block" style="margin-top:18px">${reg ? 'Create account' : 'Log in'}</button></form></main>`;
}


screens.me = (seg) => (mePages[seg[1]] || viewMe)();
screens.courses = () => viewCourses();
screens.course = (seg) => viewCourse(seg[1] === 'new' ? null : Number(seg[1]));
const saveMe = async (body) => { await api('POST', '/api/me', body); ui.briefs = {}; ui.dirty = false; await refresh(false); toast('Saved'); go('#/me'); };
Object.assign(handlers, {
  flip: (el) => { el.classList.toggle('on'); ui.dirty = true; },
  'save-travel': () => saveMe({ home: $('#m-home').value, phone: $('#m-phone').value, arriveMins: Number($('#m-arrive').value || 30), wakeOk: $('#m-wake').classList.contains('on'), tee: S.me.tee || '' }),
  'save-golf': async () => {
    // Usual tees are stored with the travel details, so those go along unchanged.
    await saveMe({ hcp: $('#m-hcp').value.trim(), card: $('#m-card').classList.contains('on'), cardNo: $('#m-cardno').value, cardExp: $('#m-cardexp').value,
      home: S.me.home, phone: S.me.phone, arriveMins: S.me.arriveMins, wakeOk: S.me.wakeOk, tee: $('#m-tee').value });
  },
  'save-account': () => saveMe({ name: $('#m-name').value, venmo: $('#m-venmo').value, fwd: $('#m-fwd').value.trim() }),
  'change-pass': async () => { await api('POST', '/api/me', { password: $('#p-old').value, newPassword: $('#p-new').value }); ui.dirty = false; $('#p-old').value = $('#p-new').value = ''; toast('Password changed'); },
  'test-call': async () => { await api('POST', '/api/me/test-call', {}); toast('Calling you now…'); },
  'me-card-scan': async () => {
    // The barcode first (free, instant, on the phone); the photo reader only if there's no barcode.
    const p = await snapPhoto(); if (!p) return;
    let no = '', exp = null;
    if ('BarcodeDetector' in window) { try { no = (await new BarcodeDetector().detect(p.bitmap))[0]?.rawValue || ''; } catch { /* no barcode */ } }
    if (!no && S.features.vision) { const read = await readPhoto('card', {}, p); no = read?.cardNo || ''; exp = read?.cardExp; }
    if (!no) return toast(S.features.vision ? 'Couldn’t read the card. Type the number in.' : 'No barcode found. Type the number in.');
    if (!$('#m-cardno')) return;
    $('#m-cardno').value = no; if (exp) $('#m-cardexp').value = exp;
    $('#m-card').classList.add('on'); ui.dirty = true;
    toast('Got it. Tap Save to keep it.');
  },
  theme: (el, seg, v) => { S.me.theme = v; applyTheme(v); render(); api('POST', '/api/me/theme', { theme: v }).catch((e) => toast(e.message)); },
  copy: async (el, seg, v) => { await navigator.clipboard.writeText(v); toast('Copied'); },
  'push-on': () => enablePush(),
  'push-test': async () => { const r = await api('POST', '/api/push/test', {}); toast(r.sent ? 'Sent. It should pop up in a few seconds.' : 'No device is connected yet'); },
  install: () => { installEvt?.prompt(); installEvt = null; },
  logout: async () => {
    if (Out.items.length && !confirm('Some scores haven’t been sent yet. They stay on this phone and go out when you log back in. Log out?')) return;
    await api('POST', '/api/logout', {}); S = null; forgetState(); render();
  },
  // homies
  'homie-qr': async () => { if (ui.qr) { ui.qr = null; render(); } else await showQr(false); },
  'homie-newcode': async () => { if (confirm('Make a new code? The old one stops working.')) await showQr(true); },
  'homie-scan': async () => { try { await scanQr(); } catch (err) { toast(err.name === 'NotAllowedError' ? 'Camera is blocked for this site' : err.message); } },
  'homie-scan-stop': () => ui.scanStop?.(),
  'homie-drop': async (el) => { const u = user(Number(el.dataset.id)); if (confirm(`Remove ${u.name} as a Homie? Past rounds and money stay.`)) { await api('DELETE', `/api/homies/${u.id}`); await refresh(); } },
  // courses
  'c-reset': () => { const c = S.courses.find((x) => x.id === Number(route().seg[1])); $$('[data-par]').forEach((x, k) => { x.value = c.info.holes[k].par; }); ui.dirty = true; toast('Tap Save to keep them'); },
  'save-course': async (el) => {
    const pars = $$('[data-par]').map((x) => Number(x.value)), id = el.dataset.id;
    await api(id ? 'PUT' : 'POST', id ? `/api/courses/${id}` : '/api/courses', { name: $('#c-name').value, address: $('#c-address').value, phone: $('#c-phone').value, cancelHours: Number($('#c-cancel').value), bookUrl: $('#c-url').value,
      website: $('#c-web').value, notes: $('#c-notes').value, pars: pars.every((x) => !x) ? null : pars });
    ui.dirty = false; await refresh(false); toast('Saved'); go('#/courses');
  },
  // admin
  signup: async (el, seg, v) => { const r = await api('POST', `/api/admin/signups/${el.dataset.id}`, { approve: v === '1' }); ui.signups = null; if (r.approved) await refresh(false); render(); toast(r.approved ? `${r.name} is in` : `${r.name} was declined`); },
  'inbound-rotate': async () => { if (confirm('Make a new key? The Cloudflare worker stops working until you paste the new one into it.')) { ui.inbound = await api('POST', '/api/admin/inbound', { rotate: true }); render(); } },
  'admin-pass': async () => { await api('POST', '/api/admin/password', { userId: Number($('#a-user').value), password: $('#a-pass').value }); $('#a-pass').value = ''; ui.dirty = false; toast('Password set. Tell them the new one.'); },
  'save-keys': async () => {
    const body = {};
    $$('[data-key]').forEach((i) => { if (i.value.trim()) body[i.dataset.key] = i.value.trim(); });
    if (!Object.keys(body).length) return toast('Paste a key first');
    const r = await api('POST', '/api/admin/keys', body); ui.keys = r.keys; ui.briefs = {}; ui.dirty = false; await refresh(); render(); toast('Keys saved');
  },
  'test-google': async () => { const r = await api('POST', '/api/admin/test-google', {}); toast(r.found ? `Google works: found ${r.found}` : 'Google answered, but found nothing'); },
  // login
  'auth-mode': (el, seg, v) => { ui.authMode = v; ui.signedUp = null; render(); },
  'auth-invite': () => { ui.showInvite = true; render(); },
});
