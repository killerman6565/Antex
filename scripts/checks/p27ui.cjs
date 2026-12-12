// Camera scanning on the tablets. Chromium is started with a fake camera that films a QR code (set CAMERA_FILE to a .y4m of a QR saying R<run>-<bundle>), and with BarcodeDetector removed
// so the JavaScript reader (zxing) is the one that has to read it, as on an iPad.
const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const U = process.env.WEB || 'http://localhost:5191', A = 'http://localhost:8091/api'; const FILE = process.env.CAMERA_FILE || '/tmp/zx/qr.y4m'; const CODE = process.env.CAMERA_CODE || 'R7-15';
(async () => { const b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--use-file-for-fake-video-capture=' + FILE] }); const errs = [];
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true, permissions: ['camera'] }); await ctx.addInitScript(() => { try { delete window.BarcodeDetector; } catch { window.BarcodeDetector = undefined; } });
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  const st = await (await fetch(A + '/kiosk/stations')).json(); const line = st.find(s => s.kind === 'line');
  await p.goto(U + '/kiosk/s/' + line.id, { waitUntil: 'load' }); await p.waitForTimeout(1500);
  await p.click('[data-label="Bundle ON"]'); await p.waitForTimeout(400); await p.click('[data-testid="scan-camera"]');
  await p.waitForSelector('[data-testid="tablet-camera"]'); await p.waitForSelector('[data-testid="tablet-done"]', { timeout: 15000 });
  const t = await p.locator('[data-testid="tablet-done"]').innerText(); assert.ok(/ON the line|already on/.test(t), 'the camera read ' + CODE + ' and put the bundle on the line: ' + t);
  assert.equal(await p.locator('[data-testid="tablet-camera"]').count(), 0, 'the camera closed after one code');
  console.log('Camera: the JavaScript reader decoded the QR from a (fake) camera feed and the bundle went on the line:', t.replace(/\n/g, ' ')); console.log('page errors', errs.length ? errs : 'none'); await b.close(); })().catch(e => { console.error('FAILED', e.message); process.exit(1); });
