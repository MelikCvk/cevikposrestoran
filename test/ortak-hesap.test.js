// Ortak puan ve veresiye: bir şubede kazanılan öbüründe harcanır, internet yokken çift harcanmaz.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { addRestaurant } from '../src/central/app.js';
import { pollInbox } from '../src/local/inbox.js';

let a; let b; let company; let key2; let id2; let cid; let far;
const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data).slice(0, 300)); return r.data; };
const pa = () => pollInbox({ db: a.local, url: a.hubUrl, apiKey: a.apiKey }); const pb = () => pollInbox({ db: b.local, url: a.hubUrl, apiKey: key2 });
const turn = async () => { await pa(); await pb(); await pa(); };
const crm = (path = '', body, method) => a.panel(`/crm${path}?company=${company}`, body, method);
const at = async (s, id) => ok(await s.api(`/customers/${id}`));
let n = 0; const order = async (s, id) => { const o = ok(await s.add(n++, Object.keys(s.products)[0]), 201); ok(await s.api(`/orders/${o.id}/customer`, { customer_id: id })); return ok(await s.api(`/orders/${o.id}`)); };
before(async () => {
  [a, b] = await Promise.all([startSystem(), startSystem()]); company = (await one(a.central, 'select company_id from restaurants')).company_id; ({ apiKey: key2, id: id2 } = await addRestaurant(a.central, 'İkinci Şube', company));
  cid = ok(await a.api('/customers', { name: 'Ayşe', phone: '05321112233', credit_limit: 100000 }), 201).id; await a.local.query(`insert into points_ledger(customer_id, kind, amount) values ($1, 'earn', 1000)`, [cid]); await turn();
  far = (await one(b.local, `select id from customers where phone = '5321112233'`)).id;
});
after(() => Promise.all([a?.stop(), b?.stop()]));

test('kapalıyken şubeler ayrıdır; eski sürüm kasa varken açılmaz', async () => {
  assert.equal((await at(b, far)).points, 0); assert.equal((await one(b.local, 'select count(*)::int n from customer_pool')).n, 0);
  await a.central.query(`update restaurants set app_version = '0.18.0' where id = $1`, [id2]); assert.match((await crm('/share', { points: true })).data.error, /İkinci Şube/); await pb();
  await a.central.query(`update restaurants set app_version = '0.19.0'`); ok(await crm('/share', { points: true, credit: true })); await turn(); const c = await at(b, far); assert.deepEqual([c.points, c.other_points, c.spend_limit, c.credit_limit], [1000, 1000, 100000, 0]);
});

test('puan öbür şubede harcanır, iki tarafta da düşer', async () => {
  const o = await order(b, far); assert.equal(o.customer.points, 1000); ok(await b.pay(o, 700, 'points')); assert.equal((await b.pay(o, 400, 'points')).status, 409); await pb(); await pa();
  assert.equal((await at(a, cid)).points, 300); const d = ok(await crm('/share')); assert.deepEqual(d.branches.map((x) => x.points).sort((x, y) => x - y), [-700, 1000]);
});

test('internet kesikken öbür şubenin puanı harcanmaz ama harcaması ve borcu sayılır', async () => {
  await b.local.query(`update customer_pool_seen set at = now() - interval '3 minutes'`); let c = await at(b, far); assert.equal(c.stale, true); assert.equal(c.points, -700); const o = await order(b, far); assert.equal((await b.pay(o, 100, 'points')).status, 409);
  await a.local.query(`update customer_pool_seen set at = now() - interval '3 minutes'`); assert.equal((await at(a, cid)).points, 300, 'öbür şubede harcanan hep düşer'); await pb(); c = await at(b, far); assert.deepEqual([c.stale, c.points], [false, 300]); ok(await b.pay(o, 300, 'points')); await turn();
});

test('veresiye ortaktır: sınır birlikte dolar, borç öbür şubede ödenir', async () => {
  const o = await order(a, cid); ok(await a.pay(o, 1500, 'account')); await a.local.query('update customers set credit_limit = 2000 where id = $1', [cid]); await turn(); assert.equal((await at(b, far)).balance, 1500);
  const p = await order(b, far); assert.match((await b.pay(p, 600, 'account')).data.error, /sınırı/); ok(await b.pay(p, 400, 'account')); await turn(); assert.equal((await at(a, cid)).balance, 1900);
  assert.equal((await crm(`/${(await one(a.central, 'select id from customers')).id}/erase`, {})).status, 409); if (!(await one(b.local, 'select 1 from cash_shifts where closed_at is null'))) ok(await b.api('/cash/open', { opening: 0 }), 201);
  ok(await b.api(`/customers/${far}/collect`, { amount: 1900, method: 'cash' })); assert.equal((await b.api(`/customers/${far}/collect`, { amount: 100, method: 'cash' })).status, 409); await turn(); assert.equal((await at(a, cid)).balance, 0); assert.equal((await one(a.local, 'select sum(amount)::int n from customer_ledger')).n, 1500);
});

test('ayrılan şubenin hesabı çıkar; kapatınca herkes kendi hesabına döner', async () => {
  const other = await addRestaurant(a.central, 'Başka Firma'); ok(await a.panel(`/branches/${id2}`, { name: 'İkinci Şube', company_id: other.company_id }, 'PUT')); await pa(); assert.deepEqual([(await at(a, cid)).balance, (await at(a, cid)).points], [1500, 1000]);
  await pb(); await pb(); assert.equal((await at(b, far)).other_points, 0); ok(await crm('/share', {})); await pa(); assert.equal((await one(a.local, 'select count(*)::int n from customer_pool')).n, 0);
});
