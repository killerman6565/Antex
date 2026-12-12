// Lists have a sensible default order and a way to change it: fabric stock (oldest first, read as day/month/year; most used first), orders (soonest delivery), cut sheets and purchase orders (soonest due, finished last), job flow cards, Add an order.
const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const U = process.env.WEB || 'http://localhost:5191', A = 'http://localhost:8091/api';
(async () => { const b = await chromium.launch(); const errs = []; const p = await (await b.newContext({ viewport: { width: 1500, height: 900 } })).newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  const go = async (u, ms = 2200) => { await p.goto(U + u, { waitUntil: 'load' }); await p.waitForTimeout(ms); };
  const day = (t) => { const m = String(t).match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) : 0; };
  // stock
  const u = await (await fetch(A + '/rolls/usage?days=365')).json(); assert.ok(Array.isArray(u.rows) && u.rows.length > 0 && u.rows[0].metres >= u.rows[u.rows.length - 1].metres, 'usage endpoint ranks fabrics by metres issued');
  await go('/stock'); const sel = p.locator('[data-testid="sort-select"]').first(); assert.equal(await sel.inputValue(), 'oldest', 'stock defaults to oldest first');
  const dates = Object.fromEntries((await (await fetch(A + '/rolls')).json()).map((r) => [r.rollId, day(r.date)])); const cellDates = async () => (await p.locator('tbody tr').allInnerTexts()).map((t) => dates[t.split(/\s/)[0]]).filter((x) => x > 0);
  const d1 = await cellDates(); assert.ok(d1.length > 5 && d1.every((v, i) => i === 0 || v >= d1[i - 1]), 'rolls run oldest to newest by day/month/year: ' + d1.slice(0, 5).map((x) => new Date(x).toISOString().slice(0, 10)).join(' '));
  await sel.selectOption('used'); await p.waitForTimeout(500); const firstType = (await p.locator('tbody tr').first().innerText()).split(/\s+/).join(' '); assert.ok(firstType.toLowerCase().includes(u.rows[0].type.toLowerCase().split(' ')[0]), 'most used fabric first: ' + firstType.slice(0, 60) + ' / ' + u.rows[0].type);
  await sel.selectOption('newest'); await p.waitForTimeout(400); const d2 = await cellDates(); assert.ok(d2.every((v, i) => i === 0 || v <= d2[i - 1]), 'newest first reverses it');
  // orders
  await go('/om/orders'); const os = p.locator('[data-testid="sort-select"]').first(); assert.equal(await os.inputValue(), 'soonest', 'orders default to soonest delivery'); await os.selectOption('newest'); await p.waitForTimeout(300); assert.equal(await os.inputValue(), 'newest');
  // work lists
  await go('/cutting/sheets'); assert.equal(await p.locator('[data-testid="sort-select"]').first().inputValue(), 'soonest', 'cut sheets: soonest delivery'); await go('/purchasing/'); assert.equal(await p.locator('[data-testid="sort-select"]').first().inputValue(), 'soonest', 'purchase orders: soonest due');
  // job flow
  await go('/planning/chain'); assert.equal(await p.locator('[data-testid="chain-add-order"]').count(), 1, 'Add an order on the board'); await p.locator('[data-testid="sort-select"]').first().selectOption('soonest'); await p.waitForTimeout(300);
  await p.click('[data-testid="chain-add-order"]'); await p.waitForTimeout(1500); assert.ok(/om\/orders\/add/.test(p.url()), 'Add an order opens the order form: ' + p.url());
  console.log('Lists: stock oldest first read correctly and most used first, orders, cut sheets, purchase orders, job flow sort and Add an order; page errors', errs.length ? errs : 'none'); await b.close(); })().catch(e => { console.error('FAILED', e.message); process.exit(1); });
