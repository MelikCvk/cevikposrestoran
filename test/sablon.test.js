import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { syncOnce } from '../src/local/sync.js';
import { pollInbox } from '../src/local/inbox.js';
import { optionsToText, textToOptions } from '../src/shared/marka/secenek.js';

let s; let T; let t; let company;
const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data)); return r.data; };
const local = (name) => one(s.local, 'select * from products where name = $1', [name]);
const open = async () => { t = ok(await s.panel(`/templates/${t.id}`)); return t.categories.flatMap((k) => k.products); };
const save = async () => ok(await s.panel(`/templates/${t.id}`, { categories: t.categories, updated_at: t.updated_at }, 'PUT'));
const last = () => one(s.central, `select error, done_at from commands where type = 'menu_copy' order by created_at desc limit 1`);
before(async () => {
  s = await startSystem(); T = { db: s.local, url: s.hubUrl, apiKey: s.apiKey };
  const un = ok(await s.api('/ingredients', { name: 'Un', unit: 'g' }), 201).id; ok(await s.api(`/products/${s.products['Çay'].id}/recipe`, { items: [{ ingredient_id: un, qty: 5 }] }, 'PUT'));
  await syncOnce(T); await pollInbox(T); company = (await one(s.central, 'select company_id from restaurants')).company_id;
});
after(() => s?.stop());

test('seçenek yazısı iki yöne de çevrilir', () => {
  const text = 'Porsiyon*: Tam, Bir buçuk +150 x1.5\nEkstra+2: Acı sos, Kaşar +30.50, @Ayran';
  const o = textToOptions(text, (n) => ({ name: n, part: n })); assert.equal(o[0].choices[1].price, 15000); assert.equal(o[1].count, 2); assert.equal(o[1].choices[2].part, 'Ayran');
  assert.equal(optionsToText(o), text); assert.throws(() => textToOptions('bozuk', () => null)); assert.throws(() => textToOptions('A: @Yok', () => null));
});

test('şablon şubenin menüsü ve reçetesiyle başlar', async () => {
  t = ok(await s.panel('/templates', { name: 'Ana menü', from: s.branchId }), 201); const list = await open();
  assert.equal(list.length, s.menu.products.length); assert.deepEqual(list.find((p) => p.name === 'Çay').recipe, [{ name: 'Un', unit: 'g', qty: 5 }]); assert.equal(list.find((p) => p.name !== 'Çay').recipe, null);
  assert.equal((await s.panel('/templates', { name: 'ana menü', from: s.branchId })).status, 409);
  assert.equal((await s.panel(`/templates/${t.id}/publish`, {})).status, 409, 'bağlı şube yok'); assert.equal(t.branches[0].linked, false);
});

test('fiyat, yeni ad, alerjen, reçete ve kapatma şubeye gider; kopya ürün oluşmaz', async () => {
  ok(await s.panel(`/templates/${t.id}`, { restaurant_ids: [s.branchId] }, 'PUT')); const list = await open(); const before = Number((await one(s.local, 'select count(*) n from products')).n); const id = (await local('Çay')).id;
  const tea = list.find((p) => p.name === 'Çay'); Object.assign(tea, { name: 'Demli Çay', was: ['Çay'], price: 3500, half_price: 2000, allergens: [], recipe: [{ name: 'Un', unit: 'g', qty: 3 }, { name: 'Çay yaprağı', unit: 'g', qty: 4 }] });
  const closed = list.find((p) => p.name === 'Ayran'); closed.active = false; await save();
  assert.equal(ok(await s.panel(`/templates/${t.id}/publish`, {})).sent, 1); assert.equal(ok(await s.panel(`/templates/${t.id}/publish`, {})).sent, 1);
  assert.equal((await one(s.central, `select count(*)::int n from commands where type = 'menu_copy' and done_at is null`)).n, 1, 'bekleyen eski gönderim silinir');
  await pollInbox(T); assert.equal((await last()).error, null);
  const p = await local('Demli Çay'); assert.equal(p.id, id); assert.equal(p.price, 3500); assert.equal(p.half_price, 2000); assert.deepEqual(p.allergens, []); assert.equal((await local('Ayran')).active, false);
  assert.equal(Number((await one(s.local, 'select count(*) n from products')).n), before);
  assert.deepEqual((await s.local.query('select i.name, r.qty::float from recipe_items r join ingredients i on i.id = r.ingredient_id where r.product_id = $1 order by r.qty', [id])).rows, [{ name: 'Un', qty: 3 }, { name: 'Çay yaprağı', qty: 4 }]);
});

test('fiyatsız gönderim şubenin fiyatını korur; birim uyuşmazlığı hiçbir şeyi değiştirmez', async () => {
  let list = await open(); list.find((p) => p.name === 'Demli Çay').price = 9900; await save(); ok(await s.panel(`/templates/${t.id}/publish`, { prices: false })); await pollInbox(T);
  assert.equal((await local('Demli Çay')).price, 3500);
  list = await open(); const x = list.find((p) => p.name === 'Demli Çay'); x.recipe = [{ name: 'Un', unit: 'adet', qty: 1 }]; x.description = 'yeni'; await save(); ok(await s.panel(`/templates/${t.id}/publish`, {})); await pollInbox(T);
  assert.match((await last()).error, /birimi şubede g/); assert.equal((await local('Demli Çay')).description, '');
});

test('hatalı kayıt, eski sayfa ve başka firma reddedilir', async () => {
  await open(); const put = (categories, updated_at = t.updated_at) => s.panel(`/templates/${t.id}`, { categories, updated_at }, 'PUT');
  assert.equal((await put(t.categories, '2020-01-01T00:00:00Z')).status, 409); const one1 = { name: 'A', price: 100, vat_rate: 10 };
  assert.equal((await put([{ name: 'K', products: [one1, { ...one1, name: 'a' }] }])).status, 409); assert.equal((await put([{ name: 'K', products: [{ ...one1, vat_rate: 8 }] }])).status, 400); assert.equal((await put([{ name: 'K', products: [] }, { name: 'k', products: [] }])).status, 409);
  const other = ok(await s.panel('/companies', { name: 'Başka' }), 201).id; const b = ok(await s.panel('/branches', { name: 'B', company_id: other }), 201).id;
  assert.equal((await s.panel(`/templates/${t.id}`, { restaurant_ids: [b] }, 'PUT')).status, 403);
  const user = async (name, c, sections) => { const { password } = ok(await s.panel('/users', { username: name, name, company_id: c, sections }), 201); return (path, method = 'GET', body) => s.call(s.hubUrl, `/api/panel${path}`, { method, body, headers: { 'x-panel': '1', authorization: `Basic ${Buffer.from(`${name}:${password}`).toString('base64')}` } }); };
  const stranger = await user('yabanci', other, ['menu']); assert.equal((await stranger(`/templates/${t.id}`)).status, 404); assert.equal((await stranger(`/templates/${t.id}`, 'DELETE')).status, 404); assert.equal((await stranger('/templates', 'POST', { name: 'Ç', from: s.branchId })).status, 403);
  const reporter = await user('raporcu', company, ['reports']); assert.equal((await reporter('/templates')).status, 403);
  const own = await user('menucu', company, ['menu']); assert.equal(ok(await own('/templates')).length, 1); ok(await own(`/templates/${t.id}`, 'DELETE')); assert.equal((await one(s.central, 'select template_id from restaurants where id = $1', [s.branchId])).template_id, null);
});
