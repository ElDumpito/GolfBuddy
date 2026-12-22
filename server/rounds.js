'use strict';
// Rounds and their scorecards: starting one on any hole, scoring it hole by hole from several phones,
// correcting which holes were played, and finishing. Who may see a round is checked in index.js.
const db = require('./db');
const Holes = require('../public/holes');
const track = require('./track');

const str = (x, max = 200) => String(x ?? '').trim().slice(0, max);

// Pars for a set of holes, in playing order.
function parsFor(courseId, { holes, startHole }) {
  const c = courseId ? db.courseById(courseId) : null;
  const card = c?.info?.holes?.map((h) => h.par);
  const r = { holes, startHole, courseHoles: card?.length || null };
  const all = c && Array.isArray(c.pars) && c.pars.length === 18 && card?.length !== 9 ? c.pars : card;
  return Holes.holesOf(r).map((h) => all?.[Holes.groundHole(r, h) - 1] || 4);
}

const okStroke = (x) => x == null || (Number.isInteger(x) && x >= 1 && x <= 20);
const okStrokes = (a, holes) => Array.isArray(a) && a.length <= holes && a.every(okStroke);
const strokesOf = (r, userId) => { const s = r.scores.find((x) => x.userId === userId)?.strokes || []; return Array.from({ length: r.holes }, (_, i) => s[i] ?? null); };

function start(body, me) {
  const b = body.bookingId ? db.bookingById(Number(body.bookingId)) : null;
  // Two people tapping Start for the same tee time share one card.
  const open = b && db.roundForBooking(b.id);
  if (open) return { round: open, joined: true };
  const course = str(body.course, 80) || b?.course;
  if (!course) return { err: 'Which course?' };
  const c = db.courseByName(course) || db.courseById(b?.courseId);
  const holes = Number(body.holes) === 9 ? 9 : 18;
  const startHole = Holes.validStart(body.startHole) ? Number(body.startHole) : 1;
  const known = new Set(db.users().map((u) => u.id));
  const players = [...new Set((body.players || []).map(Number))].filter((x) => known.has(x));
  if (!players.length) return { err: 'Who is playing?' };
  const id = db.addRound({ bookingId: b?.id, courseId: c?.id, course: c?.name || course, playedOn: Number(body.playedOn) || b?.teeAt || Date.now(), holes, startHole,
    pars: parsFor(c?.id, { holes, startHole }), createdBy: me.id });
  for (const u of players) db.setScores(id, u, []);
  return { round: db.roundById(id) };
}

// One or more single scores: {user, hole, strokes}. Only the holes named change, so two phones
// scoring at once never undo each other.
function setCells(r, cells) {
  if (!Array.isArray(cells) || !cells.length || cells.length > 400) return { err: 'No scores to save' };
  const cards = new Map();
  for (const c of cells) {
    const user = Number(c.user), i = Holes.indexOf(r, c.hole), v = c.strokes == null ? null : Number(c.strokes);
    if (!r.scores.some((s) => s.userId === user)) return { err: 'That person isn’t on this card' };
    if (i < 0) return { err: `Hole ${c.hole} isn’t on this card` };
    if (!okStroke(v)) return { err: 'Scores must be whole numbers 1 to 20' };
    if (!cards.has(user)) cards.set(user, strokesOf(r, user));
    cards.get(user)[i] = v;
  }
  for (const [u, strokes] of cards) db.setScores(r.id, u, strokes);
  return { round: db.roundById(r.id) };
}

