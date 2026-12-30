import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { syncOnce } from '../src/local/sync.js';
import { pollInbox } from '../src/local/inbox.js';

let s;
before(async () => { s = await startSystem(); });
after(() => s?.stop());
const sync = () => syncOnce({ db: s.local, url: s.hubUrl, apiKey: s.apiKey });
const poll = () => pollInbox({ db: s.local, url: s.hubUrl, apiKey: s.apiKey });

test('veresiye: sınır, onay, tahsilat ve iade', async () => {
  const c = (await s.api('/customers', { name: 'Ahmet Yılmaz', phone: '0 (532) 111 22 33', credit_limit: 20000, addresses: [{ label: 'Ev', address: 'Lale Sk. 5' }] })).data;
  assert.equal(c.phone, '5321112233');
  assert.equal((await s.api('/customers', { name: 'Kopya', phone: '+90 532 111 22 33' })).status, 409);
  assert.equal((await s.as('garson', '/customers')).status, 403);
  assert.equal((await s.as('kasiyer', `/customers/${c.id}`, { name: 'Ahmet Yılmaz', phone: c.phone, credit_limit: 999999 }, 'PUT')).status, 403, 'kasiyer sınırı yükseltemez');
  assert.equal((await s.api('/customers?q=532111')).data.length, 1);
  assert.equal((await s.api('/customers?q=%25')).data.length, 0, 'arama jokeri kaçırılır');

  let { data: o } = await s.add(0, 'Lahmacun');
  assert.equal((await s.pay(o, 14000, 'account')).status, 409, 'müşterisiz veresiye olmaz');
  o = (await s.api(`/orders/${o.id}/customer`, { customer_id: c.id })).data;
  const body = { id: crypto.randomUUID(), amount: 14000, method: 'account' };
  assert.equal((await s.as('kasiyer', `/orders/${o.id}/payments`, body)).data.approval_required, true);
  o = (await s.as('kasiyer', `/orders/${o.id}/payments`, { ...body, ...s.approve('mudur') })).data;
  assert.equal(o.status, 'paid');
  assert.equal(o.customer.balance, 14000);

  let { data: o2 } = await s.add(0, 'Lahmacun');
  o2 = (await s.api(`/orders/${o2.id}/customer`, { customer_id: c.id })).data;
  assert.equal((await s.pay(o2, 14000, 'account')).status, 409, 'sınır aşılamaz');
  await s.pay(o2, 14000, 'meal', { detail: 'Multinet' });

  assert.equal((await s.api(`/customers/${c.id}/collect`, { amount: 14001, method: 'cash' })).status, 409);
  const before1 = (await s.api('/cash')).data.summary.expected;
  await s.api(`/customers/${c.id}/collect`, { amount: 5000, method: 'cash' });
  assert.equal((await s.api('/cash')).data.summary.expected, before1 + 5000, 'nakit tahsilat kasaya girer');
  await s.api(`/payments/${o.payments[0].id}/refund`, { reason: 'x' });
  assert.equal((await s.api(`/customers/${c.id}`)).data.balance, -5000, 'veresiye iadesi borcu siler');
});

test('puan kazanma, harcama ve iadede geri alma', async () => {
  await s.api('/settings', { loyalty_percent: 10 }, 'PUT');
  const c = (await s.api('/customers', { name: 'Zeynep' })).data;
  const order = async (name) => { const { data: o } = await s.add(1, name); return (await s.api(`/orders/${o.id}/customer`, { customer_id: c.id })).data; };
  let o = await order('Adana Kebap');
  o = (await s.pay(o, 38000, 'card')).data;
  assert.equal(o.customer.points, 3800);
  let o2 = await order('Çay');
  assert.equal((await s.pay(o2, 2500, 'points')).data.status, 'paid');
  assert.equal((await s.api(`/customers/${c.id}`)).data.points, 1300, 'puanla ödeme puan kazandırmaz');
  o2 = await order('Çay');
  assert.equal((await s.pay(o2, 2500, 'points')).status, 409);
  await s.pay(o2, 2500);
  await s.api(`/payments/${o.payments[0].id}/refund`, { reason: 'x' });
  assert.equal((await s.api(`/customers/${c.id}`)).data.points, 1300 + 250 - 3800);
  await s.api('/settings', { loyalty_percent: 0 }, 'PUT');
});

