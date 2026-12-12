const { chromium } = require('playwright'); const assert = require('node:assert/strict');
(async () => { const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: 1366, height: 700 } })).newPage();
  for (const path of ['/maintenance', '/people', '/finance', '/sales']) {
    await p.goto('http://localhost:5191' + path, { waitUntil: 'load' }); await p.waitForTimeout(1800);
    const r = await p.evaluate(() => { const box = document.querySelector('aside[data-sidebar-scroll]'); const el = box.querySelector('[data-active-module]'); return { gap: Math.round(el.getBoundingClientRect().top - box.getBoundingClientRect().top), scrolled: Math.round(box.scrollTop), label: el.textContent.slice(0, 20) }; });
    console.log(path, JSON.stringify(r)); assert.ok(r.gap >= 0 && r.gap < 30, 'active module is at the top of the menu');
    if (path === '/maintenance') await p.screenshot({ path: 'p21-menu.png' });
  }
  await b.close(); })().catch(e => { console.error('FAILED', e.message); process.exit(1); });
