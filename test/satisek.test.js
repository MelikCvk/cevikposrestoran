import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';

let s; let S;
before(async () => { s = await startSystem(); S = (await s.api('/admin')).data.settings; });
after(() => s?.stop());
const settings = async (b) => { const r = await s.api('/settings', { ...S, ...b }, 'PUT'); assert.equal(r.status, 200, JSON.stringify(r.data)); S = (await s.api('/admin')).data.settings; };
const product = (name) => s.api('/menu').then((r) => r.data.products.find((p) => p.name === name));
const save = async (name, b) => { const p = await product(name); const r = await s.api(`/products/${p.id}`, { ...p, ...b }, 'PUT'); assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
const jobs = async () => (await s.local.query('select title, lines, printer_id from print_jobs order by created_at')).rows;
const takeaway = (name) => s.api('/takeaway/items', { product_id: s.products[name].id }).then((r) => r.data);

test('tartılı ürün: gramla fiyat ve reçete', async () => {
  const p = await save('Künefe', { unit: 'kg', price: 80000 });
  const i = (await s.api('/ingredients', { name: 'Kadayıf', unit: 'adet', min_stock: 0 })).data;
  await s.api(`/products/${p.id}/recipe`, { items: [{ ingredient_id: i.id, qty: 1 }] }, 'PUT');
  assert.equal((await s.add(0, 'Künefe')).status, 400, 'gram zorunlu');
  assert.equal((await s.add(0, 'Künefe', { weight: 350, qty: 2 })).status, 400);
  let o = (await s.add(0, 'Künefe', { weight: 350 })).data; o = (await s.add(0, 'Künefe', { weight: 350 })).data;
  assert.deepEqual([o.items.length, o.items[0].unit_price, o.total], [2, 28000, 56000]);
  o = (await s.pay(o, 56000)).data; assert.equal(o.status, 'paid');
  assert.equal((await one(s.local, 'select stock::float from ingredients where id = $1', [i.id])).stock, -0.7);
  await save('Künefe', { unit: 'adet', price: 21000 });
});

test('geri sayım: porsiyon bitince satılmaz, iptalde geri gelir', async () => {
  const p = await product('Sütlaç'); await s.api(`/products/${p.id}/remaining`, { remaining: 2 });
  let o = (await s.add(0, 'Sütlaç', { qty: 2 })).data;
  assert.equal((await product('Sütlaç')).sold_out, true);
  assert.equal((await s.add(0, 'Sütlaç')).status, 409);
  o = (await s.api(`/items/${o.items[0].id}/void`, { qty: 1, reason: 'x' })).data;
  const now = await product('Sütlaç'); assert.deepEqual([now.remaining, now.sold_out], [1, false]);
  const tries = await Promise.all([s.add(1, 'Sütlaç'), s.add(2, 'Sütlaç')]);
  assert.deepEqual(tries.map((t) => t.status).sort(), [201, 409], 'son porsiyon bir kez satılır');
  await s.api(`/products/${p.id}/remaining`, { remaining: null });
});

test('satış kanalı ve paket fiyatı', async () => {
  await save('Lahmacun', { takeaway_price: 15500 });
  const g = await takeaway('Lahmacun'); const { id } = s.products.Lahmacun; assert.equal(g.total, 15500);
  assert.equal((await s.add(3, 'Lahmacun')).data.total, 14000);
  await save('Lahmacun', { takeaway_price: null, channel: 'table' });
  assert.equal((await s.api(`/orders/${g.id}/items`, { product_id: id })).status, 409);
  await save('Lahmacun', { channel: 'takeaway' }); assert.equal((await s.add(3, 'Lahmacun')).status, 409);
  await save('Lahmacun', { channel: 'all' });
});

test('kombo menü: adet kuralı, parçaların stoğu ve tükenmesi', async () => {
  const cola = s.products.Kola; const ayran = s.products.Ayran;
  const can = (await s.api('/ingredients', { name: 'Kola kutu', unit: 'adet', min_stock: 0 })).data;
  await s.api(`/products/${cola.id}/recipe`, { items: [{ ingredient_id: can.id, qty: 1 }] }, 'PUT');
  const p = await save('Adana Kebap', { options: [{ name: 'İçecek', required: true, multi: true, count: 2, choices: [{ name: 'Kola', price: 0, product_id: cola.id }, { name: 'Ayran', price: 0, product_id: ayran.id }, { name: 'Su', price: 0 }] }] });
  assert.equal((await s.api(`/products/${p.id}`, { ...p, options: [{ name: 'x', choices: [{ name: 'kendisi', price: 0, product_id: p.id }] }] }, 'PUT')).status, 400);
  assert.equal((await s.add(4, 'Adana Kebap', { options: [[0, 0]] })).status, 400, 'iki seçim zorunlu');
  assert.equal((await s.add(4, 'Adana Kebap', { options: [[0, 0], [0, 1], [0, 2]] })).status, 400);
  const o = (await s.add(4, 'Adana Kebap', { options: [[0, 0], [0, 1]] })).data;
  await s.pay(o, o.total);
  assert.equal((await one(s.local, 'select stock::float from ingredients where id = $1', [can.id])).stock, -1);
  await s.api(`/products/${ayran.id}/sold-out`, { sold_out: true });
  assert.match((await s.add(4, 'Adana Kebap', { options: [[0, 0], [0, 1]] })).data.error, /Ayran tükendi/);
  await s.api(`/products/${ayran.id}/sold-out`, { sold_out: false }); await save('Adana Kebap', { options: [] });
});

test('servis sırası, marş ve yazıcı yönlendirme', async () => {
  const pr = async (name, per_item = false) => (await s.api('/printers', { name, host: '127.0.0.1', port: 1, width: 42, per_item })).data.id;
  const [kitchen, bar, office] = [await pr('Mutfak'), await pr('Bar', true), await pr('Ofis')];
  await settings({ kitchen_printer_id: kitchen, cancel_printer_id: office });
  const cats = Object.fromEntries((await s.api('/menu')).data.categories.map((c) => [c.name, c]));
  await s.api(`/categories/${cats['Tatlılar'].id}`, { ...cats['Tatlılar'], course: 3 }, 'PUT');
  await s.api(`/categories/${cats['İçecekler'].id}`, { ...cats['İçecekler'], printer_id: bar }, 'PUT');
  await s.local.query('delete from print_jobs');
  await s.add(5, 'Tavuk Şiş'); await s.add(5, 'Çay', { qty: 3 }); let o = (await s.add(5, 'Künefe')).data;
  const dessert = () => o.items.find((i) => i.product_name === 'Künefe');
  o = (await s.api(`/items/${dessert().id}/course`, { course: 2 })).data; assert.equal(dessert().course, 2);
  o = (await s.api(`/orders/${o.id}/send`, {})).data;
  assert.deepEqual([dessert().fired, o.items[0].fired], [false, true]);
  let j = await jobs(); assert.equal(j.filter((x) => x.printer_id === bar).length, 3, 'etiket yazıcısı her adedi ayrı basar');
  assert.match(JSON.stringify(j.find((x) => x.printer_id === kitchen).lines), /2\. SERVİS - MARŞ BEKLE/);
  assert.equal((await s.api(`/items/${dessert().id}/course`, { course: 1 })).status, 409);
  o = (await s.api(`/orders/${o.id}/fire`, {})).data; assert.equal(dessert().fired, true);
  assert.equal((await s.api(`/orders/${o.id}/fire`, {})).status, 409);
  o = (await s.api(`/items/${dessert().id}/void`, { qty: 1, reason: 'Vazgeçti' })).data;
  j = await jobs(); assert.ok(j.some((x) => x.title.startsWith('MARŞ')) && j.some((x) => x.printer_id === office && /Vazgeçti/.test(JSON.stringify(x.lines))));
  // Kombo parçası kendi yazıcısından da çıkar.
  await save('Adana Kebap', { options: [{ name: 'İçecek', required: true, choices: [{ name: 'Kola', price: 0, product_id: s.products.Kola.id }] }] });
  await s.local.query('delete from print_jobs'); o = (await s.add(6, 'Adana Kebap', { options: [[0, 0]] })).data; await s.api(`/orders/${o.id}/send`, {});
  assert.deepEqual((await jobs()).map((x) => x.printer_id).sort(), [kitchen, bar].sort());
  await save('Adana Kebap', { options: [] });
});

test('fiyat değiştirme, kişi sayısı, garson devri', async () => {
  let o = (await s.as('garson', `/tables/${s.tables[7].id}/items`, { product_id: s.products.Kola.id })).data; const it = o.items[0].id;
  assert.equal((await s.as('garson', `/items/${it}/price`, { price: 100, reason: 'x' })).data.approval_required, true);
  o = (await s.as('garson', `/items/${it}/price`, { price: 5000, reason: 'Hatalı fiyat', ...s.approve('mudur') })).data; assert.equal(o.total, 5000);
  assert.equal((await one(s.local, `select detail->>'from' f from audit_log where action = 'item_price'`)).f, '7000');
  o = (await s.add(7, 'Kola')).data; assert.equal(o.items.length, 2, 'fiyatı değişen satıra eklenmez');
  await s.pay(o, 8000); assert.equal((await s.api(`/items/${it}/price`, { price: 0, reason: 'x' })).status, 409, 'alınan paranın altına inmez');
  o = (await s.api(`/orders/${o.id}/info`, { guests: 4, waiter_id: s.ids.mudur })).data; assert.deepEqual([o.guests, o.opened_by], [4, 'mudur']);
  assert.equal((await s.api(`/orders/${o.id}/info`, { guests: 0 })).status, 400);
});

test('kupon: sınır, tek kullanım, yarış', async () => {
  assert.equal((await s.as('garson', '/vouchers', { kind: 'percent', value: 10 })).status, 403);
  const v = (await s.api('/vouchers', { code: 'yaz10', kind: 'percent', value: 10, min_total: 20000, max_uses: 1 })).data; assert.deepEqual(v.codes, ['YAZ10']);
  assert.equal((await s.api('/vouchers', { code: 'YAZ10', kind: 'percent', value: 10 })).status, 409);
  assert.equal((await s.api('/vouchers', { kind: 'amount', value: 5000, count: 20 })).data.codes.length, 20);
  let a = (await s.add(8, 'Kola')).data; assert.equal((await s.api(`/orders/${a.id}/voucher`, { code: 'yaz10' })).status, 409, 'en az tutar');
  a = (await s.add(8, 'Tavuk Şiş')).data; const b = (await s.add(9, 'Tavuk Şiş')).data;
  const r = await Promise.all([a, b].map((o) => s.api(`/orders/${o.id}/voucher`, { code: 'yaz10' }))); assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]);
  const o = r.find((x) => x.status === 200).data; assert.equal(o.discount, Math.round(o.subtotal * 0.1));
  assert.equal((await s.pay(o, 100)).status, 200);
  assert.equal((await s.api(`/orders/${o.id}/discount`, { kind: 'percent', value: 0 })).status, 200);
  const other = o.id === a.id ? b : a; assert.equal((await s.api(`/orders/${other.id}/voucher`, { code: 'YAZ10' })).status, 200, 'kaldırılınca yeniden kullanılır');
  assert.equal((await one(s.local, `select payload ? 'voucher_id' x from outbox where entity = 'orders' limit 1`)).x, false);
});