test('stok: ortalama maliyet, reçete düşümü, porsiyon çarpanı ve maliyet', async () => {
  const id = (await s.api('/ingredients', { name: 'Kıyma', unit: 'g', min_stock: 500 })).data.id;
  const move = (b) => s.api(`/ingredients/${id}/moves`, b);
  await move({ kind: 'purchase', qty: 1000, total: 40000 });
  await move({ kind: 'purchase', qty: 1000, total: 60000 });
  const read = async () => (await s.api('/stock')).data.ingredients.find((i) => i.id === id);
  assert.equal((await read()).avg_cost, 50);
  const k = s.products['Izgara Köfte'];
  await s.api(`/products/${k.id}/recipe`, { items: [{ ingredient_id: id, qty: 200 }] }, 'PUT');
  await s.api(`/products/${k.id}`, { ...k, options: [{ name: 'Porsiyon', required: true, multi: false, choices: [{ name: 'Tam', price: 0 }, { name: 'Bir buçuk', price: 15000, factor: 1.5 }] }] }, 'PUT');
  await s.add(2, 'Izgara Köfte', { options: [[0, 0]] });
  const { data: o } = await s.add(2, 'Izgara Köfte', { options: [[0, 1]] });
  assert.equal((await read()).stock, 2000, 'mutfağa gitmeden düşmez');
  await s.api(`/orders/${o.id}/send`, {});
  assert.equal((await read()).stock, 1500);
  await s.pay(o, o.total);
  assert.equal((await read()).stock, 1500, 'iki kez düşmez');
  assert.equal((await move({ kind: 'waste', qty: 100 })).status, 400, 'fire sebebi zorunlu');
  await move({ kind: 'waste', qty: 100, note: 'Bozuldu' });
  await move({ kind: 'count', qty: 400 });
  assert.equal((await read()).stock, 400);
  const r = (await s.api('/reports/range')).data;
  assert.equal(r.food, 500 * 50);
  assert.equal(r.waste, 5000);
  assert.ok(r.alerts.some((a) => a.includes('Kıyma')));
  assert.equal((await s.api('/stock')).data.products.find((p) => p.id === k.id).cost, 10000);
  // Aynı malzemeyi kullanan iki masa aynı anda gönderilir
  const orders = await Promise.all([3, 4, 5, 6].map((t) => s.add(t, 'Izgara Köfte', { options: [[0, 0]] })));
  const sent = await Promise.all(orders.map((x) => s.api(`/orders/${x.data.id}/send`, {})));
  assert.ok(sent.every((x) => x.status === 200));
  assert.equal((await read()).stock, -400);
  await Promise.all(orders.map((x) => s.pay(x.data, x.data.total)));
});

test('kampanya, tükendi ve menü fiyatı', async () => {
  const { products, menu } = s;
  const cat = menu.categories.find((c) => c.name === 'Tatlılar').id;
  assert.equal((await s.api('/campaigns', { name: 'x', percent: 20, days: [], start_time: '00:00', end_time: '23:59' })).status, 400);
  const c = { name: 'Tatlı günü', percent: 25, category_id: cat, days: [1, 2, 3, 4, 5, 6, 7], start_time: '00:00', end_time: '00:00' };
  const { id } = (await s.api('/campaigns', c)).data;
  let { data: o } = await s.add(7, 'Sütlaç');
  assert.equal(o.total, 10500);
  assert.equal(o.items[0].campaign, 'Tatlı günü');
  ({ data: o } = await s.add(7, 'Su'));
  assert.equal(o.total, 12500, 'başka kategori etkilenmez');
  await s.api(`/campaigns/${id}`, { ...c, active: false }, 'PUT');
  await s.pay(o, o.total);
  await s.api(`/products/${products['Künefe'].id}/sold-out`, { sold_out: true });
  assert.equal((await s.add(7, 'Künefe')).status, 409);
  await s.api(`/products/${products['Künefe'].id}/sold-out`, { sold_out: false });
});