// Pars corrected on a card are remembered on the course, on the right holes.
function setPars(r, list) {
  if (!Array.isArray(list) || list.length !== r.holes || !list.every((x) => [3, 4, 5, 6].includes(Number(x)))) return { err: 'Pars must be 3 to 6' };
  const pars = list.map(Number);
  db.setRoundPars(r.id, pars);
  const c = r.courseId && db.courseById(r.courseId);
  if (c && r.courseHoles !== 9) {
    const all = Array.isArray(c.pars) && c.pars.length === 18 ? [...c.pars] : c.info?.holes?.length === 18 ? c.info.holes.map((h) => h.par) : Array(18).fill(4);
    Holes.holesOf(r).forEach((h, i) => { all[h - 1] = pars[i]; });
    db.saveCourse({ ...c, pars: all });
  }
  return { round: db.roundById(r.id) };
}

// "We actually started on 10": change which holes a card covers without losing anything on it.
// Scores keep their hole number when every scored hole is still on the card; otherwise the card was
// labelled wrong, so they keep their order (what was called 1, 2, 3 becomes 10, 11, 12).
function relayout(r, body) {
  const next = { ...r, holes: Number(body.holes) === 9 ? 9 : 18, startHole: Number(body.startHole) };
  if (!Holes.validStart(body.startHole)) return { err: 'Which hole did you start on?' };
  const from = Holes.holesOf(r), to = Holes.holesOf(next);
  const used = new Set(track.trackedHoles(r.id));
  for (const s of r.scores) s.strokes.forEach((x, i) => { if (x) used.add(from[i]); });
  const byNumber = [...used].every((h) => to.includes(h));
  const last = Math.max(-1, ...[...used].map((h) => from.indexOf(h)));
  if (!byNumber && last >= next.holes) return { err: `There are scores on ${last + 1} holes, so this can’t be a 9-hole card` };
  const newHole = (h) => (byNumber ? h : to[from.indexOf(h)]);
  db.tx(() => {
    for (const s of r.scores) {
      const strokes = Array(next.holes).fill(null);
      s.strokes.forEach((x, i) => { if (x) strokes[to.indexOf(newHole(from[i]))] = x; });
      db.setScores(r.id, s.userId, strokes);
    }
    db.setRoundLayout(r.id, next.holes, next.startHole, parsFor(r.courseId, next));
    if (!byNumber) track.moveShots(r, newHole);
  });
  return { round: db.roundById(r.id), moved: byNumber ? null : [...used].sort((a, b) => from.indexOf(a) - from.indexOf(b)).map((h) => [h, newHole(h)]) };
}

// Everything under /api/rounds except shots and gear (track.js). Returns false if it isn't one of ours.
function handle(method, seg, body, me, reply) {
  const { ok, bad } = reply;
  const answer = (x) => (x.err ? bad(x.err) : ok(x));
  if (method === 'POST' && seg.length === 2) return answer(start(body, me));
  const r = db.roundById(Number(seg[2]));
  if (!r) return bad('That scorecard no longer exists', 404);
  const action = seg[3];
  if (!action && method === 'GET') return ok({ round: r });
  if (!action && method === 'DELETE') { db.deleteRound(r.id); return ok({ ok: true }); }
  if (!action && method === 'PUT') {
    // Whole cards at once (a paper card read from a photo, or an app opened before the last update).
    for (const [uid, strokes] of Object.entries(body.scores || {})) if (r.scores.some((s) => s.userId === Number(uid)) && !okStrokes(strokes, r.holes)) return bad('Scores must be whole numbers 1 to 20');
    if (body.pars) { const x = setPars(r, body.pars); if (x.err) return bad(x.err); }
    for (const [uid, strokes] of Object.entries(body.scores || {})) if (r.scores.some((s) => s.userId === Number(uid))) db.setScores(r.id, Number(uid), strokes);
    return ok({ round: db.roundById(r.id) });
  }
  if (action === 'scores' && method === 'POST') return answer(setCells(r, body.cells));
  if (action === 'layout' && method === 'PUT') return answer(relayout(r, body));
  if (action === 'finish' && method === 'POST') { db.setRoundFinished(r.id, body.finished === false ? null : Date.now()); return ok({ round: db.roundById(r.id) }); }
  return false;
}

module.exports = { handle, parsFor };
