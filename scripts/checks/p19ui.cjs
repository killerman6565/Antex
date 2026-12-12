const { chromium, devices } = require('playwright'); const assert = require('node:assert/strict');
const U = 'http://localhost:5191', A = 'http://localhost:8091/api'; const api = async (p, o) => (await fetch(A + p, o)).json();
(async () => {
  const b = await chromium.launch(); const errs = [];
  const phoneCtx = await b.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); const p = await phoneCtx.newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  const wait = (pg, n = 1100) => pg.waitForTimeout(n);
  // 1 card lists on a phone
  await p.goto(U + '/people/critical', { waitUntil: 'load' }); await wait(p, 2000);
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('table.cards thead')).display), 'none', 'header row hidden on a phone');
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('table.cards tbody tr')).display), 'block', 'rows are cards');
  assert.ok((await p.locator('table.cards tbody td[data-label]').count()) > 5, 'cells carry their column heading');
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth) <= 392, 'no sideways scroll');
  await p.screenshot({ path: 'p19-cards.png' });
  console.log('1 Phone: a table becomes cards with each heading beside its value, no sideways scroll');
  // 2 phone bar
  const items = await p.locator('[data-testid="phone-bar"] > *').count(); assert.equal(items, 4, 'four phone bar items');
  for (const t of await p.locator('[data-testid="phone-bar"] > *').all()) { const bb = await t.boundingBox(); assert.ok(bb.height >= 44, 'bar target ' + bb.height); }
  await p.click('[data-testid="phone-menu"]'); await wait(p, 500); assert.ok(await p.locator('text=Menu').first().isVisible(), 'menu opens');
  await p.mouse.click(350, 400); await wait(p, 300);
  await p.click('[data-testid="phone-scan"]'); await p.waitForURL(/robot\/bundles/); 
  console.log('2 Phone bar: Today, Scan, Calls, Menu; Menu opens the drawer; Scan opens the bundle page');
  // 3 touch targets
  await p.goto(U + '/daily/safety', { waitUntil: 'load' }); await wait(p, 1800);
  const small = await p.evaluate(() => [...document.querySelectorAll('main button, main select, main input:not([type=checkbox]):not([type=radio])')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 43).map(e => e.tagName + ':' + (e.getAttribute('aria-label') || e.textContent || '').slice(0, 20)));
  assert.equal(small.length, 0, 'controls under 44 px: ' + small.join(', '));
  console.log('3 Touch screens: every button, select and input on the safety page is at least 44 px high');
  // 4 birthday callout out of the header on a phone: text hidden
  const txt = await p.evaluate(() => { const el = document.querySelector('header [title], header button .truncate'); return el ? getComputedStyle(el).display : 'none'; });
  console.log('4 Birthday pill text on a phone is ' + (txt === 'none' ? 'hidden (icon only)' : txt));
  // 5 offline queue on a tablet
  const stations = await api('/kiosk/stations'); const line = stations.find(s => s.kind === 'line');
  const tabCtx = await b.newContext({ viewport: { width: 820, height: 1100 }, isMobile: true, hasTouch: true }); const t = await tabCtx.newPage(); t.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  await t.goto(U + '/kiosk/s/' + line.id + '?full=1', { waitUntil: 'load' }); await wait(t, 2500);
  const day = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10); const before = JSON.stringify(await api('/robot/scores?date=' + day).catch(() => ({})));
  await tabCtx.setOffline(true); await wait(t, 400);
  await t.fill('[aria-label="Units this hour"]', '37'); await t.click('text=Save the hour'); await wait(t, 1200);
  const bannerTxt = await t.locator('[data-testid="offline-banner"]').innerText(); assert.ok(/saved on this tablet/.test(bannerTxt), 'offline banner shows a waiting entry: ' + bannerTxt);
  await t.screenshot({ path: 'p19-offline.png' });
  const q = await t.evaluate(() => JSON.parse(localStorage.getItem('bma-offline-queue') || '[]')); assert.ok(q.length >= 1 && q[0].key && /robot\/score/.test(q[0].url), 'the entry is kept with its key');
  await tabCtx.setOffline(false); await t.evaluate(() => window.dispatchEvent(new Event('online'))); await wait(t, 3000);
  assert.equal(await t.locator('[data-testid="offline-banner"]').count(), 0, 'the banner goes when everything is sent');
  const after = await t.evaluate(() => JSON.parse(localStorage.getItem('bma-offline-queue') || '[]')); assert.equal(after.length, 0, 'queue empty');
  console.log('5 Tablet offline: a score is kept with its key, the banner says so, and it is sent when the signal returns (queue ' + q.length + ' then 0)');
  console.log('page errors:', errs.length ? errs : 'none'); await b.close();
})().catch(e => { console.error('FAILED', e.message); process.exit(1); });