test('paket servis: müşteri, kurye ve teslimat', async () => {
  let { data: o } = await s.api('/takeaway/items', { type: 'delivery', label: 'Can', address: 'Gül Sk. 3', product_id: s.products.Lahmacun.id, qty: 2 });
  assert.equal(o.type, 'delivery');
  assert.equal((await s.api(`/orders/${o.id}/delivery`, { status: 'on_way' })).status, 400, 'kurye seçilmeli');
  assert.equal((await s.api(`/orders/${o.id}/delivery`, { status: 'on_way', courier_id: s.ids.mudur })).status, 400);
  assert.equal((await s.api(`/orders/${o.id}/delivery`, { status: 'on_way', courier_id: s.ids.garson })).status, 200);
  await s.pay(o, 28000, 'card');
  let list = (await s.api('/delivery')).data;
  assert.equal(list.orders[0].status, 'paid', 'ödenmiş ama yoldaki paket listede kalır');
  await s.api(`/orders/${o.id}/delivery`, { status: 'delivered' });
  list = (await s.api('/delivery')).data;
  assert.equal(list.orders[0].delivery_status, 'delivered');
});

test('rezervasyon çakışması ve mesai', async () => {
  const at = (h) => new Date(Date.now() + h * 3600_000).toISOString();
  const r = { name: 'Aile', party: 6, table_id: s.tables[9].id, at: at(1) };
  const { data } = await s.api('/reservations', r);
  assert.equal((await s.api('/reservations', { ...r, at: at(2) })).status, 409);
  assert.equal((await s.api('/reservations', { ...r, at: at(4) })).status, 201);
  assert.equal((await s.api('/tables')).data.tables.find((t) => t.id === r.table_id).reservation.party, 6);
  assert.equal((await s.api(`/reservations/${data.id}`, { ...r, status: 'seated' }, 'PUT')).status, 200);
  assert.equal((await s.as('garson', '/clock', {})).data.working, true);
  assert.equal((await s.as('garson', '/status')).data.working, true);
  assert.equal((await s.as('garson', '/clock', {})).data.working, false);
});

test('kiosk siparişi onayla adisyona döner', async () => {
  const pub = (path, body) => s.call(s.posUrl, `/api/public${path}`, { body });
  assert.equal((await pub('/menu')).status, 404, 'kapalıyken erişilemez');
  await s.api('/settings', { kiosk_enabled: true }, 'PUT');
  assert.ok((await pub('/menu')).data.products.length > 5);
  const item = { product_id: s.products.Ayran.id, qty: 2 };
  assert.equal((await pub('/orders', { name: 'Ece', items: [{ ...item, qty: 1.5 }] })).status, 400);
  const { data: { id } } = await pub('/orders', { name: 'Ece', items: [item] });
  assert.equal((await s.as('garson', '/status')).data.incoming, 1);
  const twice = await Promise.all([1, 2].map(() => s.as('garson', `/incoming/${id}/accept`, {})));
  assert.deepEqual(twice.map((r) => r.status).sort(), [200, 409], 'iki kez onaylanamaz');
  const o = twice.find((r) => r.status === 200).data;
  assert.equal(o.items[0].kitchen_status, 'sent');
  assert.equal((await pub(`/orders/${id}`)).data.order_no, o.order_no);
  await s.pay(o, o.total);
});

