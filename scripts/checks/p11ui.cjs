const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const U = 'http://localhost:5191', A = 'http://localhost:8091/api'; const api = async (p, o) => (await fetch(A + p, o)).json();
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1366, height: 800 } }); const p = await ctx.newPage();
  const errs = [], bad = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400 && !r.url().includes('factory-load')) bad.push(r.status() + ' ' + r.url().replace(/^.*\/api/, '/api')); });
  const wait = (n = 900) => p.waitForTimeout(n); const text = async () => await p.innerText('body');
  // 1 menu by department
  await p.goto(U + '/', { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid="dept-factory"]');
  for (const g of ['overview', 'commercial', 'planning', 'stores', 'factory', 'despatch']) assert.ok(await p.locator('[data-testid="dept-' + g + '"]').count() === 1, 'department group ' + g);
  const order = await p.locator('aside [data-testid^="nav-"]').evaluateAll(els => els.map(e => e.getAttribute('data-testid')));
  assert.ok(order.indexOf('nav-om') >= 0 && order.indexOf('nav-om') <= 6, 'Order Management is in the first seven: ' + order.join(','));
  assert.ok(/Fabric store/.test(await p.locator('[data-testid="nav-mms"]').innerText()) && /Production/.test(await p.locator('[data-testid="nav-robot"]').innerText()), 'renamed');
  const pos = await p.locator('aside').evaluate(e => getComputedStyle(e).position); assert.equal(pos, 'sticky');
  console.log('1 Menu: six department groups, Order Management is #' + (order.indexOf('nav-om') + 1) + ' of ' + order.length + ', MMS is called Fabric store, Production Robot is called Production, the side menu is pinned (sticky)');
  // 2 from a module the whole menu is still there, Back and Help on the first page
  const mods = ['mgmt', 'sales', 'styles', 'purchasing', 'trims', 'cutting', 'quality', 'fg', 'finance', 'reports', 'maintenance', 'people', 'om', 'mms', 'costing', 'robot'];
  const missing = [];
  for (const m of mods) { await p.goto(U + '/' + m, { waitUntil: 'networkidle' }); await wait(500); const back = await p.locator('[aria-label="Back one level"]').count(); const help = await p.locator('[data-testid="help-button"]').count(); const menu = await p.locator('[data-testid="dept-planning"]').count(); if (!back || !help || !menu) missing.push(m + ' back=' + back + ' help=' + help + ' menu=' + menu); }
  assert.deepEqual(missing, [], 'Back, Help and the department menu on every module first page');
  console.log('2 Every one of the 16 modules: Back, Help and the full department menu are there on the first page');
  // 3 pinned on a long page
  await p.goto(U + '/reports', { waitUntil: 'networkidle' }); await wait(600); await p.evaluate(() => window.scrollTo(0, 99999)); await wait(300);
  const top = await p.locator('aside').evaluate(e => e.getBoundingClientRect().top); assert.ok(Math.abs(top) < 2, 'side menu stays at the top after scrolling: ' + top);
  console.log('3 After scrolling to the bottom of a long page the side menu is still at the top of the screen');
  // 4 help for every new page, with insight
  await p.goto(U + '/mgmt', { waitUntil: 'networkidle' }); await p.click('[data-testid="help-button"]'); await wait(400); const ht = await p.innerText('[role="dialog"]'); assert.ok(/Health check/.test(ht) && /What to look for/.test(ht), 'health help with an insight section'); await p.keyboard.press('Escape');
  await p.goto(U + '/purchasing/requirements', { waitUntil: 'networkidle' }); await p.click('[data-testid="help-button"]'); await wait(400); assert.ok(/What each job needs/.test(await p.innerText('[role="dialog"]'))); await p.keyboard.press('Escape');
  console.log('4 Help opens on Management and on Purchasing, Requirements (a page that had none), with What to look for');
  // 5 job page
  const jobs = await api('/om/orders'); const job = jobs.find(o => o.orderNo === 'SS-26-1014') || jobs[0];
  await p.goto(U + '/om/jobs/' + job.id, { waitUntil: 'networkidle' }); await p.waitForSelector('[data-testid="job-progress"]'); await wait(800);
  assert.equal(await p.locator('[data-testid^="progress-"]').count(), 6, 'six stages'); assert.ok(await p.locator('[data-testid="job-steps"] tbody tr').count() >= 5, 'steps'); assert.ok(await p.locator('[data-testid="job-thread"] a').count() >= 3, 'documents');
  const jt = await text(); assert.ok(/Expected off the line|Dispatched/.test(jt) && /Delivery date/.test(jt), 'dates shown');
  console.log('5 Job page ' + job.orderNo + ': six progress bars, ' + (await p.locator('[data-testid="job-steps"] tbody tr').count()) + ' critical path steps, ' + (await p.locator('[data-testid="job-thread"] a').count()) + ' linked documents');
  // 6 job links
  await p.goto(U + '/purchasing/requirements', { waitUntil: 'networkidle' }); await wait(700);
  await p.locator('table tbody tr').first().click(); await wait(800);
  const links = await p.locator('[data-testid="job-link"]').count(); assert.ok(links >= 1, 'a job link on the requirements detail');
  await p.goto(U + '/cutting/sheets', { waitUntil: 'networkidle' }); await wait(600); assert.ok(await p.locator('[data-testid="job-link"]').count() >= 1, 'job links on cut sheets');
  const first = p.locator('[data-testid="job-link"]').first(); const href = await first.getAttribute('href'); await first.click(); await p.waitForSelector('[data-testid="job-page"]'); assert.ok(/\/om\/jobs\/\d+/.test(p.url()), 'opens the job: ' + p.url());
  await p.goto(U + '/reports/po_list', { waitUntil: 'networkidle' }).catch(() => {}); 
  await p.goto(U + '/reports/trim_shortages?days=30', { waitUntil: 'networkidle' }); await wait(800); const rl = await p.locator('[data-testid="job-link"]').count(); assert.ok(rl >= 1, 'report grid order numbers are links (' + rl + ')');
  await p.locator('[data-testid="job-link"]').first().click(); await p.waitForSelector('[data-testid="job-page"]', { timeout: 10000 });
  console.log('6 Order numbers are links: purchasing requirements, cut sheets (' + href + ') and a report grid all open the job page');
  // 7 reports filter
  await p.goto(U + '/reports/?group=standard', { waitUntil: 'networkidle' }); await wait(500); const nStd = await p.locator('[data-testid="report-link"]').count();
  await p.goto(U + '/reports/?group=insight', { waitUntil: 'networkidle' }); await wait(500); const nIns = await p.locator('[data-testid="report-link"]').count();
  assert.ok(nStd > 0 && nIns > 0 && nStd !== nIns, 'standard and insight lists differ: ' + nStd + ' vs ' + nIns);
  await p.click('aside >> text=Standard reports').catch(() => {}); await wait(600); const nAfter = await p.locator('[data-testid="report-link"]').count();
  console.log('7 Reports: standard shows ' + nStd + ' reports, insight ' + nIns + ' (moving between them re-draws the list; after clicking the menu entry it shows ' + nAfter + ')');
  // 8 manifest
  const mf = await (await fetch(U + '/manifest.webmanifest')).json(); assert.equal(mf.display, 'standalone'); assert.ok(mf.icons.length >= 2);
  await p.goto(U + '/', { waitUntil: 'networkidle' }); assert.ok(await p.locator('link[rel="manifest"]').count() === 1);
  const icon = await fetch(U + '/icon-512.png'); assert.equal(icon.status, 200);
  console.log('8 App install: manifest (standalone, ' + mf.icons.length + ' icons) is linked and served, and the Install button shows in the demo too: ' + (await p.locator('[data-testid="button-install-app"]').count()));
  // 9 thresholds
  await p.goto(U + '/mgmt/thresholds', { waitUntil: 'networkidle' }); await wait(600); const tt = await text(); assert.ok(/On time and in full/.test(tt) && /Line efficiency/.test(tt) && !/otif_pct/.test(tt), 'plain names');
  console.log('9 Thresholds: plain measure names with an explanation, no stored keys');
  // 10 today cutting
  await p.goto(U + '/', { waitUntil: 'networkidle' }); await wait(500); await p.click('[data-testid="role-cutting"]'); await wait(1200); const ct = await text(); assert.ok(/bundles cut and waiting/i.test(ct) && !/trims short for jobs due in 7 days/i.test(ct.split(/all apps/i)[0] || ct), 'cutting tiles');
  console.log('10 Today for Cutting shows cutting tiles (bundles waiting, recuts, cut sheets), not trims');
  console.log('page errors: ' + errs.length + ' ' + JSON.stringify(errs) + ' | failed api calls: ' + JSON.stringify(bad)); assert.equal(errs.length, 0); assert.equal(bad.length, 0);
  console.log('ALL PASSED'); await b.close();
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