test('ön ödemeli kart: yükleme, onaysız harcama, bakiye aşılmaz', async () => {
  const { id } = (await s.api('/cards', { card_no: 'krt-001', amount: 20000, method: 'cash' })).data;
  assert.equal((await s.api('/customers?q=KRT-001')).data[0].id, id);
  let o = (await s.add(10, 'Lahmacun')).data; o = (await s.api(`/orders/${o.id}/customer`, { customer_id: id })).data;
  const pay = (order, amount) => s.as('kasiyer', `/orders/${order.id}/payments`, { id: crypto.randomUUID(), amount, method: 'account' });
  assert.equal((await pay(o, 14000)).data.status, 'paid', 'kasiyer onay istemeden kart bakiyesinden alır');
  o = (await s.add(10, 'Lahmacun')).data; await s.api(`/orders/${o.id}/customer`, { customer_id: id });
  assert.equal((await pay(o, 14000)).data.approval_required, true, 'bakiye yetmeyince veresiye onayı');
  assert.equal((await s.as('mudur', '/cards/import', { text: 'KRT-002\tAli\t150' })).status, 403);
  assert.equal((await s.api('/cards/import', { text: 'Kart\tAd\tTutar\nKRT-002\tAli\t1.150,50\nKRT-001\tx\t10' })).data.count, 2);
  assert.equal((await s.api('/customers?q=KRT-002')).data[0].balance, -115050);
  await s.pay(o, 14000);
});

