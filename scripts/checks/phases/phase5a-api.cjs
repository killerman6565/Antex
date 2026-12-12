const assert = require('node:assert/strict');
const B = 'http://localhost:8091/api';
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
const day = (n) => new Date(Date.now() + 2 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const ledgerSum = async (rollId) => (await call('GET', '/stock/ledger?rollId=' + encodeURIComponent(rollId) + '&limit=500')).j.rows.reduce((a, r) => a + r.qty, 0);
(async () => {
  let r;
  // 1. every roll's ledger equals its balance
  const rolls = (await call('GET', '/rolls')).j; assert.ok(rolls.length > 30);
  let bad = [];
  for (const x of rolls) { const s = await ledgerSum(x.rollId); if (Math.abs(s - x.remain) > 0.01) bad.push(x.rollId + ' ' + s + ' vs ' + x.remain); }
  assert.deepEqual(bad, [], 'ledger vs roll balances: ' + bad.slice(0, 3).join('; '));
  console.log('1 ledger equals the balance of all ' + rolls.length + ' rolls');
  // 2. movements post: issue, return, stocktake, remnant
  const roll = rolls.find(x => x.remain > 60 && !/-Q\d|REM/.test(x.rollId)); const id = roll.rollId;
  assert.equal((await call('POST', '/rolls/' + id + '/issue', { qty: 10, operator: 'Test', cutOrder: 'T1' })).s, 200); assert.ok(Math.abs(await ledgerSum(id) - (roll.remain - 10)) < 0.01);
  const rows = (await call('GET', '/stock/ledger?rollId=' + id + '&limit=5')).j.rows; assert.equal(rows[0].kind, 'ISSUE'); assert.equal(rows[0].qty, -10);
  assert.equal((await call('POST', '/rolls/' + id + '/return', { qty: 4, operator: 'Test', reason: 'Return' })).s, 200); assert.ok(Math.abs(await ledgerSum(id) - (roll.remain - 6)) < 0.01);
  assert.equal((await call('PATCH', '/rolls/' + id + '/stocktake', { actual: roll.remain - 8, operator: 'Test' })).s, 200); assert.ok(Math.abs(await ledgerSum(id) - (roll.remain - 8)) < 0.01);
  const st = (await call('GET', '/stock/ledger?rollId=' + id + '&limit=1')).j.rows[0]; assert.equal(st.kind, 'STOCKTAKE'); assert.ok(Math.abs(st.qty + 2) < 0.01, 'stocktake delta ' + st.qty);
  const rem = await call('POST', '/rolls/' + id + '/remnant', { len: 5, operator: 'Test' }); assert.equal(rem.s, 201);
  assert.ok(Math.abs(await ledgerSum(id) - (roll.remain - 13)) < 0.01, 'source after remnant'); assert.ok(Math.abs(await ledgerSum(rem.j.rollId) - 5) < 0.01);
  console.log('2 issue, return, stocktake and remnant each post to the ledger and every roll still equals its ledger (' + id + ')');
  // 3. items
  const items = (await call('GET', '/stock/items')).j; assert.ok(items.some(i => i.kind === 'fabric') && items.some(i => i.kind === 'trim'));
  assert.equal((await call('POST', '/stock/items', { name: 'X' })).s, 400); // no code
  assert.equal((await call('POST', '/stock/items', { code: 'T-TEST1', name: 'Test button', kind: 'weird' })).s, 400);
  r = await call('POST', '/stock/items', { code: 'T-TEST' + String(Date.now()).slice(-5), name: 'Test button ' + Date.now(), kind: 'trim', uom: 'each', stdCost: 0.85, minLevel: 100 }); assert.equal(r.s, 201); const itemId = r.j.id;
  assert.equal((await call('POST', '/stock/items', { code: r.j.code, name: 'Other', kind: 'trim' })).s, 400, 'duplicate code');
  assert.equal((await call('PUT', '/stock/items/' + itemId, { stdCost: -1 })).s, 400);
  assert.equal((await call('PUT', '/stock/items/' + itemId, { stdCost: 0.9 })).j.stdCost, 0.9);
  console.log('3 items: created, duplicate code, bad kind, negative cost refused, edited');
  // 4. a PO through its life
  const vendors = (await call('GET', '/purchasing/vendors')).j; const fv = vendors.find(v => v.kind === 'fabric');
  const T = 'Test cloth ' + String(Date.now()).slice(-5);
  assert.equal((await call('POST', '/purchasing/pos', { vendorId: fv.id, lines: [] })).s, 400, 'no lines');
  assert.equal((await call('POST', '/purchasing/pos', { lines: [{ description: T, qtyOrdered: 5, unitPrice: 1 }] })).s, 400, 'no vendor');
  assert.equal((await call('POST', '/purchasing/pos', { vendorId: fv.id, lines: [{ description: T, qtyOrdered: 0, unitPrice: 1 }] })).s, 400, 'zero qty');
  assert.equal((await call('POST', '/purchasing/pos', { vendorId: fv.id, due: 'soon', lines: [{ description: T, qtyOrdered: 5, unitPrice: 1 }] })).s, 400, 'bad date');
  r = await call('POST', '/purchasing/pos', { vendorId: fv.id, due: day(10), terms: '30 days', lines: [{ description: T, itemKind: 'fabric', qtyOrdered: 100, uom: 'm', unitPrice: 50, landedExtraPerUnit: 2.5 }, { itemCode: 'T-TESTZIP', itemKind: 'trim', description: 'Test zip', qtyOrdered: 200, uom: 'each', unitPrice: 3 }] });
  assert.equal(r.s, 201); const po = r.j; assert.match(po.poNo, /^PO-\d{5}$/); assert.equal(po.status, 'not_approved');
  assert.deepEqual(po.totals, { goods: 5600, landed: 250, vat: 877.5, total: 6727.5, received: 0 });
  assert.equal((await call('POST', '/purchasing/pos/' + po.id + '/issue')).s, 400, 'issue before approval');
  assert.equal((await call('POST', '/purchasing/pos/' + po.id + '/receive', { lines: [{ lineId: po.lines[0].id, qty: 5 }] })).s, 400, 'receive before issue');
  r = await call('PUT', '/purchasing/pos/' + po.id, { notes: 'edited', lines: [{ id: po.lines[0].id, description: T, qtyOrdered: 100, uom: 'm', unitPrice: 50, landedExtraPerUnit: 2.5 }, { id: po.lines[1].id, description: 'Test zip', itemCode: 'T-TESTZIP', itemKind: 'trim', qtyOrdered: 200, uom: 'each', unitPrice: 3 }] });
  assert.equal(r.s, 200); assert.equal(r.j.revision, 0, 'free edit before issue is not a revision');
  assert.equal((await call('POST', '/purchasing/pos/' + po.id + '/approve', { by: 'Test Approver' })).s, 200); assert.equal((await call('POST', '/purchasing/pos/' + po.id + '/approve')).s, 400, 'approve twice');
  assert.equal((await call('POST', '/purchasing/pos/' + po.id + '/issue')).s, 200);
  r = await call('PUT', '/purchasing/pos/' + po.id, { due: day(14), revisionReason: 'Vendor asked for more time' }); assert.equal(r.s, 200); assert.equal(r.j.revision, 1);
  const full = (await call('GET', '/purchasing/pos/' + po.id)).j; assert.equal(full.revisions.length, 1); assert.equal(full.revisions[0].reason, 'Vendor asked for more time'); assert.equal(full.status, 'issued');
  assert.equal((await call('DELETE', '/purchasing/pos/' + po.id)).s, 400, 'cannot delete an issued PO');
  const fabLine = full.lines.find(l => l.itemKind === 'fabric'), zipLine = full.lines.find(l => l.itemKind === 'trim');
  assert.equal((await call('POST', '/purchasing/pos/' + po.id + '/receive', { lines: [{ lineId: fabLine.id, qty: 111 }] })).s, 400, 'more than 10% over');
  assert.equal((await call('POST', '/purchasing/pos/' + po.id + '/receive', { lines: [{ lineId: 99999999, qty: 1 }] })).s, 400, 'line not on the PO');
  r = await call('POST', '/purchasing/pos/' + po.id + '/receive', { dn: 'DN-T1', receivedBy: 'Tester', lines: [{ lineId: fabLine.id, qty: 60, rolls: 2, lot: 'LOT-T1' }, { lineId: zipLine.id, qty: 200, lot: 'ZB1' }] });
  assert.equal(r.s, 201, JSON.stringify(r.j)); assert.match(r.j.grvNo, /^GRV-\d{5}$/); assert.equal(r.j.status, 'part_received');
  assert.equal(r.j.received.find(x => x.rolls).rolls.length, 2); const rollIds = r.j.received.find(x => x.rolls).rolls; const lot = r.j.received.find(x => x.barcode);
  let g = (await call('GET', '/purchasing/pos/' + po.id)).j; assert.equal(g.lines.find(l => l.itemKind === 'fabric').qtyReceived, 60); assert.equal(g.status, 'part_received'); assert.equal(g.receipts.length, 1, 'one GRV, one receiving record');
  const led = (await call('GET', '/stock/ledger?docType=GRV&docId=' + r.j.grvNo)).j.rows; assert.equal(led.length, 3, 'two rolls and one lot');
  const fabTxn = led.find(x => x.rollId === rollIds[0]); assert.equal(fabTxn.unitCost, 52.5); assert.equal(fabTxn.kind, 'GRV_IN'); assert.ok(Math.abs(fabTxn.value - fabTxn.qty * 52.5) < 0.01);
  for (const rid of rollIds) assert.ok(Math.abs(await ledgerSum(rid) - (await call('GET', '/rolls/' + rid)).j.remain) < 0.01);
  r = await call('POST', '/purchasing/pos/' + po.id + '/receive', { dn: 'DN-T2', receivedBy: 'Tester', lines: [{ lineId: fabLine.id, qty: 40, lot: 'LOT-T1' }] }); assert.equal(r.s, 201); assert.equal(r.j.status, 'received');
  assert.equal((await call('PUT', '/purchasing/pos/' + po.id, { notes: 'late edit' })).s, 400, 'received PO cannot be edited');
  assert.equal((await call('POST', '/purchasing/pos/' + po.id + '/cancel')).s, 400, 'cannot cancel after receipt');
  assert.equal((await call('POST', '/purchasing/pos/' + po.id + '/close')).s, 200);
  const lots = (await call('GET', '/stock/lots')).j; const L = lots.find(x => x.barcode === lot.barcode); assert.equal(L.balance, 200); assert.equal(L.unitCost, 3);
  console.log('4 PO life: validation, totals with VAT, approve before issue, revision after issue, over-receipt refused, GRV with ledger rows at price + landed, lot with barcode, closed');
  // 5. valuation
  const v = (await call('GET', '/stock/valuation')).j; assert.ok(v.total > 0); const it = v.rows.find(x => x.name === T); assert.equal(it.onHand, 100); assert.equal(it.avgCost, 52.5); assert.equal(it.value, 5250);
  assert.ok(Math.abs(Object.values(v.byKind).reduce((a, b) => a + b, 0) - v.total) < 0.05);
  console.log('5 valuation: weighted average cost 52.50 x 100 m = 5 250.00; kinds add up to the total ' + v.total);
  // 6. cancel and delete
  r = await call('POST', '/purchasing/pos', { vendorId: fv.id, lines: [{ description: T, qtyOrdered: 5, unitPrice: 9 }] }); const p2 = r.j;
  assert.equal((await call('POST', '/purchasing/pos/' + p2.id + '/cancel', { reason: 'Ordered twice' })).s, 200); assert.equal((await call('GET', '/purchasing/pos/' + p2.id)).j.status, 'cancelled');
  r = await call('POST', '/purchasing/pos', { vendorId: fv.id, lines: [{ description: T, qtyOrdered: 5, unitPrice: 9 }] }); assert.equal((await call('DELETE', '/purchasing/pos/' + r.j.id)).s, 200); assert.equal((await call('GET', '/purchasing/pos/' + r.j.id)).s, 404);
  console.log('6 cancel with a reason, delete while not approved');
  // 7. requirements, job steps
  const reqs = (await call('GET', '/purchasing/requirements')).j; assert.ok(reqs.jobs.length >= 5);
  const jb = reqs.jobs.find(j => j.shortLines > 0) || reqs.jobs[0]; const rq = (await call('GET', '/purchasing/requirements?orderId=' + jb.orderId)).j; assert.ok(rq.lines.length >= 2);
  const l0 = rq.lines[0]; assert.ok(l0.required > 0 && 'onHand' in l0 && 'onOrder' in l0); assert.equal(l0.short, Math.max(0, Math.round((l0.required - l0.onHand - l0.onOrder) * 1000) / 1000));
  assert.equal((await call('GET', '/purchasing/requirements?orderId=99999')).s, 404);
  assert.equal((await call('POST', '/purchasing/requirements/raise-po', { orderId: jb.orderId, vendorId: fv.id, lines: [] })).s, 400);
  const withFabric = rq.lines.find(l => l.kind === 'fabric'); const mixed = rq.lines.filter(l => l.kind === 'trim');
  if (withFabric && mixed.length) assert.equal((await call('POST', '/purchasing/requirements/raise-po', { orderId: jb.orderId, vendorId: fv.id, lines: [{ key: withFabric.key, qty: 5 }, { key: mixed[0].key, qty: 5 }] })).s, 400, 'fabric and trims on separate POs');
  r = await call('POST', '/purchasing/requirements/raise-po', { orderId: jb.orderId, vendorId: fv.id, lines: [{ key: l0.key, qty: 10, unitPrice: 12 }] }); assert.equal(r.s, 201); assert.equal(r.j.orderId, jb.orderId);
  const after = (await call('GET', '/purchasing/requirements?orderId=' + jb.orderId)).j.lines.find(l => l.key === l0.key);
  console.log('7 requirements: ' + reqs.jobs.length + ' jobs; BOM x units against stock and orders; raising a PO from a line (on order ' + l0.onOrder + ' -> still ' + after.onOrder + ' until issued)');
  // 8. ASN and gate receipt
  r = await call('POST', '/purchasing/pos', { vendorId: fv.id, due: day(5), lines: [{ description: T, itemKind: 'fabric', qtyOrdered: 120, uom: 'm', unitPrice: 40 }] }); const p3 = r.j;
  assert.equal((await call('POST', '/purchasing/pos/' + p3.id + '/asn', { eta: day(3) })).s, 400, 'ASN before issue');
  await call('POST', '/purchasing/pos/' + p3.id + '/approve', {}); await call('POST', '/purchasing/pos/' + p3.id + '/issue', {});
  assert.equal((await call('POST', '/purchasing/pos/' + p3.id + '/asn', { eta: 'tomorrow' })).s, 400);
  r = await call('POST', '/purchasing/pos/' + p3.id + '/asn', { eta: day(3), etd: day(-10), vessel: 'MSC Test', bay: 'Bay 1' }); assert.equal(r.s, 201); const asn = r.j;
  const asns = (await call('GET', '/purchasing/asns')).j; assert.ok(asns.find(a => a.ref === asn.ref && a.po === p3.poNo && a.vessel === 'MSC Test' && a.bay === 'Bay 1'));
  const dl = (await call('GET', '/deliveries')).j.find(d => d.ref === asn.ref); assert.equal(dl.status, 'EXPECTED'); assert.equal(dl.rolls[0].metres, 120);
  r = await call('POST', '/deliveries/' + dl.id + '/receive', { receivedBy: 'Gate Tester', guardSignature: 'x', managerSignature: 'y', items: [{ idx: 1, arrived: true, actualMetres: 118, storageLoc: 'A1' }] });
  assert.equal(r.s, 200, JSON.stringify(r.j));
  g = (await call('GET', '/purchasing/pos/' + p3.id)).j; assert.equal(g.lines[0].qtyReceived, 118); assert.equal(g.status, 'part_received'); assert.equal(g.receipts.length, 1);
  const tagged = (await call('GET', '/rolls?search=' + encodeURIComponent(T))).j; assert.ok(tagged.length >= 1);
  const gl = (await call('GET', '/stock/ledger?docType=GRV&docId=' + dl.ref)).j.rows; assert.ok(gl.length >= 1 && gl[0].unitCost === 40, 'gate rolls tagged on the ledger at the PO price');
  console.log('8 ASN booked from an issued PO (bay, vessel), shows in the ASN list; received at the gate through the stores screen: PO line 118 of 120, rolls tagged, ledger at 40.00');
  // 9. job steps
  const ord = (await call('GET', '/om/orders')).j; let tick = null;
  for (const o of ord) { const s = (await call('GET', '/om/jobs/' + o.id + '/summary')).j; if (s && s.fabric && s.fabric.received === true && s.fabric.readyBy !== undefined) { tick = o; break; } }
  const pos = (await call('GET', '/purchasing/pos?status=received')).j; assert.ok(pos.length >= 3);
  console.log('9 received POs: ' + pos.length + (tick ? '; job ' + tick.orderNo + ' shows fabric received' : ''));
  // 10. scorecard, vendors, lists
  const sc = (await call('GET', '/purchasing/scorecard')).j; assert.ok(sc.length >= 2 && sc.every(x => 'onTimePct' in x && 'quantityAccuracyPct' in x));
  assert.equal((await call('POST', '/purchasing/vendors', {})).s, 400);
  const lst = (await call('GET', '/purchasing/pos?status=issued&q=PO-')).j; assert.ok(lst.length > 3 && lst.every(x => x.status === 'issued'));
  assert.ok((await call('GET', '/purchasing/pos?kind=product')).j.every(x => x.kind === 'product' && /^PPO-/.test(x.poNo)));
  console.log('10 scorecard (' + sc.length + ' vendors), vendor validation, list filters, PPO numbering');
  console.log('ALL PASSED');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
