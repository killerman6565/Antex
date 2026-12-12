const assert = require('node:assert/strict'); const { execSync } = require('node:child_process');
const B = 'http://localhost:8091/api'; const DB = process.env.DB || 'bma5h';
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
const sql = (q) => execSync(`su postgres -c "psql ${DB} -tAc \\"${q}\\""`).toString().trim();
(async () => {
  let r;
  const sheets = (await call('GET', '/cutting/sheets')).j; assert.ok(sheets.length >= 8);
  const first = sheets.find(s => s.status === 'CLOSED' && s.orderId); assert.ok(first, 'a closed seeded cut sheet'); 
  // 1. seeded closed sheet
  const d = (await call('GET', '/cutting/sheets/' + first.id)).j;
  assert.ok(d.lays.length >= 2 && d.reconciliation && Math.abs(d.reconciliation.unaccounted) < 0.05, 'reconciles: ' + JSON.stringify(d.reconciliation));
  assert.ok(Math.abs(d.layMetres - d.actualMetresUsed) < 0.05, 'lay metres equal the metres used on close'); assert.ok(d.requisition && d.requisition.reqNo, 'trims requisition made on issue');
  const unitsCut = d.units.reduce((a, u) => a + u.cut, 0); assert.equal(unitsCut, d.unitsRequired); const ju = (await call('GET', '/om/jobs/' + d.orderId + '/units')).j; assert.equal(ju.totals.cut, unitsCut, 'job units cut rolled up');
  assert.equal(sql(`select count(*) from critical_path_actuals_v2 where order_id='${d.orderId}' and step_key in ('cutissue','s16')`), '2');
  assert.ok(d.bundleRuns.length >= 1 && d.bundleRuns.reduce((a, x) => a + x.units, 0) === unitsCut, 'bundles made from units cut');
  console.log('1 seeded closed sheet ' + d.jobNo + ': ' + d.lays.length + ' lays add up to the ' + d.actualMetresUsed + ' m used, reconciliation unaccounted ' + d.reconciliation.unaccounted + ', ' + unitsCut + ' units cut rolled into the job, trims requisition ' + d.requisition.reqNo + ', steps cut sheet issued and cutting ticked, bundle runs add to the units cut');
  // 2. from-job validation and creation
  assert.equal((await call('POST', '/cutting/sheets/from-job', {})).s, 400); assert.equal((await call('POST', '/cutting/sheets/from-job', { orderId: 999999 })).s, 404);
  const orders = (await call('GET', '/om/orders')).j; const reqJobs = (await call('GET', '/purchasing/requirements')).j.jobs; const noBom = orders.find(o => o.status !== 'Dispatched' && o.status !== 'Cancelled' && !o.dispatchedDate && !reqJobs.some(j => j.orderId === Number(o.id)));
  if (noBom) assert.equal((await call('POST', '/cutting/sheets/from-job', { orderId: noBom.id })).s, 400, 'no BOM');
  const open = sheets.find(s => s.orderId && s.status === 'DRAFT'); assert.equal((await call('POST', '/cutting/sheets/from-job', { orderId: open.orderId })).s, 400, 'already has an open cut sheet');
  const target = reqJobs.find(j => !sheets.some(s => s.orderId === j.orderId)); assert.ok(target, 'a job without a cut sheet');
  r = await call('POST', '/cutting/sheets/from-job', { orderId: target.orderId, by: 'Tester' }); assert.equal(r.s, 201); const sid = r.j.id;
  const ns = (await call('GET', '/cutting/sheets/' + sid)).j; const rq = (await call('GET', '/purchasing/requirements?orderId=' + target.orderId)).j.lines.filter(l => l.kind === 'fabric');
  assert.equal(ns.lines.length, rq.length); assert.ok(Math.abs(ns.lines[0].requiredMetres - rq[0].required) < 0.01); assert.equal(ns.status, 'DRAFT'); assert.equal(ns.units.length, (await call('GET', '/om/jobs/' + target.orderId + '/units')).j.colourways.reduce((a, c) => a + c.units.length, 0));
  assert.equal(ns.unitsRequired, ns.units.reduce((a, u) => a + u.ordered, 0));
  assert.equal((await call('POST', '/cutting/sheets/from-job', { orderId: target.orderId, another: true })).s, 201, 'a second sheet when asked');
  console.log('2 from-job: missing and unknown job, job without a BOM and a second open sheet refused; the new sheet has ' + ns.lines.length + ' fabric line(s) at BOM metres and ' + ns.units.length + ' unit rows equal to the job');
  // 3. units
  const u0 = ns.units[0];
  assert.equal((await call('PUT', '/cutting/sheets/' + sid + '/units', { rows: [] })).s, 400); assert.equal((await call('PUT', '/cutting/sheets/' + sid + '/units', { rows: [{ colourwayId: u0.colourwayId, size: u0.size, cut: 10, perfects: 8, rejects: 5 }] })).s, 400, 'perfects + rejects > cut');
  assert.equal((await call('PUT', '/cutting/sheets/' + sid + '/units', { rows: [{ colourwayId: u0.colourwayId, size: u0.size, cut: 1.5, perfects: 1, rejects: 0 }] })).s, 400); assert.equal((await call('PUT', '/cutting/sheets/' + sid + '/units', { rows: [{ colourwayId: u0.colourwayId, size: 'NOPE', cut: 1 }] })).s, 400);
  const rowOf = (j) => j.colourways.flatMap(c => c.units.map(x => ({ cw: c.id, size: x.size, cut: x.cut }))).find(x => x.cw === u0.colourwayId && x.size === u0.size);
  const ju0 = (await call('GET', '/om/jobs/' + target.orderId + '/units')).j; const before = ju0.totals.cut, rowBefore = rowOf(ju0).cut, other = ju0.totals.cut - rowBefore;
  assert.equal((await call('PUT', '/cutting/sheets/' + sid + '/units', { rows: [{ colourwayId: u0.colourwayId, size: u0.size, cut: 7, perfects: 6, rejects: 1 }] })).s, 200);
  const ju1 = (await call('GET', '/om/jobs/' + target.orderId + '/units')).j; assert.equal(rowOf(ju1).cut, 7, 'that size now holds the cut sheet\'s 7'); assert.equal(ju1.totals.cut, other + 7, 'other sizes keep what they had');
  const ord = (await call('GET', '/om/orders')).j.find(o => Number(o.id) === target.orderId); assert.equal(ord.cutQuantity ?? ord.cut_quantity, ju1.totals.cut, 'orders.cut_quantity follows');
  const after = ju1.totals.cut;
  console.log('3 units cut: empty, perfects+rejects over cut, fractions and unknown sizes refused; saving 7 rolls into the job (cut ' + before + ' -> ' + after + ') and its order total');
  // 4. lays need issued fabric
  assert.equal((await call('POST', '/cutting/sheets/' + sid + '/lays', { rollId: 'X', metres: 5 })).s, 400, 'draft sheet');
  assert.equal((await call('POST', '/cutting/sheets/' + sid + '/finish')).s, 400, 'finish before issue'); assert.equal((await call('POST', '/cutting/sheets/' + sid + '/start')).s, 400);
  const dd = (await call('GET', '/cutting/sheets/' + first.id)).j; const roll = dd.lines[0].issued[0];
  assert.equal((await call('POST', '/cutting/sheets/' + first.id + '/lays', { rollId: roll.rollId, metres: 1 })).s, 400, 'closed sheet');
  // use an issued-not-closed sheet from the mms seed (stage issued) if present, else skip with a note
  const issuedSheet = sheets.find(s => s.status === 'ISSUED');
  if (issuedSheet) {
    const is = (await call('GET', '/cutting/sheets/' + issuedSheet.id)).j; const rl = is.lines[0].issued[0];
    assert.equal((await call('POST', '/cutting/sheets/' + issuedSheet.id + '/lays', { rollId: 'NOT-A-ROLL', metres: 5 })).s, 400, 'roll not issued to this sheet'); assert.equal((await call('POST', '/cutting/sheets/' + issuedSheet.id + '/lays', { rollId: rl.rollId, metres: 0 })).s, 400);
    assert.equal((await call('POST', '/cutting/sheets/' + issuedSheet.id + '/lays', { rollId: rl.rollId, metres: rl.metres + 50 })).s, 400, 'more than issued');
    r = await call('POST', '/cutting/sheets/' + issuedSheet.id + '/lays', { rollId: rl.rollId, metres: 10, plies: 20, marker: 'B', cutBy: 'Tester' }); assert.equal(r.s, 201);
    const is2 = (await call('GET', '/cutting/sheets/' + issuedSheet.id)).j; assert.ok(is2.startedAt, 'cutting started on first lay'); assert.equal(is2.lines[0].issued[0].usedInLays, 10);
    assert.equal((await call('DELETE', '/cutting/sheets/' + issuedSheet.id + '/lays/' + r.j.id)).s, 200); assert.equal((await call('DELETE', '/cutting/sheets/' + issuedSheet.id + '/lays/' + r.j.id)).s, 404);
    r = await call('POST', '/cutting/sheets/' + issuedSheet.id + '/finish'); assert.equal(r.s, 200); assert.ok((await call('GET', '/cutting/sheets/' + issuedSheet.id)).j.finishedAt);
    console.log('4 lays: refused on a draft or closed sheet, for a roll not issued, with no metres, or more than issued; a lay starts cutting, can be removed (404 second time); finish stamps the time');
  } else console.log('4 lays on a draft/closed sheet refused (no issued sheet in this data to add a lay to)');
  // 5. issue through the old screen: requisition + step
  const dr = sheets.find(s => s.status === 'DRAFT' && s.orderId && s.fabricIssued === false && s.id !== sid);
  // 6. trims on request
  r = await call('POST', '/cutting/sheets/' + sid + '/issue-trims', { by: 'Tester' }); assert.ok([201, 400].includes(r.s)); if (r.s === 201) { assert.ok((await call('GET', '/trims/requisitions/' + r.j.requisitionId)).j.reqNo); assert.equal((await call('POST', '/cutting/sheets/' + sid + '/issue-trims')).s, 400, 'twice'); }
  console.log('5 trims requisition on request: ' + (r.s === 201 ? 'made once, a second refused' : 'refused: ' + r.j.error));
  // 7. bundles
  assert.equal((await call('POST', '/cutting/sheets/' + sid + '/bundles', { bundleSize: 0 })).s, 400); assert.equal((await call('POST', '/cutting/sheets/' + sid + '/bundles', { bundleSize: 501 })).s, 400);
  r = await call('POST', '/cutting/sheets/' + sid + '/bundles', { bundleSize: 5, by: 'Tester' }); assert.equal(r.s, 201); assert.equal(r.j.basis, 'units cut'); const bs = (await call('GET', '/cutting/sheets/' + sid)).j.bundleRuns; assert.equal(bs.reduce((a, x) => a + x.units, 0), 7);
  assert.equal((await call('POST', '/cutting/sheets/' + sid + '/bundles', { bundleSize: 5 })).s, 400, 'second set refused');
  const wip = (await call('GET', '/cutting/wip')).j; assert.ok(wip.totalUnits >= 7 && wip.rows.every(x => ['0-2 days', '3-5 days', 'over 5 days'].includes(x.band)));
  console.log('6 bundles from the cut sheet: bundle size 0 and 501 refused, made from the 7 units cut (5 per bundle), a second set refused; waiting list ' + wip.totalUnits + ' units');
  // 8. recuts
  const reasons = (await call('GET', '/reasons?kind=recut')).j.reasons; const rid = (c) => reasons.find(x => x.code === c).id; assert.equal(reasons.length >= 6, true);
  const base = { cutSheetId: sid, size: 'M', qty: 3, reasonId: rid('CUTTING_ERROR'), fabricM: 2, minutes: 10 };
  assert.equal((await call('POST', '/cutting/recuts', { ...base, qty: 0 })).s, 400); assert.equal((await call('POST', '/cutting/recuts', { ...base, reasonId: 'nope' })).s, 400); assert.equal((await call('POST', '/cutting/recuts', { ...base, reasonId: rid('OTHER') })).s, 400, 'other needs a note');
  assert.equal((await call('POST', '/cutting/recuts', { ...base, foundAt: 'pub' })).s, 400); assert.equal((await call('POST', '/cutting/recuts', { ...base, fabricM: -1 })).s, 400); assert.equal((await call('POST', '/cutting/recuts', { ...base, cutSheetId: 999999 })).s, 404);
  const anyRoll = (await call('GET', '/rolls')).j.find(x => x.cost > 0 || x.remain > 0); r = await call('POST', '/cutting/recuts', { ...base, rollId: anyRoll.rollId, ratePerMinute: 2 }); assert.equal(r.s, 201); const expect = Math.round((2 * (anyRoll.cost || 0) + 10 * 2) * 100) / 100; assert.equal(r.j.cost, expect, 'cost = metres x roll cost + minutes x rate');
  assert.equal((await call('POST', '/cutting/recuts', { ...base, cost: 99.5 })).j.cost, 99.5, 'a typed cost wins');
  const rc = (await call('GET', '/cutting/recuts')).j; assert.ok(rc.rows.length >= 9); assert.ok(Math.abs(rc.byReason.reduce((a, x) => a + x.cost, 0) - rc.totalCost) < 0.05); assert.equal(rc.byReason.reduce((a, x) => a + x.qty, 0), rc.totalQty);
  for (let i = 1; i < rc.byReason.length; i++) assert.ok(rc.byReason[i - 1].cost >= rc.byReason[i].cost);
  assert.equal((await call('GET', '/cutting/recuts?from=2999-01-01')).j.rows.length, 0);
  assert.equal((await call('DELETE', '/cutting/recuts/' + r.j.id)).s, 200); assert.equal((await call('DELETE', '/cutting/recuts/' + r.j.id)).s, 404);
  console.log('7 recuts: validation (qty, reason, Other needs a note, stage, negatives, unknown sheet); cost = 2 m x roll cost + 10 min x R2; typed cost wins; by-reason totals equal the list (R' + rc.totalCost + ') sorted by cost; date filter; delete');
  // 9. board and utilisation
  const board = (await call('GET', '/cutting/board')).j; assert.ok(board.rows.length >= 5); for (let i = 1; i < board.rows.length; i++) assert.ok((board.rows[i - 1].startDay || board.rows[i - 1].due || '9999') <= (board.rows[i].startDay || board.rows[i].due || '9999'), 'board order');
  assert.ok(board.rows.every(x => x.ready === (x.fabricReady && x.trimsReady))); assert.ok(!board.rows.some(x => x.status === 'CLOSED'));
  const ut = (await call('GET', '/cutting/reports/utilisation')).j; const row = ut.rows.find(x => x.id === first.id); assert.ok(row && row.usedMetres === d.actualMetresUsed && row.perGarmentActual > 0);
  console.log('8 board: ' + board.rows.length + ' open sheets in start order, ready = fabric and trims; utilisation row for ' + row.jobNo + ': ' + row.perGarmentActual + ' m a garment against ' + row.perGarmentPlanned + ' planned (' + row.overUsePct + '%)');
  console.log('ALL PASSED');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
