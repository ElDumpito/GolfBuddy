'use strict';
// My game: past rounds, your numbers, head to head, your bag, and where to practise.
function headToHead() {
  const out = [];
  for (const u of S.users) {
    if (u.id === S.me.id) continue;
    let w = 0, l = 0, t = 0;
    for (const r of S.rounds) {
      const a = r.scores.find((s) => s.userId === S.me.id), b = r.scores.find((s) => s.userId === u.id);
      if (!a || !b) continue;
      const ta = totals(r, a), tb = totals(r, b);
      if (ta.n !== r.holes || tb.n !== r.holes) continue;
      if (ta.strokes < tb.strokes) w++; else if (ta.strokes > tb.strokes) l++; else t++;
    }
    if (w + l + t) out.push(`<div class="line"><span class="grow">You vs ${esc(u.name)}</span><span class="mid num">${w}–${l}${t ? `–${t}` : ''}</span></div>`);
  }
  return out.join('');
}
// Your finished rounds, oldest first.
const myRounds = () => S.rounds.map((r) => ({ r, s: r.scores.find((x) => x.userId === S.me.id) })).filter((x) => x.s).map((x) => ({ ...x, t: totals(x.r, x.s) }))
  .filter((x) => x.t.n === x.r.holes).sort((a, b) => a.r.playedOn - b.r.playedOn);
