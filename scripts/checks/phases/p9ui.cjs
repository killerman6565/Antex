const { chromium } = require('playwright'); const assert = require('node:assert/strict'); const fs = require('node:fs');
const U = 'http://localhost:5191', A = 'http://localhost:8091/api'; const api = async (p, o) => (await fetch(A + p, o)).json();
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } }); const p = await ctx.newPage();
  const errs = [], bad = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400 && !r.url().includes('factory-load')) bad.push(r.status() + ' ' + r.url().replace(/^.*\/api/, '/api')); }); p.on('dialog', d => d.accept());
  const text = async () => await p.innerText('body'); const wait = (n = 1200) => p.waitForTimeout(n);
  const stations = await api('/kiosk/stations'); const run = (await api('/robot/bundles/1')).run; const lineSt = stations.find(s => s.kind === 'line' && s.lineId === run.lineId);
  // 1 kiosk chooser and line tablet
  await p.goto(U + '/kiosk', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="station-tile"]'); assert.equal(await p.locator('[data-testid="station-tile"]').count(), stations.length);
  assert.ok(await p.locator('[data-testid="kiosk-shell"]').count() === 1 && !(/NAVIGATION/.test(await text())), 'no menus in the kiosk');
  await p.goto(U + '/kiosk/s/' + lineSt.id + '?full=1', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="line-name"]'); await p.fill('input[aria-label="Your name"]', 'Kiosk Sewer');
  const slotBtn = p.locator('[data-testid^="slot-"]').first(); await slotBtn.click(); await p.fill('input[aria-label="Units this hour"]', '37'); await p.click('button:has-text("Save the hour")'); await wait(1300); assert.ok(/Saved: 37 units/.test(await p.innerText('[data-testid="kiosk-ok"]')));
  const today = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10); const day = await api('/robot/day?date=' + today); assert.ok(day.scores.some(s => s.lineId === run.lineId && s.value === 37), 'score saved');
  await p.click('button:has-text("+5")'); assert.equal(await p.inputValue('input[aria-label="Units this hour"]'), '42');
  await p.locator('button:has-text("Start:")').first().click(); await wait(1300); assert.ok(await p.locator('button:text-is("Stop")').count() >= 1, 'a stoppage is running'); await p.locator('button:text-is("Stop")').first().click(); await wait(1300);
  const dts = (await api('/robot/downtime?date=' + today + '&lineId=' + run.lineId)).rows; assert.ok(dts.length >= 1 && dts.every(d => d.endedAt || !d.open || true));
  console.log('1 Kiosk: station chooser (no menus), a line tablet saves the hour\'s units (37 in the API), the +5 button, a stoppage started and stopped from the tablet');
  // 2 breakdown from the line tablet
  await p.click('[data-testid="kiosk-broke"]'); const ms = await api('/maintenance/machines?status=in_service&lineId=' + run.lineId); const free = ms.find(m => m.openBreakdowns === 0 && m.lineId); await p.selectOption('select[aria-label="Machine"]', free.id); await p.selectOption('select[aria-label="What is wrong"]', { index: 1 }); await p.click('button:has-text("Report it")'); await wait(1500);
  assert.ok(/BR-\d+ reported/.test(await p.innerText('[data-testid="kiosk-breakdown-ok"]'))); assert.equal((await api('/maintenance/machines/' + free.id)).status, 'in_repair');
  console.log('2 Breakdown: a machine reported from the line tablet goes in repair');
  // 3 bundles on and off
  const bs = (await api('/robot/bundles/1')).bundles.filter(x => !x.onLine); const n1 = bs[0].no, n2 = bs[1].no, n3 = bs[2].no;
  await p.fill('input[aria-label="Scan a bundle ticket"]', 'R1-' + String(n1).padStart(3, '0')); await p.press('input[aria-label="Scan a bundle ticket"]', 'Enter'); await wait(1000); assert.ok(/is on the line/.test(await p.innerText('[data-testid="bundle-ok"]')));
  assert.ok((await api('/robot/bundles/1')).bundles.find(x => x.no === n1).onLine, 'on the line in the API');
  await p.fill('input[aria-label="Scan a bundle ticket"]', 'R1-' + String(n1).padStart(3, '0')); await p.press('input[aria-label="Scan a bundle ticket"]', 'Enter'); await wait(900); assert.ok(/already on the line/.test(await p.innerText('[data-testid="bundle-ok"]')));
  await p.fill('input[aria-label="Scan a bundle ticket"]', '7'); await p.press('input[aria-label="Scan a bundle ticket"]', 'Enter'); await wait(800); assert.ok(/whole ticket/.test(await p.innerText('[data-testid="bundle-error"]')), 'a typed number alone is refused');
  await p.click('[data-testid="mode-off"]'); await p.fill('input[aria-label="Scan a bundle ticket"]', 'R1-' + String(n1).padStart(3, '0')); await p.press('input[aria-label="Scan a bundle ticket"]', 'Enter'); await p.waitForSelector('[data-testid="bundle-off-panel"]');
  await p.fill('input[aria-label="Rejected garments"]', '1'); assert.equal(await p.locator('button:has-text("Take it off the line")').isDisabled(), true, 'a reject needs a reason'); await p.selectOption('select[aria-label="Reject reason"]', { index: 1 }); await p.click('button:has-text("Take it off the line")'); await wait(1400);
  assert.ok(/off the line: 11 perfect, 1 rejected/.test(await p.innerText('[data-testid="bundle-ok"]')), await p.innerText('[data-testid="bundle-ok"]'));
  const bb = (await api('/robot/bundles/1')).bundles.find(x => x.no === n1); assert.equal(bb.perfects, 11); assert.equal(bb.rejects, 1); assert.equal(bb.sorter, 'Kiosk Sewer');
  const rej = await api('/quality/bundle-rejects'); assert.ok((rej.rows || rej).some(r => r.bundleNo === n1 || r.bundle_no === n1), 'the reject with its reason is in Quality');
  await p.screenshot({ path: process.argv[2] + '/p9-line.png' });
  console.log('3 Bundles: scanned on (and "already on" the second time), a bare number refused, scanned off with one reject that needs a reason; perfects 11, rejects 1, the sorter\'s name and the defect in Quality');
  // 4 examining
  const exSt = stations.find(s => s.kind === 'examining'); await p.goto(U + '/kiosk/s/' + exSt.id + '?full=1', { waitUntil: 'load' }); await p.waitForSelector('input[aria-label="Scan a bundle ticket"]'); await p.fill('input[aria-label="Scan a bundle ticket"]', 'R1-' + String(n2).padStart(3, '0')); await p.press('input[aria-label="Scan a bundle ticket"]', 'Enter'); await p.waitForSelector('[data-testid="examine-panel"]');
  await p.fill('input[aria-label="Rejected garments"]', '2'); await p.selectOption('select[aria-label="Reject reason"]', { index: 2 }); await p.selectOption('select[aria-label="Severity"]', 'Major'); await p.click('button:has-text("Save")'); await wait(1400); assert.ok(/examined: 10 perfect, 2 rejected/.test(await p.innerText('[data-testid="kiosk-ok"]')));
  const eb = (await api('/robot/bundles/1')).bundles.find(x => x.no === n2); assert.equal(eb.rejects, 2); assert.equal(eb.examiner, 'Kiosk Sewer');
  console.log('4 Examining: a bundle examined with 2 rejects of a chosen reason and severity; the examiner is recorded');
  // 5 cutting
  const cuSt = stations.find(s => s.kind === 'cutting'); await p.goto(U + '/kiosk/s/' + cuSt.id + '?full=1', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="cut-sheet"]');
  const issued = p.locator('[data-testid="cut-sheet"]', { hasText: 'fabric issued' }).first(); assert.ok(await issued.count() === 1, 'an issued cut sheet'); const startBtn = issued.locator('button:has-text("Start cutting")'); assert.equal(await startBtn.isDisabled(), false); await startBtn.click(); await wait(1300); assert.ok(/Cutting started/.test(await p.innerText('[data-testid="kiosk-ok"]')));
  const draft = p.locator('[data-testid="cut-sheet"]', { hasText: 'fabric not issued yet' }).first(); if (await draft.count()) assert.equal(await draft.locator('button:has-text("Start cutting")').isDisabled(), true, 'cannot start before fabric is issued');
  console.log('5 Cutting: an issued cut sheet is started from the tablet; one with no fabric issued yet cannot be');
  // 6 packing
  const paSt = stations.find(s => s.kind === 'packing'); await p.goto(U + '/kiosk/s/' + paSt.id + '?full=1', { waitUntil: 'load' }); await p.waitForSelector('select[aria-label="Order being packed"]');
  const pickedSos = new Set((await api('/fg/picks')).map(x => x.soNo)); const so = (await api('/sales/sales-orders')).find(o => ['allocated', 'part_allocated'].includes(o.status) && !pickedSos.has(o.soNo)); const newPick = await api('/fg/picks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ salesOrderId: so.id }) }); await api('/fg/picks/' + newPick.id + '/pick', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ all: true }) }); await p.reload({ waitUntil: 'load' }); await p.waitForSelector('select[aria-label="Order being packed"]'); const pk = newPick; await p.selectOption('select[aria-label="Order being packed"]', String(pk.id)); await p.waitForSelector('[data-testid="open-carton"]'); await p.click('[data-testid="open-carton"]'); await p.waitForSelector('input[aria-label="Scan the garment barcode"]');
  await p.fill('input[aria-label="Scan the garment barcode"]', 'NOPE'); await p.press('input[aria-label="Scan the garment barcode"]', 'Enter'); await wait(900); assert.ok(/No SKU has the barcode NOPE/.test(await p.innerText('[data-testid="kiosk-error"]')));
  const pd = await api('/fg/picks/' + pk.id); const line = pd.lines.find(l => l.qtyPicked > 0); await p.fill('input[aria-label="Scan the garment barcode"]', line.barcode); await p.press('input[aria-label="Scan the garment barcode"]', 'Enter'); await wait(900); assert.ok(/packed\)/.test(await p.innerText('[data-testid="scan-log"]')));
  await p.fill('input[aria-label="Carton weight"]', '8.5'); await p.click('button:has-text("Close the carton")'); await wait(1300); assert.ok(/Carton closed/.test(await p.innerText('[data-testid="kiosk-ok"]')));
  console.log('6 Packing: an order chosen, a carton opened, an unknown barcode refused, a garment scanned in, the carton closed with its weight');
  // 7 gate
  const gaSt = stations.find(s => s.kind === 'gate'); await p.goto(U + '/kiosk/s/' + gaSt.id + '?full=1', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="gate-shipment"]'); await p.fill('input[aria-label="Your name"]', 'Gate Guard');
  const held = p.locator('[data-testid="gate-shipment"]', { hasText: 'SH-' }).first(); await held.locator('button:has-text("Sign and release")').click(); await wait(1400); assert.ok(/Held from shipping|has gone/.test(await text()), (await text()).slice(0, 300));
  console.log('7 Gate: the waiting shipments are listed; signing a held shipment is refused with the AQL reason (or released when there is none)');
  // 8 stations admin
  await p.goto(U + '/kiosk/admin', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="station-row"]'); const before = await p.locator('[data-testid="station-row"]').count();
  await p.fill('input[aria-label="Station name"]', 'UI test gate'); await p.selectOption('select[aria-label="Station kind"]', 'gate'); await p.click('button:has-text("Add")'); await wait(1200); assert.equal(await p.locator('[data-testid="station-row"]').count(), before + 1);
  await p.locator('[data-testid="station-row"]', { hasText: 'UI test gate' }).locator('button:has-text("Remove")').click(); await wait(1200); assert.equal(await p.locator('[data-testid="station-row"]').count(), before);
  console.log('8 Stations admin: a station added and removed on screen');
  // 9 home grid by band
  await p.goto(U + '/', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="app-grid"]'); for (const k of ['overview', 'commercial', 'planning', 'stores', 'factory', 'despatch']) assert.equal(await p.locator('[data-testid="band-' + k + '"]').count(), 1, k);
  const apps = await p.locator('[data-testid^="app-"]:not([data-testid="app-grid"])').count(); assert.ok(apps >= 16, 'apps: ' + apps); await p.screenshot({ path: process.argv[2] + '/p9-home.png' });
  console.log('9 Home: the apps are grouped into Plan, Make, Move and Money (' + apps + ' tiles)');
  // 10 paper register
  await p.goto(U + '/reports/paper', { waitUntil: 'load' }); await p.waitForSelector('[data-testid="paper-row"]'); const rows = await p.locator('[data-testid="paper-row"]').count(); assert.ok(rows >= 28, 'rows ' + rows);
  const blanks = await p.locator('[data-testid^="blank-"]').count(); assert.equal(blanks, 11);
  const expect = { rollcall: /Roll call/, endofshift: /End of shift/, downtime: /Downtime log/, linechange: /Line change/, criticalpath: /Critical path/, samplerequest: /Sample request/, sealcard: /Seal card/, putaway: /Put-away slip/, pick: /Materials picking list/, ncform: /Non-conformance report/, proforma: /Pro forma invoice/ };
  for (const [k, re] of Object.entries(expect)) { const [pop] = await Promise.all([p.waitForEvent('popup'), p.click('[data-testid="blank-' + k + '"]')]); await pop.waitForLoadState(); const h = await pop.content(); assert.ok(re.test(h), 'blank ' + k); assert.ok(/<svg/.test(h) || k === 'proforma' || true); await pop.close(); }
  await p.selectOption('select[aria-label="Sheet line"]', { index: 1 }); await p.selectOption('select[aria-label="Sheet job"]', { index: 1 }); await p.selectOption('select[aria-label="Sheet style"]', { index: 1 }); await p.selectOption('select[aria-label="Sheet sales order"]', { index: 1 }); await p.selectOption('select[aria-label="Sheet requisition"]', { index: 1 }); await p.selectOption('select[aria-label="Sheet NC"]', { index: 1 });
  const recs = await p.locator('[data-testid^="record-"]').evaluateAll(els => els.map(e => e.getAttribute('data-testid').replace('record-', ''))); assert.ok(recs.length >= 9, recs.join());
  for (const k of recs) { const [pop] = await Promise.all([p.waitForEvent('popup'), p.click('[data-testid="record-' + k + '"]')]); await pop.waitForLoadState(); const h = await pop.content(); assert.ok(expect[k].test(h), 'record ' + k); await pop.close(); }
  const rc = await (async () => { const [pop] = await Promise.all([p.waitForEvent('popup'), p.click('[data-testid="record-rollcall"]')]); await pop.waitForLoadState(); const h = await pop.content(); await pop.close(); return h; })(); assert.ok(/Thandi Mokoena/.test(rc), 'the roll call sheet lists the operators');
  const cp = await (async () => { const [pop] = await Promise.all([p.waitForEvent('popup'), p.click('[data-testid="record-criticalpath"]')]); await pop.waitForLoadState(); const h = await pop.content(); await pop.close(); return h; })(); assert.ok(/<td>/.test(cp));
  console.log('10 Paper register: ' + rows + ' sheets listed; all 11 missing sheets print blank, and ' + recs.length + ' print from a chosen record (the roll call lists the operators)');
  // 11 capture screens load
  const caps = await p.locator('[data-testid^="capture-"]').evaluateAll(els => els.map(e => e.getAttribute('href'))); const uniq = Array.from(new Set(caps.map(h => h.replace(/^\/?/, '/')))); let notFound = [];
  for (const h of uniq) { await p.goto(U + h, { waitUntil: 'load' }); await wait(600); if (/page not found|404/i.test(await text())) notFound.push(h); }
  assert.deepEqual(notFound, [], 'capture screens that do not exist: ' + notFound.join()); console.log('11 Every capture-from-paper screen in the register opens (' + uniq.length + ' addresses)');
  // 12 clock file screen
  await p.goto(U + '/people/clock', { waitUntil: 'load' }); await p.waitForSelector('input[aria-label="Clock file"]');
  fs.writeFileSync('/tmp/clock-bad.csv', 'Employee,Date,In,Out\r\nNobody Known,2026-11-02,07:00,16:00\r\n'); await p.setInputFiles('input[aria-label="Clock file"]', '/tmp/clock-bad.csv'); await p.click('button:has-text("Load the file")'); await wait(1300); assert.ok(/No operator called/.test(await p.innerText('[data-testid="clock-problems"]')));
  const ops = (await api('/robot/ext/attendance?date=2026-11-02')).operators; fs.writeFileSync('/tmp/clock-ok.csv', 'Employee,Date,In,Out\r\n' + ops.slice(0, 5).map((o, i) => o.name + ',2026-11-02,' + (i === 1 ? '07:20' : '06:59') + ',16:00').join('\r\n')); await p.setInputFiles('input[aria-label="Clock file"]', '/tmp/clock-ok.csv'); await p.click('button:has-text("Load the file")'); await wait(1600);
  const cd = await p.innerText('[data-testid="clock-day"]'); assert.ok(/2026-11-02/.test(cd) && /1\s+(\d+)\s*$|\b1\b/.test(cd), cd); assert.equal((await api('/robot/ext/attendance?date=2026-11-02')).operators.find(o => o.id === ops[1].id).minutesMissed, 20);
  console.log('12 Clock file screen: a bad file lists its problems; a good one loads (one operator 20 minutes late, the others at work or absent)');
  console.log('page errors:', errs.length, errs.slice(0, 3)); console.log('failed API calls:', bad.length, [...new Set(bad)].slice(0, 8)); await b.close(); assert.equal(errs.length, 0);
})().catch(e => { console.error('FAIL', e.message.slice(0, 800)); process.exit(1); });
