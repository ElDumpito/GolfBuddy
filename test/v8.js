'use strict';
// Rounds: start on any hole, score from two phones at once, correct which holes were played, finish,
// shots that arrive twice, and an old database opening with everything still in it.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'golfhomie-v8-'));
process.env.DATA_DIR = dir;
process.env.INVITE_CODE = 'fore';
const realFetch = global.fetch;
global.fetch = async (url, opts) => (new URL(url).hostname === '127.0.0.1' ? realFetch(url, opts) : Promise.reject(new Error('no outside calls in tests')));
const Holes = require('../public/holes');
const { server } = require('../server/index');
const db = require('../server/db');

// Which hole is which.
assert.deepStrictEqual(Holes.holesOf({ holes: 9, startHole: 10 }), [10, 11, 12, 13, 14, 15, 16, 17, 18]);
assert.deepStrictEqual(Holes.holesOf({ holes: 18, startHole: 10 }).slice(7, 11), [17, 18, 1, 2]);
assert.deepStrictEqual(Holes.holesOf({ holes: 9, startHole: 5, courseHoles: 9 }), [5, 6, 7, 8, 9, 1, 2, 3, 4]);
assert.strictEqual(Holes.groundHole({ courseHoles: 9 }, 12), 3);
assert.strictEqual(Holes.describe({ holes: 9, startHole: 10 }), 'Back 9');

