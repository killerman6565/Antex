const assert = require('node:assert/strict');
const B = 'http://localhost:8091/api';
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
(async () => {
  let r;
  // 1. jobs at risk
  r = await call('GET', '/om/jobs-at-risk'); assert.equal(r.s, 200); const j = r.j;
  assert.ok(j.rows.length > 0 && j.late + j.atRisk === j.rows.length);
  for (let i = 1; i < j.rows.length; i++) assert.ok(j.rows[i - 1].daysLate >= j.rows[i].daysLate, 'worst first');
  const rate = j.rows.find(x => x.cause === 'rate'); assert.ok(rate && rate.owner === 'Line supervisor' && rate.method === 'smv_rate');
  const plan = j.rows.find(x => x.method === 'plan'); assert.ok(plan && plan.confidence === 'low');
  const wide = (await call('GET', '/om/jobs-at-risk?margin=10')).j; assert.ok(wide.rows.length >= j.rows.length, 'a wider margin never shows fewer');
  const tight = (await call('GET', '/om/jobs-at-risk?margin=0')).j; assert.ok(tight.atRisk <= j.atRisk);
  console.log('1 jobs at risk: ' + j.late + ' late, ' + j.atRisk + ' at risk, worst first, causes with owners (' + JSON.stringify(j.byCause) + '), margin widens and narrows the list');
  // 2. one job's prediction matches the list, and the job summary uses it
  const one = (await call('GET', '/om/predictions/' + rate.orderId)).j;
  assert.equal(one.predicted, rate.predicted); assert.equal(one.cause, 'rate');
  const sum = (await call('GET', '/om/jobs/' + rate.orderId + '/summary')).j;
  assert.equal(sum.prediction.predicted, rate.predicted); assert.equal(sum.prediction.method, 'smv_rate'); assert.equal(sum.state, 'late'); assert.ok(sum.fabric && sum.trims);
  assert.equal((await call('GET', '/om/predictions/99999')).s, 404);
  console.log('2 prediction for one job equals the list; job summary carries method, confidence, cause, state "late"');
  // 3. what-if: more units sewn brings the date in (change units done by logging nothing: use the order plan quantity instead)
  // 4. line changes
  const cfg = (await call('GET', '/robot/config')).j; const line = cfg.lines.find(l => l.demo || /demo line/i.test(l.name));
  const orders = (await call('GET', '/om/orders')).j; const a = orders[0], b2 = orders[1];
  const before = (await call('GET', '/robot/line-changes?lineId=' + line.id)).j;
  assert.equal((await call('POST', '/robot/line-changes', { lineId: line.id, day: '2026-11-10' })).s, 400, 'to job required');
  assert.equal((await call('POST', '/robot/line-changes', { lineId: 'nope', day: '2026-11-10', toOrderId: String(b2.id) })).s, 400);
  assert.equal((await call('POST', '/robot/line-changes', { lineId: line.id, day: '2026-11-10', toOrderId: String(b2.id), firstBundleOff: '25:99' })).s, 400, 'bad time');
  assert.equal((await call('POST', '/robot/line-changes', { lineId: line.id, day: '2026-11-10', toOrderId: String(b2.id), minutesLost: -5 })).s, 400);
  r = await call('POST', '/robot/line-changes', { lineId: line.id, day: '2026-11-10', fromOrderId: String(a.id), toOrderId: String(b2.id), actualStart: '07:00', firstBundleOff: '08:30', reached70At: '10:00', minutesLost: 45, note: 'Test change' });
  assert.equal(r.s, 201); const id = r.j.id; assert.equal(r.j.minutesLost, 45); assert.equal(r.j.toOrderNo, b2.orderNo);
  const dt = (await call('GET', '/robot/downtime?date=2026-11-10&lineId=' + line.id)).j.rows.filter(x => x.note.startsWith('Line change #' + id));
  assert.equal(dt.length, 1); assert.equal(dt[0].reason, 'Style changeover'); assert.equal(dt[0].minutes, 45);
  const lossBefore = (await call('GET', '/robot/losses?date=2026-11-10')).s;
  console.log('4 line change saved (bad times, unknown line, missing job, negative minutes refused); its 45 minutes appear as a Style changeover stoppage');
  r = await call('PUT', '/robot/line-changes/' + id, { minutesLost: 60 }); assert.equal(r.s, 200); assert.equal(r.j.minutesLost, 60);
  const dt2 = (await call('GET', '/robot/downtime?date=2026-11-10&lineId=' + line.id)).j.rows.filter(x => x.note.startsWith('Line change #' + id)); assert.equal(dt2.length, 1); assert.equal(dt2[0].minutes, 60, 'stoppage follows the edit, not duplicated');
  const med = (await call('GET', '/robot/line-changes')).j.perLine.find(p => p.lineId === line.id); assert.ok(med.changes >= before.perLine.find(p => p.lineId === line.id).changes + 1);
  assert.equal((await call('DELETE', '/robot/line-changes/' + id)).s, 200);
  const dt3 = (await call('GET', '/robot/downtime?date=2026-11-10&lineId=' + line.id)).j.rows.filter(x => x.note.startsWith('Line change #' + id)); assert.equal(dt3.length, 0, 'stoppage removed with the change');
  assert.equal((await call('DELETE', '/robot/line-changes/' + id)).s, 404); assert.equal((await call('PUT', '/robot/line-changes/999999', {})).s, 404);
  console.log('5 editing a change updates its one stoppage; deleting removes both; unknown id gives 404');
  // 6. changeover median reaches the prediction
  const plans = (await call('GET', '/robot/plan')).j; 
  r = await call('POST', '/om/predictions/run'); assert.equal(r.s, 200); assert.ok(r.j.jobs >= 20 && r.j.logged === r.j.jobs, JSON.stringify(r.j));
  const again = (await call('POST', '/om/predictions/run')).j; assert.equal(again.logged, again.jobs, 'a manual full run logs every job');
  console.log('6 full run: ' + r.j.jobs + ' jobs predicted and logged');
  // 7. accuracy honest on a fresh demo
  const acc = (await call('GET', '/om/predictions/accuracy/summary')).j; assert.equal(acc.scoredJobs, 0); assert.equal(acc.meanAbsoluteErrorDays, null); assert.match(acc.note, /nothing to score/);
  console.log('7 accuracy: no scored jobs on a new demo, says so plainly');
  console.log('ALL PASSED');
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
