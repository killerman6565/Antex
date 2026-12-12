const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const U = 'http://localhost:5191', A = 'http://localhost:8091/api', KEY = 'testkey-0123456789abcdef';
const api = async (p, init) => { const r = await fetch(A + p, init); return r.json(); };
const put = (p, b) => api(p, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
const iso = (n) => new Date(Date.now() + 2 * 3600 * 1000 + n * 86400000).toISOString().slice(0, 10);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1500, height: 950 } }); const p = await ctx.newPage();
  const errs = [], bad = []; p.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(r.status() + ' ' + r.url().replace(/^.*\/api/, '/api')); });
  p.on('dialog', d => d.accept());
  const today = iso(0); const cfg = await api('/robot/config'); const line = cfg.lines.find(l => /Demo line 1/.test(l.name));
  // today's run for the line so the day has people and an SMV (the morning plan does this in real life)
  await put('/robot/ext/run', { date: today, lineId: line.id, garment: 'Golfers', style: 'Golfers style', smv: 8.7, operators: 12, minutes: 510, efficiency: 65, applyTarget: true });
  // 1. Enter scores: the day's own hours, slot targets, then type two hours
  await p.goto(U + '/robot/entry', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="stoppages-' + line.id + '"]');
  const entryText = await p.innerText('body');
  assert.ok(/target \d/.test(entryText), 'slot targets shown'); assert.ok(/\(30 min\)/.test(entryText), 'the half-hour last slot is labelled');
  const box = p.locator('input[type=number]').first(); await box.fill('55'); await box.blur(); await p.waitForTimeout(600);
  const second = p.locator('input[type=number]').nth(1); await second.fill('60'); await second.blur(); await p.waitForTimeout(900);
  const sc = await api('/robot/day?date=' + today); assert.ok(sc.scores.length >= 2); console.log('1 Enter scores: the day shows its hours with slot targets and the 30 minute slot; two hours typed and saved');
  // 2. stoppage buttons
  const panel = p.locator('[data-testid="stoppages-' + line.id + '"]');
  await panel.locator('button:has-text("Start: Waiting for work")').click(); await panel.locator('text=running for').waitFor();
  await p.waitForTimeout(1300); await panel.locator('div:has(> span:has-text("Waiting for work")) button:has-text("Stop")').first().click(); await panel.locator('text=/Waiting for work: \\d+ min x 12 operators/').waitFor({ timeout: 6000 });
  console.log('2 Stoppages: started and stopped from the line screen, listed with minutes and operators (12 = the line headcount)');
  const todo = await p.locator('a:has-text("End of shift:")').first().innerText(); assert.match(todo, /to do/); console.log('   End of shift still says "' + todo.trim() + '" (a stoppage alone does not count as reviewed)');
  // 3. board: headline on standard minutes
  await p.goto(U + '/robot', { waitUntil: 'load' }); await p.waitForSelector('text=Production board'); await p.waitForTimeout(1200);
  const board = await p.innerText('body'); assert.ok(/std min/i.test(board), 'Std min column'); assert.ok(/on standard minutes/i.test(board), 'headline is on standard minutes');
  assert.ok(/gross/i.test(board) && /units vs target/i.test(board));
  await p.screenshot({ path: process.argv[2] + '/p3-board.png' });
  const mins = await api('/robot/minutes?date=' + today); const row = mins.rows.find(r => r.lineId === line.id); assert.ok(row.presentMinutes > 0 && row.offStandardMinutes > 0, JSON.stringify(row));
  console.log('3 Board: headline "On standard minutes" with gross and units vs target beside it, Std min column; present ' + row.presentMinutes + ', off standard ' + row.offStandardMinutes + ' operator minutes');
  const s9 = await p.locator('th[title*="30 minutes"]').count(); assert.ok(s9 >= 1); console.log('   the last hour shows its 30 minute length');
  // 4. end of shift pre-filled, then reviewed
  await p.goto(U + '/robot/end-of-shift?date=' + today + '&line=' + encodeURIComponent(line.id), { waitUntil: 'load' }); await p.waitForSelector('[data-testid="prefilled-banner"]');
  const eos = await p.innerText('body'); assert.ok(/minutes at work/i.test(eos) && /efficiency on standard/i.test(eos) && /gross efficiency/i.test(eos));
  await p.screenshot({ path: process.argv[2] + '/p3-eos.png' });
  await p.click('[data-testid="button-save-end-of-shift"]'); await p.waitForFunction(() => /Demo line 1\s*done/.test(document.body.innerText), null, { timeout: 8000 });
  const lr = (await api('/robot/losses?from=' + today + '&to=' + today)).rows.find(r => r.lineId === line.id); assert.equal(lr.reviewed, true);
  console.log('4 End of shift: arrived pre-filled from the stoppage (banner), shows minutes at work, gross and on-standard; saving marks it reviewed');
  // 5. dashboard loss tree
  await p.goto(U + '/robot/dashboard', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="loss-tree"]', { timeout: 12000 });
  const tree = await p.locator('[data-testid="loss-tree"]').innerText(); assert.ok(/R \d/.test(tree), 'rand values: ' + tree.slice(0, 120)); await p.locator('[data-testid="loss-tree"]').screenshot({ path: process.argv[2] + '/p3-losstree.png' });
  console.log('5 Dashboard: loss tree with rand values: ' + tree.replace(/\s+/g, ' ').slice(120, 260));
  // 6. settings: shift editor
  await p.goto(U + '/settings#robot', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="shift-editor"]');
  assert.equal(await p.locator('[data-testid="pattern-friday"] input[aria-label^="s"][aria-label$=" starts"]').count(), 6, 'six Friday slots');
  await p.locator('[data-testid="pattern-friday"] input[aria-label="s6 ends"]').fill('13:30'); await p.click('button:has-text("Save shift calendar")'); await p.waitForSelector('text=Shift calendar saved');
  let fri = (await api('/robot/shift')).shift.patterns.find(x => x.id === 'friday'); assert.equal(fri.slots[5].minutes, 75); console.log('6 Settings: Friday s6 changed to end 13:30, saved: 75 minutes, Friday total ' + fri.slots.reduce((a, s) => a + s.minutes, 0));
  await p.screenshot({ path: process.argv[2] + '/p3-shift.png', fullPage: false });
  await p.click('button:has-text("Reset to the starting pattern")'); await p.click('button:has-text("Save shift calendar")'); await p.waitForSelector('text=Shift calendar saved');
  fri = (await api('/robot/shift')).shift.patterns.find(x => x.id === 'friday'); assert.equal(fri.slots[5].minutes, 45); console.log('   reset to the starting pattern and saved: back to 45 minutes');
  // 7. hourly sheet from the day's shift
  await p.goto(U + '/robot/setup?line=' + encodeURIComponent(line.id) + '&date=' + today, { waitUntil: 'load' }); await p.waitForSelector('button:has-text("Print hourly sheet")');
  const pop = p.waitForEvent('popup', { timeout: 6000 }); await p.click('button:has-text("Print hourly sheet")'); const w = await pop; await w.waitForLoadState(); const html = await w.content();
  assert.ok(/MONDAY TO THURSDAY HOURLY PRODUCTION TARGET SHEET/.test(html) && /07:00 - 08:00/.test(html) && /15:30 - 16:00/.test(html) && /TEA/.test(html) && /LUNCH/.test(html) && /10:15 - 11:15/.test(html), 'periods from the shift');
  await w.screenshot({ path: process.argv[2] + '/p3-sheet.png' }); await w.close(); console.log('7 Hourly sheet: printed from the shift pattern (07:00 to 16:00, the tea and lunch breaks, last hour 15:30 to 16:00)');
  // 8. History: a recent Friday has six hours
  const dash = (await api('/robot/ext/dash?from=' + iso(-8) + '&to=' + iso(-1))).rows.filter(r => r.total > 0); const fridayDay = dash.find(r => r.slots === 6);
  if (fridayDay) {
    await p.goto(U + '/robot/history', { waitUntil: 'load' }); await p.waitForSelector('text=' + fridayDay.day.slice(8, 10) + '/' + fridayDay.day.slice(5, 7) + '/' + fridayDay.day.slice(0, 4));
    await p.click('td:has-text("' + fridayDay.day.slice(8, 10) + '/' + fridayDay.day.slice(5, 7) + '/' + fridayDay.day.slice(0, 4) + '")'); await p.waitForTimeout(1500);
    const heads = await p.locator('table table thead th').count(); assert.equal(heads, 8, 'Line + six hours + Total: ' + heads); console.log('8 History: a Friday (' + fridayDay.day + ') opens with its own six hours');
  } else console.log('8 History: no recent seeded Friday inside the detail window (skipped, not failed)');
  // 9. people module
  for (const path of ['/people', '/people/skills', '/people/minutes']) { await p.goto(U + path, { waitUntil: 'load' }); await p.waitForTimeout(1500); }
  const pm = await p.innerText('body'); assert.ok(/operator minutes/i.test(pm)); await p.screenshot({ path: process.argv[2] + '/p3-people.png' }); console.log('9 People: roll call, skills matrix and operator minutes open under /people');
  // 10. TV
  const tvMin = await (await fetch(A + '/robot-public/minutes?date=' + today + '&key=' + KEY)).json(); assert.ok(tvMin.rows.length > 0); assert.equal((await fetch(A + '/robot-public/minutes?date=' + today + '&key=wrong')).status, 404);
  await p.goto(U + '/robot/tv?key=' + KEY, { waitUntil: 'load' }); await p.waitForSelector('text=Production board'); await p.waitForTimeout(1500);
  const tv = await p.innerText('body'); assert.ok(/efficiency on standard minutes/i.test(tv), 'TV headline'); await p.screenshot({ path: process.argv[2] + '/p3-tv.png' });
  console.log('10 TV: key-guarded minutes feed works (wrong key 404), the TV headline is efficiency on standard minutes');
  console.log('page errors:', errs.length, errs.join(' | '), '| failed api calls:', JSON.stringify(bad)); assert.equal(errs.length, 0); assert.equal(bad.length, 0);
  console.log('PHASE 3 UI CHECKS PASSED'); await b.close();
})().catch(e => { console.error('FAILED:', e.message.split('\n').slice(0, 8).join('\n')); process.exit(1); });
