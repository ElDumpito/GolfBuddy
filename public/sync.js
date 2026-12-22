'use strict';
// Golf courses have dead spots. Everything you do during a round (scores, marked shots, photos) is
// written down on the phone first and shown straight away, then sent when there's signal, in order.
// Until the server has it, it's laid over whatever the server says, so nothing flips back.

const STORE = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  drop(k) { try { localStorage.removeItem(k); } catch { /* private mode */ } },
};

// ---------- the last things we knew, so the app opens without signal ----------
const saveState = () => S && STORE.set('gh-state', { ...S, invite: undefined });
function forgetState() { STORE.drop('gh-state'); STORE.drop('gh-shots'); T.data = null; T.roundId = null; Out.items = []; Out.who = null; }

// ---------- the outbox ----------
// items: {n, t: 'score'|'mark'|'unmark'|'club'|'photo'|'finish', round, ...}
const Out = { who: null, items: [], n: 1, busy: false, stuck: null, rev: 0 };
const outKey = () => `gh-outbox-${Out.who}`;
function openOutbox() {
  if (!S || Out.who === S.me.id) return;
  Out.who = S.me.id; Out.items = STORE.get(outKey()) || []; Out.n = Math.max(0, ...Out.items.map((x) => x.n)) + 1;
  if (Out.items.length) setTimeout(sendOut, 0);
}
function put(item) {
  Out.items.push({ ...item, n: Out.n++ });
  Out.rev++;
  if (!STORE.set(outKey(), Out.items)) {
    // The phone's storage is full (photos are big): keep the scores safe and say so.
    if (item.t === 'photo') { Out.items.pop(); toast('No room to keep that photo until there’s signal'); }
  }
  sendOut();
}
function settle(done) { const ns = new Set(done.map((x) => x.n)); Out.items = Out.items.filter((x) => !ns.has(x.n)); Out.rev++; STORE.set(outKey(), Out.items); }
const waiting = (roundId) => Out.items.filter((x) => x.round === roundId);

async function sendOne(batch) {
  const x = batch[0];
  if (x.t === 'score') return api('POST', `/api/rounds/${x.round}/scores`, { cells: batch.map(({ user: u, hole, strokes }) => ({ user: u, hole, strokes })) }, 12000);
  if (x.t === 'mark') return api('POST', `/api/rounds/${x.round}/shots`, x.body, 12000);
  if (x.t === 'unmark') return api('DELETE', `/api/shots/${x.ref}`, undefined, 12000);
  if (x.t === 'club') return api('PUT', `/api/shots/${x.ref}`, { club: x.club }, 12000);
  if (x.t === 'photo') return api('POST', `/api/shots/${x.ref}/photo`, { data: x.data }, 60000);
  if (x.t === 'finish') return api('POST', `/api/rounds/${x.round}/finish`, { finished: x.finished }, 12000);
}
async function sendOut() {
  if (Out.busy || !Out.items.length || !S) return;
  Out.busy = true;
  const who = Out.who;
  try {
    while (Out.items.length && Out.who === who) {
      // Neighbouring scores on one card travel together.
      const x = Out.items[0], batch = [x];
      if (x.t === 'score') for (const y of Out.items.slice(1, 60)) { if (y.t !== 'score' || y.round !== x.round) break; batch.push(y); }
      try {
        const r = await sendOne(batch);
        if (Out.who !== who) return;
        settle(batch);
        if (r?.round) adoptRound(r.round);
        if (r?.shot) adoptShot(r.shot);
        if (x.t === 'photo') { const s = shotByRef(x.ref); if (s) s.photo = true; }
        Out.stuck = null;
      } catch (e) {
        if (Out.who !== who) return;
        if (e.offline || e.login) { Out.stuck = e.login ? 'login' : 'signal'; break; }
        // Our own server tripped over it: try a few more times before giving up on this one.
        if (e.status === 500 && (x.tries = (x.tries || 0) + 1) < 5) { Out.stuck = 'signal'; break; }
        settle(batch);
        // A shot or a card someone else already removed is not worth an error message.
        if (!(e.status === 404 && x.t !== 'score')) toast(`Not saved: ${e.message}`);
        refresh();
      }
    }
  } finally { Out.busy = false; paintSync(); renderSoon(); }
}
// "Saved" needs no words; only say something while it isn't.
const syncText = () => (Out.stuck === 'login' ? 'Your login ran out. <a href="/">Reload to log in</a>; your scores are kept.' : Out.stuck && Out.items.length ? 'No signal. Saved on your phone, and sent when it’s back.' : '');
function paintSync() { const el = $('#sync'); if (el) { el.innerHTML = syncText(); el.hidden = !syncText(); } }
const syncLine = () => `<div id="sync" class="sync" ${syncText() ? '' : 'hidden'} role="status">${syncText()}</div>`;

