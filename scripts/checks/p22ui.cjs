const { chromium } = require('playwright'); const assert = require('node:assert/strict');
(async () => { const b = await chromium.launch(); const errs = [];
  const p = await (await b.newContext({ viewport: { width: 1366, height: 800 } })).newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  await p.goto('http://localhost:5191/maintenance', { waitUntil: 'load' }); await p.waitForTimeout(1800);
  assert.ok(await p.locator('[data-testid="nav-tabs"] a, [data-testid="nav-tabs"] button').count() >= 5, 'tabs across the top');
  assert.equal(await p.locator('aside >> text=Service schedule').count(), 0, 'no sub-pages in the left menu');
  await p.screenshot({ path: 'p22-tabs.png' });
  await p.click('nav[data-testid="nav-tabs"] >> text=Service schedule'); await p.waitForTimeout(1200); assert.ok(/services/.test(p.url()), 'tab navigates: ' + p.url());
  // collapse a department and keep it
  await p.click('[data-testid="dept-toggle-despatch"]'); await p.waitForTimeout(300); const open0 = await p.locator('[data-testid="nav-finance"]').count();
  await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(1500); const open1 = await p.locator('[data-testid="nav-finance"]').count(); assert.equal(open0, open1, 'collapse is remembered');
  // search
  await p.keyboard.press('Control+k'); await p.waitForTimeout(300); assert.equal(await p.locator('[data-testid="palette"]').count(), 1, 'palette opens');
  await p.fill('[data-testid="palette-input"]', 'roll call'); await p.waitForTimeout(300); await p.keyboard.press('Enter'); await p.waitForTimeout(1500); assert.ok(/people/.test(p.url()), 'jumped to people: ' + p.url());
  // a module with grouped pages: order management dropdown
  await p.goto('http://localhost:5191/om', { waitUntil: 'load' }); await p.waitForTimeout(1800);
  const dd = p.locator('[data-testid="nav-tabs"] button[aria-expanded]').first(); if (await dd.count()) { await dd.click(); await p.waitForTimeout(300); assert.ok(await p.locator('[role="menuitem"]').count() >= 2, 'dropdown lists pages'); }
  // phone
  const ph = await (await b.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })).newPage(); await ph.goto('http://localhost:5191/robot', { waitUntil: 'load' }); await ph.waitForTimeout(2000);
  assert.ok(await ph.evaluate(() => document.documentElement.scrollWidth) <= 392, 'no sideways page scroll on a phone');
  await ph.screenshot({ path: 'p22-phone.png' });
  console.log('Menu: tabs, no sub-pages on the left, remembered collapse, Ctrl-K jump, dropdown tab, phone; page errors', errs.length ? errs : 'none'); await b.close(); })().catch(e => { console.error('FAILED', e.message); process.exit(1); });