function scoringLine() {
  const full = myRounds().filter((x) => x.r.holes === 18);
  return full.length ? `<div class="row"><div class="grow"><div class="over">Average (18)</div><div class="big num">${Math.round(full.reduce((a, x) => a + x.t.strokes, 0) / full.length)}</div></div>
    <div class="grow"><div class="over">Best</div><div class="big num">${Math.min(...full.map((x) => x.t.strokes))}</div></div><div class="grow"><div class="over">Rounds</div><div class="big num">${full.length}</div></div></div>` : '';
}
function viewGame() {
  const h2h = headToHead(), line = scoringLine();
  const list = ui.allRounds ? S.rounds : S.rounds.slice(0, 8);
  return frame({
    title: 'My game', tab: 'game', cls: 'cols',
    body: `<div class="stack-g">
      ${line ? `<section class="card">${line}</section>` : ''}
      <section class="card"><div class="card-head"><h2>Rounds</h2><a class="btn chip" href="#/play?past=1">${icon('plus', 'sm')} Add a past round</a></div>
        <div class="list">${list.length ? list.map((r) => `<a class="line" href="#/r/${r.id}"><div class="grow"><div class="serif" style="font-size:16px">${esc(r.course)}</div><div class="tiny faint" style="margin-bottom:6px">${fDay(r.playedOn)} · ${Holes.describe(r)}${isLive(r) ? ' · <span class="brass">playing now</span>' : ''}</div>${roundSummary(r)}</div><span class="faint">${icon('chev')}</span></a>`).join('')
          : `<div class="empty">No rounds yet. Tap Play when you're at the course.</div>`}</div>
        ${S.rounds.length > list.length ? `<button class="quiet block" data-act="all-rounds">Show all ${S.rounds.length}</button>` : ''}</section></div>
    <div class="stack-g">
      <section class="card flush list">
        ${linkRow('#/trends', 'trend', 'My numbers', 'How far you hit each club, and which way you miss')}
        ${linkRow('#/bag', 'bag', 'My bag', 'Clubs, balls, gloves, shoes and brand support')}
        ${linkRow('#/practice', 'target', 'Ranges &amp; simulators', 'Places to practise within 30 miles')}</section>
      ${h2h ? `<section class="card"><div class="card-head"><h2>Head to head</h2></div><div class="list">${h2h}</div><p class="tiny faint" style="margin:8px 0 0">Completed rounds only, gross strokes.</p></section>` : ''}</div>`,
  });
}

// ---------- trends ----------
function viewTrends() {
  const d = clubStatsCached();
  const eighteen = myRounds().filter((x) => x.r.holes === 18);
  const spark = (vals) => {
    if (vals.length < 2) return '';
    const W = 300, H = 70, mn = Math.min(...vals), mx = Math.max(...vals), sp = mx - mn || 1;
    const pts = vals.map((v, k) => `${(k / (vals.length - 1)) * W},${H - 8 - ((v - mn) / sp) * (H - 16)}`).join(' ');
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" preserveAspectRatio="none" style="display:block;margin-top:8px"><polyline points="${pts}" fill="none" stroke="var(--brass)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
  };
  const maxAvg = d?.clubs?.length ? Math.max(...d.clubs.map((c) => c.longest)) : 1;
  return frame({
    title: 'My numbers', back: '#/game', tab: 'game', cls: 'cols',
    body: `<section class="card"><div class="card-head"><h2>Scoring</h2></div>
      ${eighteen.length ? `${scoringLine()}
        ${spark(eighteen.slice(-20).map((x) => x.t.toPar))}<div class="tiny faint">Strokes over par, last ${Math.min(20, eighteen.length)} full rounds</div>`
        : `<div class="empty">Finish an 18-hole scorecard to see scoring trends.</div>`}</section>
    <section class="card"><div class="card-head"><h2>Distance by club</h2></div>
      ${!d ? '<div class="empty">Loading…</div>' : d.clubs.length ? d.clubs.map((c) => `<div style="padding:8px 0">
        <div class="row"><b style="width:44px">${esc(c.club)}</b><span class="grow"><div class="bar"><i style="width:${(c.avg / maxAvg) * 100}%"></i></div></span><span class="mid num" style="width:56px;text-align:right">${c.avg}</span></div>
        <div class="tiny faint" style="margin-left:52px">${c.shots} shot${c.shots > 1 ? 's' : ''} · long ${c.longest}${c.left + c.right + c.straight ? ` · ${c.left} left · ${c.straight} on line · ${c.right} right` : ''}</div></div>`).join('')
        : `<div class="empty">Track shots during a round (tap Play, then Shots) and your distances build up here.</div>`}
      ${d?.holesTracked ? `<div class="tiny faint" style="margin-top:8px">${d.rounds} round${d.rounds > 1 ? 's' : ''}, ${d.holesTracked} holes tracked${d.putts ? ` · ${(d.putts / d.holesTracked).toFixed(1)} putts a hole` : ''}. Yards are straight-line GPS distance, not carry.</div>` : ''}</section>`,
  });
}

// ---------- the bag (gear closet) ----------
const KIND_LABEL = { driver: 'Driver', wood: 'Woods', hybrid: 'Hybrids', iron: 'Irons', wedge: 'Wedges', putter: 'Putter', ball: 'Balls', glove: 'Gloves', shoes: 'Shoes', bag: 'Bag', other: 'Other' };
function viewBag(seg) {
  if (seg[1] === 'new' || (seg[1] && seg[2] === 'edit')) return viewGearForm(seg[1] === 'new' ? null : Number(seg[1]));
  if (seg[1]) return viewGearItem(Number(seg[1]));
  const active = S.gear.filter((g) => !g.retired), retired = S.gear.filter((g) => g.retired);
  const groups = S.gearKinds.map((k) => [k, active.filter((g) => g.kind === k)]).filter(([, l]) => l.length);
  const row = (g) => `<a class="link-row" href="#/bag/${g.id}"><span class="grow"><b>${esc(`${g.brand} ${g.model}`.trim())}</b>${g.detail ? `<div class="small-text dim">${esc(g.detail)}</div>` : ''}</span><span class="faint">${icon('chev')}</span></a>`;
  return frame({
    title: 'My bag', back: '#/game', tab: 'game', right: `<a class="btn quiet" href="#/bag/new" aria-label="Add">${icon('plus')}</a>`,
    body: `<section class="card"><div class="card-head"><h2>Clubs for shot tracking</h2></div>
      <p class="tiny faint" style="margin:0 0 8px">The short names shown when you mark a shot, longest to shortest.</p>
      <div class="row"><input id="clubs-list" class="grow" value="${esc(S.clubs.join(' '))}" autocapitalize="characters" spellcheck="false"><button class="outline" data-act="save-clubs">Save</button></div></section>
    ${groups.length ? groups.map(([k, l]) => `<section class="card flush"><div class="over" style="padding:14px 16px 0">${KIND_LABEL[k]}</div><div class="list">${l.map(row).join('')}</div></section>`).join('')
      : `<section class="card empty">Nothing here yet. Add clubs, balls, gloves and shoes, by barcode or by name.</section>`}
    <a class="btn primary block" href="#/bag/new">${icon('plus')} Add gear</a>
    ${retired.length ? `<details class="card"><summary>Retired (${retired.length})</summary><div class="list">${retired.map(row).join('')}</div></details>` : ''}`,
  });
}
const gearForm = { data: null, id: undefined, suggestions: [] };
function viewGearForm(id) {
  if (gearForm.id !== id || !gearForm.data) {
    const g = id ? S.gear.find((x) => x.id === id) : null;
    gearForm.id = id; gearForm.data = g ? { ...g } : { kind: 'ball', brand: '', model: '', detail: '', upc: '', notes: '' }; gearForm.suggestions = [];
  }
  const f = gearForm.data;
  const canScan = 'BarcodeDetector' in window;
  return frame({
    title: id ? 'Edit gear' : 'Add gear', back: id ? `#/bag/${id}` : '#/bag', tab: 'game',
    body: `<section class="card" id="gf">
      <label style="margin-top:0">What is it</label><div class="chips">${S.gearKinds.map((k) => `<button class="chip ${f.kind === k ? 'on' : ''}" data-act="g-kind" data-v="${k}">${KIND_LABEL[k]}</button>`).join('')}</div>
      <label for="g-upc">Barcode (UPC)</label>
      <div class="row"><input id="g-upc" class="grow" inputmode="numeric" value="${esc(f.upc)}" placeholder="Scan or type the number">${canScan ? `<button class="outline" data-act="g-scan">${icon('camera')}Scan</button>` : ''}${S.features.vision ? `<button class="outline" data-act="g-photo">${icon('camera')}Photo</button>` : ''}<button class="outline" data-act="g-lookup">Look up</button></div>
      <div id="scanbox"></div>
      <label for="g-brand">Brand</label><input id="g-brand" list="brandlist" value="${esc(f.brand)}" autocomplete="off"><datalist id="brandlist">${S.brands.map((b) => `<option value="${esc(b)}">`).join('')}</datalist>
      <label for="g-model">Model</label><input id="g-model" list="modellist" value="${esc(f.model)}" autocomplete="off" placeholder="Pro V1, T200, Tour Edge Exotics…">
      <datalist id="modellist">${gearForm.suggestions.map((s) => `<option value="${esc(s.model || s.title)}">${esc(s.title)}</option>`).join('')}</datalist>
      <label for="g-detail">Details</label><input id="g-detail" value="${esc(f.detail)}" placeholder="${{ driver: '10.5°, Ventus Blue 6S', iron: '5–PW, steel stiff', wedge: '56°/12 bounce', ball: 'Yellow, 2025', glove: 'Men’s ML, left hand', shoes: 'Size 10.5' }[f.kind] || ''}">
      <label for="g-notes">Notes</label><textarea id="g-notes" rows="2" placeholder="Bought at…, fitting specs, serial number">${esc(f.notes)}</textarea>
      <button class="primary block" style="margin-top:16px" data-act="g-save">${id ? 'Save' : 'Add to bag'}</button></section>`,
  });
}
function readGearInputs() {
  const f = gearForm.data; if (!f || !$('#gf')) return;
  f.upc = $('#g-upc').value; f.brand = $('#g-brand').value; f.model = $('#g-model').value; f.detail = $('#g-detail').value; f.notes = $('#g-notes').value;
}
function viewGearItem(id) {
  const g = S.gear.find((x) => x.id === id);
  if (!g) return frame({ title: 'Gear', back: '#/bag', tab: 'game', body: '<div class="card empty">Not in your bag.</div>' });
  const s = S.support[g.id];
  return frame({
    title: `${g.brand} ${g.model}`.trim(), back: '#/bag', tab: 'game', right: `<a class="btn quiet" href="#/bag/${g.id}/edit" aria-label="Edit">${icon('edit')}</a>`,
    body: `<section class="headline"><div class="over">${KIND_LABEL[g.kind]}${g.retired ? ' · retired' : ''}</div><div class="course">${esc(g.model || g.brand)}</div><div class="when">${esc(g.brand)}${g.detail ? ` · ${esc(g.detail)}` : ''}</div></section>
    <section class="card"><div class="kv">
      <span>Added</span><span>${fDay(g.added)}</span>${g.upc ? `<span>Barcode</span><span class="num">${esc(g.upc)}</span>` : ''}
    </div>${g.notes ? `<p class="small-text dim" style="white-space:pre-wrap;margin:12px 0 0">${esc(g.notes)}</p>` : ''}</section>
    ${s ? `<section class="card"><div class="card-head"><h2>${esc(s.brand)} support</h2></div>
      <div class="quick" style="grid-template-columns:repeat(${s.phone ? 2 : 1},1fr)">${s.phone ? `<a class="btn" href="${telUrl(s.phone)}">${icon('phone')}${esc(s.phone)}</a>` : ''}<a class="btn" href="${esc(s.url)}" target="_blank" rel="noopener">${icon('globe')}Support site</a></div>
      ${s.hours ? `<div class="tiny faint" style="margin-top:8px">${esc(s.hours)} · warranty and repairs</div>` : ''}</section>`
      : g.brand ? `<section class="card"><a class="link-row" style="padding:0" href="https://www.google.com/search?q=${encodeURIComponent(`${g.brand} golf customer service warranty`)}" target="_blank" rel="noopener"><span class="ic">${icon('globe')}</span><span class="grow">Find ${esc(g.brand)} support</span><span class="faint">${icon('chev')}</span></a></section>` : ''}
    <section class="row"><button class="grow outline" data-act="g-retire" data-id="${g.id}" data-v="${g.retired ? 0 : 1}">${g.retired ? 'Back in the bag' : 'Retire'}</button><button class="quiet danger" data-act="g-del" data-id="${g.id}">Delete</button></section>`,
  });
}
// Live camera barcode scanning (Chrome on Android has a built-in barcode reader).
async function scanBarcode() {
  const box = $('#scanbox');
  const det = new BarcodeDetector({ formats: ['upc_a', 'upc_e', 'ean_13', 'ean_8'] });
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
  box.innerHTML = '<div style="position:relative;margin-top:10px"><video playsinline muted style="width:100%;border-radius:14px;display:block"></video><button class="chip" style="position:absolute;right:8px;top:8px" data-act="g-scan-stop">Stop</button></div>';
  const v = box.querySelector('video'); v.srcObject = stream; await v.play();
  window.__scanning = true;
  ui.barcodeStop = () => { stream.getTracks().forEach((t) => t.stop()); box.innerHTML = ''; ui.barcodeStop = null; window.__scanning = false; };
  const t0 = Date.now();
  while (ui.barcodeStop && Date.now() - t0 < 30000) {
    const codes = await det.detect(v).catch(() => []);
    if (codes.length) { const code = codes[0].rawValue; ui.barcodeStop(); $('#g-upc').value = code; return code; }
    await new Promise((ok) => setTimeout(ok, 250));
  }
  ui.barcodeStop?.(); return null;
}
async function lookupUpc() {
  readGearInputs();
  const upc = gearForm.data.upc.replace(/\D/g, '');
  if (!upc) return toast('Scan or type the barcode first');
  const r = await api('GET', `/api/gear/lookup?upc=${upc}`);
  if (!r.item) return toast('Not found. Type the brand and model instead.');
  const f = gearForm.data;
  const brand = S.brands.find((b) => b.toLowerCase() === String(r.item.brand || '').toLowerCase()) || r.item.brand || '';
  f.brand = f.brand || brand; f.model = f.model || r.item.model || r.item.title; f.upc = upc;
  if (/ball/i.test(r.item.category + r.item.title)) f.kind = 'ball'; else if (/glove/i.test(r.item.title)) f.kind = 'glove'; else if (/shoe/i.test(r.item.category + r.item.title)) f.kind = 'shoes';
  render(); toast(`Found: ${r.item.title}`);
}

