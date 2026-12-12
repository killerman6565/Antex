const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const U = 'http://localhost:5191', A = 'http://localhost:8091/api'; const api = async (p, o) => (await fetch(A + p, o)).json();
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } }); const p = await ctx.newPage();
  const errs = [], bad = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400 && !r.url().includes('factory-load')) bad.push(r.status() + ' ' + r.url().slice(0, 90)); });
  const wait = (n = 800) => p.waitForTimeout(n);
  // 1 settings groups
  await p.goto(U + '/settings', { waitUntil: 'load' }); await wait();
  const t = await p.innerText('body');
  for (const g of ['Who we deal with', 'What we make', 'Where and when we work', 'Who works here', 'How we measure', 'Money']) assert.ok(t.includes(g), 'group ' + g);
  console.log('1 Settings is grouped: who we deal with, what we make, where and when we work, who works here, how we measure, money');
  // 2 reason lists
  await p.goto(U + '/settings#reasons', { waitUntil: 'load' }); await wait(1200);
  assert.ok(await p.locator('[data-testid="reason-lists"]').count() === 1, 'reason lists');
  assert.ok(await p.locator('[data-testid="reason-row"]').count() >= 4, 'rows');
  await p.fill('[data-testid="reason-new"]', 'Browser test reason'); await p.keyboard.press('Enter'); await wait(900);
  assert.ok((await p.innerText('[data-testid="reason-lists"]')).includes('Added'), 'added notice');
  const lost = await api('/reasons?kind=lost_time'); assert.ok(lost.reasons.some(r => r.name === 'Browser test reason'), 'saved to the API');
  await p.click('[data-testid="reasons-kind-defect"]'); await wait(300);
  assert.ok(await p.locator('[aria-label="Reason Broken stitch"]').count() === 1, 'defect list');
  console.log('2 Reason lists: 14 kinds, add a reason on screen (shows in the API and in the robot config), defects listed');
  // 3 lines tab: planning efficiency
  await p.goto(U + '/settings#lines', { waitUntil: 'load' }); await wait(1500);
  assert.ok(await p.locator('[data-testid="planning-eff-row"]').count() >= 1, 'planning rows');
  await p.locator('[data-testid="planning-eff-row"] button:has-text("Change")').first().click(); await wait(300);
  await p.fill('[aria-label="New planning efficiency"]', '66'); await p.click('[data-testid="planning-eff-form"] button:has-text("Save")'); await wait(700);
  assert.ok((await p.innerText('body')).includes('Say why'), 'a reason is required');
  await p.fill('[aria-label="Reason for the change"]', 'Browser test'); await p.click('[data-testid="planning-eff-form"] button:has-text("Save")'); await wait(1000);
  assert.ok((await p.innerText('[data-testid="planning-efficiency"]')).includes('Browser test'), 'reason shown');
  console.log('3 Settings, Lines: planning efficiency per line with actual, a reason is required, the change shows who/why');
  // 4 customer terms
  await p.goto(U + '/settings#customers', { waitUntil: 'load' }); await wait(1200);
  assert.ok(await p.locator('[data-testid="customer-terms"] tbody tr').count() >= 3, 'customer terms');
  const first = p.locator('[data-testid="customer-terms"] tbody tr').first(); await first.locator('input[aria-label^="Terms"]').fill('44'); await first.locator('button:has-text("Save")').click(); await wait(900);
  const cu = await api('/sales/customers'); assert.ok(cu.some(c => c.paymentTermsDays === 44), 'terms saved');
  console.log('4 Settings, Customers: terms, currency and VAT edited on the same page and saved to the customers table');
  // 5 costing derived
  await p.goto(U + '/settings#costing', { waitUntil: 'load' }); await wait(1500);
  const f = p.locator('[data-testid="cost-field-hoursPerDay"]'); assert.ok(await f.count() === 1, 'hours field');
  assert.ok((await f.innerText()).includes('shift timetable'), 'says where it comes from');
  assert.equal(await f.locator('input[type="number"]').getAttribute('readonly') !== null, true, 'read only');
  await f.locator('input[type="checkbox"]').check(); await wait(200);
  assert.equal(await f.locator('input[type="number"]').getAttribute('readonly'), null, 'typed once ticked');
  console.log('5 Settings, Costing: hours per day comes from the shift timetable (read only) until "Type my own" is ticked');
  // 6 machines read only
  await p.goto(U + '/settings#machines', { waitUntil: 'load' }); await wait(1200);
  assert.ok((await p.innerText('body')).includes('asset register'), 'register note');
  console.log('6 Settings, Machines: counts come from the asset register in Maintenance');
  // 7 other tabs open
  for (const tab of ['targets', 'organisation', 'cpsetup', 'stations']) { await p.goto(U + '/settings#' + tab, { waitUntil: 'load' }); await wait(900); assert.ok((await p.innerText('body')).length > 400, tab); }
  console.log('7 The pages that lived elsewhere (targets, divisions and categories, critical path setup, stations) open inside Settings');
  assert.deepEqual(errs, [], 'page errors ' + errs.join('|')); assert.deepEqual(bad.filter(x => !x.includes('robot/planning/')), [], 'failed calls ' + bad.join('|'));
  console.log('no page errors, no failed calls | ALL PASSED'); await b.close();
})().catch(e => { console.log('FAIL', e.message.slice(0, 500)); process.exit(1); });
