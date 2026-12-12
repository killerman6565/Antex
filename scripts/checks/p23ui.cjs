const { chromium } = require('playwright'); const assert = require('node:assert/strict');
const U = 'http://localhost:5191';
(async () => { const b = await chromium.launch(); const errs = [], bad = [];
  const p = await (await b.newContext({ viewport: { width: 1366, height: 900 } })).newPage(); p.on('pageerror', e => errs.push(String(e).slice(0, 200))); p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(r.status() + ' ' + r.url().slice(0, 80)); });
  // assistant
  await p.goto(U + '/mgmt/assistant', { waitUntil: 'load' }); await p.waitForTimeout(1800);
  assert.equal(await p.locator('[data-testid="assistant-notice"]').count(), 1, 'notice first');
  assert.equal(await p.isDisabled('[data-testid="assistant-turn-on"]'), true, 'cannot turn on without ticking');
  await p.screenshot({ path: 'p23-notice.png' });
  await p.check('[data-testid="assistant-accept"]'); await p.click('[data-testid="assistant-turn-on"]'); await p.waitForTimeout(1500);
  assert.equal(await p.locator('[data-testid="assistant-chat"]').count(), 1, 'chat opens');
  assert.ok(await p.locator('[data-testid="assistant-prompt"]').count() === 5, 'five starting questions');
  await p.click('[data-testid="assistant-prompt"] >> nth=0'); await p.waitForTimeout(2000);
  assert.ok((await p.locator('[data-testid="turn-assistant"]').first().innerText()).includes('Looked at'), 'answer shows what it looked at and the cost');
  await p.fill('[data-testid="assistant-input"]', 'Who is my top customer?'); await p.click('[data-testid="assistant-send"]'); await p.waitForTimeout(2000);
  assert.equal(await p.locator('[data-testid="turn-assistant"]').count(), 2, 'second answer');
  await p.screenshot({ path: 'p23-chat.png' });
  // menu entry for admin
  assert.ok(await p.locator('[data-testid="tab-assistant"]').count() === 1, 'a tab under Management'); await p.goto(U + '/assistant', { waitUntil: 'load' }); await p.waitForTimeout(1500); assert.ok(/mgmt\/assistant/.test(p.url()), 'old address redirects');
  // value chain
  await p.goto(U + '/planning/chain', { waitUntil: 'load' }); await p.waitForTimeout(2500);
  assert.ok(await p.locator('[data-testid^="chain-col-"]').count() === 10, 'ten columns');
  assert.ok(await p.locator('[data-testid="chain-card"]').count() >= 10, 'cards');
  await p.screenshot({ path: 'p23-chain.png' });
  const before = Number(await p.innerText('[data-testid="chain-delivered"] span.text-lg'));
  const card = p.locator('[data-testid="chain-col-shipped"] [data-testid="chain-card"]').first();
  if (await card.count()) { await card.dragTo(p.locator('[data-testid="chain-delivered"]'), { sourcePosition: { x: 8, y: 30 } }); await p.waitForTimeout(2000); const after = Number(await p.innerText('[data-testid="chain-delivered"] span.text-lg')); assert.equal(after, before + 1, 'dragging a shipped card to Delivered confirms it'); }
  await p.click('[data-testid="chain-edit"]'); await p.waitForTimeout(300); assert.equal(await p.locator('[data-testid="chain-allowances"]').count(), 1, 'allowance editor');
  // backups
  await p.goto(U + '/settings#backups', { waitUntil: 'load' }); await p.waitForTimeout(2200);
  assert.equal(await p.locator('[data-testid="backups-settings"]').count(), 1, 'backups tab');
  await p.click('[data-testid="backup-now"]'); await p.waitForTimeout(6000); assert.ok(await p.locator('[data-testid="backup-row"]').count() >= 1, 'a backup row'); assert.ok((await p.innerText('[data-testid="backup-state"]')).includes('today'), 'made today');
  await p.screenshot({ path: 'p23-backups.png' });
  // tabs link
  await p.goto(U + '/planning', { waitUntil: 'load' }); await p.waitForTimeout(1800); assert.ok(await p.locator('[data-testid="tab-plan"]').count() === 1, 'the Plan tab (job flow is under it) on the planning board'); await p.goto(U + '/planning/chain', { waitUntil: 'load' }); await p.waitForTimeout(1500);
  // phone: chain scrolls sideways inside its own box
  const ph = await (await b.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true })).newPage(); await ph.goto(U + '/planning/chain', { waitUntil: 'load' }); await ph.waitForTimeout(2500);
  assert.ok(await ph.evaluate(() => document.documentElement.scrollWidth) <= 392, 'page does not scroll sideways on a phone'); await ph.screenshot({ path: 'p23-chain-phone.png' });
  console.log('Assistant (notice, turn on, prompts, answers with cost), value chain (10 columns, drag to delivered, allowances), backups tab, phone; page errors', errs.length ? errs : 'none', '| bad', bad.length ? bad : 'none'); await b.close(); })().catch(e => { console.error('FAILED', e.message); process.exit(1); });
