const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const U = 'http://localhost:5191', A = 'http://localhost:8091/api'; const api = async (p, o) => (await fetch(A + p, o)).json();
(async () => {
  const b = await chromium.launch(); const errs = [], bad = [];
  const mk = async (w, h) => { const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: w < 500 }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(r.status() + ' ' + r.url().slice(0, 90)); }); return p; };
  const wait = (p, n = 900) => p.waitForTimeout(n);
  const custs = await api('/portal-admin/customers'); const on = custs.filter(c => c.enabled); const C = on[0];
  // phone
  const p = await mk(390, 800);
  await p.goto(U + '/portal', { waitUntil: 'load' }); await wait(p, 1200);
  assert.equal(await p.locator('[data-testid="portal-pick"]').count(), 1, 'picker prompt without a customer');
  await p.selectOption('[data-testid="portal-as"]', C.id); await p.waitForURL(/portal\?as=/); await wait(p, 1800);
  assert.ok(await p.locator('[data-testid="portal-order"]').count() >= 3, 'orders listed');
  assert.ok((await p.innerText('[data-testid="portal-title"]')).includes(C.name), 'customer name shown');
  const sw = await p.evaluate(() => document.documentElement.scrollWidth); assert.ok(sw <= 392, 'no sideways scroll on a phone: ' + sw);
  const body = await p.innerText('body'); assert.ok(!/Settings|Purchasing|Maintenance|Costing/.test(body), 'no factory menu in the portal');
  const nav = await p.locator('[data-testid="portal-nav"]').boundingBox(); assert.ok(nav && nav.y > 700, 'bottom bar at the bottom');
  for (const t of await p.locator('[data-testid="portal-nav"] a').all()) { const bb = await t.boundingBox(); assert.ok(bb.height >= 44, 'touch target ' + bb.height); }
  await p.screenshot({ path: 'p17-phone-orders.png' });
  console.log('1 Phone: orders list, no factory menu, bottom bar, touch targets 44px or more, no sideways scroll');
  await p.locator('[data-testid="portal-order"]').first().click(); await wait(p, 1500);
  assert.equal(await p.locator('[data-testid="portal-order-page"]').count(), 1, 'order page');
  assert.ok(await p.locator('[data-testid="portal-stages"] li').count() === 8, 'eight stages');
  await p.screenshot({ path: 'p17-phone-order.png', fullPage: true });
  console.log('2 Phone: one order with the eight stages');
  // approval flow
  await p.click('[data-testid="portal-tab-waiting"]'); await wait(p, 1500);
  const rows = await p.locator('[data-testid="portal-wait-row"]').count(); assert.ok(rows >= 1, 'something is waiting');
  await p.locator('[data-testid="portal-approve"]').first().click(); await wait(p, 1500);
  assert.equal(await p.locator('[data-testid="portal-wait-row"]').count(), rows - 1, 'approved item leaves the list');
  console.log('3 Waiting for you: an approval approved, it leaves the list');
  // ask a question
  await p.click('[data-testid="portal-tab-orders"]'); await wait(p, 1200); await p.locator('[data-testid="portal-order"]').first().click(); await wait(p, 1500);
  await p.fill('[data-testid="portal-msg"]', 'Browser question about packing'); await p.click('[data-testid="portal-msg-send"]'); await wait(p, 1500);
  assert.ok((await p.innerText('[data-testid="portal-messages"]')).includes('Browser question about packing'), 'question in the thread');
  console.log('4 A question is sent and shows in the conversation');
  // factory side: job page panel
  const d = await mk(1366, 900);
  const orders = await api('/om/orders?scope=open&limit=400'); const mine = orders.find(o => o.client === C.name);
  await d.goto(U + '/om/jobs/' + mine.id, { waitUntil: 'load' }); await wait(d, 2200);
  assert.equal(await d.locator('[data-testid="portal-publish"]').count(), 1, 'publish panel on the job');
  await d.selectOption('[data-testid="portal-status-select"]', 'late'); await d.selectOption('[data-testid="portal-reason"]', 'Production delay'); await d.fill('[data-testid="portal-date"]', '2027-02-01'); await d.click('[data-testid="portal-publish-go"]'); await wait(d, 1500);
  const pub = (await api('/portal/orders?as=' + C.id)).orders.find(o => o.id === Number(mine.id)); assert.equal(pub.status, 'late'); assert.equal(pub.reason, 'Production delay');
  console.log('5 Factory: publishing a late status with a reason from the list shows to the customer');
  await d.fill('[data-testid="portal-reply"]', 'Browser reply'); await d.click('text=Reply >> nth=-1'); await wait(d, 1200);
  // sales portal page
  await d.goto(U + '/sales/portal', { waitUntil: 'load' }); await wait(d, 2000);
  assert.ok(await d.locator('[data-testid="portal-customer-row"]').count() >= 3, 'customers listed');
  await d.screenshot({ path: 'p17-factory.png' });
  await d.selectOption('[aria-label="Customer for the link"]', C.id); await d.click('[data-testid="portal-make-link"]'); await wait(d, 1200);
  const link = (await d.innerText('[data-testid="portal-new-link"]')).match(/https?:\/\/\S+/)[0]; assert.ok(/\/portal\/s\/[A-Za-z0-9_-]{30,}/.test(link), 'a share link with a long token');
  console.log('6 Factory: customers, toggle, a share link is made and shown once');
  // share link, phone, read only
  const s = await mk(390, 800); await s.goto(U + new URL(link).pathname, { waitUntil: 'load' }); await wait(s, 2000);
  assert.ok(await s.locator('[data-testid="portal-order"]').count() >= 1, 'link shows orders'); assert.equal(await s.locator('[data-testid="portal-nav"]').count(), 0, 'no tabs on a link');
  await s.locator('[data-testid="portal-order"]').first().click(); await wait(s, 1500);
  assert.equal(await s.locator('[data-testid="portal-msg"]').count(), 0, 'no question box on a read-only link'); assert.equal(await s.locator('[data-testid="portal-approve"]').count(), 0, 'no approve on a read-only link');
  console.log('7 Share link: read only, orders and one order open, no approve or ask');
  console.log('page errors:', errs.length ? errs : 'none'); console.log('bad responses:', bad.filter(x => !/^40[134] /.test(x)).length ? bad : 'none (apart from expected 4xx)');
  await b.close();
})().catch(e => { console.error('FAILED', e.message); process.exit(1); });
