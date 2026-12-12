const assert = require('node:assert/strict');
const B = 'http://localhost:8091/api';
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
const iso = (n) => new Date(Date.now() + 2 * 3600 * 1000 + n * 86400000).toISOString().slice(0, 10);
const wd = (d) => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7; // 0 = Monday
(async () => {
  let r;
  // 1. the shift calendar and the legacy view
  r = await call('GET', '/robot/shift'); const shift = r.j.shift;
  const std = shift.patterns.find(p => p.id === 'standard'), fri = shift.patterns.find(p => p.id === 'friday');
  assert.equal(std.slots.reduce((a, s) => a + s.minutes, 0), 510); assert.equal(fri.slots.reduce((a, s) => a + s.minutes, 0), 345);
  r = await call('GET', '/robot/config'); assert.deepEqual(r.j.slots.map(s => s.id), ['s1','s2','s3','s4','s5','s6','s7','s8','s9']); assert.deepEqual(r.j.holidays, shift.holidays);
  console.log('1 shift calendar: Monday to Thursday 510 minutes, Friday 345; the old slot list is still served');
  r = await call('GET', '/robot/shift/day?date=' + iso(0)); console.log('  today (' + iso(0) + '):', r.j.working ? r.j.shiftMinutes + ' minutes, ' + r.j.slots.length + ' slots' : 'closed (' + r.j.reason + ')');
  // 2. the seeded history follows the shift
  const dash = (await call('GET', '/robot/ext/dash?from=' + iso(-40) + '&to=' + iso(0))).j.rows.filter(x => x.lineId !== '_factory' && x.total > 0);
  assert.ok(dash.length > 20, 'seeded line-days: ' + dash.length);
  let fridays = 0, weekend = 0;
  for (const x of dash) {
    const w = wd(x.day);
    if (w >= 5) weekend++;
    if (w === 4) { fridays++; assert.equal(x.slots, 6, 'Friday has 6 slots'); assert.equal(x.shiftMinutes, 345); assert.equal(x.slotsFilled, 6); }
    else if (w < 4) { assert.equal(x.slots, 9); assert.equal(x.shiftMinutes, 510); assert.equal(x.slotsFilled, 9); }
  }
  assert.equal(weekend, 0, 'no line-days at the weekend'); assert.ok(fridays > 0, 'some Fridays seeded');
  console.log('2 history: ' + dash.length + ' line-days, ' + fridays + ' Fridays with 6 hours and 345 minutes, the rest 9 hours and 510 minutes, none at the weekend');
  // 3. the one formula
  let onlyOff = 0;
  for (const x of dash) {
    assert.ok(x.presentMinutes > 0, 'present minutes on ' + x.day);
    const gross = x.earnedMinutes / x.presentMinutes, on = x.earnedMinutes / (x.presentMinutes - x.offStandardMinutes);
    assert.ok(on >= gross - 1e-9, 'on standard >= gross');
    if (x.offStandardMinutes > 0) onlyOff++;
  }
  console.log('3 efficiency: on standard is at least gross on all ' + dash.length + ' line-days; ' + onlyOff + ' have off-standard time taken off; sources: ' + [...new Set(dash.map(x => x.presentSource))].join(', '));
  // 4. rebuild reproduces the rows
  const sample = dash.slice(-6); const day0 = sample[0].day, day1 = sample[sample.length - 1].day;
  const before = (await call('GET', '/robot/ext/dash?from=' + day0 + '&to=' + day1)).j.rows;
  r = await call('POST', '/robot/ext/rebuild', { from: day0, to: day1 }); assert.equal(r.s, 200, JSON.stringify(r.j));
  const after = (await call('GET', '/robot/ext/dash?from=' + day0 + '&to=' + day1)).j.rows;
  assert.deepEqual(after, before); console.log('4 rebuild: ' + r.j.lineDays + ' line-days over ' + r.j.days + ' days worked out again, every row identical');
  assert.equal((await call('POST', '/robot/ext/rebuild', { from: 'x', to: day1 })).s, 400);
  // 5. downtime at the line feeds End of shift
  const cfg = (await call('GET', '/robot/config')).j; const line = cfg.lines.find(l => /Demo line/.test(l.name)); assert.ok(line);
  const today = iso(0);
  r = await call('POST', '/robot/downtime/start', { lineId: line.id, reason: 'No trims', operators: 4 }); assert.equal(r.s, 201, JSON.stringify(r.j)); const open = r.j; assert.equal(open.open, true);
  assert.equal((await call('POST', '/robot/downtime/start', { lineId: line.id, reason: 'No trims' })).s, 409, 'the same stoppage cannot be started twice');
  assert.equal((await call('POST', '/robot/downtime/start', { lineId: 'nope', reason: 'No trims' })).s, 400);
  await new Promise(r => setTimeout(r, 1200));
  r = await call('POST', '/robot/downtime/' + open.id + '/stop'); assert.equal(r.s, 200); assert.ok(r.j.minutes >= 1 && !r.j.open);
  let loss = (await call('GET', '/robot/losses?from=' + today + '&to=' + today)).j.rows.find(x => x.lineId === line.id);
  assert.ok(loss && loss.detail['No trims'] && loss.detail['No trims'].operators === 4, 'End of shift is pre-filled: ' + JSON.stringify(loss && loss.detail));
  assert.equal(loss.lost['No trims'], loss.detail['No trims'].minutes * 4);
  console.log('5 downtime: started and stopped at the line, End of shift now shows No trims ' + loss.detail['No trims'].minutes + ' min x 4 operators = ' + loss.lost['No trims'] + ' operator minutes');
  r = await call('POST', '/robot/downtime', { date: iso(-1), lineId: line.id, reason: 'Waiting for work', minutes: 40, operators: 5 }); assert.equal(r.s, 201);
  await call('DELETE', '/robot/downtime/' + r.j.id);
  loss = (await call('GET', '/robot/losses?from=' + today + '&to=' + today)).j.rows.find(x => x.lineId === line.id);
  const open2 = (await call('GET', '/robot/downtime?date=' + today)).j.rows.find(x => x.reason === 'No trims'); await call('DELETE', '/robot/downtime/' + open2.id);
  loss = (await call('GET', '/robot/losses?from=' + today + '&to=' + today)).j.rows.find(x => x.lineId === line.id);
  assert.ok(!loss || !loss.detail['No trims'], 'deleting the stoppage takes it out of the lost time'); console.log('  a stoppage typed in afterwards and one deleted both flow through');
  // 6. off-standard lost time lowers the minutes a line is judged on
  const pastDay = dash.filter(x => x.lineId === line.id).slice(-1)[0];
  const b0 = (await call('GET', '/robot/ext/dash?from=' + pastDay.day + '&to=' + pastDay.day)).j.rows.find(x => x.lineId === line.id);
  r = await call('POST', '/robot/downtime', { date: pastDay.day, lineId: line.id, reason: 'Power cut', minutes: 30, operators: 10 }); assert.equal(r.s, 201);
  const b1 = (await call('GET', '/robot/ext/dash?from=' + pastDay.day + '&to=' + pastDay.day)).j.rows.find(x => x.lineId === line.id);
  assert.equal(b1.offStandardMinutes - b0.offStandardMinutes, 300, 'a power cut is off standard: 30 x 10 operator minutes'); assert.equal(b1.presentMinutes, b0.presentMinutes);
  console.log('6 off-standard: a 30 minute power cut for 10 operators took 300 operator minutes off the line for ' + pastDay.day);
  await call('DELETE', '/robot/downtime/' + r.j.id);
  // 7. minutes missed on the roll call
  const att = (await call('GET', '/robot/ext/attendance?date=' + pastDay.day)).j; const op = att.operators.find(o => o.status === 'present');
  r = await call('PUT', '/robot/ext/attendance', { date: pastDay.day, changes: [{ operatorId: op.id, status: 'moved', lineId: line.id, minutesMissed: 90 }] }); assert.equal(r.s, 200, JSON.stringify(r.j));
  const c = (await call('GET', '/robot/ext/dash?from=' + pastDay.day + '&to=' + pastDay.day)).j.rows.find(x => x.lineId === line.id);
  assert.equal(c.presentSource, 'attendance'); assert.equal(c.presentMinutes, c.scoredMinutes - 90, 'one operator moved here who missed 90 minutes');
  console.log('7 roll call: one operator moved to the line, late by 90 minutes: present ' + c.presentMinutes + ' = scored ' + c.scoredMinutes + ' - 90 (source ' + c.presentSource + ')');
  await call('PUT', '/robot/ext/attendance', { date: pastDay.day, changes: [{ operatorId: op.id, status: 'present' }] });
  // 8. validation
  const bad = JSON.parse(JSON.stringify(shift)); bad.patterns[0].slots[0].end = '06:00';
  r = await call('PUT', '/robot/shift', { shift: bad }); assert.equal(r.s, 400); assert.match(r.j.message, /end after|24 hours/);
  const bad2 = JSON.parse(JSON.stringify(shift)); bad2.week.mon = 'nonsense'; assert.equal((await call('PUT', '/robot/shift', { shift: bad2 })).s, 400);
  assert.equal((await call('PUT', '/robot/shift', {})).s, 400);
  console.log('8 validation: a slot ending before it starts, an unknown pattern and an empty body are refused');
  // 9. a changed pattern flows into the day's slots and the legacy list
  const ok = JSON.parse(JSON.stringify(shift)); ok.patterns.find(p => p.id === 'friday').slots.pop(); r = await call('PUT', '/robot/shift', { shift: ok }); assert.equal(r.s, 200);
  const fday = iso(0); let d = fday; while (wd(d) !== 4) d = iso(Math.round((new Date(d) - new Date(iso(0))) / 86400000) + 1);
  assert.equal((await call('GET', '/robot/shift/day?date=' + d)).j.slots.length, 5); assert.equal((await call('GET', '/robot/config')).j.shift.patterns.find(p => p.id === 'friday').slots.length, 5);
  await call('PUT', '/robot/shift', { shift }); assert.equal((await call('GET', '/robot/shift/day?date=' + d)).j.slots.length, 6);
  console.log('9 an edited Friday (5 hours) shows in the day lookup, and putting the original back restores 6');
  console.log('PHASE 3 SERVER CHECKS PASSED');
})().catch(e => { console.error('FAILED:', e.message.split('\n').slice(0, 8).join('\n')); process.exit(1); });
