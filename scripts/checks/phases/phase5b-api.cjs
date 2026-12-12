const assert = require('node:assert/strict');
const B = 'http://localhost:8091/api';
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
const T = String(Date.now()).slice(-6);
(async () => {
  let r;
  // 1. stock agrees with the ledger
  const stock = (await call('GET', '/trims/stock')).j; assert.ok(stock.length >= 8);
  for (const i of stock) { const led = (await call('GET', '/stock/ledger?itemId=' + i.id + '&limit=500')).j.rows.filter(x => x.warehouseId !== 'QUAR' && x.warehouseId !== 'FG').reduce((a, x) => a + x.qty, 0); assert.ok(Math.abs(led - i.onHand) < 0.01, i.name + ' ledger ' + led + ' vs ' + i.onHand); assert.ok(Math.abs(i.lots.reduce((a, l) => a + l.balance, 0) - i.onHand) < 0.01, i.name + ' lots add up'); }
  assert.ok(stock.some(i => i.belowMin), 'at least one item below its minimum');
  console.log('1 trims stock: ' + stock.length + ' items, each item\'s on-hand equals its ledger and the sum of its lots; ' + stock.filter(i => i.belowMin).length + ' below minimum');
  // 2. receive
  assert.equal((await call('POST', '/trims/receive', { itemCode: 'X' + T, name: 'No qty' })).s, 400);
  assert.equal((await call('POST', '/trims/receive', { qty: 5 })).s, 400, 'item or code and name');
  const fabricItem = (await call('GET', '/stock/items?kind=fabric')).j[0]; assert.equal((await call('POST', '/trims/receive', { itemId: fabricItem.id, qty: 5 })).s, 400, 'fabric is not received here');
  assert.equal((await call('POST', '/trims/receive', { itemCode: 'X' + T, name: 'Neg', qty: 5, unitCost: -1 })).s, 400);
  r = await call('POST', '/trims/receive', { itemCode: 'TST-' + T, name: 'Test toggle ' + T, kind: 'trim', qty: 100, lotNo: 'L1', location: 'T-Z1', unitCost: 2, by: 'Tester' }); assert.equal(r.s, 201); const lotA = r.j.lot; assert.match(r.j.grvNo, /^GRV-\d{5}$/); assert.match(lotA.barcode, /^TL\d{6}$/); assert.equal(lotA.balance, 100);
  r = await call('POST', '/trims/receive', { itemId: lotA.itemId, qty: 50, lotNo: 'L2', location: 'T-Z2' }); assert.equal(r.s, 201); const lotB = r.j.lot; assert.equal(lotB.unitCost, 2, 'no cost given: the item\'s standard cost (set from the first receipt)');
  console.log('2 receive: missing quantity, missing item, fabric item and negative cost refused; two lots with labels ' + lotA.barcode + ' and ' + lotB.barcode);
  // 3. barcode lookup, relocate, stocktake
  assert.equal((await call('GET', '/trims/lots/by-barcode/' + lotA.barcode)).j.id, lotA.id); assert.equal((await call('GET', '/trims/lots/by-barcode/https%3A%2F%2Fx.test%2Flot%3Fc%3D' + lotA.barcode.toLowerCase())).j.id, lotA.id, 'URL-style scan'); assert.equal((await call('GET', '/trims/lots/by-barcode/TL999999')).s, 404);
  assert.equal((await call('POST', '/trims/lots/' + lotA.id + '/relocate', { location: 'T-Y9' })).s, 200); assert.equal((await call('GET', '/trims/lots/by-barcode/' + lotA.barcode)).j.location, 'T-Y9'); assert.equal((await call('POST', '/trims/lots/99999999/relocate', { location: 'x' })).s, 404);
  assert.equal((await call('POST', '/trims/lots/' + lotB.id + '/stocktake', { actual: -1 })).s, 400);
  r = await call('POST', '/trims/lots/' + lotB.id + '/stocktake', { actual: 47, note: 'short' }); assert.equal(r.j.difference, -3); assert.equal((await call('GET', '/trims/lots/by-barcode/' + lotB.barcode)).j.balance, 47);
  assert.equal((await call('POST', '/trims/lots/' + lotB.id + '/stocktake', { actual: 47 })).j.difference, 0);
  const lr = (await call('GET', '/stock/ledger?kind=STOCKTAKE&itemId=' + lotA.itemId)).j.rows; assert.equal(lr.length, 1); assert.equal(lr[0].qty, -3);
  console.log('3 label lookup (also from a URL, any case), relocate, stocktake posts the difference (-3) and a matching count posts nothing');
  // 4. requisitions
  const jobs = (await call('GET', '/purchasing/requirements')).j.jobs; const job = jobs[0];
  assert.equal((await call('POST', '/trims/requisitions', { lines: [] })).s, 400); assert.equal((await call('POST', '/trims/requisitions', { fromJob: true })).s, 400); assert.equal((await call('POST', '/trims/requisitions', { fromJob: true, orderId: job.orderId, allowancePct: 51 })).s, 400);
  assert.equal((await call('POST', '/trims/requisitions', { orderId: job.orderId, lines: [{ itemId: fabricItem.id, qty: 3 }] })).s, 400, 'fabric item on a trims requisition');
  r = await call('POST', '/trims/requisitions', { orderId: job.orderId, toLocation: 'Line 9', lines: [{ itemId: lotA.itemId, qty: 120 }] }); assert.equal(r.s, 201); const rq = r.j; assert.match(rq.reqNo, /^REQ-\d{5}$/); assert.equal(rq.status, 'open'); assert.equal(rq.lines[0].qtyRequired, 120);
  const fj = (await call('POST', '/trims/requisitions', { fromJob: true, orderId: job.orderId, allowancePct: 10 })).j; const bomq = (await call('GET', '/purchasing/requirements?orderId=' + job.orderId)).j.lines.filter(l => l.kind !== 'fabric' && l.itemId);
  for (const l of fj.lines) { const b = bomq.find(x => x.itemId === l.itemId); assert.equal(l.qtyRequired, Math.ceil(b.required * 1.1), l.itemName); }
  console.log('4 requisitions: validation; typed lines; from a job: quantities equal BOM x units + 10% allowance for all ' + fj.lines.length + ' lines');
  // 5. issue rules and FIFO
  assert.equal((await call('POST', '/trims/requisitions/' + rq.id + '/issue', { lines: [] })).s, 400);
  const line = rq.lines[0]; const other = stock.find(i => i.id !== lotA.itemId && i.lots.length);
  assert.equal((await call('POST', '/trims/requisitions/' + rq.id + '/issue', { lines: [{ lineId: line.id, qty: 5, barcode: other.lots[0].barcode }] })).s, 400, 'label of a different item');
  assert.equal((await call('POST', '/trims/requisitions/' + rq.id + '/issue', { lines: [{ lineId: line.id, qty: 5, barcode: 'TL999999' }] })).s, 400, 'unknown label');
  assert.equal((await call('POST', '/trims/requisitions/' + rq.id + '/issue', { lines: [{ lineId: line.id, qty: 500 }] })).s, 400, 'more than asked');
  assert.equal((await call('POST', '/trims/requisitions/' + rq.id + '/issue', { allowOver: true, lines: [{ lineId: line.id, qty: 500 }] })).s, 400, 'more than in stock (147)');
  assert.equal((await call('POST', '/trims/requisitions/' + rq.id + '/issue', { lines: [{ lineId: line.id, qty: 60, lotId: lotB.id }] })).s, 400, 'more than the chosen lot holds (47)');
  r = await call('POST', '/trims/requisitions/' + rq.id + '/issue', { by: 'Tester', lines: [{ lineId: line.id, qty: 110 }] }); assert.equal(r.s, 200, JSON.stringify(r.j)); assert.equal(r.j.issued.length, 2, 'first lot (100) then the second'); assert.equal(r.j.issued[0].barcode, lotA.barcode); assert.equal(r.j.issued[0].qty, 100); assert.equal(r.j.issued[1].qty, 10); assert.equal(r.j.status, 'part');
  const rows = (await call('GET', '/stock/ledger?docType=REQ&docId=' + rq.reqNo)).j.rows; assert.equal(rows.length, 2); assert.ok(rows.every(x => x.qty < 0 && x.orderId === job.orderId && x.kind === 'ISSUE'));
  r = await call('POST', '/trims/requisitions/' + rq.id + '/issue', { by: 'Tester', lines: [{ lineId: line.id, qty: 10, barcode: lotB.barcode }] }); assert.equal(r.s, 200); assert.equal(r.j.status, 'picked');
  assert.equal((await call('GET', '/trims/lots/by-barcode/' + lotA.barcode)).j.balance, 0); assert.equal((await call('GET', '/trims/lots/by-barcode/' + lotB.barcode)).j.balance, 27);
  console.log('5 issue: different item\'s label, unknown label, more than asked, more than in stock, more than the chosen lot all refused; oldest lot first across two lots; status open -> part -> picked');
  // 6. return, close, delete, consumption
  assert.equal((await call('POST', '/trims/requisitions/' + rq.id + '/return', { lineId: line.id, qty: 500 })).s, 400); assert.equal((await call('POST', '/trims/requisitions/' + rq.id + '/return', { lineId: line.id })).s, 400);
  assert.equal((await call('POST', '/trims/requisitions/' + rq.id + '/return', { lineId: line.id, qty: 15, lotId: lotB.id })).s, 200); assert.equal((await call('GET', '/trims/lots/by-barcode/' + lotB.barcode)).j.balance, 42);
  const d = (await call('GET', '/trims/requisitions/' + rq.id)).j; assert.equal(d.lines[0].net, 105); assert.equal(d.status, 'part', 'returning drops it back below picked');
  const c = (await call('GET', '/trims/consumption?orderId=' + job.orderId)).j; const crow = c.rows.find(x => x.itemId === lotA.itemId); assert.equal(crow.issued, 120); assert.equal(crow.returned, 15); assert.equal(crow.net, 105); assert.equal(crow.bom, null, 'not on the BOM');
  assert.equal((await call('DELETE', '/trims/requisitions/' + rq.id)).s, 400, 'cannot delete after issue'); assert.equal((await call('POST', '/trims/requisitions/' + rq.id + '/close')).s, 200); assert.equal((await call('POST', '/trims/requisitions/' + rq.id + '/close')).s, 400);
  assert.equal((await call('POST', '/trims/requisitions/' + rq.id + '/issue', { lines: [{ lineId: line.id, qty: 1 }] })).s, 400, 'closed');
  assert.equal((await call('DELETE', '/trims/requisitions/' + fj.id)).s, 200, 'unissued requisition can be deleted'); assert.equal((await call('GET', '/trims/requisitions/' + fj.id)).s, 404);
  // BOM variance on a seeded issue
  const seeded = (await call('GET', '/trims/requisitions')).j.find(x => x.reqNo === 'REQ-00001'); const sc = (await call('GET', '/trims/consumption?orderId=' + seeded.orderId)).j; const withBom = sc.rows.find(x => x.bom !== null); assert.ok(withBom && Math.abs(withBom.variance - (withBom.net - withBom.bom)) < 0.01);
  assert.equal((await call('GET', '/trims/consumption')).s, 400);
  console.log('6 returns (too many, missing qty refused) restore a lot and reopen the status; consumption net 105 = 120 issued - 15 returned; close, closed refuses issue; delete only when nothing issued; variance against BOM on the seeded job');
  // 7. shortages
  const sh = (await call('GET', '/trims/shortages?days=90')).j; assert.ok(sh.rows.length > 0); for (const x of sh.rows) { assert.ok(x.short > 0 && Math.abs(x.short - Math.max(0, x.required - x.onHand - x.onOrder)) < 0.01); }
  assert.ok((await call('GET', '/trims/shortages?days=1')).j.rows.length <= sh.rows.length);
  console.log('7 shortages: ' + sh.rows.length + ' rows within 90 days, each short = required - on hand - on order');
  console.log('ALL PASSED');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
