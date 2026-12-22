'use strict';
// Shots: walk to your ball, pick the club, tap once. Everything else (distances, which way you miss,
// the score) comes from those taps. The map and the yardages come from the phone's GPS.

// ---------- geometry (same formulas as the server) ----------
const RADS = Math.PI / 180;
function ydsBetween(a, b) {
  const dLat = (b.lat - a.lat) * RADS, dLon = (b.lon - a.lon) * RADS;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RADS) * Math.cos(b.lat * RADS) * Math.sin(dLon / 2) ** 2;
  return (2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)))) / 0.9144;
}
function brg(a, b) {
  const y = Math.sin((b.lon - a.lon) * RADS) * Math.cos(b.lat * RADS);
  const x = Math.cos(a.lat * RADS) * Math.sin(b.lat * RADS) - Math.sin(a.lat * RADS) * Math.cos(b.lat * RADS) * Math.cos((b.lon - a.lon) * RADS);
  return (Math.atan2(y, x) / RADS + 360) % 360;
}
// Distance in yards from point p to the line segment a→b (flat-earth is fine at golf-hole scale).
function ydsToSegment(p, a, b) {
  const kx = Math.cos(p.lat * RADS) * 111320 / 0.9144, ky = 110574 / 0.9144;
  const ax = (a.lon - p.lon) * kx, ay = (a.lat - p.lat) * ky, bx = (b.lon - p.lon) * kx, by = (b.lat - p.lat) * ky;
  const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}
function measure(points, green) {
  const pin = points.find((p) => p.kind === 'pin'), target = pin || green;
  return points.filter((p) => p.kind === 'shot').map((a) => {
    const i = points.indexOf(a), b = points[i + 1];
    const m = { ...a, yards: b ? Math.round(ydsBetween(a, b)) : null, offline: null };
    if (b && target && ydsBetween(a, target) > 40 && m.yards > 20) {
      const diff = ((brg(a, b) - brg(a, target) + 540) % 360) - 180;
      m.offline = Math.round(m.yards * Math.sin(diff * RADS));
    }
    return m;
  });
}

// ---------- the shots on the round you're looking at ----------
const H = { hist: {}, stats: null, statsAt: 0, showPast: false };   // hole history and club averages, cached
function holeHist(r, holeNo) {
  const k = `${r.courseId}:${holeNo}:${r.id}`;
  if (!r.courseId || H.hist[k] !== undefined) return H.hist[k];
  H.hist[k] = null;
  api('GET', `/api/courses/${r.courseId}/holes/${holeNo}?skip=${r.id}`).then((d) => { H.hist[k] = d.history; renderSoon(); }).catch(() => {});
  return null;
}
function clubStatsCached() {
  if (!H.stats || Date.now() - H.statsAt > 10 * MIN) { H.statsAt = Date.now(); api('GET', '/api/shots/stats').then((d) => { H.stats = d; renderSoon(); }).catch(() => { H.statsAt = Date.now() - 9.5 * MIN; }); }
  return H.stats;
}
const goodClubs = (st) => (st?.clubs || []).filter((c) => c.shots >= 10 && !/^p(t|utt)/i.test(c.club));
// The tip card: what happened here before, and which club usually goes the distance you have left.
function teeTips(r, holeNo, pts) {
  const h = holeHist(r, holeNo), st = clubStatsCached();
  const lines = [];
  if (h && h.visits >= 3) lines.push(`Played ${h.visits} times · avg <b>${h.avg}</b>${h.toPar != null ? ` (${h.toPar > 0 ? '+' : ''}${h.toPar})` : ''} · best ${h.best} · last ${h.last.join(', ')}`);
  if (h && h.drives.n >= 3) {
    const miss = h.drives.left > h.drives.right * 1.5 ? `${h.drives.left} of ${h.drives.n} left` : h.drives.right > h.drives.left * 1.5 ? `${h.drives.right} of ${h.drives.n} right` : 'no strong miss';
    if (!pts.length) lines.push(`Tee shots here: ${h.drives.avg} yds avg, ${miss}`);
  }
  const clubs = goodClubs(st), L = layout(holeNo), d = T.pos && L?.green ? ydsBetween(T.pos, L.green) : null;
  if (d > 40 && d < 280 && clubs.length) {
    const best = clubs.reduce((a, c) => (Math.abs(c.avg - d) < Math.abs(a.avg - d) ? c : a));
    if (Math.abs(best.avg - d) < 20) lines.push(`Your <b>${esc(best.club)}</b> averages ${best.avg}, about right from here${best.right > best.left * 1.5 ? '. It tends right' : best.left > best.right * 1.5 ? '. It tends left' : ''}.`);
  }
  const sel = T.club && clubs.find((c) => c.club === T.club);
  if (sel) lines.push(`Your ${esc(sel.club)}: ${sel.avg} avg, ${sel.longest} long, ${sel.shots} shots`);
  if (!lines.length) return '';
  return `<section class="card tips"><div class="row"><b class="grow">${h?.visits >= 3 ? 'You’ve played this hole before' : 'Your numbers'}</b>
    ${h?.past?.length ? `<button class="chip ${H.showPast ? 'on' : ''}" data-act="t-past">${H.showPast ? 'Hide' : 'Show'} past shots</button>` : ''}</div>
    ${lines.map((l) => `<div class="small-text" style="margin-top:6px">${l}</div>`).join('')}</section>`;
}

