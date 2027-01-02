// Para çekmecesi, kart sayımlı gün sonu, yarım porsiyon ve alerjen bilgisi.
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { startSystem, one } from './helpers.js';
import { printOnce } from '../src/local/printing.js';
import { syncOnce } from '../src/local/sync.js';

let s; let server; const got = [];
const drawers = async () => (await one(s.local, `select count(*)::int n from print_jobs where lines->0 ? 'drawer'`)).n;
const flush = async () => { await printOnce(s.local); await new Promise((r) => { setTimeout(r, 40); }); };
test.before(async () => {
  s = await startSystem();
  server = net.createServer((c) => { const parts = []; c.on('data', (d) => parts.push(d)); c.on('end', () => got.push(Buffer.concat(parts))); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
});
test.after(async () => { server.close(); await s.stop(); });

test('çekmece yalnız nakitte ve yalnız kasadan açılır', async () => {
  const { data: first } = await s.add(0, 'Ayran'); await s.pay(first, first.total);
  assert.equal(await drawers(), 0, 'tanımlı değilken komut gitmez');
  assert.equal((await s.api('/cash/drawer', { reason: 'Bozuk para' })).status, 409);
  const id = (await s.api('/printers', { name: 'Kasa', host: '127.0.0.1', port: server.address().port, width: 42 })).data.id;
  assert.equal((await s.api('/settings', { drawer_printer_id: id }, 'PUT')).data.drawer_printer_id, id);
  const { data: o } = await s.add(0, 'Ayran'); assert.equal((await s.pay(o, o.total)).data.status, 'paid');
  await flush();
  assert.equal(got.length, 1); assert.deepEqual([...got[0].subarray(0, 3)], [0x1b, 0x70, 0]); assert.ok(!got[0].includes(Buffer.from([0x1d, 0x56])), 'kağıt kesilmez');
  const { data: c } = await s.add(0, 'Ayran'); await s.pay(c, c.total, 'card');
  assert.equal(await drawers(), 1, 'kartta açılmaz');
  // Garson telefonundan alınan nakitte açılmaz.
  await s.local.query(`update devices set kind = 'mobile'`); await s.local.query(`update sessions set device_id = (select id from devices limit 1)`);
  const { data: m } = await s.add(0, 'Ayran'); assert.equal((await s.pay(m, m.total)).data.status, 'paid'); assert.equal(await drawers(), 1);
  await s.local.query(`update devices set kind = 'main'`);
  // Elle açma sebep ister ve kayda geçer; garson onaysız açamaz.
  assert.equal((await s.api('/cash/drawer', { reason: '' })).status, 400);
  assert.equal((await s.as('garson', '/cash/drawer', { reason: 'x' })).status, 403);
  assert.equal((await s.api('/cash/drawer', { reason: 'Para bozdurma' })).status, 200);
  assert.equal((await one(s.local, `select detail->>'reason' r from audit_log where action = 'drawer_open'`)).r, 'Para bozdurma');
  await flush(); assert.equal(got.length, 2);
});

test('geç kalan çekmece komutu uygulanmaz, hata listesinde kalmaz', async () => {
  await s.api('/cash/drawer', { reason: 'Deneme' });
  await s.local.query(`update print_jobs set created_at = now() - interval '1 minute' where status = 'pending'`);
  await flush(); assert.equal(got.length, 2);
  assert.equal((await one(s.local, `select count(*)::int n from print_jobs where status <> 'done'`)).n, 0);
});

test('yarım ve bir buçuk porsiyon: fiyat ve reçete orantılı', async () => {
  const p = s.products['Adana Kebap']; // 380 TL
  assert.equal((await s.add(1, 'Adana Kebap', { portion: 0.5 })).status, 400);
  await s.api(`/products/${p.id}`, { ...p, half_price: 21000 }, 'PUT');
  assert.equal((await s.add(1, 'Adana Kebap', { portion: 0.7 })).status, 400);
  let o = (await s.add(1, 'Adana Kebap', { portion: 0.5 })).data; assert.equal(o.total, 21000);
  o = (await s.add(1, 'Adana Kebap', { portion: 1.5 })).data; assert.equal(o.total, 21000 + 38000 + 21000);
  o = (await s.add(1, 'Adana Kebap')).data; assert.equal(o.total, 80000 + 38000); assert.equal(o.items.length, 3);
  assert.deepEqual(o.items.map((i) => i.options[0]?.factor ?? 1).sort(), [0.5, 1, 1.5]);
  const ing = (await s.api('/ingredients', { name: 'Kebap harcı', unit: 'adet', min_stock: 0 })).data;
  await s.api(`/products/${p.id}/recipe`, { items: [{ ingredient_id: ing.id, qty: 0.2 }] }, 'PUT');
  const before = Number((await one(s.local, 'select stock from ingredients where id = $1', [ing.id])).stock);
  await s.api(`/orders/${o.id}/send`, {});
  const after = Number((await one(s.local, 'select stock from ingredients where id = $1', [ing.id])).stock);
  assert.ok(Math.abs(before - after - 0.6) < 1e-9, `0,1 + 0,3 + 0,2 kg düşmeli: ${before - after}`);
  await s.pay(o, o.total);
  // Toplu zamda yarım porsiyon da aynı oranda artar.
  const now = async () => one(s.local, 'select price, half_price from products where id = $1', [p.id]);
  const plan = await s.api('/price-plans', { kind: 'percent', value: 10, category_ids: [p.category_id], step: 100 }); assert.equal(plan.status, 201, JSON.stringify(plan.data));
  assert.deepEqual(await now(), { price: 41800, half_price: 23100 });
  await s.api(`/price-plans/${plan.data.id}/undo`, {}); assert.deepEqual(await now(), { price: 38000, half_price: 21000 });

});

test('gün sonu: kontrol listesi ve kart toplamı', async () => {
  const { data: open } = await s.add(5, 'Ayran');
  const list = (await s.as('kasiyer', '/cash/checklist')).data; assert.equal(list.open_orders, 1); assert.ok(list.no_fiscal >= 4); assert.deepEqual(list.working, []);
  await s.pay(open, open.total, 'meal', { detail: 'Multinet' });
  const sum = (await s.api('/cash')).data.summary; assert.equal(sum.expected_card, 4500 + 4500);
  const r = (await s.api('/cash/close', { counted: sum.expected, counted_card: 8000 })).data;
  assert.equal(r.difference, 0); assert.equal(r.expected_card, 9000); assert.equal(r.card_difference, -1000);
  assert.equal((await s.api('/reports/day')).data.shifts[0].counted_card, 8000);
  // Kart sayılmadıysa fark uydurulmaz.
  await s.api('/cash/open', { amount: 0 });
  const n = (await s.api('/cash/close', { counted: 0 })).data; assert.equal(n.card_difference, undefined);
  await s.api('/cash/open', { amount: 0 });
});

test('içindekiler, alerjen ve kalori menüye ve merkeze gider', async () => {
  const p = s.products.Ayran;
  assert.equal((await s.api(`/products/${p.id}`, { ...p, allergens: ['milk', 'uydurma'], contents: 'Yoğurt, su, tuz', kcal: 75 }, 'PUT')).status, 200);
  await s.api(`/products/${s.products.Su.id}`, { ...s.products.Su, allergens: [] }, 'PUT');
  await s.api('/settings', { kiosk_enabled: true }, 'PUT');
  const kiosk = (await s.call(s.posUrl, '/api/public/menu')).data.products; const of = (list, name) => list.find((x) => x.name === name);
  assert.deepEqual(of(kiosk, 'Ayran').allergens, ['milk']); assert.deepEqual(of(kiosk, 'Su').allergens, [], 'alerjen yok bilgisi'); assert.equal(of(kiosk, 'Kola').allergens, null, 'girilmemiş bilgi boş kalır');
  await syncOnce({ db: s.local, url: s.hubUrl, apiKey: s.apiKey });
  const { slug } = await one(s.central, 'select slug from restaurants where id = $1', [s.branchId]);
  const web = of((await s.web(`/api/public/${slug}/menu`)).data.products, 'Ayran'); assert.equal(web.kcal, 75); assert.equal(web.contents, 'Yoğurt, su, tuz'); assert.deepEqual(web.allergens, ['milk']);
  assert.equal((await one(s.central, `select counted_card from cash_shifts where restaurant_id = $1 and counted_card is not null`, [s.branchId])).counted_card, 8000);
  assert.equal((await s.web('/marka/alerjen.js')).status, 200); assert.equal((await s.call(s.posUrl, '/marka/alerjen.js')).status, 200);
});
