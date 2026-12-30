import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { syncOnce } from '../src/local/sync.js';
import { pollInbox } from '../src/local/inbox.js';
import { applyDuePlans, newPrice } from '../src/local/fiyat.js';

let s;
before(async () => { s = await startSystem(); });
after(() => s?.stop());
const target = () => ({ db: s.local, url: s.hubUrl, apiKey: s.apiKey });
const price = async (n) => (await one(s.local, 'select price from products where id = $1', [s.products[n].id])).price;

test('yeni fiyat hesabı yuvarlanır', () => {
  assert.equal(newPrice(4000, { kind: 'percent', value: 10, step: 500 }), 4500);
  assert.equal(newPrice(4000, { kind: 'percent', value: 12.5, step: 100 }), 4500);
  assert.equal(newPrice(4000, { kind: 'amount', value: -500, step: 100 }), 3500);
});

test('toplu zam önizlenir, uygulanır ve geri alınır', async () => {
  const old = await price('Çay'); const cat = s.products['Çay'].category_id;
  const body = { kind: 'percent', value: 100, step: 100, category_ids: [cat] };
  const { data } = await s.api('/price-plans/preview', body);
  assert.ok(data.items.some((i) => i.name === 'Çay' && i.to === old * 2));
  assert.equal(await price('Çay'), old, 'önizleme değiştirmez');
  const r = await s.api('/price-plans', body);
  assert.equal(r.status, 201); assert.equal(await price('Çay'), old * 2);
  assert.ok((await one(s.local, `select 1 from audit_log where action = 'price_change' and detail->>'product' = 'Çay'`)));
  assert.equal((await s.api(`/price-plans/${r.data.id}/undo`, {})).status, 200);
  assert.equal(await price('Çay'), old);
  assert.equal((await s.api(`/price-plans/${r.data.id}/undo`, {})).status, 409, 'iki kez geri alınmaz');
});

test('planlı fiyat zamanı gelince bir kez uygulanır, elle değişene dokunmaz', async () => {
  const old = await price('Çay'); const cat = s.products['Çay'].category_id;
  const r = await s.api('/price-plans', { kind: 'percent', value: 100, step: 100, category_ids: [cat], run_at: new Date(Date.now() + 3600_000).toISOString() });
  await applyDuePlans(s.local);
  assert.equal(await price('Çay'), old, 'erken uygulanmaz');
  await s.local.query('update products set price = 1234 where id = $1', [s.products['Çay'].id]);
  await s.local.query(`update price_plans set run_at = now() - interval '1 minute' where id = $1`, [r.data.id]);
  await Promise.all([applyDuePlans(s.local), applyDuePlans(s.local)]);
  assert.equal(await price('Çay'), 1234);
  const p = await one(s.local, 'select status, skipped from price_plans where id = $1', [r.data.id]);
  assert.equal(p.status, 'done'); assert.deepEqual(p.skipped, ['Çay']);
  assert.equal((await s.api(`/price-plans/${r.data.id}/cancel`, {})).status, 409);
  await s.api(`/price-plans/${r.data.id}/undo`, {});
  assert.equal(await price('Çay'), 1234, 'atlanan ürün geri almada da değişmez');
  await s.local.query('update products set price = $2 where id = $1', [s.products['Çay'].id, old]);
});

test('hatalı ve yetkisiz fiyat değişikliği reddedilir', async () => {
  const cat = s.products['Çay'].category_id;
  assert.equal((await s.as('garson', '/price-plans/preview', { value: 10, category_ids: [cat] })).status, 403);
  for (const b of [{ value: 0 }, { value: -95 }, { value: 10, category_ids: [] }, { kind: 'amount', value: -9_000_000 }, { value: 'x' }]) assert.equal((await s.api('/price-plans/preview', { step: 100, category_ids: [cat], ...b })).status, 400);
  assert.equal((await s.api('/price-plans', { value: 10, category_ids: [cat], run_at: '2020-01-01T00:00:00Z' })).status, 400);
});

test('hesap fişi basılan masa işaretlenir, yeni ürünle işaret kalkar', async () => {
  const { data: o } = await s.add(1, 'Çay');
  const table = async () => (await s.api('/tables')).data.tables.find((t) => t.id === s.tables[1].id);
  assert.equal((await table()).billed, false);
  await s.api(`/orders/${o.id}/receipt`, {});
  assert.equal((await table()).billed, true); assert.ok((await table()).opened_at);
  await s.add(1, 'Çay');
  assert.equal((await table()).billed, false);
});

test('müşteri grupları ve bugünkü tahsilat', async () => {
  const c = (await s.api('/customers', { name: 'Ayşe', phone: '5551112233' })).data;
  await s.local.query(`insert into orders(table_name, type, status, business_day, closed_at, subtotal, discount_amount, total, opened_by, customer_id)
    select 'X', 'takeaway', 'paid', current_date - 60, now() - interval '60 days', 5000, 0, 5000, $1, $2 from generate_series(1, 2)`, [s.ids.sahip, c.id]);
  const names = async (k) => (await s.api(`/customers/groups/${k}?days=30`)).data.map((x) => x.name);
  assert.deepEqual(await names('lost'), ['Ayşe']);
  for (const k of ['fresh', 'loyal', 'top']) assert.deepEqual(await names(k), []);
  assert.equal((await s.api('/customers/groups/yok')).status, 404);
  const { data: o } = await s.add(2, 'Çay'); await s.pay(o, o.total);
  const t = (await s.api('/reports/today')).data;
  assert.equal(t.total, o.total); assert.equal(t.orders, 1);
  assert.equal((await s.as('garson', '/reports/today')).status, 403);
});

test('hazır notlar kaydedilir', async () => {
  const st = (await s.api('/settings')).data; assert.ok(st.quick_notes.length);
  assert.equal((await s.api('/settings', { ...st, quick_notes: ['Acısız', 'Acısız', 'Bol soslu'] }, 'PUT')).status, 200);
  assert.deepEqual((await s.api('/settings')).data.quick_notes, ['Acısız', 'Bol soslu']);
});

test('merkezden yeni ürün eklenir, var olanın üstüne yazılmaz', async () => {
  await syncOnce(target());
  const body = { name: 'Merkez Pidesi', category: 'Pideler', price: 20000, vat_rate: 10, restaurant_ids: [s.branchId] };
  assert.equal((await s.panel('/products', body)).data.sent, 1);
  await pollInbox(target());
  const p = await one(s.local, `select p.price, c.name category from products p join categories c on c.id = p.category_id where p.name = 'Merkez Pidesi'`);
  assert.deepEqual({ ...p }, { price: 20000, category: 'Pideler' });
  await syncOnce(target());
  assert.equal((await s.panel('/products', body)).status, 409);
  assert.equal((await s.panel('/products', { ...body, vat_rate: 18 })).status, 400);
  assert.ok((await s.panel('/categories')).data.includes('Pideler'));
});
