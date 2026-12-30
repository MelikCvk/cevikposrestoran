import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { syncOnce } from '../src/local/sync.js';
import { pollInbox } from '../src/local/inbox.js';

let s;
before(async () => { s = await startSystem(); });
after(() => s?.stop());
const target = () => ({ db: s.local, url: s.hubUrl, apiKey: s.apiKey });
const at = (h) => new Date(Date.now() + h * 3600_000).toISOString();

test('yazarkasa fişi işlenmeyen adisyon raporda görünür', async () => {
  const { data: o } = await s.add(0, 'Çay');
  assert.equal((await s.api(`/orders/${o.id}/fiscal`, { fiscal_no: '1' })).status, 404, 'açık adisyona fiş yazılmaz');
  await s.pay(o, o.total);
  assert.equal((await s.api('/reports/day')).data.no_fiscal, 1);
  assert.equal((await s.as('garson', `/orders/${o.id}/fiscal`, { fiscal_no: '0042' })).status, 403);
  assert.equal((await s.as('kasiyer', `/orders/${o.id}/fiscal`, { fiscal_no: '0042' })).status, 200);
  assert.equal((await s.api('/orders/closed')).data[0].fiscal_no, '0042');
  assert.equal((await s.api('/reports/day')).data.no_fiscal, 0);
});

test('etkinlik: kapora, adisyon, kaporadan ödeme ve kapora iadesi', async () => {
  const c = (await s.api('/customers', { name: 'Nişan Ailesi', phone: '05441112233' })).data;
  const e = { kind: 'event', customer_id: c.id, name: c.name, at: at(48), party: 80, price: 5000000, menu: 'Çorba, kebap', place: 'Bahçe' };
  assert.equal((await s.as('garson', '/reservations', e)).status, 403, 'garson fiyat belirleyemez');
  assert.equal((await s.api('/reservations', { ...e, customer_id: null })).status, 400);
  const { id } = (await s.api('/reservations', e)).data;
  const expected = async () => (await s.api('/cash')).data.summary.expected;
  const start = await expected();
  await s.api(`/customers/${c.id}/collect`, { amount: 2000000, method: 'cash', deposit: true });
  assert.equal(await expected(), start + 2000000);
  assert.equal((await s.api('/reservations')).data.find((r) => r.id === id).credit, 2000000);
  const o = (await s.api(`/reservations/${id}/order`, { product_id: s.products['Adana Kebap'].id })).data;
  assert.equal(o.total, 5000000);
  assert.equal((await s.api(`/reservations/${id}/order`, { product_id: s.products['Adana Kebap'].id })).status, 409);
  assert.equal((await s.pay(o, 2000001, 'account')).status, 409, 'kaporadan fazlası düşülemez');
  await s.pay(o, 2000000, 'account');
  assert.equal((await s.pay(o, 3000000, 'card')).data.status, 'paid');
  assert.equal((await s.api(`/customers/${c.id}`)).data.balance, 0);
  await s.api(`/customers/${c.id}/collect`, { amount: 1000, method: 'cash', deposit: true });
  assert.equal((await s.as('garson', `/customers/${c.id}/deposit-refund`, { amount: 1000, method: 'cash' })).status, 403);
  assert.equal((await s.api(`/customers/${c.id}/deposit-refund`, { amount: 1001, method: 'cash' })).status, 409);
  assert.equal((await s.api(`/customers/${c.id}/deposit-refund`, { amount: 1000, method: 'cash' })).status, 200);
  assert.equal(await expected(), start + 2000000);
});

test('KVKK silme: kişisel veri kalmaz, ciro değişmez', async () => {
  const c = (await s.api('/customers', { name: 'Gizem Silinsin', phone: '05559998877', credit_limit: 100000, addresses: [{ label: 'Ev', address: 'Menekşe Sk. 9' }] })).data;
  const { data: o } = await s.api('/takeaway/items', { type: 'delivery', customer_id: c.id, address: 'Menekşe Sk. 9', product_id: s.products['Çay'].id });
  assert.equal((await s.api(`/customers/${c.id}/erase`, {})).status, 409, 'açık adisyon varken silinmez');
  await s.pay(o, o.total, 'account');
  assert.equal((await s.api(`/customers/${c.id}/erase`, {})).status, 409, 'borç varken silinmez');
  await s.api(`/customers/${c.id}/collect`, { amount: o.total, method: 'card' });
  const revenue = (await s.api('/reports/range')).data.revenue;
  assert.equal((await s.as('mudur', `/customers/${c.id}/erase`, {})).status, 403);
  assert.equal((await s.api(`/customers/${c.id}/erase`, {})).status, 200);
  const tables = (await s.local.query(`select tablename t from pg_tables where schemaname = 'public'`)).rows;
  for (const { t } of tables) assert.equal((await one(s.local, `select count(*)::int n from "${t}" x where x::text ~ 'Gizem Silinsin|5559998877|Menekşe'`)).n, 0, t);
  assert.equal((await s.api('/reports/range')).data.revenue, revenue);
});

