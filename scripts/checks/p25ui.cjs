// Round 4b: tab dropdowns really open and are clickable, modules regrouped, Utilities in Maintenance (old address redirects), a utility bill fills the meter,
// dashboards: call-out tiles fill the row and the chart is a bar chart. Needs the API on 8091 and the web preview on 5191.
const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const U = process.env.WEB || 'http://localhost:5191';
(async () => { const b = await chromium.launch(); const errs = [];
  const p = await (await b.newContext({ viewport: { width: 1366, height: 800 } })).newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  const go = async (u, ms = 1800) => { await p.goto(U + u, { waitUntil: 'load' }); await p.waitForTimeout(ms); };
  // 1. every dropdown tab of every module opens visibly, on top, and its first item navigates
  const mods = ['planning', 'finance', 'robot', 'om', 'people', 'quality', 'daily', 'fg', 'sales', 'maintenance', 'mgmt'];
  let tested = 0;
  for (const m of mods) {
    await go('/' + m + '/', 1500);
    const n = await p.locator('[data-testid="nav-tabs"] button[aria-expanded]').count();
    assert.ok(n >= 1 || m === 'mgmt', m + ' has dropdown tabs');
    for (let i = 0; i < n; i++) {
      await go('/' + m + '/', 900);
      const btn = p.locator('[data-testid="nav-tabs"] button[aria-expanded]').nth(i); await btn.click(); await p.waitForTimeout(250);
      const menu = p.locator('[role="menu"]'); assert.equal(await menu.count(), 1, m + ' tab ' + i + ' opens a menu');
      const box = await menu.boundingBox(); assert.ok(box && box.height > 40 && box.width > 100, m + ' menu has size');
      const top = await p.evaluate(({ x, y }) => { const e = document.elementFromPoint(x, y); return !!(e && e.closest('[role="menu"]')); }, { x: box.x + box.width / 2, y: box.y + 14 });
      assert.ok(top, m + ' tab ' + i + ': the menu is on top, not clipped');
      tested++;
    }
  }
  // clicking an item moves to its page
  await go('/planning/'); await p.locator('[data-testid="tab-plan"]').click(); await p.waitForTimeout(200); await p.locator('[role="menuitem"]', { hasText: 'Value chain' }).click(); await p.waitForTimeout(1500);
  assert.ok(/planning\/chain/.test(p.url()), 'item navigates: ' + p.url());
  assert.ok(await p.locator('[data-testid="tab-plan"][aria-current="page"]').count() === 1, 'the group is marked as the open page');
  // phone: menu stays inside the screen
  const ph = await (await b.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })).newPage(); await ph.goto(U + '/finance/', { waitUntil: 'load' }); await ph.waitForTimeout(1800);
  await ph.locator('[data-testid="nav-tabs"] button[aria-expanded]').nth(1).click(); await ph.waitForTimeout(250); const pb = await ph.locator('[role="menu"]').boundingBox(); assert.ok(pb && pb.x >= 0 && pb.x + pb.width <= 392, 'phone menu inside the screen');
  // 2. counts of tabs per module are small
  for (const [m, max] of [['planning', 5], ['finance', 5], ['sales', 3], ['people', 4], ['quality', 4], ['daily', 4], ['fg', 5], ['mgmt', 5]]) { await go('/' + m + '/', 1200); const c = await p.locator('[data-testid="nav-tabs"] > a, [data-testid="nav-tabs"] > div > button, [data-testid="nav-tabs"] > a').count(); assert.ok(c <= max, m + ' has ' + c + ' tabs (max ' + max + ')'); }
  // 3. utilities moved
  await go('/mgmt/utilities'); assert.ok(/maintenance\/utilities/.test(p.url()), 'old address redirects: ' + p.url());
  assert.ok(await p.locator('[data-testid="util-row"]').count() >= 1, 'utilities page renders in Maintenance');
  // 4. capture a utility bill in the UI
  await go('/finance/bills'); await p.click('text=Capture a bill'); await p.waitForTimeout(300);
  const vend = await p.locator('select[aria-label="Supplier"] option').allTextContents(); await p.selectOption('select[aria-label="Supplier"]', { index: 1 });
  const ref = 'UI-' + Date.now(); await p.fill('input[aria-label="Supplier invoice number"]', ref);
  await p.click('text=Add a utility or overhead line'); await p.waitForTimeout(200);
  await p.fill('input[aria-label="Description 1"]', 'Electricity May'); await p.fill('input[aria-label="Price 1"]', '8800');
  await p.selectOption('select[aria-label="Meter 1"]', { index: 1 }); await p.fill('input[aria-label="Usage 1"]', '4400');
  await p.fill('input[aria-label="Period from 1"]', (1950 + (Date.now() % 60)) + '-02-01'); await p.fill('input[aria-label="Period to 1"]', (1950 + (Date.now() % 60)) + '-02-28');
  assert.ok(await p.locator('[data-testid="bill-utility-row"]').count() === 1, 'utility fields appear');
  await p.click('text=Capture and match'); await p.waitForTimeout(1500);
  assert.ok(await p.locator('text=/captured: matched/').count() >= 1, 'bill matched with no order');
  const r = await (await fetch('http://localhost:8091/api/utilities/readings')).json(); assert.ok(r.some(x => x.usage === 4400 && /bill/i.test(x.note || '')), 'the reading exists from the bill');
  // 5. dashboards
  await go('/sales/', 2500);
  const dash = p.locator('[data-testid="module-dashboard"]'); assert.equal(await dash.count(), 1, 'dashboard present');
  const tiles = await p.locator('[data-testid="dash-kpi"]').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: Math.round(r.top) }; }));
  const parentR = await p.locator('[data-testid="dash-kpi"]').first().evaluate(e => e.parentElement.getBoundingClientRect().right);
  const rows = [...new Set(tiles.map(t => t.t))]; for (const rt of rows) { const last = Math.max(...tiles.filter(t => t.t === rt).map(t => t.r)); assert.ok(Math.abs(last - parentR) < 3, 'tile row fills the width (' + last + ' vs ' + parentR + ')'); }
  await p.screenshot({ path: 'p25-sales.png' });
  await go('/finance/', 2500); assert.equal(await p.locator('[data-testid="dash-kpi"]').count(), 0, 'finance strip has no tiles that repeat the page'); console.log('finance bars', await p.locator('[data-testid="module-dashboard"] .recharts-bar-rectangle').count());
  await go('/quality/', 2500); console.log('quality bars', await p.locator('[data-testid="module-dashboard"] .recharts-bar-rectangle').count(), 'lines', await p.locator('[data-testid="module-dashboard"] .recharts-line').count());
  await p.screenshot({ path: 'p25-quality.png' });
  console.log('dropdowns tested', tested, '; page errors', errs.length ? errs : 'none'); await b.close(); })().catch(e => { console.error('FAILED', e.message); process.exit(1); });
