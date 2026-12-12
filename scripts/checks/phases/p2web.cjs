const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 860 } });
  const errs = [], bad = [];
  p.on('pageerror', e => errs.push(String(e).slice(0, 140)));
  p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 140)); });
  p.on('response', r => { if (r.url().includes('/api/') && r.status() >= 400) bad.push(r.status() + ' ' + r.url().replace(/^.*\/api/, '/api')); });
  const id = (await (await fetch('http://localhost:8091/api/plm/styles?status=adopted')).json())[0].id;
  const pages = [['/styles', 'styles'], ['/styles/s/' + id, 'style'], ['/styles/range', 'range'], ['/styles/organisation', 'org'], ['/sales', 'book'], ['/sales/customers', 'cust'], ['/sales/proposals', 'props'], ['/sales/price-lists', 'prices']];
  for (const [path, file] of pages) {
    errs.length = 0; bad.length = 0;
    await p.goto('http://localhost:5191' + path, { waitUntil: 'load' }); await p.waitForTimeout(1800);
    const t = (await p.innerText('body')).replace(/\s+/g, ' ');
    console.log(path.slice(0, 34).padEnd(36), 'errors', errs.length, 'bad api', JSON.stringify(bad), '| rows', await p.locator('tr').count(), '|', t.slice(150, 235));
    if (errs.length) console.log('   ', errs.join(' || '));
    await p.screenshot({ path: process.argv[2] + '/p2-' + file + '.png' });
  }
  await b.close();
})();
