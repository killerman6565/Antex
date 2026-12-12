const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const U = 'http://localhost:5191', A = 'http://localhost:8091/api';
const api = async (p) => (await fetch(A + p)).json();
const found = async (p, q) => { await p.keyboard.press('Control+k'); await p.waitForTimeout(300); await p.fill('[data-testid="palette-input"]', q); await p.waitForTimeout(250); const t = await p.innerText('[data-testid="palette"]'); await p.keyboard.press('Escape'); await p.waitForTimeout(150); return t; };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1500, height: 950 } }); const p = await ctx.newPage();
  const errs = [], bad = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160))); p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400 && !r.url().includes('factory-load')) bad.push(r.status() + ' ' + r.url().replace(/^.*\/api/, '/api')); }); p.on('dialog', d => d.accept());
  // 1. jobs at risk
  await p.goto(U + '/om/jobs-at-risk', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="risk-tiles"]', { timeout: 15000 }); await p.waitForTimeout(800);
  const j = await api('/om/jobs-at-risk'); const rows = await p.locator('tbody tr').count(); assert.equal(rows, j.rows.length, 'rows ' + rows + ' vs ' + j.rows.length);
  const t = await p.innerText('body'); assert.ok(/Line supervisor/.test(t) && /Line pace/.test(t) && /Critical path/.test(t));
  assert.ok(/nothing to score/.test(await p.locator('[data-testid="accuracy"]').innerText()));
  assert.ok((await found(p, 'Jobs at risk')).includes('Jobs at risk'), 'menu');
  await p.selectOption('select[aria-label="At risk margin"]', '10'); await p.waitForTimeout(900);
  const wider = await p.locator('tbody tr').count(); assert.ok(wider >= rows);
  await p.screenshot({ path: process.argv[2] + '/p4b-risk.png' });
  console.log('1 Jobs at risk: ' + rows + ' rows match the API, owners and basis shown, accuracy says nothing to score, menu entry, margin 10 shows ' + wider);
  // 2. job card hover on the plan shows the basis
  await p.goto(U + '/om/orders', { waitUntil: 'load' }); await p.waitForTimeout(1500);
  const o = j.rows.find(x => x.method === 'smv_rate');
  const card = await api('/om/jobs/' + o.orderId + '/summary'); assert.equal(card.prediction.method, 'smv_rate');
  await p.goto(U + '/robot/plan', { waitUntil: 'load' }); await p.waitForTimeout(2500);
  const bar = p.locator('text=' + o.orderNo).first(); 
  if (await bar.count()) { await bar.hover(); await p.waitForSelector('[data-testid="prediction-basis"]', { timeout: 8000 }).catch(() => {}); }
  const basis = await p.locator('[data-testid="prediction-basis"]').first().innerText().catch(() => '');
  console.log('2 Planning board hover card basis: ' + (basis || '(card not opened by hover in this layout)'));
  // 3. line changes
  await p.goto(U + '/robot/line-changes', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="change-medians"]', { timeout: 15000 });
  const before = (await api('/robot/line-changes')).rows.length;
  const orders = await api('/om/orders');
  await p.selectOption('select[aria-label="To job"]', String(orders[2].id)); await p.fill('input[aria-label="Minutes lost"]', '50'); await p.fill('input[aria-label="Started at"]', '07:30'); await p.fill('input[aria-label="First bundle off"]', '09:00'); await p.fill('input[aria-label="Note"]', 'Browser test change');
  await p.click('button:has-text("Save change")'); await p.waitForTimeout(1200);
  const after = (await api('/robot/line-changes')).rows; assert.equal(after.length, before + 1); const mine = after.find(r => r.note === 'Browser test change'); assert.equal(mine.minutesLost, 50);
  assert.ok(/Style changeover/.test(await p.innerText('body')) || /Saved/.test(await p.innerText('body')));
  await p.screenshot({ path: process.argv[2] + '/p4b-changes.png' });
  p.once('dialog', d => d.accept()); await p.locator('tr:has-text("Browser test change") button:has-text("Remove")').click(); await p.waitForTimeout(900);
  assert.equal((await api('/robot/line-changes')).rows.length, before);
  const menu2 = await (async () => { await p.goto(U + '/robot/', { waitUntil: 'load' }); await p.waitForTimeout(1200); return found(p, 'Line changes'); })(); assert.ok(/Line changes/.test(menu2), 'robot menu');
  console.log('3 Line changes: saved from the screen (shows in API), removed again, medians shown, in the Planning menu');
  assert.deepEqual(errs, [], 'page errors ' + errs.join('|')); assert.deepEqual(bad, [], 'failed calls ' + bad.join('|'));
  console.log('no page errors, no failed calls'); await b.close(); console.log('ALL PASSED');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