test('QR ve web siparişi: merkezden şubeye, sonuç müşteriye', async () => {
  await sync();
  const slug = (await one(s.central, 'select slug from restaurants')).slug;
  assert.match(slug, /^cig-kofteci-/);
  const t = s.tables[8].id;
  const menuUrl = `/api/public/${slug}/menu`;
  assert.deepEqual((await s.web(`${menuUrl}?t=${t}`)).data.modes, [], 'kapalıyken yalnızca menü');
  await s.api('/settings', { qr_ordering: true, web_ordering: true }, 'PUT');
  await poll();
  const m = (await s.web(`${menuUrl}?t=${t}`)).data;
  assert.deepEqual(m.modes, ['table']);
  assert.equal(m.table, `${s.tables[8].area} ${s.tables[8].name}`);
  const order = (body) => s.web(`/api/public/${slug}/orders`, { body });
  const items = [{ product_id: s.products.Kola.id, qty: 1, unit_price: 1, note: 'buzsuz' }];
  assert.equal((await order({ type: 'table', table_id: crypto.randomUUID(), items })).status, 404);
  const { data: { id } } = await order({ type: 'table', table_id: t, items });
  assert.equal((await poll()).orders, 1);
  assert.equal((await poll()).orders, 0, 'aynı sipariş ikinci kez gelmez');
  assert.equal((await s.api('/incoming')).data[0].items[0].name, 'Kola');
  const o = (await s.api(`/incoming/${id}/accept`, {})).data;
  assert.equal(o.total, 7000, 'müşterinin gönderdiği fiyat dikkate alınmaz');
  await poll();
  assert.equal((await s.web(`/api/public/${slug}/orders/${id}`)).data.status, 'accepted');
  await s.pay(o, o.total);

  assert.equal((await order({ type: 'delivery', name: 'Ali', phone: '123', address: 'x', items })).status, 400);
  const d = (await order({ type: 'delivery', name: 'Ali', phone: '0555 444 33 22', address: 'Çam Sk. 1', items })).data.id;
  await poll();
  const p = (await s.api(`/incoming/${d}/accept`, {})).data;
  assert.equal(p.address, 'Çam Sk. 1');
  assert.equal(p.customer.name, 'Ali');
  await poll();
  await sync();
  assert.equal((await one(s.central, 'select payload from web_orders where id = $1', [d])).payload, null, 'müşteri bilgisi merkezden silinir');
  const leaked = await s.local.query(`select 1 from outbox where payload::text ~ 'Çam Sk|5554443322|Ahmet|Lale Sk|"Ali"'`);
  assert.equal(leaked.rowCount, 0, 'kişisel veri merkeze aktarılmaz');
  await s.pay(p, p.total);
});

test('platform entegrasyonu: isimle eşleşir, tekrar gelen sipariş çoğalmaz', async () => {
  const { key } = (await s.panel(`/branches/${s.branchId}/keys/integration`, {})).data;
  const post = (body, k = key) => s.web('/api/integration/orders', { body, headers: { authorization: `Bearer ${k}` } });
  const body = { source: 'yemeksepeti', external_ref: 'YS-1', name: 'Veli', phone: '05321234567', address: 'Test', prepaid: true, items: [{ name: 'LAHMACUN', qty: 2, price: 15500 }] };
  assert.equal((await post(body, 'yanlis')).status, 401);
  assert.equal((await post({ ...body, items: [{ name: 'Olmayan', qty: 1 }] })).status, 422);
  const a = await post(body);
  assert.equal(a.status, 201);
  assert.equal((await post(body)).data.id, a.data.id);
  await poll();
  const o = (await s.api(`/incoming/${a.data.id}/accept`, {})).data;
  assert.equal(o.total, 31000);
  assert.equal(o.status, 'paid', 'platformda ödenen sipariş kapanır');
  assert.equal(o.payments[0].method, 'online');
});

test('platformdan gelen zorunlu porsiyonlu ürün onaylanabilir', async () => {
  const p = s.products['Tavuk Şiş'];
  await s.api(`/products/${p.id}`, { ...p, name_en: 'Chicken Skewer', description: 'Izgara', options: [{ name: 'Porsiyon', required: true, multi: false, choices: [{ name: 'Tam', price: 0 }, { name: 'Bir buçuk', price: 100 }] }] }, 'PUT');
  await sync();
  const { key } = (await s.panel(`/branches/${s.branchId}/keys/integration`, {})).data;
  const { data, status } = await s.web('/api/integration/orders', { headers: { authorization: `Bearer ${key}` }, body: { source: 'getir', external_ref: 'G1', name: 'A', phone: '05321234567', address: 'x', items: [{ name: 'Tavuk Şiş', qty: 1, price: 33300 }] } });
  assert.equal(status, 201);
  await poll();
  const o = (await s.api(`/incoming/${data.id}/accept`, {})).data;
  assert.equal(o.total, 33300);
  assert.equal(o.items[0].options[0].name, 'Tam');
  await s.pay(o, o.total);
  const slug = (await one(s.central, 'select slug from restaurants where id = $1', [s.branchId])).slug;
  assert.equal((await s.web(`/api/public/${slug}/menu`)).data.products.find((x) => x.id === p.id).name_en, 'Chicken Skewer');
});

