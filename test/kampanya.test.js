// "3 al 2 öde" ve "alana hediye": hak doğru adetle verilir, iptalde geri alınır, ödenmiş tutar bozulmaz.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem } from './helpers.js';
import { plan } from '../src/local/kampanya.js';
import { syncOnce } from '../src/local/sync.js';
import { pollInbox } from '../src/local/inbox.js';

let s; const ok = (r, code = 200) => { assert.ok(r.status === code || (code === 200 && r.status === 201), JSON.stringify(r.data).slice(0, 300)); return r.data; };
before(async () => { s = await startSystem(); }); after(() => s?.stop());
const ALWAYS = { days: [1, 2, 3, 4, 5, 6, 7], start_time: '00:00', end_time: '00:00' };
const cat = (name) => s.menu.categories.find((c) => c.name === name).id; const sum = (o) => o.items.filter((i) => i.status === 'active').reduce((a, i) => a + i.qty, 0);
const add = async (t, p, x) => ok(await s.add(t, p, x)); const free = (o) => o.items.filter((i) => i.status === 'active' && i.deal_price !== null).reduce((a, i) => a + i.qty, 0);

test('3 al 2 öde: en ucuz ürün bedava, silince hak geri alınır', async () => {
  const body = { ...ALWAYS, name: 'Tatlı şenliği', kind: 'deal', buy_qty: 3, pay_qty: 2, category_id: cat('Tatlılar') };
  for (const x of [{ pay_qty: 3 }, { buy_qty: 1 }, { kind: 'x' }]) assert.equal((await s.api('/campaigns', { ...body, ...x })).status, 400);
  const { id } = ok(await s.api('/campaigns', body)); const K = s.products['Künefe'].price; const U = s.products['Sütlaç'].price; assert.ok(U < K);
  await add(0, 'Künefe', { qty: 2 }); let o = await add(0, 'Sütlaç'); assert.equal(o.total, 2 * K); assert.equal(free(o), 1); assert.equal(o.items.find((i) => i.deal_price !== null).product_name, 'Sütlaç');
  o = await add(0, 'Künefe', { qty: 3 }); assert.equal(sum(o), 6); assert.equal(free(o), 2); assert.equal(o.total, 4 * K);
  ok(await s.api(`/orders/${o.id}/send`, {})); const paid = o.items.find((i) => i.product_name === 'Künefe' && i.deal_price === null);
  o = ok(await s.api(`/items/${paid.id}/void`, { qty: 1, reason: 'Vazgeçti' })); assert.equal(sum(o), 5); assert.equal(free(o), 1); assert.equal(o.total, 4 * K, 'beş üründe tek bedava kalır');
  o = await add(0, 'Su', { qty: 3 }); assert.equal(free(o), 1, 'başka kategori sayılmaz');
  ok(await s.api(`/campaigns/${id}`, { ...body, active: false }, 'PUT')); o = await add(0, 'Künefe', { qty: 6 }); assert.equal(free(o), 1, 'kapanan kampanya yeni hak vermez, verdiğini geri almaz');
  const r = ok(await s.pay(o, o.total)); assert.equal(r.status, 'paid');
});

test('alana hediye: düğme çıkar, eklenince bedava olur, hak bitince silinir', async () => {
  const body = { ...ALWAYS, name: 'Ayran bizden', kind: 'gift', buy_qty: 2, gift_qty: 1, product_id: s.products['Lahmacun'].id, gift_product_id: s.products['Ayran'].id };
  assert.equal((await s.api('/campaigns', { ...body, gift_product_id: body.product_id })).status, 400); const { id } = ok(await s.api('/campaigns', body)); const L = s.products['Lahmacun'].price; const A = s.products['Ayran'].price;
  let o = await add(1, 'Lahmacun', { qty: 2 }); assert.deepEqual(o.gifts.map((g) => [g.name, g.qty]), [['Ayran', 1]]); o = await add(1, 'Ayran', { qty: 2 }); assert.equal(o.total, 2 * L + A); assert.equal(o.gifts.length, 0);
  const paid = ok(await s.pay(o, 2 * L + A - 100)); assert.equal(paid.status, 'open'); o = await add(1, 'Lahmacun', { qty: 2 }); assert.equal(free(o), 2); assert.equal(o.total, 4 * L, 'ikinci ayran da bedava');
  ok(await s.pay(o, o.total - o.paid)); ok(await s.api(`/campaigns/${id}`, { ...body, active: false }, 'PUT'));
});

test('ödenmiş tutarın altına inecekse bedava verilmez', async () => {
  const body = { ...ALWAYS, name: 'Su', kind: 'deal', buy_qty: 2, pay_qty: 1, product_id: s.products['Su'].id }; let o = await add(2, 'Su'); ok(await s.api('/campaigns', body)); o = await add(2, 'Künefe'); const S = s.products['Su'].price; const K = s.products['Künefe'].price;
  ok(await s.pay(o, S + K - 1)); o = await add(2, 'Su'); assert.equal(o.total, S + K, 'hak verilir, çünkü toplam ödenenin üstünde'); ok(await s.pay(o, 1));
});

test('hesap: aynı adet iki kampanyada sayılmaz', () => {
  const d = (id, x) => ({ id, name: id, kind: 'deal', buy_qty: 2, pay_qty: 1, running: true, ...x }); const row = (id, qty, price, x) => ({ id, qty, price, product_id: 'p', category_id: 'k', deal_id: null, ...x });
  const count = (deals, rows) => [...plan(deals, rows).split.values()].flatMap((m) => [...m]).filter(([k]) => k).reduce((a, [, n]) => a + n, 0);
  assert.equal(count([d('a'), d('b')], [row('1', 4, 100)]), 2); assert.equal(count([d('a'), d('b')], [row('1', 3, 100)]), 1); assert.equal(count([d('a', { buy_qty: 5, pay_qty: 3 })], [row('1', 11, 100)]), 4);
});

test('merkezden gönderilen kampanya kasada çalışır', async () => {
  const T = { db: s.local, url: s.hubUrl, apiKey: s.apiKey }; await syncOnce(T); await pollInbox(T); const ids = (await s.central.query('select id from restaurants')).rows.map((r) => r.id); const b = { ...ALWAYS, restaurant_ids: ids, name: 'Merkez', kind: 'gift', buy_qty: 1, gift_qty: 1, product: 'adana kebap', gift_product: 'Çay' };
  assert.equal((await s.panel('/campaigns', { ...b, gift_product: '' })).status, 400); assert.equal(ok(await s.panel('/campaigns', b)).sent, 1); await pollInbox(T); const o = await add(3, 'Adana Kebap'); assert.equal(o.gifts[0]?.name, 'Çay');
});
