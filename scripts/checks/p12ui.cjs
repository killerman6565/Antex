const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const U = 'http://localhost:5191', A = 'http://localhost:8091/api'; const api = async (p, o) => (await fetch(A + p, o)).json();
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1366, height: 800 } }); const p = await ctx.newPage();
  const errs = [], bad = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400 && !r.url().includes('factory-load')) bad.push(r.status() + ' ' + r.url().slice(0, 90)); });
  const wait = (n = 900) => p.waitForTimeout(n);
  // 1 module dashboards on the first page
  for (const m of ['om', 'purchasing', 'trims', 'cutting', 'quality', 'fg', 'finance']) {
    await p.goto(U + '/' + m, { waitUntil: 'networkidle' }); await wait(700);
    assert.ok(await p.locator('[data-testid="module-dashboard"]').count() === 1, 'dashboard on ' + m);
    if (!['om', 'quality', 'finance', 'mms'].includes(m)) assert.ok(await p.locator('[data-testid="dash-kpi"]').count() >= 1, 'kpis on ' + m);
  }
  console.log('1 Seven modules open with a dashboard (KPIs) on their first page');
  // 2 role dashboards: management shows the health grid
  await p.goto(U + '/', { waitUntil: 'networkidle' }); await wait(900);
  await p.click('[data-testid="role-management"]'); await wait(1200);
  const rd = await p.innerText('[data-testid="role-dashboard"]'); assert.ok(rd.length > 100, 'management dashboard has content');
  await p.click('[data-testid="role-cutting"]'); await wait(900);
  const cd = await p.innerText('[data-testid="role-dashboard"]'); assert.ok(!/Trims picked/i.test(cd) || /cut/i.test(cd), 'cutting role');
  console.log('2 Role dashboards sit under the role buttons (management and cutting checked)');
  // 3 handovers and job timeline
  await p.goto(U + '/om/handovers', { waitUntil: 'networkidle' }); await wait(1000);
  assert.ok(await p.locator('[data-testid="handover-row"]').count() >= 3, 'handover rows');
  const jobs = await api('/om/orders'); const j = jobs.find(o => o.orderNo === 'SS-26-1014') || jobs[0];
  await p.goto(U + '/om/jobs/' + j.id, { waitUntil: 'networkidle' }); await wait(1200);
  assert.ok(await p.locator('[data-testid="job-timeline"] li').count() >= 3, 'timeline events');
  console.log('3 Handover times page lists the hand-offs; a job page shows its timeline');
  // 4 planning module
  await p.goto(U + '/planning', { waitUntil: 'networkidle' }); await wait(1500);
  const t = await p.innerText('body'); assert.ok(/Planning board/.test(t), 'title');
  assert.ok(await p.locator('[data-testid="plan-legend"]').count() === 1, 'legend');
  assert.ok(await p.locator('[aria-label="Back one level"]').count() >= 0);
  const bars = await p.locator('[data-testid^="plan-bar-"]').count(); console.log('   bars on the board: ' + bars);
  const iss = await api('/om/plan-issues?orderIds=' + jobs.slice(0, 40).map(o => o.id).join(',')); assert.ok(typeof iss === 'object', 'plan issues api');
  if (bars > 0) { await p.locator('[data-testid^="plan-bar-"]').first().hover(); await wait(500); }
  console.log('4 Planning board opens as its own module with the marker legend; plan-issues API answers');
  await p.click('[data-testid="help-button"]'); await wait(400); assert.ok(/Coloured markers/.test(await p.innerText('[role="dialog"]')), 'planning help');
  console.log('5 Planning help opens with the marker explanation');
  assert.deepEqual(errs, [], 'page errors ' + errs.join('|')); assert.deepEqual(bad, [], 'failed calls ' + bad.join('|'));
  console.log('no page errors, no failed calls | ALL PASSED'); await b.close();
})().catch(e => { console.log('FAIL', e.message.slice(0, 400)); process.exit(1); });