// gps: 'ask' (not yet allowed), 'on', 'blocked', 'none'. pos is the last fix.
const T = { roundId: null, data: null, loading: false, failedAt: 0, club: null, pos: null, heading: null, watch: null, gps: null, suggest: null, map: null, mapEl: null, overlays: [], pinAsk: false, lastFit: null };
function onRound() { const { seg } = route(); return seg[0] === 'r' && seg[2] !== 'post' ? roundById(seg[1]) || null : null; }
// Fetch a round's shots and hole layouts, starting from what this phone already has.
function needShots(r) {
  if (T.roundId !== r.id) {
    const old = STORE.get('gh-shots');
    Object.assign(T, { roundId: r.id, map: null, mapEl: null, lastFit: null, failedAt: 0, suggest: null,
      data: withWaitingShots(old?.roundId === r.id && old.me === S.me.id ? old.data : { shots: [], holes: [], gear: {} }, r.id), fresh: false });
  }
  if (!T.fresh && !T.loading && Date.now() - T.failedAt > 8000) loadShots(r.id);
}
async function loadShots(id) {
  T.loading = true;
  const rev = Out.rev;
  try {
    const d = await api('GET', `/api/rounds/${id}/shots`);
    if (T.roundId === id && rev === Out.rev) {
      T.data = withWaitingShots(d, id); T.fresh = true; saveShots();
      // Still looking up where the tees and greens are: ask again shortly.
      if (d.mapping) setTimeout(() => { if (T.roundId === id && onRound()) loadShots(id); }, 6000);
    }
  } catch { T.failedAt = Date.now(); }
  T.loading = false; renderSoon(); updateLive();
}
const pointsOf = (userId, hole) => (T.data?.shots || []).filter((s) => s.userId === userId && s.hole === hole).sort((a, b) => a.seq - b.seq);
const myPoints = (hole) => pointsOf(S.me.id, hole);
const layout = (hole) => { const r = roundById(T.roundId); return (r && T.data?.holes || []).find((h) => h.hole === Holes.groundHole(r, hole)) || null; };

