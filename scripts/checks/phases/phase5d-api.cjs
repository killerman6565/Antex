const assert = require('node:assert/strict'); const { execSync } = require('node:child_process');
const B = 'http://localhost:8091/api'; const DB = process.env.DB || 'bma5k';
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
const sql = (q) => execSync(`su postgres -c "psql ${DB} -tAc \\"${q}\\""`).toString().trim();
const ledgerSum = async (rollId) => (await call('GET', '/stock/ledger?rollId=' + encodeURIComponent(rollId) + '&limit=500')).j.rows.reduce((a, r) => a + r.qty, 0);
const roll = async (id) => (await call('GET', '/rolls/' + id)).j;
(async () => {
  let r;
  const reasons = async (k) => (await call('GET', '/reasons?kind=' + k)).j.reasons; const ret = await reasons('return'), adj = await reasons('adjustment'); const rid = (l, c) => l.find(x => x.code === c).id;
  assert.ok(ret.length >= 5 && adj.length >= 6);
  const rolls = (await call('GET', '/rolls')).j.filter(x => x.remain > 60 && !/-REM|-Q\d/.test(x.rollId)); assert.ok(rolls.length >= 10);
  const vendor = (await call('GET', '/purchasing/vendors')).j.find(v => v.kind === 'fabric');
  // 1. RTV
  const A = rolls[6], A0 = A.remain;
  assert.equal((await call('POST', '/stock/rtvs', { reasonId: rid(ret, 'FAULTY'), lines: [{ rollId: A.rollId, qty: 5 }] })).s, 400, 'vendor');
  assert.equal((await call('POST', '/stock/rtvs', { vendorId: vendor.id, lines: [{ rollId: A.rollId, qty: 5 }] })).s, 400, 'reason');
  assert.equal((await call('POST', '/stock/rtvs', { vendorId: vendor.id, reasonId: rid(ret, 'OTHER'), lines: [{ rollId: A.rollId, qty: 5 }] })).s, 400, 'other needs a note');
  assert.equal((await call('POST', '/stock/rtvs', { vendorId: vendor.id, reasonId: rid(ret, 'FAULTY'), lines: [] })).s, 400);
  assert.equal((await call('POST', '/stock/rtvs', { vendorId: vendor.id, reasonId: rid(ret, 'FAULTY'), lines: [{ rollId: A.rollId, qty: A0 + 1 }] })).s, 400, 'more than on hand');
  assert.equal((await call('POST', '/stock/rtvs', { vendorId: vendor.id, reasonId: rid(ret, 'FAULTY'), lines: [{ rollId: 'NO-SUCH', qty: 1 }] })).s, 404);
  r = await call('POST', '/stock/rtvs', { vendorId: vendor.id, reasonId: rid(ret, 'FAULTY'), note: 'Test return', lines: [{ rollId: A.rollId, qty: 20 }], by: 'Tester' }); assert.equal(r.s, 201); const rtv = r.j; assert.match(rtv.rtvNo, /^RTV-\d{5}$/); assert.equal(rtv.status, 'draft');
  assert.equal((await roll(A.rollId)).remain, A0, 'a draft takes nothing off stock');
  assert.equal((await call('POST', '/stock/rtvs/' + rtv.id + '/credit', { amount: 10 })).s, 400, 'credit before send');
  assert.equal((await call('POST', '/stock/rtvs/' + rtv.id + '/send', {})).s, 200); assert.equal((await roll(A.rollId)).remain, A0 - 20); assert.ok(Math.abs(await ledgerSum(A.rollId) - (A0 - 20)) < 0.01);
  const led = (await call('GET', '/stock/ledger?docType=RTV&docId=' + rtv.rtvNo)).j.rows; assert.equal(led.length, 1); assert.equal(led[0].qty, -20); assert.equal(led[0].kind, 'RTV');
  assert.equal((await call('POST', '/stock/rtvs/' + rtv.id + '/send', {})).s, 400, 'send twice'); assert.equal((await call('DELETE', '/stock/rtvs/' + rtv.id)).s, 400, 'cannot delete a sent return');
  assert.equal((await call('POST', '/stock/rtvs/' + rtv.id + '/credit', { amount: -1 })).s, 400); assert.equal((await call('POST', '/stock/rtvs/' + rtv.id + '/credit', { amount: 960, ref: 'CN-1' })).s, 200); assert.equal((await call('GET', '/stock/rtvs/' + rtv.id)).j.status, 'credited'); assert.equal((await call('POST', '/stock/rtvs/' + rtv.id + '/close')).s, 200);
  // a lot, and delete of a draft
  const lot = (await call('GET', '/stock/lots')).j.find(l => l.balance > 100 && l.warehouseId === 'TRIM'); r = await call('POST', '/stock/rtvs', { vendorId: vendor.id, reasonId: rid(ret, 'WRONG_ITEM'), lines: [{ lotId: lot.id, qty: 30 }] }); assert.equal(r.s, 201); await call('POST', '/stock/rtvs/' + r.j.id + '/send', {}); const lot2 = (await call('GET', '/stock/lots')).j.find(l => l.id === lot.id); assert.equal(lot2.balance, lot.balance - 30);
  r = await call('POST', '/stock/rtvs', { vendorId: vendor.id, reasonId: rid(ret, 'FAULTY'), lines: [{ rollId: rolls[7].rollId, qty: 1 }] }); assert.equal((await call('DELETE', '/stock/rtvs/' + r.j.id)).s, 200);
  console.log('1 RTV: vendor, reason, "other" without a note, no lines, more than on hand, unknown roll refused; a draft takes nothing off stock; sending posts RTV -20 and the roll still equals its ledger; second send, credit before send and delete after send refused; credited and closed; a trim lot returned (-30); a draft deleted');
  // 2. adjustments
  const B1 = rolls[8], B0 = B1.remain;
  assert.equal((await call('POST', '/stock/adjustments', { kind: 'weird', reasonId: rid(adj, 'DAMAGED'), lines: [{ rollId: B1.rollId, counted: 1 }] })).s, 400); assert.equal((await call('POST', '/stock/adjustments', { kind: 'units', lines: [{ rollId: B1.rollId, counted: 1 }] })).s, 400, 'reason');
  assert.equal((await call('POST', '/stock/adjustments', { kind: 'units', reasonId: rid(adj, 'OTHER'), lines: [{ rollId: B1.rollId, counted: 1 }] })).s, 400, 'other needs a note'); assert.equal((await call('POST', '/stock/adjustments', { kind: 'units', reasonId: rid(adj, 'DAMAGED'), lines: [{ rollId: B1.rollId, counted: -1 }] })).s, 400);
  r = await call('POST', '/stock/adjustments', { kind: 'units', reasonId: rid(adj, 'DAMAGED'), note: 'Test damage', lines: [{ rollId: B1.rollId, counted: B0 - 6 }], by: 'Tester' }); assert.equal(r.s, 201); const ad = r.j; assert.equal(ad.lines[0].diff, -6); assert.equal(ad.lines[0].system, B0); assert.equal((await roll(B1.rollId)).remain, B0, 'nothing moves before approval');
  assert.equal((await call('POST', '/stock/adjustments/' + ad.id + '/approve', { by: 'Approver' })).s, 200); assert.equal((await roll(B1.rollId)).remain, B0 - 6); assert.ok(Math.abs(await ledgerSum(B1.rollId) - (B0 - 6)) < 0.01);
  const al = (await call('GET', '/stock/ledger?docType=ADJ&docId=' + ad.adjNo)).j.rows; assert.equal(al.length, 1); assert.equal(al[0].qty, -6); assert.equal(al[0].kind, 'ADJ_UNITS'); assert.equal((await call('GET', '/stock/adjustments/' + ad.id)).j.approvedBy, 'Approver');
  assert.equal((await call('POST', '/stock/adjustments/' + ad.id + '/approve', {})).s, 400, 'approve twice'); assert.equal((await call('POST', '/stock/adjustments/' + ad.id + '/reject', {})).s, 400);
  // moved since
  const C = rolls[9], C0 = C.remain; r = await call('POST', '/stock/adjustments', { kind: 'units', reasonId: rid(adj, 'FOUND'), lines: [{ rollId: C.rollId, counted: C0 + 4 }] }); const ad2 = r.j;
  await call('POST', '/rolls/' + C.rollId + '/issue', { qty: 2, operator: 'T', cutOrder: 'X' }); r = await call('POST', '/stock/adjustments/' + ad2.id + '/approve', {}); assert.equal(r.s, 400); assert.match(r.j.error, /moved since/);
  assert.equal((await call('POST', '/stock/adjustments/' + ad2.id + '/reject', { by: 'R' })).s, 200); assert.equal((await call('GET', '/stock/adjustments/' + ad2.id)).j.status, 'rejected');
  r = await call('POST', '/stock/adjustments', { kind: 'units', reasonId: rid(adj, 'FOUND'), lines: [{ rollId: C.rollId, counted: C0 }] }); assert.equal((await call('DELETE', '/stock/adjustments/' + r.j.id)).s, 200);
  // stock take sheet and adjustment
  const sheet = (await call('GET', '/stock/stocktake-sheet?warehouse=MAIN')).j; assert.ok(sheet.rolls.length >= 10 && sheet.lots.length >= 1);
  const D = rolls[10], E = rolls[11]; const Dc = (await roll(D.rollId)).remain, Ec = (await roll(E.rollId)).remain;
  assert.equal((await call('POST', '/stock/adjustments/stocktake', { lines: [{ rollId: D.rollId, counted: Dc }, { rollId: E.rollId, counted: Ec }] })).s, 400, 'every count matches');
  r = await call('POST', '/stock/adjustments/stocktake', { note: 'Count', lines: [{ rollId: D.rollId, counted: Dc - 1.5 }, { rollId: E.rollId, counted: Ec }] }); assert.equal(r.s, 201); assert.equal(r.j.lines.length, 1, 'only the difference becomes a line'); assert.equal(r.j.kind, 'stocktake'); assert.equal(r.j.reason, 'Stock take difference');
  await call('POST', '/stock/adjustments/' + r.j.id + '/approve', {}); assert.equal((await roll(D.rollId)).remain, Dc - 1.5);
  // cost
  const item = (await call('GET', '/stock/items?kind=fabric')).j.find(i => i.onHand > 100); const v0 = (await call('GET', '/stock/valuation')).j; const row0 = v0.rows.find(x => x.itemId === item.id);
  assert.equal((await call('POST', '/stock/adjustments', { kind: 'cost', reasonId: rid(adj, 'REVALUE'), lines: [{ itemId: item.id, newUnitCost: -5 }] })).s, 400);
  r = await call('POST', '/stock/adjustments', { kind: 'cost', reasonId: rid(adj, 'REVALUE'), note: 'Price list', lines: [{ itemId: item.id, newUnitCost: 77 }] }); assert.equal(r.s, 201); assert.equal((await call('GET', '/stock/valuation')).j.rows.find(x => x.itemId === item.id).avgCost, row0.avgCost, 'valuation unchanged before approval');
  await call('POST', '/stock/adjustments/' + r.j.id + '/approve', {}); const v1 = (await call('GET', '/stock/valuation')).j; const row1 = v1.rows.find(x => x.itemId === item.id); assert.equal(row1.avgCost, 77); assert.equal(row1.costSource, 'cost adjustment'); assert.ok(Math.abs(row1.value - row1.onHand * 77) < 0.05); assert.equal((await call('GET', '/stock/items/' + item.id)).j.stdCost, 77);
  console.log('2 adjustments: bad kind, no reason, "other" without a note, negative count refused; nothing moves until approved; approval posts ADJ_UNITS -6 and keeps the roll equal to its ledger; approve twice refused; an adjustment on a roll that moved since is refused and can be rejected; drafts deleted; the count sheet lists ' + sheet.rolls.length + ' rolls; a count makes lines only for differences; a revaluation changes the average cost to 77 only on approval');
  // 3. transfers
  const F = rolls[12]; const F0 = (await roll(F.rollId)).remain;
  assert.equal((await call('POST', '/stock/transfers', { from: 'MAIN', to: 'MAIN', lines: [{ rollId: F.rollId }] })).s, 400); assert.equal((await call('POST', '/stock/transfers', { from: 'MAIN', to: 'NOWHERE', lines: [{ rollId: F.rollId }] })).s, 400); assert.equal((await call('POST', '/stock/transfers', { from: 'TRIM', to: 'MAIN', lines: [{ rollId: F.rollId }] })).s, 400, 'roll is in MAIN, not TRIM');
  r = await call('POST', '/stock/transfers', { from: 'MAIN', to: 'QUAR', note: 'Held for the supplier', lines: [{ rollId: F.rollId }], by: 'Tester' }); assert.equal(r.s, 201); assert.match(r.j.trfNo, /^TRF-\d{5}$/);
  const tl = (await call('GET', '/stock/ledger?docType=TRF&docId=' + r.j.trfNo)).j.rows; assert.equal(tl.length, 2); assert.deepEqual(tl.map(x => x.kind).sort(), ['TRANSFER_IN', 'TRANSFER_OUT']); assert.ok(Math.abs(tl[0].qty + tl[1].qty) < 0.001); assert.ok(Math.abs(await ledgerSum(F.rollId) - F0) < 0.01, 'a transfer does not change the balance');
  assert.equal(sql(`select warehouse_id from rolls where roll_id='${F.rollId}'`), 'QUAR'); const iq = (await call('GET', '/stock/valuation')).j.rows.find(x => x.name === F.type); assert.ok(iq && iq.inQuarantine >= F0, 'now counted in quarantine');
  assert.equal((await call('POST', '/stock/transfers', { from: 'MAIN', to: 'TRIM', lines: [{ rollId: F.rollId }] })).s, 400, 'it is in QUAR now');
  const tlot = (await call('GET', '/stock/lots')).j.find(l => l.balance > 100 && l.warehouseId === 'TRIM'); r = await call('POST', '/stock/transfers', { from: 'TRIM', to: 'MAIN', lines: [{ lotId: tlot.id, qty: 40 }] }); assert.equal(r.s, 201);
  const lots = (await call('GET', '/stock/lots')).j; const oldLot = lots.find(l => l.id === tlot.id), newLot = lots.find(l => l.itemId === tlot.itemId && l.warehouseId === 'MAIN' && l.id !== tlot.id && l.balance === 40); assert.equal(oldLot.balance, tlot.balance - 40); assert.ok(newLot && newLot.barcode !== tlot.barcode, 'a part-lot move makes a new lot with its own label');
  r = await call('POST', '/stock/transfers', { from: 'MAIN', to: 'TRIM', lines: [{ lotId: newLot.id }] }); assert.equal(r.s, 201); assert.equal((await call('GET', '/stock/lots')).j.find(l => l.id === newLot.id).warehouseId, 'TRIM', 'a whole-lot move changes its warehouse');
  assert.equal((await call('POST', '/stock/transfers', { from: 'TRIM', to: 'MAIN', lines: [{ lotId: newLot.id, qty: 99999 }] })).s, 400);
  console.log('3 transfers: same warehouse, unknown warehouse and a roll in another warehouse refused; a roll moved to quarantine posts TRANSFER_OUT and TRANSFER_IN that cancel, its balance is unchanged and it is counted as quarantine in the valuation; part of a trim lot moves to a new lot with its own label; a whole lot changes warehouse; too many refused');
  // 4. sales
  const G = rolls[13], G0 = (await roll(G.rollId)).remain;
  assert.equal((await call('POST', '/stock/sales', { lines: [{ rollId: G.rollId, qty: 5, unitPrice: 10 }] })).s, 400, 'customer'); assert.equal((await call('POST', '/stock/sales', { customerName: 'Test Buyer', lines: [{ rollId: G.rollId, qty: 5 }] })).s, 400, 'price');
  assert.equal((await call('POST', '/stock/sales', { customerName: 'Test Buyer', lines: [{ rollId: G.rollId, qty: G0 + 1, unitPrice: 10 }] })).s, 400, 'more than on hand'); assert.equal((await call('POST', '/stock/sales', { customerName: 'Test Buyer', lines: [{ rollId: G.rollId, qty: 1, unitPrice: 10 }, { rollId: G.rollId, qty: 1, unitPrice: 10 }] })).s, 400, 'twice');
  r = await call('POST', '/stock/sales', { customerName: 'Test Buyer', note: 'Remnant', lines: [{ rollId: G.rollId, qty: 12, unitPrice: 20 }], by: 'Tester' }); assert.equal(r.s, 201); assert.equal(r.j.total, 276); const sale = (await call('GET', '/stock/sales/' + r.j.id)).j; assert.equal(sale.goods, 240); assert.equal(sale.vat, 36); assert.equal(sale.total, 276);
  assert.equal((await roll(G.rollId)).remain, G0 - 12); assert.ok(Math.abs(await ledgerSum(G.rollId) - (G0 - 12)) < 0.01); const sl = (await call('GET', '/stock/ledger?docType=MS&docId=' + sale.saleNo)).j.rows; assert.equal(sl[0].kind, 'SALE'); assert.equal(sl[0].qty, -12);
  console.log('4 sales: customer, price, more than on hand and the same roll twice refused; 12 m at R20 = R240 + VAT R36 = R276, the roll and ledger both drop by 12 (SALE)');
  // 5. reconciliation
  let rec = (await call('GET', '/stock/reconciliation')).j; assert.equal(rec.differences.length, 0, 'every roll matches after all of the above: ' + JSON.stringify(rec.differences.slice(0, 2))); assert.equal(rec.matched, rec.rollsChecked);
  const H = rolls[14]; sql(`update rolls set remain = remain + 3 where roll_id='${H.rollId}'`); rec = (await call('GET', '/stock/reconciliation')).j; assert.equal(rec.differences.length, 1); assert.equal(rec.differences[0].rollId, H.rollId); assert.equal(rec.differences[0].difference, 3);
  assert.equal((await call('POST', '/stock/reconciliation/correct', { rollId: H.rollId })).s, 400, 'a note is needed'); assert.equal((await call('POST', '/stock/reconciliation/correct', { rollId: H.rollId, note: 'Test: balance changed by hand' })).s, 200); rec = (await call('GET', '/stock/reconciliation')).j; assert.equal(rec.differences.length, 0);
  assert.equal((await call('POST', '/stock/reconciliation/correct', { rollId: H.rollId, note: 'again' })).s, 400, 'already matches');
  console.log('5 reconciliation: ' + rec.rollsChecked + ' of ' + rec.rollsChecked + ' rolls match after every operation above; a roll changed by hand (+3) is reported with the difference, a correction needs a note and brings the ledger to the roll, a second correction is refused');
  console.log('ALL PASSED');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
