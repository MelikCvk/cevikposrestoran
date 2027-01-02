// Personel yemeği hakkı ve satış hedefi ödülü.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';

let s; const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data).slice(0, 300)); return r.data; };
before(async () => { s = await startSystem(); });
after(() => s?.stop());
const meal = (o, who, as = 'sahip', extra = {}) => s.as(as, `/orders/${o.id}/staff-meal`, { user_id: who && s.ids[who], ...extra });
const left = async (who) => ok(await s.api('/staff-meals')).find((u) => u.id === s.ids[who]).remaining;

test('günlük hak kadar düşer, üstü ödenir; hak iki kez kullanılamaz', async () => {
  let o = ok(await s.add(0, 'Lahmacun'), 201); const price = o.total; assert.equal((await meal(o, 'garson')).status, 409, 'kapalıyken çalışmaz');
  const limit = price + 1000; ok(await s.api('/settings', { staff_meal: limit }, 'PUT')); assert.equal((await meal(o, 'garson', 'garson')).status, 403); const ask = await meal(o, 'garson', 'kasiyer'); assert.equal(ask.data.approval_required, true); o = ok(await meal(o, 'garson', 'kasiyer', s.approve('mudur')));
  assert.equal(o.total, 0); assert.equal(o.discount, price); assert.equal(o.discount_reason, 'Personel yemeği: garson');
  const two = ok(await s.add(1, 'Lahmacun', { qty: 2 }), 201); assert.equal((await meal(two, 'garson')).status, 409, 'açık ikinci adisyon'); assert.equal((await s.api(`/orders/${o.id}/voucher`, { code: 'X' })).status, 409);
  ok(await s.api(`/orders/${o.id}/close`, {})); assert.equal(await left('garson'), 1000); let t = ok(await meal(two, 'garson')); assert.equal(t.discount, 1000); t = ok(await meal(two, 'kasiyer')); assert.equal(t.discount, limit, 'başka kişiye çevrilir'); assert.equal(await left('garson'), 1000);
  ok(await meal(two, null)); assert.equal(ok(await s.api(`/orders/${two.id}`)).discount, 0); ok(await meal(two, 'garson')); ok(await s.api(`/orders/${two.id}/discount`, { kind: 'percent', value: 10, reason: 'x' })); assert.equal((await meal(two, 'garson')).status, 409, 'başka indirim varken yazılmaz'); ok(await s.api(`/orders/${two.id}/discount`, { kind: 'percent', value: 0 }));
  t = ok(await meal(two, 'garson')); await s.pay(two, 100); assert.equal((await meal(two, 'kasiyer')).status, 409, 'ödeme alındıysa değişmez'); ok(await s.pay(two, t.total - 100)); assert.equal(await left('garson'), 0);
  const three = ok(await s.add(2, 'Lahmacun'), 201); assert.match((await meal(three, 'garson')).data.error, /hakkını kullandı/); const row = ok(await s.api('/payroll')).staff.find((u) => u.name === 'garson'); assert.equal(row.meals, limit);
});

test('hedef tutunca ödül bir kez yazılır; indirimli satış net sayılır', async () => {
  const id = s.ids.garson; assert.equal(ok(await s.as('garson', '/my-target')), null); const terms = (sales_target, target_bonus) => s.api(`/staff/${id}/terms`, { pay_type: 'monthly', amount: 100_000, sales_target, target_bonus }, 'PUT');
  const o = ok(await s.as('garson', `/tables/${s.tables[3].id}/items`, { product_id: s.products['Lahmacun'].id, qty: 4 }), 201); ok(await s.api(`/orders/${o.id}/discount`, { kind: 'percent', value: 50, reason: 'x' })); ok(await s.pay(o, o.total / 2)); const net = o.total / 2;
  ok(await terms(net + 1, 5000)); const mine = ok(await s.as('garson', '/my-target')); assert.deepEqual([mine.sales, mine.target, mine.bonus], [net, net + 1, 5000]); const give = (month) => s.api(`/staff/${id}/target-bonus`, { month }); assert.equal((await give()).status, 409);
  ok(await terms(net, 0)); assert.equal((await give()).status, 409, 'ödül yazılmamış'); ok(await terms(net, 5000)); assert.equal((await s.as('garson', `/staff/${id}/target-bonus`, {})).status, 403); assert.equal((await give('2099-01')).status, 409); const r = await Promise.all([give(), give()]); assert.deepEqual(r.map((x) => x.status).sort(), [201, 409]);
  const u = ok(await s.api('/payroll')).staff.find((x) => x.id === id); assert.equal(u.bonus_given, true); assert.equal(u.due, 105_000); assert.equal((await one(s.local, 'select count(*)::int n from staff_payments where user_id = $1', [id])).n, 1);
});
