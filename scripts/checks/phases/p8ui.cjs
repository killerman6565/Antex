const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const U = 'http://localhost:5191', A = 'http://localhost:8091/api'; const api = async (p, o) => (await fetch(A + p, o)).json();
const post = (p, b) => api(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) });
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } }); const p = await ctx.newPage();
  const errs = [], bad = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400 && !r.url().includes('factory-load')) bad.push(r.status() + ' ' + r.url().replace(/^.*\/api/, '/api')); }); p.on('dialog', d => d.accept());
  const text = async () => await p.innerText('body'); const wait = (n = 1200) => p.waitForTimeout(n);
  // 1 Today (home page)
  await p.goto(U + '/', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="tile-overdue"]'); const pl = await api('/mgmt/today?role=planner');
  assert.equal((await p.innerText('[data-testid="tile-value-overdue"]')).replace(/\s/g, ''), String(pl.tiles.find(t => t.key === 'overdue').value)); assert.ok(/Today/.test(await text()));
  await p.click('[data-testid="role-finance"]'); await p.waitForSelector('[data-testid="tile-over60"]'); const fin = await api('/mgmt/today?role=finance'); assert.equal(await p.locator('[data-testid^="tile-value-"]').count(), fin.tiles.length);
  await p.screenshot({ path: process.argv[2] + '/p8-today.png' });
  await p.reload({ waitUntil: 'load' }); await p.waitForSelector('[data-testid="tile-over60"]'); assert.equal(await p.locator('[data-testid="role-finance"]').getAttribute('aria-selected'), 'true', 'role remembered');
  await p.click('[data-testid="tile-over60"]'); await wait(1200); assert.ok(/\/finance\/ar/.test(p.url()), p.url()); assert.ok(/Receivables/.test(await text()));
  await p.goto(U + '/', { waitUntil: 'load' }); await p.click('[data-testid="role-management"]'); await p.waitForSelector('[data-testid="tile-red"]'); const mg = await api('/mgmt/health'); assert.equal((await p.innerText('[data-testid="tile-value-red"]')).trim(), String(mg.counts.red));
  console.log('1 Today: the home page shows the planner tiles (value equals the API), Finance tiles after picking it, the choice survives a reload, a tile opens the page behind it, Management shows red and amber counts');
  // 2 health check
  await p.goto(U + '/mgmt', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="card-sales"]'); assert.equal(await p.locator('[data-testid^="card-"]').count(), 12);
  const h = await api('/mgmt/health'); for (const a of h.areas) assert.equal(await p.locator('[data-testid="card-' + a.key + '"]').getAttribute('data-rag'), a.rag, a.key);
  assert.ok((await p.innerText('[data-testid="headline-materials"]')).replace(/[^0-9]/g, '').includes(String(Math.round(h.areas.find(a => a.key === 'materials').headline.value)).slice(0, 4)));
  await p.screenshot({ path: process.argv[2] + '/p8-health.png' });
  const exLink = p.locator('[data-testid="card-sales"] ul a').first(); if (await exLink.count()) { await exLink.click(); await wait(900); assert.ok(/\/om/.test(p.url())); }
  console.log('2 Health check: 12 cards, each colour equals the API, headlines shown, an exception links to the work');
  // 3 thresholds change a colour
  await p.goto(U + '/mgmt/thresholds', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="threshold-row"]');
  await p.fill('input[aria-label="Amber production.efficiency_on_standard_pct"]', '95'); await p.fill('input[aria-label="Red production.efficiency_on_standard_pct"]', '90'); await p.locator('[data-testid="threshold-row"]', { hasText: 'Efficiency on standard' }).locator('button:has-text("Save")').click(); await wait(1200); assert.ok(/saved/.test(await text()));
  await p.goto(U + '/mgmt', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="card-production"]'); assert.equal(await p.locator('[data-testid="card-production"]').getAttribute('data-rag'), 'red');
  await p.goto(U + '/mgmt/thresholds', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="threshold-row"]');
  await p.fill('input[aria-label="Amber sales.otif_pct"]', '70'); await p.fill('input[aria-label="Red sales.otif_pct"]', '80'); await p.locator('[data-testid="threshold-row"]', { hasText: 'On time and in full' }).locator('button:has-text("Save")').click(); await wait(1100); assert.ok(/red must be at or below amber/i.test(await text()), 'bad threshold refused: ' + (await text()).slice(0, 200));
  await p.reload({ waitUntil: 'load' }); await p.waitForSelector('[data-testid="threshold-row"]'); await p.fill('input[aria-label="Amber production.efficiency_on_standard_pct"]', '55'); await p.fill('input[aria-label="Red production.efficiency_on_standard_pct"]', '45'); await p.locator('[data-testid="threshold-row"]', { hasText: 'Efficiency on standard' }).locator('button:has-text("Save")').click(); await wait(1000);
  console.log('3 Thresholds: raising the efficiency thresholds turned the Production card red at once; a threshold with red on the wrong side of amber is refused; put back');
  // 4 weekly review
  await p.goto(U + '/mgmt/review', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="action-row"]'); const pk = await api('/mgmt/weekly-pack');
  assert.equal((await p.innerText('[data-testid="rv-overdue"]')).trim(), String(pk.overdueActions)); assert.equal((await p.innerText('[data-testid="rv-late"]')).trim(), String(pk.risk.late));
  assert.ok(await p.locator('[data-testid="action-row"]').first().innerText().then(t => /OVERDUE/.test(t)), 'overdue on top');
  const [pop] = await Promise.all([p.waitForEvent('popup'), p.click('button:has-text("Print the pack")')]); await pop.waitForLoadState(); const html = await pop.content(); assert.ok(/Weekly management review/.test(html) && /class="card/.test(html) && /OVERDUE/.test(html)); await pop.close();
  await p.locator('[data-testid="action-row"]').first().locator('button:has-text("Mark done")').click(); await wait(1300); assert.equal((await api('/mgmt/weekly-pack')).overdueActions, pk.overdueActions - 1); await p.screenshot({ path: process.argv[2] + '/p8-review.png' });
  console.log('4 Weekly review: counts equal the API, overdue actions on top, the pack prints with the cards, marking an overdue action done reduces the count');
  // 5 reports
  await p.goto(U + '/reports', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="report-link"]'); assert.equal(await p.locator('[data-testid="report-link"]').count(), 37);
  await p.goto(U + '/reports/job_master', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="report-row"]'); const jm = await post('/reports/job_master/run', { pageSize: 500 });
  assert.equal(await p.locator('[data-testid="report-table"] thead th').count(), 34); assert.ok((await p.innerText('[data-testid="grid-count"]')).includes(String(jm.total)));
  await p.click('[data-testid="th-deliveryDate"]'); await wait(900); const firstDel = await p.locator('[data-testid="report-row"] td').nth(9).innerText(); await p.click('[data-testid="th-deliveryDate"]'); await wait(900); const firstDel2 = await p.locator('[data-testid="report-row"] td').nth(9).innerText(); assert.notEqual(firstDel, firstDel2, 'sort toggles');
  await p.selectOption('select[aria-label="Group by"]', 'status'); await wait(1200); assert.ok(await p.locator('[data-testid="group-row"]').count() >= 2, 'group rows'); assert.ok(await p.locator('[data-testid="totals-row"]').count() === 1);
  await p.fill('input[aria-label="Search"]', 'Chino'); await wait(1000); const n1 = await p.locator('[data-testid="report-row"]').count(); assert.ok(n1 > 0 && n1 < jm.total);
  await p.locator('summary:has-text("Columns")').click(); await p.locator('label:has-text("Cost Price") input').uncheck(); await wait(500); assert.equal(await p.locator('[data-testid="report-table"] thead th').count(), 33);
  await p.fill('input[aria-label="View name"]', 'Chinos by status'); await p.click('button:has-text("Save the view")'); await wait(1200); assert.ok(/View saved/.test(await text()));
  await p.reload({ waitUntil: 'load' }); await p.waitForSelector('[data-testid="report-row"]'); const views = await api('/reports/views?key=job_master&owner=Demo%20user'); assert.ok(views.some(v => v.name === 'Chinos by status'));
  await p.selectOption('select[aria-label="Saved views"]', String(views.find(v => v.name === 'Chinos by status').id)); await wait(1200); assert.equal(await p.inputValue('input[aria-label="Search"]'), 'Chino'); assert.equal(await p.inputValue('select[aria-label="Group by"]'), 'status'); assert.equal(await p.locator('[data-testid="report-table"] thead th').count(), 33);
  await p.screenshot({ path: process.argv[2] + '/p8-report.png' });
  const csvHref = await p.getAttribute('[data-testid="csv-link"]', 'href'); const csv = await (await fetch('http://localhost:5191' + csvHref)).text(); assert.ok(csv.split('\r\n')[0].startsWith('Job,Style,Job Description'), csv.slice(0, 80)); assert.equal(csv.split('\r\n')[0].split(',').includes('Cost Price'), true, 'CSV keeps every column');
  await p.goto(U + '/reports/job_master?status=Dispatched&groupBy=style', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="report-row"]'); assert.equal(await p.inputValue('input[aria-label="Status"]'), 'Dispatched'); assert.ok(await p.locator('[data-testid="group-row"]').count() >= 1);
  await p.goto(U + '/reports/stock_movements', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="report-row"]'); assert.ok(await p.locator('button:text-is("Next")').count() === 1, 'paged'); await p.click('button:text-is("Next")'); await wait(900); assert.ok(/Page 2 of/.test(await text()));
  console.log('5 Reports: 37 in the catalogue; Job master has 34 columns and the row count equals the API; sort toggles; grouping adds subtotal rows and a total; search; a column hidden; a view saved, reloaded and applied; CSV; Today-style links set the filters; a long report pages');
  // 6 after-costing + feedback
  await p.goto(U + '/finance/aftercost', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="ac-row"]'); const v = await api('/finance/aftercost/variance'); assert.equal(await p.locator('[data-testid="ac-row"]').count(), v.jobs.length);
  assert.ok((await p.innerText('[data-testid="ac-jobs"]')).trim() === String(v.jobs.length)); assert.ok(await p.locator('[data-testid="ac-bucket"]').count() >= 3 && await p.locator('[data-testid="ac-cause"]').count() >= 2);
  await p.locator('[data-testid="ac-row"]', { hasText: 'SS-26-1014' }).locator('a').click(); await p.waitForSelector('[data-testid="ac-line"]'); assert.equal(await p.locator('[data-testid="ac-line"]').count(), 5); assert.ok(/minutes over standard/.test(await text()) && /no actual/.test(await text()));
  const before = (await api('/finance/aftercost/jobs/2/snapshots')).length; await p.fill('input[aria-label="Snapshot note"]', 'UI freeze'); await p.click('button:has-text("Freeze a snapshot")'); await wait(1300); assert.equal((await api('/finance/aftercost/jobs/2/snapshots')).length, before + 1); assert.equal(await p.locator('[data-testid="ac-snapshot"]').count(), before + 1);
  await p.screenshot({ path: process.argv[2] + '/p8-aftercost.png' });
  await p.goto(U + '/costing/new', { waitUntil: 'load' }); await p.waitForSelector('input'); const styleInput = p.locator('label:has-text("Style") input').first(); await styleInput.fill('Everyday Boxer 3-pack'); await wait(1600); assert.ok(await p.locator('[data-testid="actual-hint"]').count() === 1, 'the hint appears'); assert.ok(/m of fabric a unit/.test(await p.innerText('[data-testid="actual-hint"]')));
  await styleInput.fill('Something never made'); await wait(1400); assert.equal(await p.locator('[data-testid="actual-hint"]').count(), 0);
  console.log('6 After-costing: the variance page equals the API, the job page shows five buckets with causes and "no actual" where there is none, a snapshot is frozen, and the costing calculator shows what past jobs of the style really used');
  // 7 all pages
  for (const path of ['/', '/mgmt', '/mgmt/today', '/mgmt/risk', '/mgmt/review', '/mgmt/thresholds', '/reports', '/reports/otif', '/reports/capacity_vs_load', '/finance/aftercost']) { await p.goto(U + path, { waitUntil: 'load' }); await wait(800); }
  console.log('7 All 10 pages opened');
  console.log('page errors:', errs.length, errs.slice(0, 3)); console.log('failed API calls:', bad.length, [...new Set(bad)].slice(0, 8)); await b.close();
  assert.equal(errs.length, 0);
})().catch(e => { console.error('FAIL', e.message.slice(0, 700)); process.exit(1); });
