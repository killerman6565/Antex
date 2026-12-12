const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const U = 'http://localhost:5191', A = 'http://localhost:8091/api'; const api = async (p, o) => (await fetch(A + p, o)).json();
const post = (p, b) => api(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } }); const p = await ctx.newPage();
  const errs = [], bad = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400 && !r.url().includes('factory-load')) bad.push(r.status() + ' ' + r.url().slice(0, 90)); });
  const wait = (n = 900) => p.waitForTimeout(n);
  // 1 style operations tab
  const styles = await api('/plm/styles'); const st = styles[0];
  await p.goto(U + '/styles/s/' + st.id, { waitUntil: 'load' }); await wait(1200); await p.click('button:has-text("Operations")'); await wait(1200);
  assert.ok(await p.locator('[data-testid="bulletin-row"]').count() >= 3, 'rows');
  const before = await p.innerText('[data-testid="bulletin-smv"]');
  await p.fill('[aria-label="Seconds 1"]', '200'); await p.click('[data-testid="bulletin-save"]'); await wait(1200);
  const after = await p.innerText('[data-testid="bulletin-smv"]'); assert.notEqual(before, after, 'smv changed');
  assert.ok(await p.locator('[data-testid="bulletin-machines"]').count() === 1, 'machines card');
  console.log('1 Style, Operations: the list, SMV from the sum (' + before.replace(/\s+/g, ' ') + ' to ' + after.replace(/\s+/g, ' ') + '), machines needed');
  // 2 planning load
  await p.goto(U + '/planning/load', { waitUntil: 'load' }); await wait(1500); assert.ok(await p.locator('[data-testid="load-line"]').count() >= 1, 'load rows');
  console.log('2 Planning: load against capacity by week');
  // 3 machine page: report and close
  const ms = (await api('/maintenance/machines')).filter(m => m.status === 'in_service' && m.lineId); const m = ms[3];
  await p.goto(U + '/maintenance/machines/' + m.assetNo, { waitUntil: 'load' }); await wait(1500);
  await p.selectOption('[aria-label="What is wrong"]', { index: 1 }); await p.selectOption('[aria-label="Operator"]', { index: 1 }); await p.click('[data-testid="report-fault-send"]'); await wait(1500);
  assert.ok(await p.locator('[data-testid="close-fault"]').count() === 1, 'fault open');
  await p.selectOption('[aria-label="Failure mode"]', { index: 1 }); await p.fill('[aria-label="Mechanic"]', 'Browser Mech'); await p.fill('[aria-label="What was done"]', 'Replaced the belt'); await p.click('[data-testid="close-fault-send"]'); await wait(1500);
  assert.ok(await p.locator('[data-testid="report-fault"]').count() === 1, 'closed again');
  console.log('3 Machine page (the QR label opens it): fault reported with an operator from the list, closed with a failure mode');
  // 4 care and modes
  await p.goto(U + '/maintenance/care', { waitUntil: 'load' }); await wait(1800); assert.ok(await p.locator('[data-testid="ranked-row"]').count() >= 1, 'ranked'); assert.ok(await p.locator('[data-testid="spare-row"]').count() >= 3, 'spares'); assert.ok(await p.locator('[data-testid="budget"]').count() === 1, 'budget');
  await p.goto(U + '/maintenance/modes', { waitUntil: 'load' }); await wait(1200); assert.ok(await p.locator('[data-testid="mode-row"]').count() >= 5, 'modes');
  await p.goto(U + '/maintenance/', { waitUntil: 'load' }); await wait(1200); assert.ok(await p.locator('[data-testid="print-labels"]').count() === 1, 'labels button');
  console.log('4 Asset care (ranked faults, repeat offenders, spares, budget), failure modes, QR label button');
  // 5 line tablet check
  const cfg = await api('/robot/config'); const stations = await api('/kiosk/stations');
  const line = (stations.stations || stations).find(s => s.kind === 'line' && s.lineId);
  if (line) { await p.goto(U + '/kiosk/s/' + line.id + '?full=1', { waitUntil: 'load' }); await wait(2000); assert.ok(await p.locator('[data-testid="start-check"]').count() === 1, 'start check'); await p.locator('[data-testid="check-item"]').nth(1).uncheck(); await p.click('[data-testid="check-send"]'); await wait(1200); assert.ok((await api('/calls?role=mechanic')).calls.some(c => c.type === 'machine_check_failed'), 'check call'); console.log('   line tablet: start-of-shift check ticked, one failed, call raised for the mechanic'); }
  // 6 flow and changeover
  await p.goto(U + '/robot/flow', { waitUntil: 'load' }); await wait(1800); assert.ok(await p.locator('[data-testid="flow-line"]').count() >= 1, 'flow lines'); assert.ok(await p.locator('[data-testid="lead-map"]').count() === 1, 'lead map');
  await p.goto(U + '/robot/changeover', { waitUntil: 'load' }); await wait(1500); assert.ok(await p.locator('[data-testid="changeover-page"]').count() === 1, 'changeover');
  console.log('5 Work in progress by stage with limits, lead-time map; changeover readiness page');
  // 7 bundle verbs
  const runs = await api('/robot/bundles'); const run = (runs.runs || runs).find(r => !/^PO-/.test(r.orderNo || '')) || (runs.runs || runs)[0];
  await p.goto(U + '/robot/bundles/' + run.id, { waitUntil: 'load' }); await wait(1800);
  await p.locator('button:has-text("todo"), button:has-text("Not started")').first().click().catch(() => {}); await wait(400);
  const first = p.locator('.grid button.rounded.border').first(); await first.click(); await wait(500);
  assert.ok(await p.locator('[data-testid="bundle-verbs"]').count() === 1, 'verbs panel'); await p.click('[data-testid="verb-reject"]'); await p.selectOption('[aria-label="Reject reason"]', { index: 1 }); await p.click('[data-testid="verb-go"]'); await wait(1200);
  const ev = await api('/robot/bundles/' + run.id + '/events'); assert.ok(ev.events.some(e => e.kind === 'reject'), 'reject logged');
  console.log('6 Bundle page: reject some units with a reason from the screen (logged)');
  assert.deepEqual(errs, [], 'page errors ' + errs.join('|')); assert.deepEqual(bad, [], 'failed calls ' + bad.join('|'));
  console.log('no page errors, no failed calls | ALL PASSED'); await b.close();
})().catch(e => { console.log('FAIL', e.message.slice(0, 600)); process.exit(1); });
