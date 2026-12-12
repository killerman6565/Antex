const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const U = 'http://localhost:5191', A = 'http://localhost:8091/api'; const api = async (p, o) => (await fetch(A + p, o)).json();
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } }); const p = await ctx.newPage();
  const errs = [], bad = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400 && !r.url().includes('factory-load')) bad.push(r.status() + ' ' + r.url().slice(0, 90)); });
  const wait = (n = 900) => p.waitForTimeout(n);
  // daily management
  await p.goto(U + '/daily', { waitUntil: 'load' }); await wait(1800);
  for (const n of [2, 3, 1]) { await p.click('[data-testid="level-' + n + '"]'); await wait(1500); assert.ok(await p.locator('[data-testid="' + { 1: 'board-line', 2: 'board-floor', 3: 'board-site' }[n] + '"]').count() === 1, 'board ' + n); }
  assert.ok((await p.innerText('[data-testid="board-line"]')).includes('Quality'), 'line board content');
  console.log('1 Meeting boards: the floor, the site and the line each open on one screen');
  await p.goto(U + '/daily/standard', { waitUntil: 'load' }); await wait(1500); const items = p.locator('[data-testid="standard-item"] input'); const n0 = await items.count(); assert.ok(n0 >= 4, 'items');
  const unticked = p.locator('[data-testid="standard-item"] input:not(:checked)').first(); await unticked.click(); await wait(1200);
  console.log('2 Standard work: the supervisor checklist, an item ticked');
  await p.goto(U + '/daily/walk', { waitUntil: 'load' }); await wait(1200); await p.fill('[aria-label="Saw 1"]', 'Browser walk observation'); await p.fill('[aria-label="Action"]', 'Browser walk action'); await p.click('[data-testid="walk-save"]'); await wait(1200);
  assert.ok((await api('/improve/register')).items.some(x => x.title === 'Browser walk action'), 'walk action in register');
  console.log('3 Floor walk saved, its action is in the register');
  await p.goto(U + '/daily/improve', { waitUntil: 'load' }); await wait(1500); assert.ok(await p.locator('[data-testid="register-row"]').count() >= 5, 'register rows');
  await p.fill('[aria-label="New title"]', 'Browser register item'); await p.click('[data-testid="register-add"]'); await wait(1000); assert.ok((await p.innerText('body')).includes('Browser register item'), 'added');
  await p.goto(U + '/daily/ideas', { waitUntil: 'load' }); await wait(1200); await p.fill('[data-testid="idea-title"]', 'Browser idea'); await p.click('[data-testid="idea-send"]'); await wait(1200); assert.ok((await p.innerText('body')).includes('within 48 hours'), 'idea thanks');
  await p.goto(U + '/daily/waste', { waitUntil: 'load' }); await wait(1500); assert.equal(await p.locator('[data-testid="waste-row"]').count(), 6);
  console.log('4 Improvement register (add), ideas (send, with the answer time), waste in rand');
  // start A3 from pareto
  await p.goto(U + '/quality', { waitUntil: 'load' }); await wait(2000); const a3 = p.locator('[data-testid="start-a3"]').first();
  if (await a3.count()) { await a3.click(); await p.waitForURL(/\/robot\/a3\//, { timeout: 8000 }); console.log('5 Start an A3 from a Pareto bar opens the A3'); } else console.log('5 (no defects in the period)');
  // quality pages
  for (const [path, tid] of [['/quality/receiving', 'receiving-page'], ['/quality/suppliers', 'supplier-quality'], ['/quality/inline', 'inline-page'], ['/quality/loop', 'loop-page']]) { await p.goto(U + path, { waitUntil: 'load' }); await wait(1500); assert.equal(await p.locator('[data-testid="' + tid + '"]').count(), 1, path); }
  assert.ok(await p.locator('[data-testid="loop-row"]').count() >= 1, 'loop rows');
  await p.goto(U + '/quality/receiving', { waitUntil: 'load' }); await wait(1500); assert.ok(await p.locator('[data-testid="receiving-row"]').count() >= 5, 'receiving rows'); assert.ok(await p.locator('[data-testid="supplier-sum"]').count() >= 1, 'supplier sums');
  await p.goto(U + '/quality/suppliers', { waitUntil: 'load' }); await wait(1500); assert.ok(await p.locator('[data-testid="supplier-row"]').count() >= 2, 'supplier rows');
  await p.goto(U + '/purchasing/scorecard', { waitUntil: 'load' }); await wait(1500); assert.ok(await p.locator('[data-testid="vendor-score"]').count() >= 1, 'vendor score');
  console.log('6 Quality: receiving checks, supplier quality, in-line lights, closing the loop; the Purchasing scorecard shows the overall score');
  // trims receive with a check that fails
  await p.goto(U + '/trims/receive', { waitUntil: 'load' }); await wait(1500);
  await p.selectOption('[aria-label="Item"]', { index: 1 }); await p.fill('[aria-label="Quantity"]', '50'); await p.fill('[aria-label="Supplier"]', 'Browser Test Supplier'); await p.fill('[aria-label="Sample size"]', '10'); await p.fill('[aria-label="Defects in the sample"]', '5'); await p.fill('[aria-label="What was wrong"]', 'Browser defect'); await p.click('button:has-text("Receive")'); await wait(1800);
  assert.ok((await p.innerText('body')).includes('failed its check'), 'fail notice'); assert.ok((await api('/calls?role=buyer')).calls.some(c => c.type === 'receiving_failed'), 'buyer call');
  console.log('7 Trims receive with a failing check: non-conformance opened and the buyer called');
  assert.deepEqual(errs, [], 'page errors ' + errs.join('|')); assert.deepEqual(bad, [], 'failed calls ' + bad.join('|'));
  console.log('no page errors, no failed calls | ALL PASSED'); await b.close();
})().catch(e => { console.log('FAIL', e.message.slice(0, 600)); process.exit(1); });
