const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const U = 'http://localhost:5191';
(async () => { const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1366, height: 900 } })).newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
  await p.goto(U + '/settings#induction', { waitUntil: 'load' }); await p.waitForTimeout(2500); assert.ok(await p.locator('[data-testid="induction-template-row"]').count() >= 8, 'template rows');
  await p.fill('[aria-label="Day for step 1"]', '1'); await p.click('[data-testid="induction-template-save"]'); await p.waitForTimeout(1500); assert.ok((await p.innerText('body')).includes('Saved.'), 'saved');
  await p.goto(U + '/settings#utilities', { waitUntil: 'load' }); await p.waitForTimeout(1800); assert.equal(await p.locator('[data-testid="utilities-setup-link"]').count(), 1, 'link');
  await p.goto(U + '/settings#rules', { waitUntil: 'load' }); await p.waitForTimeout(2500); const t = await p.innerText('body'); assert.ok(/Counts as able to run an operation/.test(t) && /Training plan looks ahead/.test(t) && /Team bonus calculator/.test(t), 'people rules in Business rules');
  console.log('Settings: induction checklist editor saves, meters link, people rules in Business rules; page errors', errs.length ? errs : 'none'); await b.close(); })().catch(e => { console.error('FAILED', e.message); process.exit(1); });