// ---------- ranges & simulators ----------
function viewPractice() {
  const P = ui.practice || (ui.practice = { kind: 'all', data: null, loading: false, where: null });
  const list = (P.data?.places || []).filter((p) => P.kind === 'all' || p.kind === P.kind);
  const body = !S.features.google ? `<div class="card note">This needs the Google key, added once in Me › Admin.</div>`
    : `<section class="card"><div class="row"><span class="grow small-text dim">${P.where === 'here' ? 'Near where you are now' : P.where === 'home' ? 'Near your home' : 'Pick a starting point'}</span></div>
        <div class="row" style="margin-top:10px"><button class="grow ${P.where === 'here' ? 'primary' : ''}" data-act="practice-here">${icon('locate')}Near me</button>
        <button class="grow ${P.where === 'home' ? 'primary' : ''}" data-act="practice-home" ${S.me.homeSet ? '' : 'disabled'}>${icon('user')}Near home</button></div>
        ${S.me.homeSet ? '' : `<div class="tiny faint" style="margin-top:8px"><a href="#/me/travel">Add your home address</a> to search from home.</div>`}</section>
      ${P.data ? `<div class="seg"><button data-act="practice-kind" data-v="all" class="${P.kind === 'all' ? 'on' : ''}">All</button><button data-act="practice-kind" data-v="range" class="${P.kind === 'range' ? 'on' : ''}">Ranges</button><button data-act="practice-kind" data-v="sim" class="${P.kind === 'sim' ? 'on' : ''}">Simulators</button></div>
      <section class="card flush list">${list.length ? list.map((p) => `<a class="link-row" href="${esc(p.url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name + ' ' + p.address)}`)}" target="_blank" rel="noopener">
        <span class="ic">${icon(p.kind === 'sim' ? 'target' : 'flag')}</span><span class="grow"><b>${esc(p.name)}</b><div class="small-text dim">${esc(p.address)}</div></span><span class="small-text brass nowrap num">${p.miles} mi</span></a>`).join('')
        : `<div class="empty">Nothing within 30 miles.</div>`}</section>` : P.loading ? `<div class="card empty">Looking…</div>` : ''}`;
  return frame({ title: 'Ranges & simulators', back: '#/game', tab: 'game', body });
}
async function loadPractice(where) {
  const P = ui.practice; P.where = where; P.loading = true; P.data = null; render();
  try {
    let qs = '';
    if (where === 'here') {
      const pos = await new Promise((ok, no) => navigator.geolocation.getCurrentPosition(ok, no, { enableHighAccuracy: false, timeout: 15000, maximumAge: 5 * MIN }));
      qs = `?lat=${pos.coords.latitude}&lon=${pos.coords.longitude}`;
    }
    P.data = await api('GET', `/api/practice${qs}`);
  } catch (e) { toast(e.code === 1 ? 'Location is blocked for this site' : e.message || 'Could not get your location'); P.where = null; }
  P.loading = false; render();
}

screens.game = screens.scores = () => viewGame();
screens.trends = () => viewTrends();
screens.bag = (seg) => viewBag(seg);
screens.practice = () => viewPractice();
Object.assign(handlers, {
  'all-rounds': () => { ui.allRounds = true; render(); },
  'practice-here': () => loadPractice('here'),
  'practice-home': () => loadPractice('home'),
  'practice-kind': (el, seg, v) => { ui.practice.kind = v; render(); },
  'save-clubs': async () => { const list = $('#clubs-list').value.split(/[\s,]+/).filter(Boolean); const r = await api('PUT', '/api/gear/clubs', { clubs: list }); S.clubs = r.clubs; toast('Clubs saved'); render(); },
  'g-kind': (el) => { readGearInputs(); gearForm.data.kind = el.dataset.v; render(); },
  'g-photo': async () => {
    readGearInputs();
    try {
      const read = await readPhoto('gear'); if (!read) return;
      const f = gearForm.data;
      f.kind = read.kind || f.kind;
      f.brand = S.brands.find((b) => b.toLowerCase() === read.brand.toLowerCase()) || read.brand || f.brand;
      f.model = read.model || f.model; f.detail = read.detail || f.detail;
      render(); toast(read.brand || read.model ? 'Check it, then add it' : 'Couldn’t tell what that is. Type it in.');
    } catch (e) { toast(e.message); }
  },
  'g-scan': async () => { readGearInputs(); try { const code = await scanBarcode(); if (code) { gearForm.data.upc = code; await lookupUpc(); } else toast('No barcode seen'); } catch (e) { toast(e.name === 'NotAllowedError' ? 'Camera is blocked for this site' : e.message); } },
  'g-scan-stop': () => ui.barcodeStop?.(),
  'g-lookup': async () => { try { await lookupUpc(); } catch (e) { toast(e.message); } },
  'g-save': async () => {
    readGearInputs();
    const f = gearForm.data, id = gearForm.id;
    const r = id ? await api('PUT', `/api/gear/${id}`, f) : await api('POST', '/api/gear', f);
    gearForm.data = null; gearForm.id = undefined; await refresh(false); toast(id ? 'Saved' : 'Added to your bag'); go(`#/bag/${r.gear.id}`);
  },
  'g-retire': async (el) => { await api('PUT', `/api/gear/${el.dataset.id}`, { retired: el.dataset.v === '1' }); await refresh(); },
  'g-del': async (el) => { if (!confirm('Delete this from your bag?')) return; await api('DELETE', `/api/gear/${el.dataset.id}`); await refresh(false); go('#/bag'); },
});
// Model suggestions while typing (brand + model words go to the product database).
let suggestT = null;
document.addEventListener('input', (e) => {
  if (e.target.id !== 'g-model') return;
  clearTimeout(suggestT);
  suggestT = setTimeout(async () => {
    const text = `${$('#g-brand').value} ${e.target.value}`.trim();
    if (text.length < 4) return;
    const r = await api('GET', `/api/gear/search?q=${encodeURIComponent(text)}`).catch(() => ({ items: [] }));
    gearForm.suggestions = r.items;
    const dl = $('#modellist');
    if (dl) dl.innerHTML = r.items.map((s) => `<option value="${esc(s.model || s.title)}">${esc(s.title)}</option>`).join('');
  }, 450);
});
