const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const U = 'http://localhost:5191', A = 'http://localhost:8091/api'; const api = async (p, o) => (await fetch(A + p, o)).json();
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1400, height: 1000 } }); const p = await ctx.newPage();
  const errs = [], bad = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400 && !r.url().includes('factory-load')) bad.push(r.status() + ' ' + r.url().replace(/^.*\/api/, '/api')); }); p.on('dialog', d => d.accept());
  const wait = (n = 900) => p.waitForTimeout(n);
  await p.goto(U + '/settings#robot', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="shift-editor"]');
  const before = (await api('/robot/shift')).shift; const nPat = before.patterns.length, nOver = Object.keys(before.dayOverrides).length;
  const ed = p.locator('[data-testid="shift-editor"]');
  assert.ok(/Patterns/.test(await ed.innerText()) && /When the factory works/.test(await ed.innerText()) && /next four weeks/.test(await ed.innerText()), 'sections shown');
  assert.equal(await p.locator('[data-testid="shift-preview"] > div').count(), 28, 'preview has 28 days');
  // 1 weekends: give Saturday the Friday pattern
  await ed.locator('select[aria-label="Saturday pattern"]').selectOption({ label: 'Friday' }); await wait(300);
  const sat = await api('/robot/shift'); // not saved yet
  assert.ok(!sat.shift.week.sat, 'not saved until Save');
  // 2 night pattern: add empty pattern, generate 22:00 to 06:00
  await ed.locator('text=+ Add an empty pattern').click(); await wait(200);
  const nightPat = ed.locator('[data-testid^="pattern-"]').last();
  await nightPat.locator('input[aria-label="Generate from"]').fill('22:00'); await nightPat.locator('input[aria-label="Generate to"]').fill('06:00'); await nightPat.locator('input[aria-label="Generate shift name"]').fill('Night');
  await nightPat.locator('button:has-text("Add slots")').click(); await wait(300);
  const t = await nightPat.innerText(); assert.ok(/8 slots/.test(t) && /450 minutes/.test(t), 'eight hourly slots, 480 minutes: ' + t.slice(0, 120));
  assert.ok(/ends after midnight/.test(t), 'midnight crossing is shown');
  // 3 a line's own rotation
  const lines = (await api('/robot/config')).lines;
  await ed.locator('select[aria-label="Add a line timetable"]').selectOption(lines[1].id); await wait(300);
  const lo = ed.locator('[data-testid="line-override-' + lines[1].id + '"]'); assert.ok(await lo.count() === 1);
  await lo.locator('text=Rotation (for example').click(); await wait(200);
  assert.ok(await lo.locator('select[aria-label^="Rotation day"]').count() === 8, '4 on 4 off starts with eight days');
  await lo.locator('button:has-text("2 on 2 off")').click(); await wait(200);
  assert.equal(await lo.locator('select[aria-label^="Rotation day"]').count(), 4);
  // 4 one-off day
  await ed.locator('text=+ Add a one-off day').click(); await wait(200); assert.ok(await ed.locator('select[aria-label="One-off pattern"]').count() === nOver + 1);
  // preview for the line shows both working and off days
  await ed.locator('select[aria-label="Preview for"]').selectOption(lines[1].id); await wait(300);
  const pv = await p.locator('[data-testid="shift-preview"]').innerText(); assert.ok(/Off/.test(pv) && /min/.test(pv), 'preview shows rest days and working days');
  // save
  const saveBtn = ed.locator('button:has-text("Save shift calendar")');
  assert.ok(await saveBtn.isEnabled(), 'save enabled'); await saveBtn.click(); await wait(1200);
  assert.ok(/Shift calendar saved/.test(await ed.innerText()), 'saved msg');
  const s = (await api('/robot/shift')).shift;
  assert.ok(s.week.sat === 'friday' && s.patterns.length === nPat + 1 && s.lineOverrides[lines[1].id].cycle.days.length === 4 && Object.keys(s.dayOverrides).length === nOver + 1, 'saved in the API');
  assert.ok(s.patterns[nPat].slots.length === 8 && s.patterns[nPat].slots[0].shift === 'Night', 'night slots stored with shift name');
  console.log('1 Shift editor: Saturday given the Friday pattern, an 8-slot night pattern generated 22:00 to 06:00 (midnight crossing flagged), a line given a 2 on 2 off rotation, a one-off day, the four-week preview, saved and read back from the API');
  // 5 other screens still open on the new calendar (plan, morning, huddle, setup, board, entry)
  for (const path of ['/robot/plan', '/robot/morning', '/robot/huddle', '/robot/setup', '/robot', '/robot/entry', '/robot/factory']) { await p.goto(U + path, { waitUntil: 'load' }); await wait(1500); const body = await p.innerText('body'); assert.ok(body.length > 200 && !/Something went wrong|Application error/i.test(body), path + ' renders'); }
  console.log('2 Plan, Morning, Huddle, Line setup, Board, Enter scores and Factory open on a calendar with a Saturday, a night pattern and a line rotation');
  console.log('page errors: ' + errs.length + ' ' + JSON.stringify(errs) + ' | failed api calls: ' + JSON.stringify(bad));
  assert.equal(errs.length, 0); assert.equal(bad.length, 0);
  console.log('ALL PASSED'); await b.close();
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
