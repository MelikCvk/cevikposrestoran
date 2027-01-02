// Sabah özeti, menü kârlılık haritası ve şube karnesi.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { syncOnce } from '../src/local/sync.js';
import { dailyBrief, menuMap, branchScores } from '../src/central/karne.js';

let s; let today; let p; const ok = (r, c = 200) => { assert.equal(r.status, c, JSON.stringify(r.data).slice(0, 300)); return r.data; };
before(async () => {
  s = await startSystem(); today = (await one(s.local, `select (((now() at time zone 'Europe/Istanbul') - interval '5 hours')::date)::text d`)).d;
  const t = (await s.local.query('select id from dining_tables order by name')).rows; p = Object.values(s.products).filter((x) => !x.options?.length).slice(0, 3);
  for (const [n, qty] of [[0, 9], [1, 1], [2, 2]]) { const o = ok(await s.api(`/tables/${t[n].id}/items`, { product_id: p[n].id, qty }), 201); await s.api(`/orders/${o.id ?? o.order.id}/payments`, { id: crypto.randomUUID(), method: 'cash', amount: o.total ?? o.order.total }); }
  for (let i = 0; i < 5; i++) await syncOnce({ db: s.local, url: s.hubUrl, apiKey: s.apiKey });
});
after(() => s?.stop());

test('kârlılık haritası reçete maliyetiyle hesaplar, maliyeti eksik ürünü uydurmaz', async () => {
  const put = (name, cost) => s.central.query(`insert into ingredients(restaurant_id, id, version, name, unit, stock, min_stock, avg_cost, active) values ($1, gen_random_uuid(), 1, $2, 'adet', 5, 10, $3, true)`, [s.branchId, name, cost]);
  await put('Ucuz', 100); await put('Alışsız', 0); const r = (x, item) => ({ product: x.name, items: [{ name: item, unit: 'adet', qty: 2 }] });
  await s.central.query('update restaurants set recipes = $2 where id = $1', [s.branchId, JSON.stringify([r(p[0], 'Ucuz'), r(p[1], 'UCUZ'), r(p[2], 'Alışsız')])]);
  const m = await menuMap(s.central, [s.branchId], today, today); const a = m.list.find((x) => x.name === p[0].name); const sold = await one(s.central, 'select unit_price, vat_rate from order_items where product_name = $1', [p[0].name]);
  assert.equal(m.list.length, 2); assert.deepEqual(m.unknown, [p[2].name]); assert.equal(a.each, Math.round((sold.unit_price * 100) / (100 + sold.vat_rate) - 200)); assert.ok(['star', 'cheap'].includes(a.group)); assert.ok(['hidden', 'weak'].includes(m.list.find((x) => x.name === p[1].name).group));
  const web = ok(await s.panel(`/reports?from=${today}&to=${today}`)); assert.deepEqual(web.menu, m); assert.deepEqual(web.scores, []); assert.match(ok(await s.panel(`/reports?from=${today}&to=${today}&format=csv`)), /Ürün kârlılığı/);
});

test('sabah özeti dünü anlatır; satış yoksa boş kalır', async () => {
  const empty = await dailyBrief(s.central, [s.branchId], today); assert.equal(empty.total, 0); assert.deepEqual(empty.watch, []);
  const tomorrow = new Date(Date.parse(today) + 864e5).toISOString().slice(0, 10); await s.central.query(`insert into feedback(restaurant_id, score) values ($1, 2)`, [s.branchId]);
  const b = await dailyBrief(s.central, [s.branchId], tomorrow); assert.equal(b.day, today); assert.equal(b.orders, 3); assert.equal(b.total, (await one(s.central, 'select sum(amount)::float8 n from payments')).n);
  assert.ok(b.good.some((x) => x.includes(p[0].name))); assert.ok(b.watch.includes('2 malzeme azaldı')); assert.equal((await dailyBrief(s.central, [], tomorrow)).total, 0);
  const firm = (await one(s.central, 'select company_id id from restaurants where id = $1', [s.branchId])).id; assert.equal(ok(await s.panel(`/summary?company=${firm}`)).brief.total, 0); assert.equal(ok(await s.panel('/summary')).brief, null);
});

test('karne: veri yoksa sütun boş, puan bilinen ölçülerin ortalaması', async () => {
  const b = { id: s.branchId, name: 'A', company: 'F', total: 10_000, prev: 10_000, voids: 0, comps: 0 }; await s.central.query(`insert into tasks(restaurant_id, title, due_day, created_by) values ($1, 'Geciken', $2::date - 1, 'm')`, [s.branchId, today]);
  const from = new Date(Date.parse(today) - 6 * 864e5).toISOString().slice(0, 10); const [r] = await branchScores(s.central, [b], from, today, today); assert.deepEqual(r.parts, { sales: 70, lost: 100, cash: null, guests: null, tasks: 0 }); assert.equal(r.score, 57);
  const [low, none] = await branchScores(s.central, [{ ...b, total: 5000, comps: 5000 }, { ...b, id: crypto.randomUUID(), total: 0, prev: 0 }], from, today, today); assert.equal(low.parts.sales, 0); assert.equal(low.parts.lost, 0); assert.equal(none.score, null);
});
