const assert = require('node:assert/strict');
const B = 'http://localhost:8091/api';
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
(async () => {
  let r;
  // 1. the quality system is on and seeded
  const insp = (await call('GET', '/om/quality/qms/inspections')).j; assert.ok(insp.length >= 12); assert.ok(new Set(insp.map(x => x.form)).size >= 5, 'several forms');
  const reasons = (await call('GET', '/om/quality/qms/records/reasons')).j; assert.ok(reasons.length >= 15); const names = (await call('GET', '/quality/defect-names')).j.names; assert.deepEqual(names.slice(0, reasons.length), reasons.map(x => x.reason)); assert.equal(new Set(names).size, names.length); /* the reason codes come first, in order; the sewing defect types of Settings, Reason lists follow (added when the line tablet could log sewing defects) */
  const ncs = (await call('GET', '/om/quality/actions')).j; assert.ok(ncs.length >= 6 && ncs.some(n => n.status === 'closed') && ncs.some(n => n.status !== 'closed'));
  console.log('1 quality system on: ' + insp.length + ' inspections on ' + new Set(insp.map(x => x.form)).size + ' forms, ' + reasons.length + ' reason codes (the defect list on the new screens is the same list), ' + ncs.length + ' non-conformances open and closed');
  // 2. defects on bundles
  const run = (await call('GET', '/robot/bundles')).j.runs.find(x => x.offLine > 0); const rd = (await call('GET', '/robot/bundles/' + run.id)).j; const bundles = rd.bundles;
  const scannedWith = bundles.find(b => b.offLine && b.rejects >= 2), unscanned = bundles.find(b => !b.offLine);
  const good = names.find(n => !/^other/i.test(n)); const other = names.find(n => /^other/i.test(n)) || 'Other';
  const post = (o) => call('POST', '/quality/bundle-rejects', { runId: run.id, bundleNo: unscanned.no, qty: 1, reason: good, ...o });
  assert.equal((await call('POST', '/quality/bundle-rejects', { reason: good, qty: 1 })).s, 400); assert.equal((await post({ bundleNo: 99999 })).s, 404); assert.equal((await post({ qty: 0 })).s, 400); assert.equal((await post({ qty: 1.5 })).s, 400);
  assert.equal((await post({ reason: 'Not a defect' })).s, 400); assert.equal((await post({ reason: '' })).s, 400); assert.equal((await post({ reason: other })).s, 400, 'other needs a note'); assert.equal((await post({ severity: 'Awful' })).s, 400); assert.equal((await post({ stage: 'pub' })).s, 400); assert.equal((await post({ disposition: 'lost' })).s, 400);
  assert.equal((await post({ qty: unscanned.qty + 1 })).s, 400, 'more than the bundle holds');
  const cap = scannedWith.rejects; const logged0 = (await call('GET', '/quality/bundle-rejects?runId=' + run.id)).j.filter(x => x.bundleNo === scannedWith.no).reduce((a, x) => a + x.qty, 0); const room = cap - logged0;
  if (room >= 0) { assert.equal((await call('POST', '/quality/bundle-rejects', { runId: run.id, bundleNo: scannedWith.no, qty: room + 1, reason: good })).s, 400, 'more than the bundle\'s recorded rejects'); }
  r = await post({ qty: 1, severity: 'Major', stage: 'line', operator: 'Test Operator', reworkMinutes: 7, note: 'Test' }); assert.equal(r.s, 201); const id = r.j.id;
  const list = (await call('GET', '/quality/bundle-rejects?runId=' + run.id)).j; const mine = list.find(x => x.id === id); assert.equal(mine.severity, 'Major'); assert.equal(mine.stage, 'line'); assert.ok(mine.orderNo && mine.style, 'job and style joined'); assert.equal(mine.lineId, run.lineId || mine.lineId);
  assert.equal((await call('PUT', '/quality/bundle-rejects/' + id + '/disposition', { disposition: 'nonsense' })).s, 400); assert.equal((await call('PUT', '/quality/bundle-rejects/' + id + '/disposition', { disposition: 'repaired', reworkMinutes: 9 })).s, 200);
  assert.equal((await call('PUT', '/quality/bundle-rejects/999999/disposition', { disposition: 'repaired' })).s, 404); assert.equal((await call('DELETE', '/quality/bundle-rejects/' + id)).s, 200); assert.equal((await call('DELETE', '/quality/bundle-rejects/' + id)).s, 404);
  console.log('2 defects on bundles: missing bundle, quantity, reason not on the list, "other" without a note, severity, stage, disposition, more than the bundle holds or has rejects all refused; logged with job and style joined, disposition changed, deleted');
  // 3. Pareto, DHU, reject rate
  const p = (await call('GET', '/quality/reports/pareto')).j; const all = (await call('GET', '/quality/bundle-rejects')).j; assert.equal(p.total, all.reduce((a, x) => a + x.qty, 0)); assert.ok(p.rows.length >= 3); assert.equal(p.rows[p.rows.length - 1].cumulativePct, 100); for (let i = 1; i < p.rows.length; i++) assert.ok(p.rows[i - 1].qty >= p.rows[i].qty);
  const d = (await call('GET', '/quality/reports/dhu')).j; const scanned = (await call('GET', '/robot/bundles/' + run.id)).j.bundles.filter(b => b.offLine); const units = scanned.reduce((a, b) => a + b.qty, 0);
  assert.equal(d.units >= units, true); assert.equal(d.defects, p.total); assert.equal(d.dhu, Math.round((d.defects / d.units) * 1000) / 10); const ln = d.byLine.find(x => x.units > 0); assert.equal(ln.dhu, Math.round((ln.defects / ln.units) * 1000) / 10);
  assert.equal(d.byLine.reduce((a, x) => a + x.defects, 0), d.defects); assert.equal(d.defectsByOperator.reduce((a, x) => a + x.qty, 0), d.defects);
  const rr = (await call('GET', '/quality/reports/reject-rate')).j; assert.equal(rr.byStyle.reduce((a, x) => a + x.defects, 0), p.total); assert.equal(rr.byCustomer.reduce((a, x) => a + x.defects, 0), p.total);
  assert.equal((await call('GET', '/quality/reports/pareto?from=2999-01-01')).j.total, 0);
  console.log('3 insights: Pareto adds up to the ' + p.total + ' defects (sorted, running share ends at 100%); DHU ' + d.dhu + ' = ' + d.defects + ' defects over ' + d.units + ' units examined, by line and operator add up; reject % by style and customer add up; a future period is empty');
  // 4. cost of poor quality
  const c = (await call('GET', '/quality/reports/copq?unitValue=100&minuteRate=2')).j; const scrap = all.filter(x => x.disposition === 'scrapped').reduce((a, x) => a + x.qty, 0), rep = all.filter(x => x.disposition === 'repaired'), pend = all.filter(x => x.disposition === 'pending').reduce((a, x) => a + x.qty, 0);
  const lineOf = (k) => c.lines.find(x => x.cause.startsWith(k)); assert.equal(lineOf('Scrapped').qty, scrap); const mins = rep.reduce((a, x) => a + x.reworkMinutes * x.qty, 0); assert.ok(Math.abs(lineOf('Rework').minutes - mins) < 0.1); assert.ok(Math.abs(lineOf('Rework').value - mins * 2) < 0.1, 'rework = minutes x rate');
  const recuts = (await call('GET', '/cutting/recuts')).j; assert.ok(Math.abs(lineOf('Recuts').value - recuts.totalCost) < 0.05, 'recuts come from Cutting'); assert.equal(c.awaitingDecision, pend);
  const sumv = c.lines.reduce((a, x) => a + x.value, 0); assert.ok(Math.abs(c.total - sumv) < 0.05);
  const c0 = (await call('GET', '/quality/reports/copq')).j; assert.equal(lineOf.call(null, 'Rework') && c0.lines.find(x => x.cause.startsWith('Rework')).value, 0, 'no rate, no rand value for rework');
  console.log('4 cost of poor quality: scrapped ' + scrap + ' garments, rework ' + mins + ' min x R2, recuts R' + lineOf('Recuts').value + ' from Cutting, customer rejects, total R' + c.total + ' = the lines added; without a minute rate rework is minutes only');
  // 5. measurements
  const orders = (await call('GET', '/om/orders')).j; let spec = null, job = null; for (const o of orders) { const s = await call('GET', '/quality/measurements/spec?orderId=' + o.id); if (s.s === 200 && s.j.sizes.length) { spec = s.j; job = o; break; } } assert.ok(spec, 'a job with a spec');
  const size = spec.sizes[0]; const pts = (await call('GET', '/quality/measurements/spec?orderId=' + job.id + '&size=' + encodeURIComponent(size))).j.points.filter(x => x.target !== null); assert.ok(pts.length >= 2);
  assert.equal((await call('GET', '/quality/measurements/spec')).s, 400); assert.equal((await call('GET', '/quality/measurements/spec?orderId=99999')).s, 404);
  const rdg = (x) => ({ orderId: job.id, size, readings: x });
  assert.equal((await call('POST', '/quality/measurements', { size, readings: [{ specPointId: pts[0].id, value: 1 }] })).s, 400); assert.equal((await call('POST', '/quality/measurements', { orderId: job.id, readings: [{ specPointId: pts[0].id, value: 1 }] })).s, 400, 'size'); assert.equal((await call('POST', '/quality/measurements', rdg([]))).s, 400);
  assert.equal((await call('POST', '/quality/measurements', rdg([{ specPointId: 99999999, value: 5 }]))).s, 400); assert.equal((await call('POST', '/quality/measurements', rdg([{ specPointId: pts[0].id, value: 'abc' }]))).s, 400);
  const P = pts[0]; const edge = await call('POST', '/quality/measurements', rdg([{ specPointId: P.id, value: P.target + P.tolPlus }, { specPointId: P.id, value: P.target - P.tolMinus }, { specPointId: P.id, value: P.target + P.tolPlus + 0.1 }, { specPointId: P.id, value: Math.max(0, P.target - P.tolMinus - 0.1) }]));
  assert.equal(edge.s, 201); assert.deepEqual(edge.j.readings.map(x => x.inTolerance), [true, true, false, false], 'at the limit is in, beyond is out'); assert.equal(edge.j.outOfTolerance, 2);
  const res = (await call('GET', '/quality/measurements?orderId=' + job.id)).j; assert.ok(res.points >= 4 && res.outOfTolerance >= 2); assert.equal(res.outPct, Math.round((res.outOfTolerance / res.points) * 1000) / 10); assert.ok(res.byPoint.length >= 1 && res.samples.find(s => s.sampleRef === edge.j.sampleRef).out === 2);
  console.log('5 measurements: spec for ' + job.orderNo + ' size ' + size + ' (' + pts.length + ' points); no job, no size, no readings, unknown point and a non-number refused; a reading exactly at the limit is in tolerance and 0.1 beyond is out (2 of 4); results by garment and by point, out % = ' + res.outPct);
  // 6. AQL
  assert.equal((await call('GET', '/quality/aql/plan')).s, 400); const plan = (await call('GET', '/quality/aql/plan?lot=1000')).j; assert.deepEqual([plan.code, plan.sample, plan.acMajor, plan.acMinor], ['J', 80, 5, 7]);
  const t = orders[orders.length - 1]; const aql = (o) => call('POST', '/quality/aql', { orderId: t.id, lotSize: 1000, ...o });
  assert.equal((await call('POST', '/quality/aql', { lotSize: 100 })).s, 400); assert.equal((await aql({ lotSize: 0 })).s, 400); assert.equal((await aql({ aqlMajor: 3 })).s, 400); assert.equal((await aql({ major: -1 })).s, 400); assert.equal((await aql({ minor: 5000 })).s, 400, 'more defects than a sample can hold'); assert.equal((await call('POST', '/quality/aql', { orderId: 999999, lotSize: 100 })).s, 400);
  const before = (await call('GET', '/quality/aql/status?orderId=' + t.id)).j; 
  r = await aql({ major: 5, minor: 7 }); assert.equal(r.s, 201); assert.equal(r.j.result, 'pass'); assert.match(r.j.auditNo, /^QA-\d{5}$/); assert.equal(r.j.blocksShipment, false);
  r = await aql({ major: 6 }); assert.equal(r.j.result, 'fail'); assert.equal(r.j.blocksShipment, true); assert.equal((await aql({ critical: 1 })).j.result, 'fail'); assert.equal((await aql({ minor: 8 })).j.result, 'fail');
  let st = (await call('GET', '/quality/aql/status?orderId=' + t.id)).j; assert.equal(st.blocksShipment, true); const summ = (await call('GET', '/om/jobs/' + t.id + '/summary')).j; assert.equal(summ.aql.blocksShipment, true);
  r = await aql({ major: 1, minor: 2 }); assert.equal(r.j.result, 'pass'); st = (await call('GET', '/quality/aql/status?orderId=' + t.id)).j; assert.equal(st.blocksShipment, false, 'a later pass clears the block'); assert.equal((await call('GET', '/quality/aql/status')).s, 400);
  const none = orders.find(o => o.id !== t.id && !(function () { return false; })()); 
  console.log('6 AQL: plan for 1 000 = code J, sample 80, majors up to 5, minors up to 7 (same as the inspection form); validation; 5 and 7 pass, 6 majors, 1 critical or 8 minors fail; a failed audit blocks shipment (shown on the job summary) and a later pass clears it');
  console.log('ALL PASSED');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
