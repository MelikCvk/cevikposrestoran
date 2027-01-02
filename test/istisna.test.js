// KDV istisnalı (diplomatik) satış.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';

let s; const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data).slice(0, 300)); return r.data; };
before(async () => { s = await startSystem(); });
after(() => s?.stop());
const exempt = (o, body = { name: 'X Büyükelçiliği', doc_no: 'D-1' }, as = 'sahip') => s.as(as, `/orders/${o.id}/exempt`, body);

test('istisna KDV’yi düşer, satırları kilitler ve kaldırılınca aynen geri döner', async () => {
  const c = s.menu.categories.find((x) => x.name === 'Tatlılar').id; ok(await s.api('/campaigns', { name: '3 al 2 öde', kind: 'deal', buy_qty: 3, pay_qty: 2, category_id: c, days: [1, 2, 3, 4, 5, 6, 7], start_time: '00:00', end_time: '00:00' }), 201);
  await s.add(0, 'Künefe', { qty: 3 }); let o = ok(await s.add(0, 'Lahmacun', { qty: 2 }), 201); const before = o; const rows = (x) => x.items.map((i) => [i.id, i.unit_price, i.qty, i.deal_price]).sort(); const rates = async () => (await s.local.query('select id, vat_rate from order_items where order_id = $1 order by id', [o.id])).rows; const old = await rates();
  assert.equal((await exempt(o)).status, 409, 'ayar kapalı'); ok(await s.api('/settings', { exempt_sales: true }, 'PUT')); assert.equal((await exempt(o, { name: 'X' })).status, 400); assert.equal((await exempt(o, undefined, 'garson')).status, 403);
  o = ok(await exempt(o)); const net = before.items.filter((i) => i.status === 'active').reduce((a, i) => a + Math.round((i.unit_price * 100) / (100 + old.find((r) => r.id === i.id).vat_rate)) * i.qty, 0); assert.equal(o.total, net); assert.equal(o.exempt, 'X Büyükelçiliği'); assert.ok((await rates()).every((r) => r.vat_rate === 0)); assert.equal((await exempt(o)).status, 409);
  const i = o.items.find((x) => x.product_name === 'Lahmacun'); for (const r of [s.add(0, 'Ayran'), s.api(`/items/${i.id}/void`, { qty: 1 }), s.api(`/items/${i.id}/comp`, { qty: 1, reason: 'x' }), s.api(`/items/${i.id}/price`, { price: 1, reason: 'x' }), s.api(`/orders/${o.id}/move`, { table_id: s.tables[5].id })]) assert.match((await r).data.error, /istisnayı kaldırın/);
  const other = ok(await s.add(1, 'Ayran'), 201); assert.equal((await s.api(`/orders/${other.id}/move`, { table_id: s.tables[0].id })).status, 409, 'istisnalı adisyona birleştirilmez');
  o = ok(await exempt(o, { on: false })); assert.equal(o.total, before.total); assert.deepEqual(rows(o), rows(before)); assert.deepEqual(await rates(), old); assert.equal(o.exempt, null); ok(await s.add(0, 'Ayran'), 201);
});

test('istisnalı satış raporda ayrı görünür, kişi bilgisi merkeze gitmez', async () => {
  let o = ok(await s.add(2, 'Lahmacun', { qty: 2 }), 201); const gross = o.total; o = ok(await exempt(o)); ok(await s.api(`/orders/${o.id}/receipt`, {})); ok(await s.pay(o, 100)); assert.equal((await exempt(o, { on: false })).status, 409, 'ödemeden sonra değişmez'); ok(await s.pay(o, o.total - 100));
  const r = ok(await s.api('/reports/range')); const x = r.exempt.at(-1); assert.equal(x.total, o.total); assert.equal(x.vat, gross - o.total); assert.equal(x.doc_no, 'D-1'); assert.match((await s.api('/reports/range?format=csv')).data, /D-1/);
  const day = ok(await s.api('/reports/day')); assert.ok(day); const zero = (await one(s.local, `select sum(unit_price * qty)::int t from order_items where order_id = $1 and vat_rate = 0`, [o.id])).t; assert.equal(zero, o.total);
  assert.equal((await one(s.local, `select count(*)::int n from outbox where payload::text like '%Büyükelçiliği%'`)).n, 0);
});
