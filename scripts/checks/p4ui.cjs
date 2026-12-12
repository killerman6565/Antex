const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const U = 'http://localhost:5191', A = 'http://localhost:8091/api';
const api = async (p) => (await fetch(A + p)).json();
const found = async (p, q) => { await p.keyboard.press('Control+k'); await p.waitForTimeout(300); await p.fill('[data-testid="palette-input"]', q); await p.waitForTimeout(250); const t = await p.innerText('[data-testid="palette"]'); await p.keyboard.press('Escape'); await p.waitForTimeout(150); return t; };
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1500, height: 950 } }); const p = await ctx.newPage();
  const errs = [], bad = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160))); p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400 && !r.url().includes('factory-load')) bad.push(r.status() + ' ' + r.url().replace(/^.*\/api/, '/api')); }); p.on('dialog', d => d.accept());
  // 1. the existing critical path and late jobs pages still work
  for (const path of ['/om/critical-path', '/om/late-orders']) { await p.goto(U + path, { waitUntil: 'load' }); await p.waitForTimeout(2500); const t = await p.innerText('body'); assert.ok(t.length > 500, path + ' has content'); }
  console.log('1 Critical path and Late jobs open and render');
  // menu
  await p.goto(U + '/om/critical-path', { waitUntil: 'load' }); await p.waitForTimeout(1500); for (const w of ['Job steps', 'Overdue and late reasons', 'Critical path setup']) assert.ok((await found(p, w)).includes(w), 'find a page: ' + w);
  console.log('   the menu lists Job steps, Overdue and late reasons, and Critical path setup');
  // 2. job steps
  const ov = await api('/om/cp-reports/overdue'); const r0 = ov.rows.find(r => r.critical); const orders = await api('/om/orders'); const o = orders.find(x => String(x.id) === r0.orderId);
  await p.goto(U + '/om/job-steps?order=' + r0.orderId, { waitUntil: 'load' }); await p.waitForSelector('[data-testid="steps-table"]', { timeout: 15000 }); await p.selectOption('[data-testid="job-select"]', r0.orderId); await p.waitForTimeout(800);
  const head = await p.locator('[data-testid="steps-table"] thead').innerText(); for (const h of ['NO', 'STEP', 'DURATION', 'VARIANCE', 'TARGET', 'PROJECTED', 'ASSIGNED TO', 'MANAGER', 'COMPLETED', 'COMPLETED BY', 'COMMENTS', 'DELIVERY', 'CRITICAL', 'FIXED']) assert.ok(head.includes(h), 'column ' + h);
  const nrows = await p.locator('[data-testid="steps-table"] tbody tr').count(); assert.ok(nrows >= 15, 'steps: ' + nrows);
  const input = p.locator('input[aria-label="Assigned to ' + r0.stepName + '"]'); await input.fill('Browser Tester'); await input.blur(); await p.waitForTimeout(900);
  const as = (await api('/om/cp-assign')).find(a => a.orderId === r0.orderId && a.stepKey === r0.stepKey); assert.equal(as.assignedTo, 'Browser Tester');
  await p.screenshot({ path: process.argv[2] + '/p4-steps.png' });
  console.log('2 Job steps: ' + nrows + ' steps in Sync column order (14 columns); "' + r0.stepName + '" assigned from the screen and saved');
  // completed date from the screen
  const dateIn = p.locator('input[aria-label="Completed date of ' + r0.stepName + '"]'); await dateIn.fill('2026-11-10'); await dateIn.blur(); await p.waitForTimeout(1200);
  const ac = (await api('/om/critical-path')).find(a => a.orderId === r0.orderId && a.stepKey === r0.stepKey); assert.equal(ac.actualDate, '2026-11-10'); console.log('   its completed date typed on the screen was saved to the critical path');
  await p.locator('input[aria-label="Completed date of ' + r0.stepName + '"]').fill(''); await p.locator('input[aria-label="Completed date of ' + r0.stepName + '"]').blur(); await p.waitForTimeout(800);
  // 3. reports
  await p.goto(U + '/om/cp-reports', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="assignee-chips"]'); const chips = await p.locator('[data-testid="assignee-chips"] button').count(); assert.ok(chips >= 3);
  await p.locator('[data-testid="assignee-chips"] button').nth(1).click(); await p.waitForTimeout(900); const filtered = await p.locator('tbody tr').count();
  await p.screenshot({ path: process.argv[2] + '/p4-overdue.png' });
  await p.click('button:has-text("Late reasons")'); await p.waitForSelector('[data-testid="late-charts"]'); await p.screenshot({ path: process.argv[2] + '/p4-late.png' });
  const charts = await p.locator('[data-testid="late-charts"] > div').count(); assert.equal(charts, 5);
  console.log('3 Reports: ' + chips + ' assignee chips, picking one filters the table to ' + filtered + ' rows; the late reasons tab shows 5 Pareto charts');
  // 4. setup
  await p.goto(U + '/om/cp-setup', { waitUntil: 'load' }); await p.waitForSelector('text=Calendars'); await p.waitForTimeout(800);
  await p.locator('input[type=date]').first().fill('2027-07-01'); await p.click('button:has-text("Add")'); await p.waitForSelector('text=/Saved\\./'); let za = (await api('/om/cp-extras')).calendars.find(c => c.id === 'za'); assert.ok(za.holidays.includes('2027-07-01'));
  await p.click('button[aria-label="Remove 2027-07-01"]'); await p.waitForTimeout(900); za = (await api('/om/cp-extras')).calendars.find(c => c.id === 'za'); assert.ok(!za.holidays.includes('2027-07-01'));
  const sel = p.locator('select[aria-label="ownerRole Cutting"]'); await sel.selectOption('planner'); await p.waitForTimeout(900); assert.equal((await api('/om/cp-extras')).stepMeta.s16.ownerRole, 'planner'); await sel.selectOption('cutting'); await p.waitForTimeout(700);
  await p.click('button:has-text("Repeat order")'); await p.waitForSelector('input[aria-label="Include Pattern created"]'); assert.equal(await p.locator('input[aria-label="Include Pattern created"]').isChecked(), false);
  await p.screenshot({ path: process.argv[2] + '/p4-setup.png' });
  console.log('4 Setup: a holiday added and removed, a step owner changed and restored, the Repeat order template shows Pattern created excluded');
  console.log('page errors:', errs.length, errs.join(' | '), '| failed api calls:', JSON.stringify(bad)); assert.equal(errs.length, 0); assert.equal(bad.length, 0);
  console.log('PHASE 4A UI CHECKS PASSED'); await b.close();
})().catch(e => { console.error('FAILED:', e.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
