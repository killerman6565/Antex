// Tablet mode: every floor tablet fits one screen (nothing to scroll), and the main flows work by tapping. Needs the API on 8091 and the web preview on 5191.
const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const U = process.env.WEB || 'http://localhost:5191', A = 'http://localhost:8091/api';
(async () => { const b = await chromium.launch(); const errs = [], bad = [];
  const st = await (await fetch(A + '/kiosk/stations')).json(); const by = (k) => st.filter((s) => s.kind === k);
  let _p; const tick = async (n) => { try { await _p.waitForSelector('[data-testid="tablet-done"]', { timeout: 6000 }); } catch { const t = await _p.locator('[data-testid="tablet-error"]').allInnerTexts(); throw new Error('no green tick at step ' + n + (t.length ? ' (red: ' + t[0].replace(/\n/g, ' ') + ')' : '')); } await _p.click('[data-testid="tablet-done"]'); };
  for (const vp of [{ width: 1280, height: 800 }, { width: 1024, height: 768 }, { width: 768, height: 1024 }]) {
    const ctx = await b.newContext({ viewport: vp, hasTouch: true }); const p = await ctx.newPage(); _p = p; p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 500) bad.push(r.status() + ' ' + r.url().slice(0, 90)); });
    const fits = async (label) => { const r = await p.evaluate(() => { const de = document.documentElement; const f = document.querySelector('[data-testid="tablet-frame"]'); let maxB = 0; if (f) f.querySelectorAll('button,a,input').forEach(e => { const q = e.getBoundingClientRect(); if (q.width > 0) maxB = Math.max(maxB, q.bottom); }); return { sh: de.scrollHeight, ih: innerHeight, maxB, sw: de.scrollWidth, iw: innerWidth }; }); assert.ok(r.sh <= r.ih + 1, label + ' page scrolls: ' + JSON.stringify(r)); assert.ok(r.maxB <= r.ih + 1, label + ' a button is off the bottom: ' + JSON.stringify(r)); assert.ok(r.sw <= r.iw + 1, label + ' sideways scroll'); };
    const open = async (s) => { await p.goto(U + '/kiosk/s/' + s.id, { waitUntil: 'load' }); await p.waitForTimeout(1500); };
    // line home + flows
    const line = by('line')[0]; { const d = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10); const rows = (await (await fetch(A + '/robot/downtime?date=' + d + '&lineId=' + line.lineId)).json()).rows; for (const r of rows.filter((x) => x.open)) await fetch(A + '/robot/downtime/' + r.id + '/stop', { method: 'POST' }); }
    await open(line); assert.ok(await p.locator('[data-testid="tile"]').count() === 9, 'nine tiles on the line home'); await fits('line home ' + vp.width);
    if (vp.width === 1280) {
      await p.click('[data-label="Hour score"]'); await p.waitForTimeout(600); await fits('hour score'); await p.click('[data-testid="key-1"]'); await p.click('[data-testid="key-2"]'); await p.click('[data-testid="key-0"]');
      assert.equal(await p.locator('[data-testid="numpad-value"]').innerText(), '120'); await p.click('[data-testid="key-ok"]'); await p.waitForTimeout(1200);
      if (await p.locator('[data-testid="tablet-done"]').count() === 0) { await fits('why short'); await p.locator('[data-testid="tile"]').first().click(); await p.waitForTimeout(800); }
      assert.equal(await p.locator('[data-testid="tablet-done"]').count(), 1, 'a green tick after the hour'); await tick(1); await p.waitForTimeout(400);
      assert.ok(Number(await p.locator('[data-testid="line-total"]').innerText()) >= 120, 'the total went up');
      // stopped
      await p.click('[data-label="Stopped"]'); await p.waitForTimeout(600); await fits('stopped'); await p.locator('[data-testid="tile"]').first().click(); await p.waitForTimeout(900); await tick(2); await p.waitForTimeout(300);
      await p.click('[data-label="Stopped"]'); await p.waitForTimeout(700); assert.ok(await p.locator('[data-label="We are sewing again"]').count() === 1, 'stop shows the running stoppage'); await fits('stopped running'); await p.click('[data-label="We are sewing again"]'); await p.waitForTimeout(900); await tick(3);
      // machine broke
      await p.click('[data-label="Machine broke"]'); await p.waitForTimeout(800); await fits('which machine'); const mc = await p.locator('[data-testid="tile"]').count();
      if (mc > 0 && !(await p.locator('[data-testid="tablet-empty"]').count())) { await p.locator('[data-testid="tile"]').first().click(); await p.waitForTimeout(500); await fits('what is wrong'); await p.locator('[data-testid="tile"]').first().click(); await p.waitForTimeout(1000); assert.equal(await p.locator('[data-testid="tablet-done"], [data-testid="tablet-error"]').count(), 1, 'machine result shown'); await p.locator('[data-testid="tablet-done"], [data-testid="tablet-error"]').click(); }
      else await p.click('[data-testid="step-back"]');
      // bundle on
      const runs = (await (await fetch(A + '/robot/bundles')).json()).runs; const run = runs.find((r) => r.bundles - r.onLine >= 2); const detail = await (await fetch(A + '/robot/bundles/' + run.id)).json(); const nb = detail.bundles.find((x) => !x.onLine && !x.on_line);
      if (nb) { await p.click('[data-label="Bundle ON"]'); await p.waitForTimeout(500); await fits('scan on'); await p.fill('[data-testid="scan-input"]', 'R' + run.id + '-' + nb.no); await p.press('[data-testid="scan-input"]', 'Enter'); await p.waitForTimeout(900); assert.ok(/ON the line|already on/.test(await p.locator('[data-testid="tablet-done"]').innerText()), 'bundle on done'); await tick(4);
        await p.click('[data-label="Bundle OFF"]'); await p.waitForTimeout(400); await p.fill('[data-testid="scan-input"]', 'R' + run.id + '-' + nb.no); await p.press('[data-testid="scan-input"]', 'Enter'); await p.waitForTimeout(700); await fits('good or bad'); await p.click('[data-label="Some are bad"]'); await p.click('[data-testid="key-2"]'); await p.click('[data-testid="key-ok"]'); await p.waitForTimeout(500); await fits('bad why'); await p.locator('[data-testid="tile"]').first().click(); await p.waitForTimeout(1000); assert.ok(/OFF/.test(await p.locator('[data-testid="tablet-done"]').innerText()), 'bundle off done'); await tick(5); }
      // changeover
      await p.click('[data-label="Changeover"]'); await p.waitForTimeout(900); await fits('changeover'); await p.locator('[data-testid="tile"]').first().click(); await p.waitForTimeout(900); assert.ok(await p.locator('[data-label="We are up to speed"]').count() === 1, 'changeover running'); await p.click('[data-label="We are up to speed"]'); await p.waitForTimeout(900); assert.ok(/Changeover took/.test(await p.locator('[data-testid="tablet-done"]').innerText()), 'changeover done'); await tick(6);
      // call
      await p.click('[data-label="Call someone"]'); await p.waitForTimeout(700); await fits('call'); await p.locator('[data-testid="tile"]').first().click(); await p.waitForTimeout(900); assert.equal(await p.locator('[data-testid="tablet-done"]').count(), 1, 'call sent'); await tick(7);
    }
    // the other tablets
    for (const [k, sel] of [['cutting', null], ['store', null], ['workshop', null], ['gate', null], ['packing', null], ['examining', null]]) { const s = by(k)[0]; await open(s); await p.waitForTimeout(500); await fits(k + ' ' + vp.width); }
    if (vp.width === 1280) {
      // name
      await open(by('workshop')[0]); await p.click('[data-testid="tablet-who"]'); await p.fill('[data-testid="tablet-name-input"]', 'Sipho'); await p.click('[data-testid="tablet-name-ok"]');
      const t = p.locator('[data-testid="tile"]'); if (await t.count()) { await t.first().click(); await p.waitForTimeout(500); await fits('workshop fix'); await p.locator('[data-label="Changed the needle"]').click(); await p.waitForTimeout(900); assert.ok(/fixed/.test(await p.locator('[data-testid="tablet-done"]').innerText()), 'fixed'); await tick(8); }
      await open(by('cutting')[0]); const ct = p.locator('[data-testid="tile"]'); if (await ct.count()) { await ct.first().click(); await p.waitForTimeout(400); await fits('cut sheet'); }
      await open(by('store')[0]); await p.click('[data-label="Issue fabric"]'); await p.waitForTimeout(700); await fits('pick sheet'); await p.click('[data-testid="step-back"]'); await p.click('[data-label="What roll is this?"]'); await p.waitForTimeout(300); await p.fill('[data-testid="scan-input"]', 'DR-ST-01-0001'); await p.press('[data-testid="scan-input"]', 'Enter'); await p.waitForTimeout(900); assert.equal(await p.locator('[data-testid="roll-card"]').count(), 1, 'roll found'); await fits('roll card');
      // a module's Tablet tab opens the right station
      await p.goto(U + '/maintenance/', { waitUntil: 'load' }); await p.waitForTimeout(1200); await p.click('[data-testid="tab-tablet"]'); await p.waitForTimeout(1500); assert.ok(/kiosk\/s\//.test(p.url()), 'workshop tablet tab opens the station: ' + p.url());
      await p.goto(U + '/robot/', { waitUntil: 'load' }); await p.waitForTimeout(1200); await p.click('[data-testid="tab-tablet"]'); await p.waitForTimeout(1500); assert.ok(/kiosk/.test(p.url()) && await p.locator('[data-testid="station-tile"]').count() === 3, 'line tablet tab lists the three lines');
    }
    await ctx.close();
  }
  console.log('Tablets: fit one screen at three sizes, flows by tapping; bad responses', bad.length ? bad : 'none', '; page errors', errs.length ? errs : 'none'); await b.close(); })().catch(e => { console.error('FAILED', e.message); process.exit(1); });
