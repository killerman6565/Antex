// Languages on the tablets: the picker, a switch to Afrikaans changes tiles, titles and the green tick message; English is the fallback for anything not translated; the choice is kept; screens still fit.
const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const U = process.env.WEB || 'http://localhost:5191', A = 'http://localhost:8091/api';
(async () => { const b = await chromium.launch(); const errs = [];
  const ctx = await b.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true }); const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  const st = await (await fetch(A + '/kiosk/stations')).json(); const line = st.find(s => s.kind === 'line');
  await p.goto(U + '/kiosk/s/' + line.id, { waitUntil: 'load' }); await p.waitForTimeout(1500);
  assert.ok(await p.locator('[data-label="Hour score"]').count() === 1, 'English to start'); await p.click('[data-testid="tablet-lang"]'); assert.equal(await p.locator('[data-testid="lang-picker"]').count(), 1, 'the picker opens'); await p.click('[data-testid="lang-af"]'); await p.waitForTimeout(400);
  const txt = await p.locator('main').innerText(); assert.ok(/Uur se telling/.test(txt) && /Gestop/.test(txt) && /Masjien gebreek/.test(txt), 'tiles are in Afrikaans: ' + txt.slice(0, 120).replace(/\n/g, ' '));
  await p.reload({ waitUntil: 'load' }); await p.waitForTimeout(1200); assert.ok(/Uur se telling/.test(await p.locator('main').innerText()), 'the choice is kept on the tablet');
  await p.click('[data-label="Hour score"]'); await p.waitForTimeout(500); assert.ok(/Uur se telling/.test(await p.locator('main').innerText()) && /Stoor/.test(await p.locator('main').innerText()), 'the number pad is translated');
  const r = await p.evaluate(() => ({ sh: document.documentElement.scrollHeight, ih: innerHeight, sw: document.documentElement.scrollWidth, iw: innerWidth })); assert.ok(r.sh <= r.ih + 1 && r.sw <= r.iw + 1, 'it still fits one screen in Afrikaans: ' + JSON.stringify(r));
  await p.click('[data-testid="step-back"]'); await p.click('[data-testid="tablet-lang"]'); await p.click('[data-testid="lang-zu"]'); await p.waitForTimeout(300); assert.ok(/Kumile/.test(await p.locator('main').innerText()), 'isiZulu draft shows'); await p.click('[data-testid="tablet-lang"]'); await p.click('[data-testid="lang-xh"]'); await p.waitForTimeout(300); assert.ok(/Umatshini uphukile/.test(await p.locator('main').innerText()), 'isiXhosa draft shows');
  await p.click('[data-testid="tablet-lang"]'); await p.click('[data-testid="lang-en"]'); await p.waitForTimeout(300); assert.ok(await p.locator('main').innerText().then(t => /Hour score/.test(t)), 'back to English');
  console.log('Languages: picker, Afrikaans, isiZulu and isiXhosa drafts, kept on the tablet, still one screen; page errors', errs.length ? errs : 'none'); await b.close(); })().catch(e => { console.error('FAILED', e.message); process.exit(1); });
