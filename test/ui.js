'use strict';
// Plays a round in a real browser the way a person would, bad signal included. Needs Playwright
// (not a dependency of the app): npm run test:ui
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { chromium } = require('playwright');

(async () => {
  const port = 4600 + (process.pid % 300), U = `http://localhost:${port}`;
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { cwd: path.join(__dirname, '..'), stdio: 'inherit',
    env: { PATH: process.env.PATH, PORT: port, DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'golfhomie-ui-')), INVITE_CODE: 'fore' } });
  process.on('exit', () => srv.kill());
  for (let i = 0; i < 50; i++) { try { await fetch(`${U}/healthz`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  const cookies = {};
  const call = async (who, method, p, body) => {
    const r = await fetch(U + p, { method, headers: { 'Content-Type': 'application/json', Cookie: cookies[who] || '' }, body: body && JSON.stringify(body) });
    const c = r.headers.get('set-cookie'); if (c) cookies[who] = c.split(';')[0];
    const d = await r.json(); assert.ok(r.ok, JSON.stringify(d)); return d;
  };
  for (const u of ['ck', 'mike']) await call(u, 'POST', '/api/register', { username: u, password: 'secret1', name: u, invite: 'fore' });
  await call('ck', 'POST', '/api/bookings', { course: 'Rancho Park', teeAt: Date.now() + 15 * 60e3, players: 2, holes: 9, startHole: 10, bookerId: 1, roster: [1, 2], deposit: 0, total: 40, cancelHours: 24 });

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 384, height: 832 }, geolocation: { latitude: 34.0445, longitude: -118.412, accuracy: 4 }, permissions: ['geolocation'] });
  await ctx.addCookies([{ name: 'sid', value: cookies.ck.split('=')[1], url: U }]);
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.stack)); page.on('dialog', (d) => d.accept());
  const step = (t) => console.log('  ' + t);
  const round = async () => (await call('ck', 'GET', '/api/rounds/1')).round;
  const eventually = async (f, what) => { for (let i = 0; i < 60; i++) { if (await f()) return; await page.waitForTimeout(250); } assert.fail(what); };
  const tapScore = (row, n) => page.click(`.player:nth-child(${row}) .picks button[data-v="${n}"]`);
  const title = () => page.textContent('.holehead .h');

  await page.goto(U);
  await page.click('text=Start the round');
  await page.click('text=Start on hole 10');
  assert.strictEqual(await title(), 'Hole 10'); step('a back-9 tee time starts on hole 10');

  await tapScore(1, 5); await tapScore(1, 6);
  await call('mike', 'POST', '/api/rounds/1/scores', { cells: [{ user: 2, hole: 10, strokes: 4 }, { user: 2, hole: 11, strokes: 4 }] });
  await eventually(async () => (await round()).scores.map((s) => s.strokes[0]).join() === '6,4', 'both phones’ scores are kept'); step('quick taps and another phone’s scores both land');
  await eventually(() => page.isVisible('.player:nth-child(2) .picks button.on'), 'Mike’s score shows up');
  assert.strictEqual(await title(), 'Hole 10'); step('the hole stays put when someone else scores');

  await page.click('text=Next: hole 11'); await page.click('text=Next: hole 12');
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 10000 });
  await page.waitForTimeout(500);
  await ctx.setOffline(true);
  await tapScore(1, 4);
  await eventually(() => page.isVisible('#sync:not([hidden])'), 'says it is waiting for signal');
  await page.click('[data-act="r-tab"][data-v="shots"]');
  await page.click('text=Next: hole 13', { timeout: 300 }).catch(() => {});
  await page.click('[data-act="hole"][data-v="13"]');
  await page.click('[data-act="t-mark"]');
  await page.reload();
  await page.waitForSelector('.shot');
  assert.strictEqual(await title(), 'Hole 13'); step('with no signal the app reopens on the same hole, shots and scores intact');
  await ctx.setGeolocation({ latitude: 34.0458, longitude: -118.4115, accuracy: 4 }); await page.waitForTimeout(600);
  await page.click('[data-act="t-pin"]'); await page.click('[data-act="t-putts"][data-v="2"]');
  assert.ok(await page.isVisible('text=Hole 13 done: 3'));
  await ctx.setOffline(false);
  await eventually(async () => { const s = (await round()).scores.find((x) => x.userId === 1).strokes; return s[2] === 4 && s[3] === 3; }, 'everything goes out when the signal is back');
  const shots = (await call('ck', 'GET', '/api/rounds/1/shots')).shots;
  assert.deepStrictEqual(shots.map((s) => `${s.hole}${s.kind}`), ['13shot', '13pin']); step('offline scores and shots go out once, in order');

  // The Fold opens mid-round.
  await page.setViewportSize({ width: 750, height: 832 });
  assert.ok(await page.isVisible('.picks') && await page.isVisible('#shotmap')); step('unfolded, score and shots sit side by side');
  await page.setViewportSize({ width: 384, height: 832 });

  // Wrong holes, put right from the menu.
  await page.click('[aria-label="Round options"]'); await page.click('[data-act="l-start"][data-v="1"]'); await page.click('text=Change the holes');
  await eventually(async () => (await round()).startHole === 1, 'the card moves to holes 1-9');
  assert.strictEqual(await title(), 'Hole 4'); step('a card on the wrong nine can be moved');

  await page.click('[data-act="r-tab"][data-v="card"]'); await page.click('text=Finish the round');
  await eventually(async () => (await round()).finishedAt, 'finished'); assert.ok(await page.isVisible('text=Post to GHIN'));
  await page.click('.nav .play'); await page.waitForSelector('text=Start a round'); step('finishing leads to posting, and Play is ready for the next one');

  await page.goto(`${U}/#/me/account`); await page.fill('#m-venmo', 'ck-golf'); await page.click('h1'); await page.evaluate(() => refresh()); await page.waitForTimeout(300);
  assert.strictEqual(await page.inputValue('#m-venmo'), 'ck-golf'); step('a background refresh leaves a half-typed form alone');
  assert.deepStrictEqual(errors, []);
  await browser.close(); console.log('ui ok'); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