test('döviz, damga kartı ve seviye puanı', async () => {
  await settings({ currencies: [{ code: 'EUR', rate: 5000 }], loyalty_percent: 1, loyalty_tiers: [{ name: 'Altın', min: 10000, percent: 10 }], stamp_every: 2, stamp_category_id: (await product('Kola')).category_id });
  const c = (await s.api('/customers', { name: 'Damga', phone: '5551112233', birthday: '1990-01-01' })).data; assert.equal(c.birthday.slice(0, 10), '1990-01-01');
  await s.local.query(`update customers set birthday = ((now() at time zone 'Europe/Istanbul') - interval '5 hours')::date where id = $1`, [c.id]);
  assert.equal((await s.api('/customers/birthdays')).data[0].name, 'Damga');
  const order = async (t, qty = 1) => { const o = (await s.add(t, 'Kola', { qty })).data; return (await s.api(`/orders/${o.id}/customer`, { customer_id: c.id })).data; };
  let o = await order(11, 2); assert.equal((await s.api(`/items/${o.items[0].id}/stamp`, {})).status, 409);
  assert.equal((await s.pay(o, 14000, 'cash', { foreign: { code: 'EUR', amount: 200 } })).status, 409, '2 EUR yetmez');
  o = (await s.pay(o, 14000, 'cash', { foreign: { code: 'EUR', amount: 500 } })).data; assert.equal(o.payments[0].detail, 'EUR 5,00');
  o = await order(11); assert.equal(o.customer.stamps.free, 1); assert.deepEqual([o.customer.tier, o.customer.percent], ['Altın', 10]);
  o = (await s.api(`/items/${o.items[0].id}/stamp`, {})).data; assert.equal(o.total, 0);
  assert.equal((await s.api(`/items/${o.items[0].id}/stamp`, {})).status, 409);
});