test('talep tahmini aynı günlerin ortalamasını alır', async () => {
  const { data: o } = await s.add(0, 'Mercimek Çorbası', { qty: 5 });
  await s.pay(o, o.total);
  // Satış bugünden bir hafta sonrası için geçmiş sayılır
  const day = new Date(Date.parse((await s.api('/reports/range')).data.from) + 7 * 864e5).toISOString().slice(0, 10);
  const f = (await s.api(`/reports/forecast?day=${day}`)).data;
  assert.equal(f.based_on, 1);
  assert.equal(f.products.find((p) => p.name === 'Mercimek Çorbası').qty, 5);
  assert.ok(f.ingredients.find((i) => i.name === 'Kıyma').need > 0);
  assert.equal((await s.api('/reports/forecast')).data.based_on, 0);
});

test('merkezden fiyat değişikliği şubeye uygulanır', async () => {
  await sync();
  const r = await s.panel('/menu', { name: 'Su', price: 3000, active: true, restaurant_ids: [s.branchId] });
  assert.equal(r.data.sent, 1);
  await poll();
  assert.equal((await s.api('/menu')).data.products.find((p) => p.name === 'Su').price, 3000);
  assert.equal((await s.panel('/menu')).data.waiting, 0);
  const log = await one(s.local, `select user_name from audit_log where action = 'price_change' order by at desc limit 1`);
  assert.equal(log.user_name, 'Merkez');
});

test('panel: CSRF ve şifre deneme sınırı, şube anahtarı yenileme', async () => {
  const auth = (p) => ({ authorization: `Basic ${Buffer.from(`a:${p}`).toString('base64')}` });
  assert.equal((await s.web('/api/panel/branches', { body: { name: 'x' }, headers: auth('test-panel-sifresi') })).status, 403, 'özel başlıksız istek reddedilir');
  const b = (await s.panel('/branches', { name: 'Yeni Şube' })).data;
  const { key } = (await s.panel(`/branches/${b.id}/keys/sync`, {})).data;
  const hello = (k) => s.web('/api/sync/hello', { headers: { authorization: `Bearer ${k}` } });
  assert.equal((await hello(b.apiKey)).status, 401);
  assert.equal((await hello(key)).status, 200);
  for (let i = 0; i < 10; i++) await s.web('/api/panel/branches', { headers: auth('yanlis') });
  assert.equal((await s.web('/api/panel/branches', { headers: auth('yanlis') })).status, 429);
});

test('rapor toplamları tutarlı ve CSV güvenli', async () => {
  const r = (await s.api('/reports/range')).data;
  const sum = (a) => a.reduce((x, y) => x + y.total, 0);
  assert.equal(sum(r.days), r.revenue);
  assert.equal(sum(r.hours), r.revenue);
  assert.equal(sum(r.types), r.revenue);
  assert.equal(sum(r.categories), sum(r.products));
  await s.api('/products', { category_id: s.menu.categories[0].id, name: '=KOMUT()', price: 100, vat_rate: 10 });
  const p = (await s.api('/menu')).data.products.find((x) => x.name === '=KOMUT()');
  const { data: o } = await s.api(`/tables/${s.tables[0].id}/items`, { product_id: p.id });
  await s.pay(o, 100);
  assert.ok((await s.api('/reports/range?format=csv')).data.includes(`"'=KOMUT()"`));
  assert.equal((await s.as('garson', '/reports/range')).status, 403);
});
