'use strict';
// Money: who owes who, adding what someone paid, settling up.
// ---------- money ----------
function expenseLine(e) {
  const mine = e.split[S.me.id] || 0;
  const effect = (e.paidBy === S.me.id ? e.amount : 0) - mine;
  const b = e.bookingId && S.bookings.find((x) => x.id === e.bookingId);
  const who = Object.keys(e.split).map(Number);
  const canDel = !e.auto && (e.createdBy === S.me.id || e.paidBy === S.me.id || S.me.admin);
  return `<div class="line"><div class="grow"><div><b>${esc(e.category)}</b>${e.description && e.category !== 'Deposit' ? ` <span class="dim">· ${esc(e.description)}</span>` : ''}</div>
    <div class="tiny faint">${money(e.amount)} paid by ${esc(first(e.paidBy))} · for ${who.map((id) => esc(first(id))).join(', ')}${b ? ` · ${esc(b.course)} ${fDay(b.teeAt)}` : ` · ${fDay(e.ts)}`}</div></div>
    <div class="amt num ${effect > 0 ? 'pos' : effect < 0 ? 'neg' : 'faint'}">${effect ? (effect > 0 ? '+' : '') + money(effect) : '—'}</div>
    ${canDel ? `<button class="x" data-act="del-exp" data-id="${e.id}" aria-label="Delete">✕</button>` : '<span style="width:30px"></span>'}</div>`;
}
function settlementLine(s) {
  const effect = s.fromId === S.me.id ? s.amount : s.toId === S.me.id ? -s.amount : 0;
  return `<div class="line"><div class="grow"><div><b>Settled</b> <span class="dim">· ${esc(first(s.fromId))} → ${esc(first(s.toId))}</span></div>
    <div class="tiny faint">${money(s.amount)} by ${esc(s.method === 'venmo' ? 'Venmo' : s.method)} · ${fDay(s.ts)}</div></div>
    <div class="amt num ${effect > 0 ? 'pos' : effect < 0 ? 'neg' : 'faint'}">${effect ? (effect > 0 ? '+' : '') + money(effect) : '—'}</div>
    <button class="x" data-act="del-set" data-id="${s.id}" aria-label="Undo">✕</button></div>`;
}
function transferRow(t) {
  const iPay = t.fromId === S.me.id, iGet = t.toId === S.me.id;
  const note = '⛳ GolfHomie settle-up';
  let buttons = '';
  if (iPay) {
    const v = user(t.toId).venmo;
    buttons = `${v ? `<a class="btn primary grow" href="${venmoUrl(v, t.amount, note)}" target="_blank" rel="noopener" data-act="venmo" data-from="${t.fromId}" data-to="${t.toId}" data-amt="${t.amount}">Pay with Venmo</a>` : `<span class="tiny faint grow">${esc(first(t.toId))} hasn't added a Venmo username yet</span>`}
      <button class="outline" data-act="mark-paid" data-from="${t.fromId}" data-to="${t.toId}" data-amt="${t.amount}">Mark paid</button>`;
  } else if (iGet) {
    const v = user(t.fromId).venmo;
    buttons = `${v ? `<a class="btn grow" href="${venmoUrl(v, t.amount, note, 'charge')}" target="_blank" rel="noopener">Request on Venmo</a>` : ''}
      <button class="outline" data-act="mark-paid" data-from="${t.fromId}" data-to="${t.toId}" data-amt="${t.amount}">Mark received</button>`;
  }
  return `<div class="owe"><div class="row"><span class="grow">${esc(first(t.fromId))} ${iPay ? 'owe' : 'owes'} ${esc(iGet ? 'you' : first(t.toId))}</span><span class="mid num">${money(t.amount)}</span></div>
    ${buttons ? `<div class="row">${buttons}</div>` : ''}</div>`;
}
function viewMoney() {
  const b = myBalance();
  const hist = [...S.expenses.map((e) => ({ ts: e.ts, html: expenseLine(e) })), ...S.settlements.map((s) => ({ ts: s.ts, html: settlementLine(s) }))].sort((a, b) => b.ts - a.ts);
  const p = ui.pendingPay, shown = ui.allHistory ? hist : hist.slice(0, 12);
  // Rounds this week where nobody has said who paid the rest at the counter.
  const open = S.bookings.filter((x) => x.status === 'active' && x.teeAt < Date.now() && x.teeAt > Date.now() - 7 * 24 * HOUR && x.total > x.deposit && !x.balanceBy).sort((x, y) => y.teeAt - x.teeAt);
  return frame({
    title: 'Money', tab: 'money',
    body: `${p ? `<section class="card"><b>Did the Venmo payment go through?</b><div class="small-text dim">${money(p.amount)} to ${esc(user(p.toId).name)}. GolfHomie can't see Venmo, so tell it.</div>
      <div class="row" style="margin-top:12px"><button class="primary" data-act="pending-yes">Yes, mark paid</button><button class="outline" data-act="pending-no">Not yet</button></div></section>` : ''}
    <section class="card"><div class="over">Where you stand</div>
      <div class="balance num ${b > 0 ? 'pos' : b < 0 ? 'neg' : ''}" style="margin:6px 0 4px">${b > 0 ? `You're owed ${money(b)}` : b < 0 ? `You owe ${money(-b)}` : 'All square'}</div>
      <div class="list">${S.transfers.map(transferRow).join('')}</div></section>
    ${open.map((x) => `<section class="card"><b>Who paid the ${money(x.total - x.deposit)} at ${esc(x.course)}?</b><div class="small-text dim">${fDay(x.teeAt)}${x.deposit ? `, after the ${money(x.deposit)} deposit` : ''}. It gets split evenly.</div>${paidButtons(x)}</section>`).join('')}
    <a class="btn primary block" href="#/money/add">${icon('plus')} Add an expense</a>
    <section class="card"><div class="card-head"><h2>History</h2></div><div class="list">${hist.length ? shown.map((h) => h.html).join('') : `<div class="empty">Deposits, green fees, food and pro-shop buys land here.</div>`}</div>
      ${hist.length > shown.length ? `<button class="quiet block" data-act="all-history">Show all ${hist.length}</button>` : ''}</section>`,
  });
}
function viewAddExpense(q) {
  if (!ui.exp) {
    const b = q.get('b') ? S.bookings.find((x) => x.id === Number(q.get('b'))) : null;
    ui.exp = { amount: q.get('amt') || '', category: q.get('cat') || 'Food & drinks', description: '', paidBy: S.me.id, mode: 'even',
      ids: b ? b.roster.map((r) => r.userId) : defaultGroup(), full: S.users.find((u) => u.id !== S.me.id)?.id || S.me.id, shares: {}, bookingId: b ? b.id : '' };
  }
  const x = ui.exp;
  const recent = S.bookings.filter((b) => b.teeAt > Date.now() - 60 * 24 * HOUR).sort((a, b) => b.teeAt - a.teeAt);
  return frame({
    title: 'Add an expense', back: x.bookingId ? `#/b/${x.bookingId}` : '#/money', tab: 'money',
    body: `<section class="card" id="xf">
      ${S.features.vision ? `<button class="chip" style="margin-bottom:12px" data-act="x-receipt">${icon('camera', 'sm')} Read a receipt</button>` : ''}
      <label style="margin-top:0">What for</label><div class="chips">${S.categories.filter((c) => c !== 'Deposit').map((c) => `<button class="chip ${x.category === c ? 'on' : ''}" data-act="x-cat" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <div class="grid2"><div><label for="x-amt">Amount ($)</label><input id="x-amt" inputmode="decimal" value="${esc(x.amount)}" placeholder="0.00"></div>
        <div><label for="x-paid">Paid by</label><select id="x-paid">${S.users.map((u) => `<option value="${u.id}" ${u.id === x.paidBy ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></div></div>
      <label for="x-desc">Note (optional)</label><input id="x-desc" value="${esc(x.description)}" placeholder="Burgers at the turn">
      <label>Split</label><div class="seg"><button data-act="x-mode" data-v="even" class="${x.mode === 'even' ? 'on' : ''}">Evenly</button><button data-act="x-mode" data-v="full" class="${x.mode === 'full' ? 'on' : ''}">All for one</button><button data-act="x-mode" data-v="custom" class="${x.mode === 'custom' ? 'on' : ''}">Amounts</button></div>
      <div style="margin-top:10px">${x.mode === 'even' ? `<div class="chips">${pickable(x.ids).map((u) => `<button class="chip ${x.ids.includes(u.id) ? 'on' : ''}" data-act="x-id" data-v="${u.id}">${esc(u.name)}</button>`).join('')}</div>`
        : x.mode === 'full' ? `<label for="x-full">It was all for</label><select id="x-full">${S.users.map((u) => `<option value="${u.id}" ${u.id === x.full ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>`
        : S.users.map((u) => `<label for="x-sh-${u.id}">${esc(u.name)}'s share ($)</label><input id="x-sh-${u.id}" data-share="${u.id}" inputmode="decimal" value="${esc(x.shares[u.id] || '')}">`).join('')}</div>
      <label for="x-b">Tee time (optional)</label><select id="x-b"><option value="">None</option>${recent.map((b) => `<option value="${b.id}" ${String(b.id) === String(x.bookingId) ? 'selected' : ''}>${esc(b.course)} · ${fDay(b.teeAt)}</option>`).join('')}</select>
      <button class="primary block" style="margin-top:16px" data-act="save-exp">Add it</button></section>`,
  });
}
function readExpInputs() {
  const x = ui.exp; if (!x || !$('#xf')) return;
  x.amount = $('#x-amt').value; x.paidBy = Number($('#x-paid').value); x.description = $('#x-desc').value; x.bookingId = $('#x-b').value;
  if ($('#x-full')) x.full = Number($('#x-full').value);
  $$('[data-share]').forEach((el) => { x.shares[el.dataset.share] = el.value; });
}
async function saveExpense() {
  readExpInputs();
  const x = ui.exp;
  const split = x.mode === 'even' ? { mode: 'even', ids: x.ids } : x.mode === 'full' ? { mode: 'full', id: x.full } : { mode: 'custom', shares: x.shares };
  try {
    await api('POST', '/api/expenses', { amount: x.amount, paidBy: x.paidBy, category: x.category, description: x.description, split, bookingId: x.bookingId || null });
    const back = x.bookingId ? `#/b/${x.bookingId}` : '#/money';
    ui.exp = null; await refresh(false); toast('Added'); go(back);
  } catch (e) { toast(e.message); }
}
async function markPaid(fromId, toId, amount) {
  try { await api('POST', '/api/settlements', { fromId, toId, amount: amount / 100, method: 'venmo' }); ui.pendingPay = null; await refresh(); toast('Marked as settled'); }
  catch (e) { toast(e.message); }
}

screens.money = screens.ledger = (seg, q) => (seg[1] === 'add' ? viewAddExpense(q) : viewMoney());
Object.assign(handlers, {
  'all-history': () => { ui.allHistory = true; render(); },
  'x-cat': (el, seg, v) => { readExpInputs(); ui.exp.category = v; render(); },
  'x-mode': (el, seg, v) => { readExpInputs(); ui.exp.mode = v; render(); },
  'x-id': (el, seg, v) => { readExpInputs(); const id = Number(v), r = ui.exp.ids; ui.exp.ids = r.includes(id) ? r.filter((x) => x !== id) : [...r, id]; render(); },
  'x-receipt': async () => {
    readExpInputs();
    const read = await readPhoto('receipt'); if (!read) return;
    const x = ui.exp;
    if (read.total) x.amount = (read.total / 100).toFixed(2);
    x.category = read.category || x.category;
    x.description = [read.merchant, read.note].filter(Boolean).join(' · ').slice(0, 100) || x.description;
    render(); toast(read.total ? 'Check the amount, then add it' : 'Couldn’t find a total; type it in');
  },
  'save-exp': () => saveExpense(),
  'del-exp': async (el) => { if (confirm('Delete this expense?')) { await api('DELETE', `/api/expenses/${el.dataset.id}`); await refresh(); } },
  'del-set': async (el) => { if (confirm('Undo this settle-up?')) { await api('DELETE', `/api/settlements/${el.dataset.id}`); await refresh(); } },
  // The Venmo link itself opens (main.js lets this one through); ask about it when you come back.
  venmo: (el) => { ui.pendingPay = { fromId: Number(el.dataset.from), toId: Number(el.dataset.to), amount: Number(el.dataset.amt) }; setTimeout(render, 300); },
  'mark-paid': async (el) => { const from = Number(el.dataset.from), to = Number(el.dataset.to), amt = Number(el.dataset.amt); if (confirm(`Record ${money(amt)} from ${user(from).name} to ${user(to).name}?`)) await markPaid(from, to, amt); },
  'pending-yes': () => markPaid(ui.pendingPay.fromId, ui.pendingPay.toId, ui.pendingPay.amount),
  'pending-no': () => { ui.pendingPay = null; render(); },
});
