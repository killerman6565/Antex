const assert = require('node:assert/strict');
const B = 'http://localhost:8091/api';
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); let j = null; try { j = await r.json(); } catch {} return { s: r.status, j }; };
(async () => {
  let r;
  // 1. an order saved on the old screen gets a colourway, an ALL row, a customer and a style
  r = await call('POST', '/om/orders', { client: 'Phase Two Test Co', deliveryDate: '2026-12-20', orderNo: 'P2-TEST-1', styleName: 'Test Golfer', colour: 'Navy', orderedQuantity: 1000, materialDeliveryDate: '', garmentType: 'Golfers', status: 'On-Line' });
  assert.equal(r.s, 201, 'create order ' + JSON.stringify(r.j)); const id = r.j.id;
  r = await call('GET', '/om/jobs/' + id + '/units');
  assert.equal(r.j.sized, false); assert.equal(r.j.colourways.length, 1); assert.equal(r.j.colourways[0].units[0].size, 'ALL'); assert.equal(r.j.totals.ordered, 1000);
  console.log('1 old-screen create: one colourway, one ALL row of 1000 ok');
  r = await call('GET', '/om/jobs/' + id + '/summary');
  assert.ok(r.j.customer.id && r.j.style.id, 'customer and style linked'); assert.equal(r.j.customer.name, 'Phase Two Test Co'); assert.equal(r.j.style.styleNo, 'Test Golfer');
  console.log('  summary: customer', r.j.customer.code, 'style', r.j.style.styleNo, 'state', r.j.state);
  // 2. an old-screen edit of the quantity is mirrored into the ALL row
  r = await call('PUT', '/om/orders/' + id, { orderedQuantity: 1200, cutQuantity: 300 });
  assert.equal(r.s, 200); r = await call('GET', '/om/jobs/' + id + '/units');
  assert.equal(r.j.totals.ordered, 1200); assert.equal(r.j.totals.cut, 300);
  console.log('2 old-screen edit mirrored into the ALL row ok');
  // 3. a size matrix: totals and the old quantities become the sums
  r = await call('PUT', '/om/jobs/' + id + '/units', { colourways: [
    { colour: 'Navy', units: [{ size: 'S', ordered: 200 }, { size: 'M', ordered: 400 }, { size: 'L', ordered: 300 }] },
    { colour: 'White', units: [{ size: 'S', ordered: 100 }, { size: 'M', ordered: 200 }, { size: 'L', ordered: 100 }] } ] });
  assert.equal(r.s, 200, JSON.stringify(r.j)); assert.equal(r.j.totals.ordered, 1300); assert.equal(r.j.sized, true);
  r = await call('GET', '/om/orders/' + id); assert.equal(r.j.orderedQuantity, 1300); assert.equal(r.j.colour, 'Navy, White'); assert.equal(r.j.balance, 1300);
  console.log('3 size matrix: 2 colours x 3 sizes = 1300, old fields follow (colour "' + r.j.colour + '")');
  // 4. an old-screen quantity on a sized job is overwritten by the matrix
  r = await call('PUT', '/om/orders/' + id, { orderedQuantity: 5 }); assert.equal(r.j.orderedQuantity, 1300);
  console.log('4 old-screen quantity on a sized job is ignored (stays 1300) ok');
  // 5. counts survive a matrix edit
  await fetch(B + '/om/jobs/' + id + '/units').then(x => x.json());
  r = await call('PUT', '/om/jobs/' + id + '/units', { colourways: [{ colour: 'Navy', units: [{ size: 'S', ordered: 250, online: 40 }, { size: 'M', ordered: 400 }] }] });
  assert.equal(r.j.totals.ordered, 650); assert.equal(r.j.totals.online, 40);
  r = await call('PUT', '/om/jobs/' + id + '/units', { colourways: [{ colour: 'Navy', units: [{ size: 'S', ordered: 260 }, { size: 'M', ordered: 400 }] }] });
  assert.equal(r.j.totals.online, 40, 'online count kept when not sent');
  console.log('5 counts not sent are kept (online 40 survived) ok');
  // 6. validation
  assert.equal((await call('PUT', '/om/jobs/' + id + '/units', { colourways: [] })).s, 400);
  assert.equal((await call('PUT', '/om/jobs/' + id + '/units', { colourways: [{ colour: 'A', units: [{ size: 'S' }, { size: 's' }] }] })).s, 400);
  assert.equal((await call('PUT', '/om/jobs/' + id + '/units', { colourways: [{ colour: 'A', units: [{ size: 'S' }] }, { colour: 'a', units: [{ size: 'S' }] }] })).s, 400);
  assert.equal((await call('GET', '/om/jobs/99999/summary')).s, 404);
  console.log('6 validation: empty, duplicate size, duplicate colour, unknown job all refused');
  // 7. deleting the job removes its colours and units
  assert.equal((await call('DELETE', '/om/orders/' + id)).s, 204);
  console.log('7 delete ok');
  console.log('PHASE 2 JOB CHECKS PASSED');
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
