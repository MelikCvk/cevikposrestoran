// Satın alma isteği, teklif, onay, mal kabul; dönemsel sayım raporu ve dönem kapanışı.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';

let s; let un; let et; let a; let b; const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data).slice(0, 300)); return r.data; };
before(async () => { s = await startSystem(); un = ok(await s.api('/ingredients', { name: 'Un', unit: 'g' }), 201).id; et = ok(await s.api('/ingredients', { name: 'Et', unit: 'g' }), 201).id; a = ok(await s.api('/suppliers', { name: 'A Gıda' }), 201).id; b = ok(await s.api('/suppliers', { name: 'B Gıda' }), 201).id; });
after(() => s?.stop());
const orders = async () => ok(await s.api('/purchase-orders/manage'));

test('istek, teklif, onay ve mal kabul', async () => {
  assert.equal((await s.as('garson', '/purchase-orders', { items: [{ ingredient_id: un, qty: 1 }] })).status, 403); assert.equal((await s.api('/purchase-orders', { items: [] })).status, 400);
  const id = ok(await s.api('/purchase-orders', { items: [{ ingredient_id: un, qty: 10_000 }, { ingredient_id: et, qty: 5000 }] }), 201).id; const offer = (supplier_id, prices) => s.api(`/purchase-orders/${id}/offers`, { supplier_id, prices }, 'PUT');
  assert.equal((await s.api(`/purchase-orders/${id}/approve`, { supplier_id: a })).status, 404, 'teklifsiz onay yok'); ok(await offer(a, { [un]: 30_000, [et]: 250_000 })); ok(await offer(b, { [un]: 28_000 })); ok(await offer(b, { [un]: 27_000 })); assert.equal((await offer(b, {})).status, 400);
  let o = (await orders())[0]; assert.deepEqual(o.offers.map((f) => [f.supplier, f.total]), [['B Gıda', 27_000], ['A Gıda', 280_000]]); ok(await s.api(`/purchase-orders/${id}/approve`, { supplier_id: a })); assert.equal((await offer(b, { [un]: 1 })).status, 409); assert.equal((await s.api(`/purchase-orders/${id}/approve`, { supplier_id: b })).status, 409);
  const bill = (supplier_id) => s.api('/purchases', { supplier_id, order_id: id, lines: [{ ingredient_id: un, qty: 10_000, total: 31_000 }, { ingredient_id: et, qty: 5000, total: 250_000 }] });
  assert.equal((await bill(b)).status, 409, 'başka tedarikçinin faturası bağlanmaz'); assert.equal((await one(s.local, 'select stock::float q from ingredients where id = $1', [un])).q, 0, 'reddedilen fatura stok girmez'); ok(await bill(a), 201); assert.equal((await bill(a)).status, 409);
  o = (await orders())[0]; assert.equal(o.status, 'received'); assert.equal(o.received_total, 281_000); assert.equal(o.total, 280_000);
  const no = ok(await s.api('/purchase-orders', { items: [{ ingredient_id: un, qty: 1 }] }), 201).id; assert.equal((await s.api(`/purchase-orders/${no}/reject`, {})).status, 400); ok(await s.api(`/purchase-orders/${no}/reject`, { reason: 'Gerek yok' })); assert.equal((await orders()).find((x) => x.id === no).reason, 'Gerek yok');
});

test('sayım raporu: açılış, giren, satılan, fire ve fark', async () => {
  const count = (items) => s.api('/stock/count', { items: items.map(([ingredient_id, qty]) => ({ ingredient_id, qty })) }); ok(await s.api('/stock/count-plan', { every: 7 }, 'PUT')); assert.equal(ok(await s.api('/stock/counts')).due, true); ok(await count([[un, 10_000]]), 201); assert.equal(ok(await s.api('/stock/counts')).due, true, 'eksik sayım dönemi kapatmaz'); ok(await count([[un, 10_000], [et, 5000]]), 201);
  let c = ok(await s.api('/stock/counts')); assert.equal(c.due, false); assert.equal(c.counts[0].complete, true);
  ok(await s.api(`/products/${s.products['Lahmacun'].id}/recipe`, { items: [{ ingredient_id: un, qty: 100 }] }, 'PUT')); const o = ok(await s.add(0, 'Lahmacun', { qty: 3 }), 201); await s.pay(o, o.total); ok(await s.api(`/ingredients/${un}/moves`, { kind: 'purchase', qty: 2000, total: 6000 }), 201); ok(await s.api(`/ingredients/${un}/moves`, { kind: 'waste', qty: 200, note: 'x' }), 201);
  ok(await count([[un, 11_000], [et, 5000]]), 201); c = ok(await s.api('/stock/counts')); const i = ok(await s.api(`/stock/counts/${c.counts[0].id}`)).items.find((x) => x.id === un);
  assert.deepEqual([i.opening, i.bought, i.sold, i.waste, i.other, i.expected, i.counted, i.diff], [10_000, 2000, 300, 200, 0, 11_500, 11_000, -500]); assert.ok(i.diff_cost < 0); assert.equal(c.counts[0].diff, i.diff_cost);
});

test('kapanan döneme kayıt girilmez, açılınca girilir', async () => {
  const today = (await one(s.local, `select (((now() at time zone 'Europe/Istanbul') - interval '5 hours')::date)::text d`)).d; const plus = (n) => new Date(Date.parse(today) + n * 864e5).toISOString().slice(0, 10); const spend = (day) => s.api('/expenses', { category: 'Kira', amount: 100, method: 'bank', day });
  ok(await spend(plus(-3)), 201); assert.equal((await s.api('/finance/period', { until: today }, 'PUT')).status, 400); assert.equal((await s.as('garson', '/finance/period', { until: plus(-2) }, 'PUT')).status, 403); ok(await s.api('/finance/period', { until: plus(-2) }, 'PUT'));
  assert.equal((await spend(plus(-2))).status, 409); ok(await spend(plus(-1)), 201); const f = ok(await s.api(`/finance?from=${plus(-5)}&to=${today}`)); assert.equal(f.closed_until, plus(-2)); const old = f.expenses.find((x) => x.day === plus(-3)); assert.equal((await s.api(`/expenses/${old.id}`, undefined, 'DELETE')).status, 409);
  assert.equal((await s.api(`/suppliers/${a}/payments`, { amount: 100, method: 'bank', day: plus(-4) })).status, 409); assert.equal((await s.api('/purchases', { supplier_id: a, day: plus(-4), lines: [{ ingredient_id: un, qty: 1, total: 1 }] })).status, 409); assert.equal((await s.api(`/staff/${s.ids.garson}/payments`, { kind: 'bonus', amount: 100, day: plus(-4) })).status, 409);
  ok(await s.api('/finance/period', { until: null }, 'PUT')); ok(await spend(plus(-2)), 201);
});
