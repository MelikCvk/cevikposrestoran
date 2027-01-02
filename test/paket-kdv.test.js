// Masada ve pakette ayrı KDV oranı.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { syncOnce } from '../src/local/sync.js';
import { pollInbox } from '../src/local/inbox.js';

let s; let T; let p; const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data).slice(0, 300)); return r.data; };
const rate = async (o) => (await one(s.local, 'select vat_rate r from order_items where order_id = $1', [o])).r;
before(async () => { s = await startSystem(); T = { db: s.local, url: s.hubUrl, apiKey: s.apiKey }; p = ok(await s.api('/menu')).products.find((x) => x.name === 'Lahmacun'); ok(await s.api(`/products/${p.id}`, { ...p, vat_rate: 10, takeaway_vat_rate: 1 }, 'PUT')); });
after(() => s?.stop());

test('masada ürünün oranı, pakette paket oranı yazılır; raporlar ikisini ayırır', async () => {
  const t = ok(await s.add(0, 'Lahmacun'), 201); assert.equal(await rate(t.id), 10); const g = ok(await s.api('/takeaway/items', { product_id: p.id }), 201); assert.equal(await rate(g.id), 1);
  for (const o of [t, g]) assert.equal((await s.pay(o, o.total)).data.status, 'paid'); const today = (await one(s.local, 'select business_day::text d from orders limit 1')).d; for (let i = 0; i < 3; i++) await syncOnce(T);
  assert.deepEqual(ok(await s.panel(`/reports?from=${today}&to=${today}`)).vat.map((v) => v.rate), [1, 10]); assert.equal((await one(s.central, 'select takeaway_vat_rate r from products where name = $1', ['Lahmacun'])).r, 1);
});

test('al götür adisyonu masaya taşınınca masa oranına döner', async () => {
  const g = ok(await s.api('/takeaway/items', { product_id: p.id }), 201); const table = (await one(s.local, 'select id from dining_tables order by sort desc limit 1')).id; ok(await s.api(`/orders/${g.id}/move`, { table_id: table })); assert.equal(await rate(g.id), 10);
});

test('Excel tablosu ve şablon paket oranını taşır; eski tablo silmez', async () => {
  const csv = ok(await s.api('/menu/export')); assert.match(csv, /"Paket KDV"/); assert.equal(ok(await s.api('/menu/import', { text: csv })).same, s.menu.products.length);
  ok(await s.api('/menu/import', { text: 'Ana;Lahmacun;150;10', preview: false })); const read = async () => (await one(s.local, 'select takeaway_vat_rate r from products where id = $1', [p.id])).r; assert.equal(await read(), 1);
  ok(await s.api('/menu/import', { text: 'Ana;Lahmacun;150;10;;20', preview: false })); assert.equal(await read(), 20); assert.equal((await s.api('/menu/import', { text: 'Ana;Lahmacun;150;10;;x' })).status, 400);
  for (let i = 0; i < 3; i++) await syncOnce(T); await pollInbox(T); const t = ok(await s.panel('/templates', { name: 'Ana', from: s.branchId }), 201); const full = ok(await s.panel(`/templates/${t.id}`)); const x = full.categories.flatMap((k) => k.products).find((y) => y.name === 'Lahmacun'); assert.equal(x.takeaway_vat_rate, 20); x.takeaway_vat_rate = null;
  ok(await s.panel(`/templates/${t.id}`, { categories: full.categories, updated_at: full.updated_at, restaurant_ids: [s.branchId] }, 'PUT')); ok(await s.panel(`/templates/${t.id}/publish`, {})); await pollInbox(T); assert.equal(await read(), null);
});
