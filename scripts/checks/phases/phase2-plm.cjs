const assert = require('node:assert/strict');
const B = 'http://localhost:8091/api';
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
(async () => {
  let r; const T = String(Date.now()).slice(-6);
  // organisation
  r = await call('POST', '/plm/organisation/seasons', { name: 'Summer ' + T, starts: '2026-10-01', ends: '2027-03-31' }); assert.equal(r.s, 201); const season = r.j;
  r = await call('POST', '/plm/organisation/seasons', { name: 'Summer ' + T }); assert.equal(r.s, 400, 'duplicate season refused');
  r = await call('POST', '/plm/organisation/categories', { name: 'Golf tops ' + T }); assert.equal(r.s, 201); const cat = r.j;
  r = await call('PUT', '/plm/organisation/categories/' + cat.id, { active: false }); assert.equal(r.j.active, false);
  await call('PUT', '/plm/organisation/categories/' + cat.id, { active: true });
  assert.equal((await call('POST', '/plm/organisation/nonsense', { name: 'x' })).s, 404);
  console.log('organisation lists: create, duplicate refused, switch off and on, unknown list 404 ok');
  // size scale
  r = await call('POST', '/plm/size-scales', { name: 'Adult S-XL ' + Date.now(), sizes: 'S, M, L, XL, m' }); assert.equal(r.s, 201); assert.deepEqual(r.j.sizes, ['S', 'M', 'L', 'XL']); const scale = r.j;
  console.log('size scale: duplicate size "m" dropped, order kept', scale.sizes.join(' '));
  // style
  r = await call('POST', '/plm/styles', { styleNo: 'GLF-' + T, name: 'Club golfer', customerName: 'Savanna Sportswear', seasonId: season.id, categoryId: cat.id, sizeScaleId: scale.id, smv: 8.7, garmentTypeId: 'gt-golfers' });
  assert.equal(r.s, 201, JSON.stringify(r.j)); const st = r.j; assert.equal(st.customer.name, 'Savanna Sportswear'); assert.equal(st.status, 'development');
  assert.equal((await call('POST', '/plm/styles', { styleNo: ('glf-' + T), customerName: 'Savanna Sportswear' })).s, 400, 'same number same customer refused');
  assert.equal((await call('POST', '/plm/styles', { styleNo: 'GLF-' + T, customerName: 'Harbour Workwear' })).s, 201, 'same number other customer allowed');
  console.log('style: created, duplicate per customer refused, other customer allowed ok');
  assert.equal((await call('PUT', '/plm/styles/' + st.id, { status: 'flying' })).s, 400);
  r = await call('PUT', '/plm/styles/' + st.id, { status: 'sampling', revision: 2 }); assert.equal(r.j.status, 'sampling'); assert.equal(r.j.revision, 2);
  // colourways
  r = await call('POST', '/plm/styles/' + st.id + '/colourways', { code: 'NVY', name: 'Navy' }); assert.equal(r.s, 201);
  assert.equal((await call('POST', '/plm/styles/' + st.id + '/colourways', { code: 'nvy' })).s, 400);
  await call('POST', '/plm/styles/' + st.id + '/colourways', { code: 'WHT', name: 'White' });
  // BOM: draft, approve, next version
  r = await call('PUT', '/plm/styles/' + st.id + '/bom', { lines: [
    { kind: 'fabric', description: 'Pique navy', consumption: 0.85, wastagePct: 5, uom: 'm', width: '160', unitCost: 62.5 },
    { kind: 'trim', description: 'Buttons 4 hole', consumption: 3, uom: 'ea', unitCost: 0.4 } ] });
  assert.equal(r.s, 200); assert.equal(r.j.boms.length, 1); assert.equal(r.j.boms[0].lines.length, 2); assert.equal(r.j.boms[0].version, 1);
  assert.equal((await call('PUT', '/plm/styles/' + st.id + '/bom', { lines: [{ kind: 'fabric' }] })).s, 400, 'a line needs a description');
  r = await call('POST', '/plm/styles/' + st.id + '/bom/approve', { by: 'Test' }); assert.equal(r.j.boms[0].status, 'approved');
  assert.equal((await call('POST', '/plm/styles/' + st.id + '/bom/approve', {})).s, 400, 'nothing left to approve');
  r = await call('PUT', '/plm/styles/' + st.id + '/bom', { lines: [{ kind: 'fabric', description: 'Pique navy', consumption: 0.9 }] });
  assert.equal(r.j.boms.length, 2); const v2 = r.j.boms.find(b => b.version === 2); assert.equal(v2.status, 'draft'); assert.equal(r.j.boms.find(b => b.version === 1).status, 'approved'); assert.equal(r.j.boms.find(b => b.version === 1).lines.length, 2);
  console.log('BOM: draft v1, approve, edit makes draft v2 and v1 stays approved with its 2 lines ok');
  // spec
  r = await call('PUT', '/plm/styles/' + st.id + '/spec', { points: [
    { code: 'A', name: 'Chest width', toleranceMinus: 1, tolerancePlus: 1, values: { S: 52, M: 55, L: 58 } },
    { code: 'B', name: 'Body length', toleranceMinus: 1.5, tolerancePlus: 1.5, values: { S: 68, M: 70, L: 72 } } ] });
  assert.equal(r.j.specPoints.length, 2); assert.equal(r.j.specPoints[0].values.M, 55); assert.equal(r.j.specPoints[1].toleranceMinus, 1.5);
  console.log('spec: 2 points with values by size ok');
  // samples
  r = await call('POST', '/plm/styles/' + st.id + '/samples', { kind: 'fit', requestedAt: '2026-11-01' }); assert.equal(r.j.samples[0].round, 1);
  r = await call('POST', '/plm/styles/' + st.id + '/samples', { kind: 'fit' }); assert.equal(r.j.samples.filter(x => x.kind === 'fit').pop().round, 2);
  r = await call('PUT', '/plm/samples/' + r.j.samples[0].id, { outcome: 'approved', comments: 'Good fit' }); assert.equal(r.j.samples[0].outcome, 'approved');
  assert.equal((await call('PUT', '/plm/samples/' + r.j.samples[0].id, { outcome: 'maybe' })).s, 400);
  console.log('samples: rounds count up, outcome saved, bad outcome refused ok');
  // list filters
  r = await call('GET', '/plm/styles?q=glf-' + T + '&status=sampling'); assert.ok(r.j.find(x => x.id === st.id)); assert.equal(r.j.find(x => x.id === st.id).colourways, 2);
  assert.equal((await call('GET', '/plm/styles?q=zzz-no-such-style')).j.length, 0);
  assert.equal((await call('GET', '/plm/styles/nope')).s, 404);
  console.log('style list filters and 404 ok');
  // range plan
  r = await call('POST', '/plm/range-plans', { seasonId: season.id, plannedOptions: 6 }); assert.equal(r.s, 201);
  // ---- sales ----
  r = await call('POST', '/sales/customers', { name: 'Test Retail ' + T, vatNo: '4123456789', paymentTermsDays: 45, shipTo: [{ code: 'DC1', name: 'Cape Town DC', address: '1 Main Rd', dc: true }], contacts: [{ name: 'Sam', email: 'sam@example.invalid' }] });
  assert.equal(r.s, 201); assert.equal(r.j.paymentTermsDays, 45); assert.equal(r.j.shipTo[0].dc, true); const cu = r.j;
  assert.equal((await call('POST', '/sales/customers', { name: ('test retail ' + T) })).s, 400, 'case-insensitive duplicate refused');
  r = await call('PUT', '/sales/customers/' + cu.id, { vatTreatment: 'ZERO', code: 't' + T }); assert.equal(r.j.vatTreatment, 'ZERO'); assert.equal(r.j.code, ('T' + T));
  r = await call('GET', '/sales/customers'); assert.ok(r.j.find(c => c.id === cu.id)); assert.ok(r.j.every(c => typeof c.jobs === 'number'));
  console.log('customers: create with ship-to and contacts, duplicate refused (any case), edit, list with counts ok');
  r = await call('GET', '/sales/proposals'); assert.ok(r.j.length >= 6); const states = new Set(r.j.map(p => p.status));
  console.log('proposals: ' + r.j.length + ' listed, sales statuses ' + [...states].join(', '));
  await call('POST', '/reasons', { kind: 'lost_quote', name: 'Price too high' }); await call('POST', '/reasons', { kind: 'lost_quote', name: 'Other' });
  const reason = (await call('GET', '/reasons?kind=lost_quote')).j.reasons.find(x => x.name === 'Price too high');
  const prop = (await call('GET', '/sales/proposals')).j.find(p => p.status === 'quoted');
  assert.equal((await call('PUT', '/sales/proposals/' + prop.id + '/lost', {})).s, 400, 'a reason is required');
  r = await call('PUT', '/sales/proposals/' + prop.id + '/lost', { reasonId: reason.id }); assert.equal(r.s, 200, JSON.stringify(r.j)); assert.equal(r.j.status, 'lost');
  assert.equal((await call('GET', '/sales/proposals')).j.find(p => p.id === prop.id).lostReason, 'Price too high');
  const other = (await call('GET', '/reasons?kind=lost_quote')).j.reasons.find(x => x.name === 'Other');
  const prop2 = (await call('GET', '/sales/proposals')).j.find(p => p.status === 'enquiry' || p.status === 'quoted');
  if (prop2) assert.equal((await call('PUT', '/sales/proposals/' + prop2.id + '/lost', { reasonId: other.id })).s, 400, 'Other needs a note');
  console.log('lost proposal: reason required, saved on the proposal, Other needs a note ok');
  // price list
  r = await call('POST', '/sales/price-lists', { name: 'Savanna S27 ' + T, customerId: st.customer.id, seasonId: season.id, validFrom: '2026-10-01', lines: [{ styleId: st.id, price: 118.5 }] });
  assert.equal(r.s, 201, JSON.stringify(r.j)); assert.equal(r.j.lines[0].styleNo, 'GLF-' + T); const pl = r.j;
  r = await call('PUT', '/sales/price-lists/' + pl.id, { name: 'Savanna S27 ' + T, customerId: st.customer.id, lines: [{ styleId: st.id, price: 121 }] }); assert.equal(r.j.lines[0].price, 121);
  assert.equal((await call('POST', '/sales/price-lists', { name: 'bad', lines: [{ styleId: st.id, price: -1 }] })).s, 400);
  console.log('price lists: create, replace lines, negative price refused ok');
  r = await call('GET', '/sales/order-book'); assert.ok(r.j.length > 0 && r.j.every(x => x.unitsOpen >= 0));
  console.log('order book: ' + r.j.length + ' customers, top ' + r.j[0].customer + ' ' + r.j[0].unitsOpen + ' units open');
  console.log('PHASE 2 STYLES AND SALES CHECKS PASSED');
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
