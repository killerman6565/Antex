const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const U = 'http://localhost:5191', A = 'http://localhost:8091/api'; const api = async (p, o) => (await fetch(A + p, o)).json();
(async () => {
  const b = await chromium.launch(); const errs = [], bad = [];
  const mk = async (w, h) => { const p = await (await b.newContext({ viewport: { width: w, height: h }, hasTouch: w < 500 })).newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(r.status() + ' ' + r.url().slice(0, 90)); }); return p; };
  const p = await mk(1366, 900); const wait = (n = 1100) => p.waitForTimeout(n);
  // critical skills and training
  await p.goto(U + '/people/critical', { waitUntil: 'load' }); await wait(1800); assert.ok(await p.locator('[data-testid="cs-row"]').count() >= 3, 'thin rows'); assert.ok(Number(await p.innerText('[data-testid="cs-atrisk"]')) >= 3, 'count');
  await p.screenshot({ path: 'p18-critical.png' });
  await p.goto(U + '/people/training', { waitUntil: 'load' }); await wait(1800); const n0 = await p.locator('[data-testid="train-item"]').count();
  const add = p.locator('[data-testid="train-add"]').first(); await add.click(); await wait(1300); assert.equal(await p.locator('[data-testid="train-item"]').count(), n0 + 1, 'plan item added');
  await p.locator('[data-testid="train-done"]').first().click(); await wait(1300); assert.equal(await p.locator('[data-testid="train-item"]').count(), n0, 'a finished item leaves the plan');
  console.log('1 Critical skills (red rows, counts), training plan: a suggestion added, an item finished');
  await p.goto(U + '/people/induction', { waitUntil: 'load' }); await wait(1800); assert.ok(await p.locator('[data-testid="induction-person"]').count() >= 3, 'starters'); await p.locator('[data-testid="induction-person"]').first().click(); await wait(500);
  const box = p.locator('[data-testid="induction-item"]:not(:checked)').first(); await box.click(); await wait(1200); assert.ok(await p.locator('[data-testid="induction-item"]:checked').count() >= 1, 'ticked');
  await p.goto(U + '/people/where', { waitUntil: 'load' }); await wait(2000); assert.equal(await p.locator('[data-testid="minutes-bar"]').count(), 1, 'bar'); assert.ok(await p.locator('[data-testid="minutes-row"]').count() >= 1, 'rows');
  await p.screenshot({ path: 'p18-minutes.png' });
  await p.goto(U + '/people/bonus', { waitUntil: 'load' }); await wait(1500); assert.equal(await p.locator('[data-testid="bonus-off"]').count(), 1, 'bonus off by default');
  console.log('2 Induction (ticked a step), where the minutes went (bar and lines), team bonus off by default');
  // safety
  await p.goto(U + '/daily/safety', { waitUntil: 'load' }); await wait(1800); assert.equal((await p.innerText('[data-testid="days-since"]')).trim(), '23', 'days since');
  await p.fill('[data-testid="safety-desc"]', 'Browser near miss'); await p.click('[data-testid="safety-report"]'); await wait(1300); assert.ok((await p.innerText('body')).includes('Browser near miss'), 'listed');
  await p.locator('[data-testid="inc-open"]').first().click(); await wait(500); await p.fill('[data-testid="inc-cause"]', 'Browser cause'); await p.fill('[data-testid="inc-action"]', 'Browser action'); await p.fill('[aria-label="Owner"]', 'Browser owner'); await p.click('[data-testid="inc-save"]'); await wait(1300);
  assert.ok((await api('/improve/register')).items.some(x => x.title.includes('Browser action')), 'on the register');
  await p.screenshot({ path: 'p18-safety.png' });
  await p.goto(U + '/daily/needles', { waitUntil: 'load' }); await wait(1500); await p.selectOption('[aria-label="Action"]', 'broken_missing'); await p.click('[data-testid="needle-save"]'); await wait(1300); assert.ok((await p.innerText('body')).includes('opened as a near miss'), 'needle near miss');
  await p.goto(U + '/daily', { waitUntil: 'load' }); await wait(1200); await p.click('[data-testid="level-3"]'); await wait(1800); assert.ok((await p.innerText('[data-testid="board-site"]')).includes('Days since the last incident'), 'site board tile');
  console.log('3 Safety: days since, report, investigate (goes on the register), needle log near miss, site board tile');
  // kiosk on a tablet
  const t = await mk(820, 1100); await t.goto(U + '/kiosk', { waitUntil: 'load' }); await t.waitForTimeout(1500); await t.click('[data-testid="kiosk-safety-link"]'); await t.waitForTimeout(800);
  await t.click('[data-testid="kiosk-hurt"]'); await t.fill('[data-testid="kiosk-safety-text"]', 'Tablet report'); await t.click('[data-testid="kiosk-safety-send"]'); await t.waitForTimeout(1300); assert.equal(await t.locator('[data-testid="safety-thanks"]').count(), 1, 'thanks'); await t.screenshot({ path: 'p18-kiosk.png' });
  console.log('4 Kiosk: a safety report sent from a tablet');
  // utilities
  await p.goto(U + '/mgmt/utilities', { waitUntil: 'load' }); await wait(2000); assert.ok(await p.locator('[data-testid="util-row"]').count() >= 10, 'months'); assert.equal(await p.locator('[data-testid="factors-warning"]').count(), 1, 'factor warning'); assert.ok((await p.innerText('[data-testid="carbon-label"]')).includes('utilities only'), 'label');
  await p.click('[data-testid="util-tab-water"]'); await wait(600); assert.ok(await p.locator('[data-testid="waste-stream"]').count() === 4, 'waste');
  await p.screenshot({ path: 'p18-utilities.png', fullPage: true });
  await p.goto(U + '/mgmt/utilities/capture', { waitUntil: 'load' }); await wait(1500); await p.fill('[data-testid="meter-name"]', 'Browser gas'); await p.selectOption('[aria-label="Utility"]', 'gas'); await p.fill('[aria-label="Unit"]', 'kg'); await p.click('[data-testid="meter-add"]'); await wait(1200);
  const mid = (await api('/utilities/meters')).find(m => m.name === 'Browser gas'); assert.ok(mid, 'meter'); await p.selectOption('[data-testid="reading-meter"]', String(mid.id)); await p.fill('[data-testid="reading-value"]', '100'); await p.click('[data-testid="reading-save"]'); await wait(1200);
  await p.fill('[data-testid="reading-value"]', '40'); await p.click('[data-testid="reading-save"]'); await wait(1200); assert.ok((await p.innerText('body')).includes('lower than the last'), 'replaced prompt');
  await p.fill('[data-testid="waste-kg"]', '55'); await p.click('[data-testid="waste-save"]'); await wait(1200); assert.ok((await p.innerText('body')).includes('Waste saved'), 'waste saved');
  console.log('5 Utilities: 13 months, factor warning, carbon label, waste; capture: a meter, a reading, a lower reading asks about replacement, waste saved');
  console.log('page errors:', errs.length ? errs : 'none'); console.log('bad responses (excluding the expected 400 for a lower reading):', bad.filter(x => !/^400 .*readings/.test(x)).length ? bad : 'none'); await b.close();
})().catch(e => { console.error('FAILED', e.message); process.exit(1); });