// ---------- GPS ----------
async function checkGps() {
  if (!navigator.geolocation) { T.gps = 'none'; return; }
  try {
    const p = await navigator.permissions.query({ name: 'geolocation' });
    const read = () => { T.gps = { granted: 'on', denied: 'blocked' }[p.state] || 'ask'; if (S && onRound()) renderSoon(); };
    p.onchange = read; read();
  } catch { T.gps = 'ask'; }
}
function startGps() {
  if (T.watch != null || !navigator.geolocation) return;
  T.watch = navigator.geolocation.watchPosition(onPosition, (e) => { if (e.code === 1) { T.gps = 'blocked'; stopGps(); renderSoon(); } }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
  const onOrient = (e) => { if (e.absolute && e.alpha != null) T.heading = Math.round((360 - e.alpha) % 360); };
  window.addEventListener('deviceorientationabsolute', onOrient);
  T.stopOrient = () => window.removeEventListener('deviceorientationabsolute', onOrient);
}
function stopGps() {
  if (T.watch != null) navigator.geolocation.clearWatch(T.watch);
  T.watch = null; T.stopOrient?.(); T.stopOrient = null;
}
// The hole you seem to be standing on, if the tees and greens are known.
function suggestHole(r) {
  let best = null;
  for (const h of Holes.holesOf(r)) {
    const L = layout(h); if (!L?.tee || !L?.green) continue;
    const d = ydsToSegment(T.pos, L.tee, L.green);
    if (!best || d < best.d - 1) best = { hole: h, d };
  }
  return best && best.d < 45 ? best.hole : null;
}
function onPosition(p) {
  const was = T.pos;
  T.pos = { lat: p.coords.latitude, lon: p.coords.longitude, acc: Math.round(p.coords.accuracy / 0.9144), ts: p.timestamp || Date.now() };
  if (T.gps !== 'on') { T.gps = 'on'; renderSoon(); } else if (!was) renderSoon();
  const r = S && onRound();
  if (r && isLive(r)) {
    const cur = curHole(r), at = suggestHole(r), pts = myPoints(cur);
    // Offer to move on, never do it: a wild one onto the next fairway isn't a new hole. On a course
    // played twice round, the same ground is two holes, so the one you're on counts.
    const midHole = pts.length && pts[pts.length - 1].kind !== 'pin';
    T.suggest = at && !midHole && Holes.groundHole(r, at) !== Holes.groundHole(r, cur) ? at : null;
  }
  updateLive();
}
const freshPos = () => (T.pos && Date.now() - T.pos.ts < 30000 ? T.pos : null);
// Only the numbers change on each GPS fix; the rest of the screen isn't redrawn.
function updateLive() {
  const r = S && onRound(); if (!r) return;
  const hole = curHole(r), L = layout(hole), last = myPoints(hole).filter((x) => x.kind === 'shot').pop();
  const d = T.pos && L?.green ? Math.round(ydsBetween(T.pos, L.green)) : null, near = d != null && d < 1000;
  $$('[data-live="green"]').forEach((el) => { el.textContent = near ? d : '–'; });
  const box = $('#green-box'); if (box) box.hidden = !near;
  const set = (sel, v) => { const el = $(sel); if (el && el.innerHTML !== v) el.innerHTML = v; };
  set('#live-last', T.pos && last ? `${Math.round(ydsBetween(last, T.pos))} yds from your last shot` : '');
  set('#live-acc', T.pos ? (T.pos.acc > 30 ? `GPS is rough right now (±${T.pos.acc} yds)` : `GPS good to ${T.pos.acc} yds`) : T.watch != null ? 'Finding you…' : '');
  set('#suggest', T.suggest ? `<div class="note row"><span class="grow">Looks like you’re on hole ${T.suggest}.</span><button class="chip on" data-act="hole" data-v="${T.suggest}">Go to ${T.suggest}</button></div>` : '');
  drawMap(r, hole);
}

// --- the map: Google satellite when the browser key is set, otherwise a simple drawing ---
let mapsLoading = null;
function loadMaps() {
  if (window.google?.maps?.Map) return Promise.resolve();
  if (mapsLoading) return mapsLoading;
  mapsLoading = new Promise((ok, no) => {
    window.__gbMapsReady = ok;
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(S.mapsKey)}&v=weekly&loading=async&callback=__gbMapsReady`;
    s.async = true; s.onerror = () => { mapsLoading = null; no(new Error('Google Maps did not load')); };
    document.head.appendChild(s);
  });
  return mapsLoading;
}
function drawMap(r, holeNo) {
  const box = $('#shotmap');
  if (!box) return;
  const L = layout(holeNo);
  const mine = myPoints(holeNo);
  const theirs = (T.data?.shots || []).filter((s) => s.userId !== S.me.id && s.hole === holeNo).sort((a, b) => a.seq - b.seq);
  const past = H.showPast ? (holeHist(r, holeNo)?.past || []) : [];
  if (S.mapsKey) {
    if (!T.mapEl) { T.mapEl = document.createElement('div'); T.mapEl.style.cssText = 'position:absolute;inset:0'; }
    if (T.mapEl.parentNode !== box) { box.innerHTML = ''; box.appendChild(T.mapEl); }
    loadMaps().then(() => googleDraw(L, mine, theirs, holeNo, past)).catch(() => svgDraw(box, L, mine, theirs, past));
  } else svgDraw(box, L, mine, theirs, past);
}
function googleDraw(L, mine, theirs, holeNo, past = []) {
  const g = google.maps;
  if (!T.map) {
    T.map = new g.Map(T.mapEl, { mapTypeId: 'satellite', tilt: 0, disableDefaultUI: true, zoomControl: true, gestureHandling: 'greedy', backgroundColor: '#0e1512' });
  }
  T.overlays.forEach((o) => o.setMap(null)); T.overlays = [];
  const add = (o) => { T.overlays.push(o); return o; };
  const dot = (p, color, label, scale = 7) => add(new g.Marker({ map: T.map, position: { lat: p.lat, lng: p.lon }, label: label ? { text: String(label), color: '#111', fontSize: '11px', fontWeight: '700' } : undefined,
    icon: { path: g.SymbolPath.CIRCLE, scale, fillColor: color, fillOpacity: 1, strokeColor: '#fff', strokeWeight: 1.5 } }));
  const line = (pts, color) => pts.length > 1 && add(new g.Polyline({ map: T.map, path: pts.map((p) => ({ lat: p.lat, lng: p.lon })), strokeColor: color, strokeOpacity: 0.95, strokeWeight: 2.5 }));
  const bounds = new g.LatLngBounds();
  const ext = (p) => p && bounds.extend({ lat: p.lat, lng: p.lon });
  if (L?.tee) { dot(L.tee, '#ece6d6', 'T', 8); ext(L.tee); }
  if (L?.green) { add(new g.Marker({ map: T.map, position: { lat: L.green.lat, lng: L.green.lon }, icon: { path: 'M0 0 L0 -26 L14 -20 L0 -14', strokeColor: '#fff', strokeWeight: 2, fillColor: '#cbab6b', fillOpacity: 1, scale: 1 } })); ext(L.green); }
  for (const pts of past) { const pl = add(new g.Polyline({ map: T.map, path: pts.map((p) => ({ lat: p.lat, lng: p.lon })), strokeColor: '#ece6d6', strokeOpacity: 0.28, strokeWeight: 1.5 })); pts.forEach((p) => dot(p, 'rgba(236,230,214,.45)', null, 3)); }
  line(theirs, '#93b8d8'); theirs.forEach((p) => { dot(p, '#93b8d8', null, 5); ext(p); });
  line(mine, '#e3c88f'); mine.forEach((p, k) => { dot(p, p.kind === 'pin' ? '#86ba95' : '#e3c88f', p.kind === 'pin' ? '' : k + 1); ext(p); });
  if (T.pos) { dot(T.pos, '#4f8ef7', null, 6); ext(T.pos); }
  if (T.lastFit !== `${holeNo}:${mine.length}` && !bounds.isEmpty()) { T.map.fitBounds(bounds, 40); T.lastFit = `${holeNo}:${mine.length}`; if (T.map.getZoom() > 19) T.map.setZoom(19); }
}
function svgDraw(box, L, mine, theirs, past = []) {
  const pts = [L?.tee, L?.green, ...mine, ...theirs, ...past.flat(), T.pos].filter(Boolean);
  if (!pts.length) { box.innerHTML = `<div class="ph">${S.mapsKey ? 'Loading map…' : 'Your shots draw here as you mark them.'}</div>`; return; }
  const lat0 = pts.reduce((a, p) => a + p.lat, 0) / pts.length, kx = Math.cos(lat0 * RADS);
  const xy = (p) => ({ x: p.lon * kx, y: -p.lat });
  const P = pts.map(xy), minX = Math.min(...P.map((p) => p.x)), maxX = Math.max(...P.map((p) => p.x)), minY = Math.min(...P.map((p) => p.y)), maxY = Math.max(...P.map((p) => p.y));
  const W = box.clientWidth || 340, H = box.clientHeight || 340, pad = 30, span = Math.max(maxX - minX, maxY - minY, 1e-5);
  const s = (Math.min(W, H) - pad * 2) / span;
  const at = (p) => { const q = xy(p); return [(W - (maxX - minX) * s) / 2 + (q.x - minX) * s, (H - (maxY - minY) * s) / 2 + (q.y - minY) * s]; };
  const path = (arr, c) => arr.length > 1 ? `<polyline points="${arr.map((p) => at(p).join(',')).join(' ')}" fill="none" stroke="${c}" stroke-width="2"/>` : '';
  const circ = (p, c, r = 6, t = '') => { const [x, y] = at(p); return `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" stroke="#0b100e" stroke-width="1.5"/>${t ? `<text x="${x}" y="${y + 3.5}" text-anchor="middle" font-size="9" font-weight="700" fill="#111">${t}</text>` : ''}`; };
  box.innerHTML = `<svg width="100%" height="100%" viewBox="0 0 ${W} ${H}" style="display:block;background:radial-gradient(circle at 50% 40%, #183022, #0e1512)">
    ${L?.tee && L?.green ? `<line x1="${at(L.tee)[0]}" y1="${at(L.tee)[1]}" x2="${at(L.green)[0]}" y2="${at(L.green)[1]}" stroke="rgba(236,230,214,.18)" stroke-width="16" stroke-linecap="round"/>` : ''}
    ${L?.green ? circ(L.green, '#86ba95', 11) : ''}${L?.tee ? circ(L.tee, '#ece6d6', 6, 'T') : ''}
    ${past.map((pp) => `<g opacity=".35">${path(pp, '#ece6d6')}${pp.map((p) => circ(p, '#ece6d6', 2.5)).join('')}</g>`).join('')}
    ${path(theirs, '#93b8d8')}${theirs.map((p) => circ(p, '#93b8d8', 4)).join('')}
    ${path(mine, '#e3c88f')}${mine.map((p, k) => circ(p, p.kind === 'pin' ? '#86ba95' : '#e3c88f', 8, p.kind === 'pin' ? '' : k + 1)).join('')}
    ${T.pos ? circ(T.pos, '#4f8ef7', 6) : ''}</svg>`;
}

// ---------- Shots ----------
// The club you're most likely holding: by distance if we know your numbers, else a sensible start.
function likelyClub(r, hole, n) {
  const L = layout(hole), clubs = goodClubs(clubStatsCached()), left = T.pos && L?.green ? ydsBetween(T.pos, L.green) : n ? null : holeInfo(r, hole).yards;
  if (left && left < 1000 && clubs.length && !(n === 0 && parAt(r, hole) > 3)) return clubs.reduce((a, c) => (Math.abs(c.avg - left) < Math.abs(a.avg - left) ? c : a)).club;
  const named = (re) => S.clubs.find((c) => re.test(c));
  if (n === 0) return parAt(r, hole) === 3 ? named(/^7i$/i) || S.clubs[0] : S.clubs[0];
  return left && left < 60 ? named(/^(sw|56)/i) || S.clubs[S.clubs.length - 2] : named(/^7i$/i) || S.clubs[Math.floor(S.clubs.length / 2)];
}
function shotsPane(r, hole, live, beside) {
  const i = Holes.indexOf(r, hole), next = i < r.holes - 1 ? Holes.holeAt(r, i + 1) : null;
  const L = layout(hole), pts = myPoints(hole), shots = measure(pts, L?.green), pin = pts.find((p) => p.kind === 'pin'), n = shots.length;
  const club = T.club || likelyClub(r, hole, n), mine = r.scores.some((s) => s.userId === S.me.id), score = strokesOn(r, S.me.id, hole);
  const others = S.users.filter((u) => u.id !== S.me.id).map((u) => ({ u, n: pointsOf(u.id, hole).filter((s) => s.kind === 'shot').length })).filter((x) => x.n);
  const close = T.pos && L?.green && ydsBetween(T.pos, L.green) < 30;
  const action = !live || !mine ? '' : pin ? `<section class="card"><p class="step"><b>Hole ${hole} done${score ? `: ${score}` : ''}.</b> ${n} shot${n === 1 ? '' : 's'} marked${score > n ? `, ${score - n} putt${score - n === 1 ? '' : 's'}` : ''}. It’s on the card.</p>
      ${beside ? '' : next ? `<button class="primary block big-btn" data-act="hole" data-v="${next}">Next: hole ${next} ${icon('chev')}</button>` : `<button class="primary block big-btn" data-act="r-finish" data-id="${r.id}">${icon('check')} Finish the round</button>`}</section>`
    : T.gps === 'none' ? '<section class="card note">This browser can’t share your location, so shots can’t be tracked here. Scores still work.</section>'
    : T.gps === 'blocked' ? `<section class="card"><h2>Location is blocked</h2><p class="small-text dim" style="margin:0">Shots need it. Tap the icon beside the web address, then Permissions, then Location. In the installed app: hold the GolfHomie icon, then App info, then Permissions. Scores work without it.</p></section>`
    : T.gps !== 'on' ? `<section class="card"><h2>Track your shots</h2><p class="small-text dim" style="margin:0 0 12px">At your ball, tap once and hit. GolfHomie works out how far each club goes and keeps your score. It uses your location only while a round is on your screen.</p>
        <button class="primary block big-btn" data-act="t-gps">${icon('locate')} Turn on location</button></section>`
    : `<section class="card">${T.pinAsk ? '' : `<p class="step">${n === 0 ? '<b>Before you hit:</b> stand at your ball, pick your club, tap the button.' : `<b>Shot ${n + 1}:</b> at your ball, pick your club and tap. Once you’re in, tap “In the hole”.`}</p>`}
      ${T.pinAsk ? `<p class="step"><b>How many putts?</b> That’s after the ${n} shot${n === 1 ? '' : 's'} you marked.</p>
        <div class="picks putts">${[0, 1, 2, 3, 4].map((k) => `<button data-act="t-putts" data-v="${k}"><b class="num">${k}</b><span class="tiny dim">makes ${n + k}</span></button>`).join('')}</div>
        <button class="quiet block" data-act="t-pin">Not in yet</button>`
      : `<div class="clubs">${S.clubs.map((c) => `<button class="${c === club ? 'on' : ''}" aria-pressed="${c === club}" data-act="t-club" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>
        <button class="${close && n ? 'outline' : 'primary'} block big-btn" style="margin-top:12px" data-act="t-mark" data-club="${esc(club)}">${icon('locate')} Hitting ${esc(club)} from here</button>
        ${n ? `<div class="row" style="margin-top:8px"><button class="grow big-btn ${close ? 'primary' : 'outline'}" data-act="t-pin">${icon('flag')} In the hole</button><button class="outline" data-act="t-photo" aria-label="Photo of shot ${n}">${icon('camera')} Photo</button></div>` : ''}`}
      <div class="row tiny faint gpsline"><span id="live-last" class="grow"></span><span id="live-acc"></span></div></section>`;
  const list = n || pin ? `<section class="card"><div class="card-head"><h2>Your shots</h2><span class="small-text dim">Hole ${hole}</span></div>
      <div class="list">${shots.map((s, k) => `<div class="shot"><span class="no">${k + 1}</span>
        <select data-shot-club="${esc(refOf(s))}" aria-label="Club for shot ${k + 1}">${[...new Set([s.club, ...S.clubs])].filter(Boolean).map((c) => `<option ${c === s.club ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        <span class="grow num">${s.yards != null ? `<b>${s.yards}</b> yds` : ''}${s.offline != null && Math.abs(s.offline) > 5 ? ` <span class="tiny dim">${Math.abs(s.offline)} ${s.offline > 0 ? 'right' : 'left'}</span>` : ''}</span>
        ${s.photo && s.id ? `<a href="/api/photos/${s.id}" target="_blank"><img class="thumb" src="/api/photos/${s.id}" alt="Shot ${k + 1}" loading="lazy"></a>` : ''}
        <button class="x" data-act="t-del" data-ref="${esc(refOf(s))}" aria-label="Remove shot ${k + 1}">✕</button></div>`).join('')}
      ${pin ? `<div class="shot"><span class="no">${icon('flag', 'sm')}</span><span class="grow dim">In the hole</span><button class="x" data-act="t-del" data-ref="${esc(refOf(pin))}" aria-label="Undo in the hole">✕</button></div>` : ''}</div></section>`
    : live ? '' : '<section class="card empty">No shots tracked on this hole.</section>';
  const gear = T.data?.gear?.[S.me.id] || {};
  const pick = (kind, label) => { const items = S.gear.filter((g) => g.kind === kind && (!g.retired || gear[kind] === g.id)); return items.length ? `<div><label for="pg-${kind}">${label}</label><select id="pg-${kind}" data-pg="${kind}"><option value="">Not set</option>${items.map((g) => `<option value="${g.id}" ${gear[kind] === g.id ? 'selected' : ''}>${esc(`${g.brand} ${g.model}`.trim())}</option>`).join('')}</select></div>` : ''; };
  const picks = mine ? pick('ball', 'Ball') + pick('glove', 'Glove') + pick('shoes', 'Shoes') : '';
  return `${beside ? '' : `<section class="holehead"><div><div class="h">Hole ${hole}</div><div class="facts">${holeFacts(r, hole)}</div></div>
      ${live && L?.green ? '<div class="togreen"><b class="num" data-live="green">–</b><span class="tiny dim">to green</span></div>' : ''}</section>`}
    <div class="map" id="shotmap"><div class="ph">${T.loading ? 'Loading…' : ''}</div></div>
    ${live && !L?.green && !T.data?.mapping && T.gps === 'on' ? '<p class="tiny faint" style="margin:-4px 2px 0">This green isn’t on the map yet. Tap “In the hole” at the cup once and it’s remembered for next time.</p>' : ''}
    ${action}${list}
    ${others.length ? `<p class="tiny faint" style="margin:0 2px">${others.map((x) => `${esc(x.u.name.split(/\s+/)[0])}: ${x.n} shot${x.n > 1 ? 's' : ''} on this hole, in blue`).join(' · ')}</p>` : ''}
    ${teeTips(r, hole, pts)}
    ${picks ? `<details class="card" id="t-gear" ${ui.gearOpen ? 'open' : ''}><summary data-act="t-gear-open">What you’re playing today</summary><div class="grid3">${picks}</div></details>` : ''}`;
}

// Photos: drawn onto a canvas with a caption band (time, GPS, distances), then saved as a JPEG.
async function stampPhoto(file, lines) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file));
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const W = Math.round(bmp.width * scale), H = Math.round(bmp.height * scale);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.drawImage(bmp, 0, 0, W, H);
  const fs = Math.max(14, Math.round(W / 42)), lh = fs * 1.35, band = lh * lines.length + fs * 0.9;
  const grad = x.createLinearGradient(0, H - band - fs * 2, 0, H);
  grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(0.35, 'rgba(0,0,0,.55)'); grad.addColorStop(1, 'rgba(0,0,0,.78)');
  x.fillStyle = grad; x.fillRect(0, H - band - fs * 2, W, band + fs * 2);
  lines.forEach((t, k) => {
    x.font = `${k === 0 ? 600 : 400} ${k === 0 ? Math.round(fs * 1.15) : fs}px Inter, system-ui, sans-serif`;
    x.fillStyle = k === 0 ? '#e3c88f' : 'rgba(255,255,255,.92)';
    x.fillText(t, fs * 0.8, H - band + lh * (k + 0.9));
  });
  return c.toDataURL('image/jpeg', 0.84);
}

// ---------- marking ----------
const newCid = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
function mark(r, hole, body, score) {
  put({ t: 'mark', round: r.id, body: { hole, club: '', ts: Date.now(), heading: T.heading, cid: newCid(), ...body }, score });
  T.data = withWaitingShots(T.data, r.id); saveShots();
  T.club = null; T.pinAsk = false; buzz(30);
}
function canMark() {
  if (!freshPos()) { toast(T.pos ? 'Your position is a bit old. Give it a second.' : 'Still finding you. Give it a few seconds in the open.'); return false; }
  return T.pos.acc <= 30 || confirm(`GPS is only good to about ${T.pos.acc} yards right now. Mark it anyway?`);
}
Object.assign(handlers, {
  't-gps': () => { startGps(); toast('Say yes when your phone asks'); },
  't-past': () => { H.showPast = !H.showPast; T.lastFit = null; render(); },
  't-club': (el, seg, v) => { T.club = v; render(); },
  't-mark': (el, seg) => {
    if (!canMark()) return;
    const r = roundById(seg[1]);
    mark(r, curHole(r), { kind: 'shot', club: el.dataset.club, lat: T.pos.lat, lon: T.pos.lon, acc: T.pos.acc });
    render(); toast(`${el.dataset.club} marked. Hit away.`);
  },
  't-pin': () => { T.pinAsk = !T.pinAsk; render(); },
  't-putts': (el, seg, v) => {
    const r = roundById(seg[1]), hole = curHole(r), L = layout(hole), putts = Number(v);
    const score = Math.min(20, myPoints(hole).filter((p) => p.kind === 'shot').length + putts);
    // Where the hole is: here if you're standing on the green, otherwise the green on the map.
    // (Tapping this from the cart shouldn't put the cup on the cart path.)
    const pos = freshPos(), at = pos && pos.acc <= 30 && (!L?.green || ydsBetween(pos, L.green) < 60) ? pos : L?.green;
    if (at) {
      mark(r, hole, { kind: 'pin', putts, lat: at.lat, lon: at.lon, acc: at.acc ?? null }, score); adoptRound(r);
      if (!L) T.data.holes.push({ hole: Holes.groundHole(r, hole), tee: null, green: { lat: at.lat, lon: at.lon }, source: 'you' });
    } else { T.pinAsk = false; setScore(r, S.me.id, hole, score); }
    render(); toast(`${score} on hole ${hole}: ${scoreName(score, parAt(r, hole))}`);
  },
  't-del': (el, seg) => {
    const ref = el.dataset.ref, unsent = Out.items.find((x) => x.t === 'mark' && x.body.cid === ref);
    if (!confirm(shotByRef(ref)?.kind === 'pin' ? 'Undo “In the hole”? Your score stays on the card.' : 'Remove this shot?')) return;
    const id = Number(seg[1]);
    if (unsent && !Out.busy) settle(Out.items.filter((x) => x === unsent || x.ref === ref)); else put({ t: 'unmark', round: id, ref });
    T.data.shots = T.data.shots.filter((s) => refOf(s) !== ref); saveShots(); render();
  },
  't-gear-open': (el) => { const d = el.closest('details'); d.open = !d.open; ui.gearOpen = d.open; },
  't-photo': async (el, seg) => {
    const r = roundById(seg[1]), hole = curHole(r), pts = myPoints(hole), last = pts.filter((p) => p.kind === 'shot').pop(); if (!last) return;
    const f = await pickPhoto(); if (!f) return;
    const L = layout(hole), at = freshPos() || last, k = pts.indexOf(last);
    const lines = [`${r.course} · Hole ${hole} · Shot ${k + 1}${last.club ? ` · ${last.club}` : ''}`, `${fLongDay(Date.now())} · ${fTime(Date.now())}`,
      `${at.lat.toFixed(6)}, ${at.lon.toFixed(6)}${at.acc ? ` ±${Math.round(at.acc)} yd` : ''}`, [L?.green ? `${Math.round(ydsBetween(at, L.green))} yds to green` : '', k > 0 ? `${Math.round(ydsBetween(pts[k - 1], last))} yds last shot` : ''].filter(Boolean).join(' · ')].filter(Boolean);
    put({ t: 'photo', round: r.id, ref: refOf(last), data: await stampPhoto(f, lines) });
    toast(`Photo added to shot ${k + 1}`);
  },
});
document.addEventListener('change', async (e) => {
  const t = e.target, r = S && onRound(); if (!r) return;
  if (t.dataset.shotClub) { put({ t: 'club', round: r.id, ref: t.dataset.shotClub, club: t.value }); T.data = withWaitingShots(T.data, r.id); saveShots(); t.blur(); }
  if (t.dataset.pg) {
    const body = Object.fromEntries($$('[data-pg]').map((s) => [s.dataset.pg, s.value ? Number(s.value) : null]));
    try { await api('PUT', `/api/rounds/${r.id}/gear`, body); T.data.gear[S.me.id] = body; saveShots(); } catch (err) { toast(err.message); }
  }
});