test('hazır, teslim, otomatik paket teslimi ve salon ekranı', async () => {
  await settings({ serve_tracking: true, auto_delivered_minutes: 30 });
  const ready = async () => (await s.api('/status')).data.ready; const before = await ready();
  let o = (await s.add(12, 'Tavuk Şiş')).data; await s.api(`/orders/${o.id}/send`, {}); await s.api(`/kitchen/${o.items[0].id}/ready`, {});
  assert.equal(await ready(), before + 1); assert.ok((await s.api('/kitchen?stage=ready')).data.some((i) => i.id === o.items[0].id));
  await s.api(`/kitchen/${o.items[0].id}/served`, {}); assert.equal(await ready(), before);
  assert.equal((await s.as(null, '/display/orders')).status, 404);
  await settings({ display_enabled: true });
  const g = await takeaway('Kola'); const g2 = g; await s.api(`/orders/${g.id}/send`, {});
  let d = (await s.as(null, '/display/orders')).data; assert.ok(d.preparing.includes(g2.order_no)); await s.api(`/kitchen/${g2.items[0].id}/ready`, {});
  d = (await s.as(null, '/display/orders')).data; assert.ok(d.ready.includes(g2.order_no)); assert.ok((await s.as(null, '/display/menu')).data.products.length);
  await s.local.query(`update orders set delivery_status = 'on_way', on_way_at = now() - interval '31 minutes', type = 'delivery', status = 'open' where id = $1`, [g.id]); await s.api('/status');
  assert.equal((await one(s.local, 'select delivery_status d from orders where id = $1', [g.id])).d, 'delivered');
});