(async () => {
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`, jar = {};
  async function call(who, method, p, b) {
    const res = await realFetch(base + p, { method, headers: { ...(b ? { 'Content-Type': 'application/json' } : {}), ...(jar[who] ? { Cookie: jar[who] } : {}) }, body: b ? JSON.stringify(b) : undefined });
    const set = res.headers.get('set-cookie'); if (set) jar[who] = set.split(';')[0];
    return { status: res.status, ...(await res.json()) };
  }
  for (const u of ['ck', 'mike', 'zed']) await call(u, 'POST', '/api/register', { username: u, password: 'secret1', name: u, invite: 'fore' });
  const ids = Object.fromEntries(db.users().map((u) => [u.username, u.id]));
  const both = [ids.ck, ids.mike];
  const rancho = (await call('ck', 'GET', '/api/state')).courses.find((c) => c.name === 'Rancho Park');
  const official = rancho.info.holes.map((h) => h.par);

  // A back-9 tee time says so, and its card starts on 10 with the right pars.
  const { booking } = await call('ck', 'POST', '/api/bookings', { course: 'Rancho Park', teeAt: Date.now() + 3600e3, players: 2, holes: 9, startHole: 10, bookerId: ids.ck, roster: both, deposit: 0, total: 40, cancelHours: 24 });
  assert.strictEqual(booking.startHole, 10);
  const a = (await call('ck', 'POST', '/api/rounds', { bookingId: booking.id, holes: 9, startHole: 10, players: both })).round;
  assert.strictEqual(a.startHole, 10);
  assert.deepStrictEqual(a.pars, official.slice(9));
  // The second person to tap Start joins the same card.
  const again = await call('mike', 'POST', '/api/rounds', { bookingId: booking.id, holes: 9, startHole: 1, players: both });
  assert.ok(again.joined); assert.strictEqual(again.round.id, a.id);

  // Two phones scoring the same hole at the same time both count.
  await Promise.all([
    call('ck', 'POST', `/api/rounds/${a.id}/scores`, { cells: [{ user: ids.ck, hole: 10, strokes: 5 }] }),
    call('mike', 'POST', `/api/rounds/${a.id}/scores`, { cells: [{ user: ids.mike, hole: 10, strokes: 4 }, { user: ids.mike, hole: 12, strokes: 3 }] }),
  ]);
  const card = async (id) => { const { round } = await call('ck', 'GET', `/api/rounds/${id}`); return Object.fromEntries(round.scores.map((s) => [s.userId, s.strokes])); };
  let c = await card(a.id);
  assert.strictEqual(c[ids.ck][0], 5); assert.strictEqual(c[ids.mike][0], 4); assert.strictEqual(c[ids.mike][2], 3);
  assert.strictEqual((await call('ck', 'POST', `/api/rounds/${a.id}/scores`, { cells: [{ user: ids.ck, hole: 3, strokes: 5 }] })).status, 400);
  assert.strictEqual((await call('ck', 'POST', `/api/rounds/${a.id}/scores`, { cells: [{ user: ids.ck, hole: 10, strokes: 0 }] })).status, 400);
  assert.strictEqual((await call('zed', 'POST', `/api/rounds/${a.id}/scores`, { cells: [{ user: ids.ck, hole: 10, strokes: 1 }] })).status, 404);
  await call('ck', 'POST', `/api/rounds/${a.id}/scores`, { cells: [{ user: ids.ck, hole: 10, strokes: null }] });
  assert.strictEqual((await card(a.id))[ids.ck][0], null);

  // The old mistake: a back 9 kept on a card for holes 1-9, with shots. Putting it right keeps everything.
  const w = (await call('ck', 'POST', '/api/rounds', { course: 'Rancho Park', holes: 9, startHole: 1, players: both })).round;
  await call('ck', 'POST', `/api/rounds/${w.id}/scores`, { cells: [{ user: ids.ck, hole: 1, strokes: 6 }, { user: ids.mike, hole: 2, strokes: 4 }] });
  const mark = { hole: 1, kind: 'shot', club: 'Dr', lat: 34.044, lon: -118.412, acc: 4, cid: 'm-one' };
  const s1 = await call('ck', 'POST', `/api/rounds/${w.id}/shots`, mark), s2 = await call('ck', 'POST', `/api/rounds/${w.id}/shots`, mark);
  assert.strictEqual(s1.shot.id, s2.shot.id, 'the same mark sent twice is one shot');
  const fixed = await call('ck', 'PUT', `/api/rounds/${w.id}/layout`, { holes: 9, startHole: 10 });
  assert.deepStrictEqual(fixed.moved, [[1, 10], [2, 11]]);
  assert.deepStrictEqual(fixed.round.pars, official.slice(9));
  c = await card(w.id);
  assert.strictEqual(c[ids.ck][0], 6); assert.strictEqual(c[ids.mike][1], 4);
  const { shots } = await call('ck', 'GET', `/api/rounds/${w.id}/shots`);
  assert.deepStrictEqual(shots.map((s) => s.hole), [10]);
  assert.ok(!db.raw.prepare('SELECT tee_lat t FROM holes WHERE course_id=? AND hole=1').get(rancho.id)?.t, 'hole 1 forgets the tee it learned from hole 10');
  // Playing on: 9 becomes 18 and the numbers stay with their holes.
  await call('ck', 'PUT', `/api/rounds/${w.id}/layout`, { holes: 18, startHole: 1 });
  assert.strictEqual((await card(w.id))[ids.ck][9], 6);
  // Shots by the phone's own name for them.
  assert.strictEqual((await call('ck', 'PUT', '/api/shots/m-one', { club: '3W' })).shot.club, '3W');
  assert.strictEqual((await call('mike', 'DELETE', '/api/shots/m-one')).status, 404);
  assert.strictEqual((await call('ck', 'DELETE', '/api/shots/m-one')).status, 200);

  // Finishing, and changing your mind.
  assert.ok((await call('ck', 'POST', `/api/rounds/${a.id}/finish`, { finished: true })).round.finishedAt);
  assert.strictEqual((await call('ck', 'POST', `/api/rounds/${a.id}/finish`, { finished: false })).round.finishedAt, null);

  // One part of Me saves without wiping the others.
  await call('ck', 'POST', '/api/me', { hcp: '12.4' });
  await call('ck', 'POST', '/api/me', { name: 'CK', venmo: 'ck-golf' });
  await call('ck', 'POST', '/api/me', { cardNo: '555', card: true, cardExp: '' });
  const me = (await call('ck', 'GET', '/api/state')).me;
  assert.deepStrictEqual([me.hcp, me.name, me.venmo, me.cardNo], [12.4, 'CK', 'ck-golf', '555']);
  server.close();

  // A database from before this version: columns are added, nothing is lost.
  const old = fs.mkdtempSync(path.join(os.tmpdir(), 'golfhomie-old-'));
  const file = fs.readdirSync(dir).find((f) => /\.(db|sqlite)$/.test(f));
  db.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  fs.copyFileSync(path.join(dir, file), path.join(old, file));
  const o = new DatabaseSync(path.join(old, file));
  o.exec('DROP INDEX IF EXISTS shots_cid');
  for (const [t, col] of [['bookings', 'start_hole'], ['rounds', 'finished_at'], ['shots', 'cid']]) o.exec(`ALTER TABLE ${t} DROP COLUMN ${col}`);
  o.exec(`UPDATE bookings SET notes='Back 9' WHERE id=${booking.id}`);
  const count = (d) => ['users', 'bookings', 'rounds', 'scores', 'shots', 'expenses', 'settlements'].map((t) => d.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n);
  const before = count(o); o.close();
  const { execFileSync } = require('child_process');
  const out = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', `const db=require('./server/db');require('./server/track');console.log(JSON.stringify([db.bookingById(${booking.id}).startHole, db.roundById(${a.id}).startHole]))`], { cwd: path.join(__dirname, '..'), env: { ...process.env, DATA_DIR: old } });
  assert.deepStrictEqual(JSON.parse(out), [10, 10]);
  assert.deepStrictEqual(count(new DatabaseSync(path.join(old, file))), before);
  console.log('v8 ok: any starting hole, two phones, fixed cards, shots sent twice, old databases');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
