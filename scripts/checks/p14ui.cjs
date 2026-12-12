const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const U = 'http://localhost:5191', A = 'http://localhost:8091/api'; const api = async (p, o) => (await fetch(A + p, o)).json();
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } }); const p = await ctx.newPage();
  const errs = [], bad = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400 && !r.url().includes('factory-load')) bad.push(r.status() + ' ' + r.url().slice(0, 90)); });
  const wait = (n = 900) => p.waitForTimeout(n);
  // 1 raise a call from a job page, see it in the inbox, ack and close
  const jobs = await api('/om/orders'); const job = jobs[0];
  await p.goto(U + '/om/jobs/' + job.id, { waitUntil: 'load' }); await wait(1500);
  await p.click('[data-testid="raise-call-open"]'); await p.click('[data-testid="call-type-short_trims"]'); await p.fill('[data-testid="call-note"]', 'Browser test zips'); await p.click('[data-testid="call-send"]'); await wait(1200);
  assert.ok((await api('/calls')).calls.some(c => c.note === 'Browser test zips'), 'call saved');
  console.log('1 A call is raised from the job page');
  await p.goto(U + '/calls?role=trims', { waitUntil: 'load' }); await wait(1500);
  const row = p.locator('[data-testid="call-row"]', { hasText: 'Browser test zips' }); assert.equal(await row.count(), 1, 'in inbox');
  await row.locator('[data-testid="call-ack"]').click(); await wait(800);
  await row.locator('[data-testid="call-done"]').click(); await p.fill('[data-testid="call-resolution"]', 'Issued'); await p.click('[data-testid="call-close-save"]'); await wait(1000);
  assert.ok(!(await api('/calls')).calls.some(c => c.note === 'Browser test zips'), 'closed');
  console.log('2 Calls inbox: shown for the trims role, answered with I\'m on it, closed with what was done');
  // 3 bell
  await p.goto(U + '/calls', { waitUntil: 'load' }); await wait(1500); assert.ok(await p.locator('[data-testid="calls-bell"]').count() === 1, 'bell');
  console.log('3 The top bar shows the calls count');
  // 4 pages
  for (const [path, tid] of [['/calls/actions', 'actions-list'], ['/calls/report', 'calls-report'], ['/calls/types', 'call-types']]) { await p.goto(U + path, { waitUntil: 'load' }); await wait(1200); assert.equal(await p.locator('[data-testid="' + tid + '"]').count(), 1, path); }
  assert.ok(await p.locator('[data-testid="type-row"]').count() >= 14, 'types');
  console.log('4 One actions list, response times and call types open');
  // 5 line tablet entry shows raise
  await p.goto(U + '/robot/entry', { waitUntil: 'load' }); await wait(1800); assert.ok(await p.locator('[data-testid="raise-call-open"]').count() >= 1, 'raise on entry');
  console.log('5 Enter scores has Raise a call for each line');
  // 6 handover queue
  await p.goto(U + '/om/handovers', { waitUntil: 'load' }); await wait(1500); assert.ok(await p.locator('[data-testid="queue-row"]').count() >= 1, 'queue rows');
  console.log('6 Handover times lists the work waiting between departments');
  // 7 board strip with a line call
  const cfg = await api('/robot/config'); await api('/calls', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'need_supervisor', lineId: cfg.lines[0].id, note: 'strip', by: 'x' }) });
  await p.goto(U + '/robot/', { waitUntil: 'load' }); await wait(2000); assert.ok(await p.locator('[data-testid="calls-strip"]').count() >= 1, 'strip');
  console.log('7 The production board shows the line\'s open call');
  assert.deepEqual(errs, [], 'page errors ' + errs.join('|')); assert.deepEqual(bad, [], 'failed calls ' + bad.join('|'));
  console.log('no page errors, no failed calls | ALL PASSED'); await b.close();
})().catch(e => { console.log('FAIL', e.message.slice(0, 500)); process.exit(1); });