test('kurye hesabı ve muhasebe dosyası', async () => {
  const { data: o } = await s.api('/takeaway/items', { type: 'delivery', label: 'A', address: 'B', product_id: s.products.Lahmacun.id });
  await s.api(`/orders/${o.id}/delivery`, { status: 'on_way', courier_id: s.ids.garson });
  assert.equal((await s.api('/delivery')).data.summary[0].to_collect, 14000);
  await s.pay(o, 14000);
  await s.api(`/orders/${o.id}/delivery`, { status: 'delivered' });
  const k = (await s.api('/delivery')).data.summary[0];
  assert.deepEqual([k.to_collect, k.cash, k.packages], [0, 14000, 1]);
  const journal = (await s.api('/reports/journal')).data.replace('\ufeff', '').split('\r\n').slice(1).map((l) => l.slice(1, -1).split('";"')); const sum = (n) => journal.reduce((a, r) => a + Math.round(Number(r[n].replace(',', '.') || 0) * 100), 0);
  const row = (t) => journal.filter((r) => r[3].startsWith(t)).map((r) => [r[2], r[4], r[5]]);
  assert.deepEqual(row('Kapora iadesi'), [['100.01', '', '10,00'], ['120.01', '10,00', '']]);
  assert.deepEqual(row('Kapora ('), [['100.01', '20010,00', '']]); assert.equal(row('Veresiye tahsilatı (Kart)').length, 1);
  assert.ok(sum(4) > 0); assert.equal(sum(4), sum(5), 'yevmiye fişinde borç ve alacak denk');
  const csv = (await s.api('/reports/accounting')).data;
  const num = (v) => Math.round(Number(v.replaceAll('"', '').replace(',', '.')) * 100);
  const rows = csv.split('\r\n').slice(1).map((l) => l.split(';'));
  const total = (kind) => rows.filter((r) => r[1] === `"${kind}"`).reduce((a, r) => a + num(r[5]), 0);
  assert.equal(total('Satış'), (await s.api('/reports/range')).data.revenue);
  assert.equal(total('Tahsilat'), total('Satış'));
  for (const r of rows.filter((x) => x[1] === '"Satış"')) assert.equal(num(r[3]) + num(r[4]), num(r[5]));
});

test('platform: menü, iptal ve teslimat durumu', async () => {
  await syncOnce(target());
  const { key } = (await s.panel(`/branches/${s.branchId}/keys/integration`, {})).data;
  const call = (path, body) => s.web(`/api/integration${path}`, { body, headers: { authorization: `Bearer ${key}` } });
  await s.api(`/products/${s.products.Kola.id}/sold-out`, { sold_out: true });
  await syncOnce(target());
  assert.equal((await call('/menu')).data.products.find((p) => p.name === 'Kola').sold_out, true);
  const order = (ref) => call('/orders', { source: 'getir', external_ref: ref, name: 'A', phone: '05321234567', address: 'x', items: [{ name: 'Çay', qty: 1 }] }).then((r) => r.data.id);
  const a = await order('1');
  assert.equal((await call(`/orders/${a}/cancel`, {})).status, 202);
  assert.equal((await pollInbox(target())).orders, 0, 'şubeye inmeden iptal');
  const b = await order('2');
  await pollInbox(target());
  await call(`/orders/${b}/cancel`, {});
  await pollInbox(target()); await pollInbox(target());
  assert.equal((await s.api('/incoming')).data.length, 0, 'şubeye inmiş sipariş de düşer');
  assert.equal((await call(`/orders/${b}`)).data.status, 'rejected');
  const c = await order('3');
  await pollInbox(target());
  const o = (await s.api(`/incoming/${c}/accept`, {})).data;
  await pollInbox(target());
  assert.equal((await call(`/orders/${c}/cancel`, {})).status, 409);
  await s.api(`/orders/${o.id}/delivery`, { status: 'on_way', courier_id: s.ids.garson });
  await syncOnce(target());
  assert.equal((await call(`/orders/${c}`)).data.delivery_status, 'on_way');
});

test('büyük restoranın yıllık toplamı taşmaz', async () => {
  await s.local.query(`insert into orders(table_name, type, status, business_day, closed_at, subtotal, discount_amount, total, opened_by)
    select 'X', 'takeaway', 'paid', current_date - 200 - g, now(), 100000000, 0, 100000000, $1 from generate_series(1, 40) g`, [s.ids.sahip]);
  await s.local.query(`insert into order_items(order_id, product_id, product_name, unit_price, vat_rate, qty, created_by)
    select id, $1, 'Lahmacun', 100000000, 10, 1, $2 from orders where total = 100000000`, [s.products.Lahmacun.id, s.ids.sahip]);
  await s.local.query(`insert into payments(id, order_id, method, amount, business_day, created_by) select gen_random_uuid(), id, 'card', total, business_day, $1 from orders where total = 100000000`, [s.ids.sahip]);
  const from = new Date(Date.now() - 360 * 864e5).toISOString().slice(0, 10);
  const r = await s.api(`/reports/range?from=${from}`);
  assert.equal(r.status, 200);
  assert.ok(r.data.revenue >= 4_000_000_000);
  assert.equal(r.data.categories.reduce((a, c) => a + c.total, 0), r.data.products.reduce((a, c) => a + c.total, 0));
  assert.equal((await s.api(`/reports/accounting?from=${from}`)).status, 200);
});
