import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { syncOnce } from '../src/local/sync.js';

let s; let today; const ok = (r, c = 200) => { assert.equal(r.status, c, JSON.stringify(r.data)); return r.data; };
const sync = async () => { for (let i = 0; i < 5; i++) await syncOnce({ db: s.local, url: s.hubUrl, apiKey: s.apiKey }); };
const plus = (n) => new Date(Date.parse(today) + n * 864e5).toISOString().slice(0, 10);
before(async () => {
  s = await startSystem(); today = (await one(s.local, `select (((now() at time zone 'Europe/Istanbul') - interval '5 hours')::date)::text d`)).d;
  const table = (await s.local.query('select id from dining_tables order by name')).rows; const p = Object.values(s.products).filter((x) => !x.options?.length);
  const sell = async (n, qty) => { const o = ok(await s.api(`/tables/${table[n].id}/items`, { product_id: p[n].id, qty }), 201); const id = o.id ?? o.order?.id; await s.api(`/orders/${id}/payments`, { id: crypto.randomUUID(), method: n ? 'card' : 'cash', amount: o.total ?? o.order.total }); };
  await sell(0, 2); await sell(1, 1); await sync();
});
after(() => s?.stop());

test('web raporu kasadaki raporla aynı rakamı verir', async () => {
  const web = ok(await s.panel(`/reports?from=${today}&to=${today}`)); const till = ok(await s.api(`/reports/range?from=${today}&to=${today}`));
  assert.ok(till.revenue > 0); assert.equal(web.now.total, till.revenue); assert.equal(web.now.orders, till.orders);
  assert.deepEqual(web.products.map((x) => [x.name, x.qty, x.total]).sort(), till.products.map((x) => [x.name, x.qty, x.total]).sort());
  assert.deepEqual(web.categories.map((x) => x.total).sort(), till.categories.map((x) => x.total).sort()); assert.deepEqual(web.methods.map((x) => [x.method, x.total]).sort(), till.methods.map((x) => [x.method, x.total]).sort());
  assert.equal(web.heat.reduce((a, x) => a + x.total, 0), till.revenue); assert.equal(web.vat.reduce((a, x) => a + x.gross, 0), till.revenue); assert.equal(web.staff[0].total, till.staff[0].total);
});

test('karşılaştırma aynı haftanın gününe denk gelir', async () => {
  const r = ok(await s.panel(`/reports?from=${plus(-9)}&to=${today}`)); assert.equal(r.days.length, 10); assert.equal(r.prev_from, plus(-23)); assert.equal(r.prev_to, plus(-14)); assert.equal(r.days.at(-1).total, r.now.total);
  await s.central.query('update orders set business_day = business_day - 7 where restaurant_id = $1 and order_no = (select min(order_no) from orders where restaurant_id = $1)', [s.branchId]);
  const d = ok(await s.panel(`/reports?from=${today}&to=${today}`)); assert.ok(d.prev.total > 0); assert.equal(d.days[0].prev, d.prev.total); assert.equal(d.branches[0].prev, d.prev.total);
});

test('tarih ve şube denetimi, CSV', async () => {
  for (const q of ['from=2026-02-31&to=2026-03-01', 'from=x&to=y', `from=${today}&to=${plus(-1)}`, `from=${plus(-400)}&to=${today}`, 'from=2026-01-01&from=2026-01-02']) assert.equal((await s.panel(`/reports?${q}`)).status, 400, q);
  assert.equal((await s.panel('/reports?branch=00000000-0000-4000-8000-000000000000')).status, 404);
  await s.central.query(`update order_items set product_name = '=1+1' where id = (select id from order_items limit 1)`);
  const csv = ok(await s.panel(`/reports?from=${plus(-7)}&to=${today}&format=csv`)); assert.ok(csv.includes('"Ciro"')); assert.ok(csv.includes(`"'=1+1"`)); assert.ok(!csv.includes('"=1+1"'));
});

test('patron ve firma kullanıcısı yalnız kendi şubesini raporlar', async () => {
  const f = ok(await s.panel('/companies', { name: 'Başka' }), 201).id; const b = ok(await s.panel('/branches', { name: 'Uzak', company_id: f }), 201).id;
  const { password } = ok(await s.panel('/owners', { username: 'baska', name: 'B', company_ids: [f] }), 201); const { cookie } = await s.web('/api/patron/login', { body: { username: 'baska', password } });
  const mine = ok(await s.web('/api/patron/report', { headers: { cookie } })); assert.deepEqual(mine.options.map((x) => x.id), [b]); assert.equal(mine.now.total, 0); assert.equal(mine.products.length, 0);
  assert.equal((await s.web(`/api/patron/report?branch=${s.branchId}`, { headers: { cookie } })).status, 404); assert.equal((await s.web('/api/patron/report')).status, 401);
  const u = ok(await s.panel('/users', { username: 'uzak', name: 'U', company_id: f, sections: ['reports'] }), 201); const as = (q = '') => s.call(s.hubUrl, `/api/panel/reports${q}`, { headers: { authorization: `Basic ${Buffer.from(`uzak:${u.password}`).toString('base64')}` } });
  assert.deepEqual(ok(await as()).options.map((x) => x.id), [b]); assert.equal((await as(`?branch=${s.branchId}`)).status, 404);
  assert.equal((await fetch(`${s.hubUrl}/api/panel/reports`)).status, 401);
});
