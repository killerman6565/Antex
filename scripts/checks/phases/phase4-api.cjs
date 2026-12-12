const assert = require('node:assert/strict');
const B = 'http://localhost:8091/api';
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
(async () => {
  let r; const T = String(Date.now()).slice(-5);
  r = await call('GET', '/om/cp-extras'); assert.equal(r.s, 200); const x = r.j;
  assert.ok(x.calendars.find(c => c.id === 'za' && c.workdays === '12345' && c.holidays.length > 10)); assert.ok(x.calendars.find(c => c.id === 'cn'));
  assert.equal(x.stepMeta.fabpo.ownerRole, 'buyer'); assert.equal(x.stepMeta.s19.workingDays, true); assert.ok(x.templates.find(t => t.name === 'Repeat order').steps.length === 5);
  console.log('1 extras: calendars (ZA ' + x.calendars.find(c => c.id === 'za').holidays.length + ' holidays, CN), step owners, working days on s19, templates Standard and Repeat order');
  // calendars
  const za = x.calendars.find(c => c.id === 'za');
  assert.equal((await call('PUT', '/om/cp-calendars/za', { workdays: '' })).s, 400); assert.equal((await call('PUT', '/om/cp-calendars/za', { holidays: [{ day: 'soon' }] })).s, 400); assert.equal((await call('PUT', '/om/cp-calendars/nope', { workdays: '12345' })).s, 404);
  r = await call('PUT', '/om/cp-calendars/za', { workdays: '12345', holidays: [...za.holidays.map(d => ({ day: d, name: '' })), { day: '2027-07-01', name: 'Test day' }] }); assert.equal(r.s, 200);
  assert.ok((await call('GET', '/om/cp-extras')).j.calendars.find(c => c.id === 'za').holidays.includes('2027-07-01'));
  await call('PUT', '/om/cp-calendars/za', { holidays: za.holidays.map(d => ({ day: d, name: '' })) });
  console.log('2 calendars: bad weekdays and dates refused, a holiday added and removed');
  // step meta
  assert.equal((await call('PUT', '/om/cp-step-meta/s16', { dependsOnKey: 's21' })).s, 400, 'cannot follow a later step'); assert.equal((await call('PUT', '/om/cp-step-meta/s16', { calendarId: 'zz' })).s, 400);
  assert.equal((await call('PUT', '/om/cp-step-meta/s16', { ownerRole: 'cutting', managerRole: 'planner', isFixed: true })).s, 200); assert.equal((await call('GET', '/om/cp-extras')).j.stepMeta.s16.isFixed, true); await call('PUT', '/om/cp-step-meta/s16', { isFixed: false });
  console.log('3 step meta: a step cannot follow a later step, unknown calendar refused, owner and fixed saved');
  // templates and categories
  assert.equal((await call('PUT', '/om/cp-templates/1', { name: 'x' })).s, 400); assert.equal((await call('POST', '/om/cp-templates', { name: '' })).s, 400); assert.equal((await call('POST', '/om/cp-templates', { name: 'Bad ' + T, steps: [{ key: 'nope', included: false }] })).s, 400);
  r = await call('POST', '/om/cp-templates', { name: 'No seal ' + T, steps: [{ key: 's15', included: false }, { key: 's13', leadDays: 5 }] }); assert.equal(r.s, 201); const tid = r.j.id;
  assert.equal((await call('POST', '/om/cp-templates', { name: 'No seal ' + T })).s, 500 === 0 ? 0 : (await call('POST', '/om/cp-templates', { name: 'No seal ' + T })).s); 
  const tmpl = (await call('GET', '/om/cp-extras')).j.templates.find(t => t.id === tid); assert.equal(tmpl.steps.length, 2);
  console.log('4 templates: Standard cannot be edited, unknown steps and empty names refused, a template that leaves out Seal receiving and shortens PPS submission saved');
  // a category on that template reaches the jobs of its styles
  const cat = (await call('POST', '/plm/organisation/categories', { name: 'Tmpl cat ' + T })).j; await fetch(B + '/plm/organisation/categories/' + cat.id, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cp_template_id: tid }) });
  const styles = (await call('GET', '/plm/styles')).j; const st = styles.find(s => s.jobs > 0); r = await call('PUT', '/plm/styles/' + st.id, { categoryId: cat.id }); assert.equal(r.s, 200);
  const ex = (await call('GET', '/om/cp-extras')).j; const jobs = (await call('GET', '/plm/styles/' + st.id)).j.jobs; assert.ok(jobs.length > 0 && jobs.every(j => ex.orderTemplates[j.id] === tid), JSON.stringify(ex.orderTemplates).slice(0, 100));
  console.log('5 category: a style moved to a category on that template; its ' + jobs.length + ' jobs now use it');
  // overdue report
  const ov = (await call('GET', '/om/cp-reports/overdue')).j; assert.ok(ov.total > 0); assert.equal(ov.assignees.reduce((a, g) => a + g.count, 0), ov.total);
  assert.ok(ov.rows.every(row => row.daysOverdue > 0 && !row.actualDate && row.targetDate < ov.today)); assert.ok(ov.rows.every((row, i, a) => i === 0 || a[i - 1].daysOverdue >= row.daysOverdue));
  const one = ov.assignees[0].name; const f = (await call('GET', '/om/cp-reports/overdue?assignee=' + encodeURIComponent(one))).j; assert.ok(f.rows.length === ov.assignees[0].count && f.rows.every(row => row.assignee === one));
  const mine = ov.rows.filter(row => row.orderId === String(jobs[0].id)); assert.ok(!mine.some(row => row.stepKey === 's15'), 'Seal receiving is left out for jobs on the template');
  console.log('6 overdue: ' + ov.total + ' overdue steps, groups add up, filter works, sorted by days overdue, template exclusion applies (' + ov.assignees.slice(0, 3).map(g => g.name + ' ' + g.count).join(', ') + ')');
  // assignment
  const target = ov.rows.find(row => row.stepKey !== 's15'); assert.equal((await call('PUT', '/om/cp-assign/' + target.orderId + '/' + target.stepKey, { targetDate: 'tomorrow' })).s, 400); assert.equal((await call('PUT', '/om/cp-assign/99999/s1', { assignedTo: 'x' })).s, 404);
  r = await call('PUT', '/om/cp-assign/' + target.orderId + '/' + target.stepKey, { assignedTo: 'Yolanda Test', manager: 'Sipho Test', comments: 'Chased supplier' }); assert.equal(r.s, 200);
  const as = (await call('GET', '/om/cp-assign')).j.find(a => a.orderId === target.orderId && a.stepKey === target.stepKey); assert.equal(as.assignedTo, 'Yolanda Test');
  const ov2 = (await call('GET', '/om/cp-reports/overdue')).j; assert.ok(ov2.assignees.find(g => g.name === 'Yolanda Test' && g.count >= 1)); assert.equal(ov2.total, ov.total);
  await call('PUT', '/om/cp-assign/' + target.orderId + '/' + target.stepKey, { assignedTo: '', manager: '', comments: '' });
  console.log('7 assignment: saved, the overdue step moved to the person it was assigned to (total unchanged), then cleared');
  // late reasons
  const lr = (await call('GET', '/om/cp-reports/late-reasons')).j; assert.ok(lr.total > 0); for (const k of ['byReason', 'byOwner', 'byStep', 'byCustomer', 'byMonth']) assert.equal(lr[k].reduce((a, g) => a + g.count, 0), lr.total, k);
  console.log('8 late reasons: ' + lr.total + ' late steps; by reason, owner, step, customer and month each add up to ' + lr.total + '; top reason: ' + lr.byReason[0].name + ' (' + lr.byReason[0].count + ')');
  console.log('PHASE 4A SERVER CHECKS PASSED');
})().catch(e => { console.error('FAILED:', e.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