// ---------- laying what's waiting over what the server knows ----------
function withWaiting(r) {
  const mine = waiting(r.id); if (!mine.length) return r;
  const out = { ...r, scores: r.scores.map((s) => ({ ...s, strokes: [...s.strokes] })) };
  const put1 = (uid, hole, v) => { const s = out.scores.find((x) => x.userId === uid), i = Holes.indexOf(out, hole); if (!s || i < 0) return; while (s.strokes.length < out.holes) s.strokes.push(null); s.strokes[i] = v; };
  for (const x of mine) {
    if (x.t === 'score') put1(x.user, x.hole, x.strokes);
    if (x.t === 'mark' && x.score) put1(S.me.id, x.body.hole, x.score);
    if (x.t === 'finish') out.finishedAt = x.finished ? out.finishedAt || Date.now() : null;
  }
  return out;
}
function adoptRound(r) {
  const next = withWaiting(r), i = S.rounds.findIndex((x) => x.id === r.id);
  if (i < 0) S.rounds.unshift(next); else S.rounds[i] = next;
  saveState();
}
// Shots the same way: the server's list, minus what's been removed here, plus what's still to send.
function withWaitingShots(d, roundId) {
  let shots = [...d.shots];
  for (const x of waiting(roundId)) {
    if (x.t === 'mark') {
      if (x.body.kind === 'pin') shots = shots.filter((s) => !(s.userId === S.me.id && s.hole === x.body.hole && s.kind === 'pin'));
      if (!shots.some((s) => s.cid === x.body.cid)) shots.push(localShot(x));
    }
    if (x.t === 'unmark') shots = shots.filter((s) => refOf(s) !== x.ref);
    if (x.t === 'club') shots = shots.map((s) => (refOf(s) === x.ref ? { ...s, club: x.club } : s));
  }
  return { ...d, shots };
}
const refOf = (s) => s.cid || String(s.id);
const localShot = (x) => ({ id: null, cid: x.body.cid, roundId: x.round, userId: S.me.id, hole: x.body.hole, seq: 1e6 + x.n, kind: x.body.kind, lat: x.body.lat, lon: x.body.lon, acc: x.body.acc, club: x.body.club, ts: x.body.ts, photo: false, note: '' });
const shotByRef = (ref) => (T.data?.shots || []).find((s) => refOf(s) === ref);
function adoptShot(shot) {
  if (!T.data || T.roundId !== shot.roundId || waiting(shot.roundId).some((x) => x.t === 'unmark' && x.ref === refOf(shot))) return;
  const i = T.data.shots.findIndex((s) => refOf(s) === refOf(shot));
  if (i >= 0) T.data.shots[i] = { ...shot, photo: shot.photo || T.data.shots[i].photo };
  saveShots();
}
const saveShots = () => T.data && STORE.set('gh-shots', { me: S.me.id, roundId: T.roundId, data: T.data });

// ---------- what the round screens call ----------
function setScore(r, userId, hole, strokes) {
  // A newer tap on the same box replaces one that hasn't left yet.
  const old = Out.items.filter((x) => x.t === 'score' && x.round === r.id && x.user === userId && x.hole === hole);
  if (old.length) settle(old);
  put({ t: 'score', round: r.id, user: userId, hole, strokes });
  adoptRound(r);
}
function finishRound(r, finished) { put({ t: 'finish', round: r.id, finished }); adoptRound(r); }

// Everything from the server. draw: redraw the screen with it (unless you're in the middle of something).
async function refresh(draw = true) {
  let next;
  for (let k = 0; k < 2; k++) {
    const rev = Out.rev;
    try { next = await api('GET', '/api/state'); } catch (e) {
      if (!S && e.offline) { const old = STORE.get('gh-state'); if (old) { S = old; openOutbox(); applyTheme(S.me.theme); if (draw) render(); } else ui.noSignal = true; }
      else if (e.login) { ui.noSignal = !S; if (S) { Out.stuck = 'login'; paintSync(); } }
      return;
    }
    if (rev === Out.rev) break;   // otherwise a score went out meanwhile and this may predate it: ask again
  }
  ui.noSignal = false;
  S = next;
  openOutbox();
  S.rounds = S.rounds.map(withWaiting);
  saveState();
  applyTheme(S.me.theme);
  if (draw) renderSoon();
}
window.addEventListener('online', () => sendOut());
setInterval(() => { if (Out.items.length && document.visibilityState === 'visible') sendOut(); }, 8000);
