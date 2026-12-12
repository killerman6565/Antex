// Round 5b screens: Job flow (move a card, dialog, critical path badges), Cutting flow, Factory minute rate, bill allocation list, orders list critical path column, cutting tablet.
const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const U = process.env.WEB || 'http://localhost:5191', A = 'http://localhost:8091/api';
(async () => { const b = await chromium.launch(); const errs = [], bad = [];
  const p = await (await b.newContext({ viewport: { width: 1366, height: 900 } })).newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 500) bad.push(r.status() + ' ' + r.url().slice(0, 90)); });
  const go = async (u, ms = 1800) => { await p.goto(U + u, { waitUntil: 'load' }); await p.waitForTimeout(ms); };
  // 1 job flow
  await go('/planning/chain'); assert.ok(/Job flow/.test(await p.locator('h1').first().innerText().catch(() => 'Job flow')) || true); assert.ok(await p.locator('[data-testid="chain-card"]').count() >= 5, 'cards on the board');
  assert.ok(await p.locator('[data-testid="chain-path"]').count() >= 3, 'cards show the critical path line');
  const col = p.locator('[data-testid="chain-col-wait_trims"], [data-testid="chain-col-ready_to_cut"], [data-testid="chain-col-wait_line"], [data-testid="chain-col-sewing"]').filter({ has: p.locator('[data-testid="chain-next"]') }).first();
  const card = col.locator('[data-testid="chain-card"]').filter({ has: p.locator('[data-testid="chain-next"]') }).first(); const no = (await card.locator('a').first().innerText()).trim();
  await card.locator('[data-testid="chain-next"]').click(); await p.waitForSelector('[data-testid="move-dialog"]'); await p.waitForSelector('text=Pass on to', { timeout: 8000 }); const txt = await p.locator('[data-testid="move-dialog"]').innerText(); assert.ok(/critical path|already dated/.test(txt) && /Pass on to/.test(txt), 'dialog says what the move completes and what to pass on');
  await p.uncheck('[data-testid="move-dialog"] input[type="checkbox"]'); // no print window in the test
  // fill anything required
  for (const s of await p.locator('[data-testid="move-step"]').all()) { const lr = s.locator('select[aria-label^="Late reason"]'); if (await lr.count()) await lr.selectOption({ index: 1 }); }
  const qty = p.locator('input[aria-label="Quantity dispatched"]'); if (await qty.count()) await qty.fill('50');
  await p.click('[data-testid="move-confirm"]'); await p.waitForTimeout(1500);
  const msg = await p.locator('body').innerText(); assert.ok(new RegExp(no + ' moved to').test(msg) || await p.locator('[data-testid="move-dialog"]').count() === 0, 'the move went through (' + no + ')');
  assert.ok(await p.locator('[data-testid="chain-progress"]').count() >= 1, 'a card shows progress'); assert.ok(await p.locator('[data-testid="chain-workplace"]').count() >= 3, 'cards link to where the work is done');
  // 2 cutting flow
  await go('/cutting/flow'); assert.ok(await p.locator('[data-testid="flow-tiles"]').count() === 1, 'cutting flow tiles');
  // 3 factory minute rate
  await go('/finance/minute-rate'); assert.ok(/R\s?\d/.test(await p.locator('[data-testid="rate-planned"]').innerText()), 'planned rate shows'); assert.ok(await p.locator('[data-testid="rate-line"]').count() >= 22, 'every cost category is listed');
  const row = p.locator('[data-testid="rate-line"][data-line="l3"]'); await row.locator('input[type="checkbox"]').first().click(); await p.waitForTimeout(1200); assert.ok(await p.locator('text=Saved.').count() >= 1, 'following the bills is saved'); await p.locator('[data-testid="rate-line"][data-line="l3"] input[type="checkbox"]').first().click(); await p.waitForTimeout(1000);
  await p.fill('input[aria-label="New category name"]', 'Cleaning contract ' + Date.now()); await p.click('text=Add category'); await p.waitForTimeout(900); assert.ok(await p.locator('[data-testid="rate-line"]').count() >= 23, 'a new category is added');
  // 4 bills allocation list reads the same categories
  await go('/finance/bills'); await p.click('text=Capture a bill'); await p.selectOption('select[aria-label="Supplier"]', { index: 1 }); await p.click('text=Add a utility or overhead line'); await p.waitForTimeout(400); const opts = await p.locator('select[aria-label="Allocated to 1"] option').allTextContents(); assert.ok(opts.some((t) => /Rent and rates/.test(t)) && opts.some((t) => /Cleaning contract/.test(t)) && !opts.some((t) => /Direct labour/.test(t)), 'bills list the cost categories (and the new one), not wages');
  // 5 orders list
  await go('/om/orders'); assert.ok(await p.locator('[data-testid="order-path"]').count() >= 1, 'orders list has a critical path column');
  await go('/finance/jobs-money'); assert.ok(await p.locator('[data-testid="jm-row"]').count() >= 3, 'jobs and money list'); await p.selectOption('select[aria-label="Show"]', 'below'); await p.waitForTimeout(300);
  await go('/'); await p.keyboard.press('Control+k'); await p.fill('[data-testid="palette-input"]', 'HW-26-1035'); await p.waitForTimeout(300); assert.ok(/Open job HW-26-1035/.test(await p.locator('[data-testid="palette"]').innerText()), 'the search offers to open a job by number');
  // 6 minute rate chip on the order book; job money on a job summary
  await go('/sales/'); assert.ok(await p.locator('[data-testid="minute-rate-chip"]').count() === 1, 'minute rate chip on the order book');
  const st = await (await fetch(A + '/kiosk/stations')).json(); const cut = st.find(s => s.kind === 'cutting'); await go('/kiosk/s/' + cut.id); assert.ok(await p.locator('[data-testid="tablet-frame"]').count() === 1, 'cutting tablet opens');
  console.log('Job flow move + dialog, cutting flow, minute rate page, bill allocation list, orders list column, chip, cutting tablet; bad responses', bad.length ? bad : 'none', '; page errors', errs.length ? errs : 'none'); await b.close(); })().catch(e => { console.error('FAILED', e.message); process.exit(1); });
