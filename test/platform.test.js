import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startSystem, one } from './helpers.js';
import { createPlatforms } from '../src/central/platform/index.js';
import { trendyol, parseOrder } from '../src/central/platform/trendyol.js';
import { pollInbox } from '../src/local/inbox.js';
import { syncOnce } from '../src/local/sync.js';

let s; let platforms; let server; let base;
// Trendyol belgelerindeki yollar ve kurallar üzerine kurulu sahte sunucu.
const fake = { packages: [], calls: [], fail: null };
const auth = `Basic ${Buffer.from('anahtar:gizli').toString('base64')}`;
const creds = { supplier_id: '107385', store_id: '153', api_key: 'anahtar', api_secret: 'gizli', email: 'a@b.co', ortam: 'canli' };
const link = (body = {}) => s.panel(`/platforms/${s.branchId}/trendyol`, { credentials: creds, prep_minutes: 25, ...body }, 'PUT');
const item = (id, extra = {}) => ({ packageItemId: id, lineItemId: 1, isCancelled: false, coupon: null, promotions: [], ...extra });
const pkg = (id, extra = {}) => ({
  id, supplierId: 107385, storeId: 153, orderCode: '4D5AC', storePickupSelected: false, deliveryType: 'STORE', orderNumber: '1199521762', totalPrice: 602.7, callCenterPhone: '0212 365 34 03',
  customer: { firstName: 'Oya', lastName: 'M' }, payment: { paymentType: 'PAY_WITH_CARD', mealCard: null, onDelivery: null },
  address: { address1: 'Lale Sk. 5/3', address2: '', district: 'Kadıköy', neighborhood: 'Caferağa', phone: '0212 365 34 03', pinCode: '67398555' }, packageStatus: 'Created', customerNote: 'Servis istiyorum',
  lines: [{ price: 145, unitSellingPrice: 145, productId: 1, name: 'LAHMACUN', items: [item('a'), item('b')], modifierProducts: [{ name: 'Sprite', price: 30.5, modifierProducts: [], extraIngredients: [], removedIngredients: [] }], extraIngredients: [], removedIngredients: [{ name: 'Soğan' }] }], ...extra });
const cycle = async () => { const o = { db: s.local, url: s.hubUrl, apiKey: s.apiKey }; await platforms.tick(); await syncOnce(o); await pollInbox(o); await syncOnce(o); await platforms.tick(); };
const sent = (path) => fake.calls.filter((c) => c.path.endsWith(path));

before(async () => {
  server = http.createServer((req, res) => {
    let raw = ''; req.on('data', (d) => { raw += d; }).on('end', () => {
      const url = new URL(req.url, 'http://x'); const reply = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }).end(body === undefined ? '' : JSON.stringify(body)); };
      if (req.headers['user-agent'] !== '107385 - CevikPOS') return reply(403, {});
      if (req.headers.authorization !== auth) return reply(401, { exception: 'ClientApiAuthenticationException' });
      if (fake.fail && url.pathname.endsWith(fake.fail.path)) { const [code, body] = fake.fail.reply; return typeof body === 'string' ? res.writeHead(code).end(body) : reply(code, body); }
      if (req.method === 'GET' && url.pathname === '/integrator/order/meal/suppliers/107385/packages') {
        const st = url.searchParams.get('packageStatuses').split(','); return reply(200, { page: 0, totalPages: 1, content: fake.packages.filter((p) => st.includes(p.packageStatus)) });
      }
      if (req.method === 'GET' && url.pathname === '/integrator/product/meal/suppliers/107385/stores/153/products') return reply(200, { products: [{ id: 1, name: 'LAHMACUN', sellingPrice: 145, status: 'ACTIVE' }, { id: 2, name: 'Şefin Tabağı', sellingPrice: 300, status: 'ACTIVE' }] });
      fake.calls.push({ path: url.pathname, body: raw && JSON.parse(raw) }); return reply(200);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`;
  s = await startSystem({ central: (db) => ({ platforms: platforms = createPlatforms(db, { key: 'test-anahtari-0123456789', adapters: { trendyol: trendyol({ base: { canli: base, test: base } }) } }) }) });
  await syncOnce({ db: s.local, url: s.hubUrl, apiKey: s.apiKey });
});
after(async () => { await s?.stop(); server.close(); });

test('belgedeki örnek sipariş doğru okunur', () => {
  const o = parseOrder(pkg('x', { lines: [
    { unitSellingPrice: 145, productId: 1, name: 'A', items: [item('1'), item('2')] }, { unitSellingPrice: 75, productId: 2, name: 'B', items: [item('3'), item('4')] },
    { unitSellingPrice: 81.35, productId: 3, name: 'C', items: [item('5'), item('6'), item('7', { isCancelled: true })] }] }));
  assert.equal(o.items.reduce((a, i) => a + i.qty * i.unit_price, 0), 60270);
  assert.deepEqual(o.data, { own: true, items: ['1', '2', '3', '4', '5', '6'], lines: [['1', '2'], ['3', '4'], ['5', '6']] });
  const go = parseOrder(pkg('y', { deliveryType: 'GO', payment: { paymentType: 'PAY_WITH_ON_DELIVERY', onDelivery: { paymentType: 'SODEXO_CARD' } }, lines: [{ unitSellingPrice: 10, productId: 1, name: 'A',
    items: [item('1', { coupon: { amount: { seller: 1.72, trendyol: 5 } }, promotions: [{ discountType: 'FREE_SHIPPING', amount: { seller: 3 } }, { amount: { seller: 1 } }] })] }] }));
  assert.deepEqual([go.type, go.address, go.prepaid, go.discount], ['takeaway', '', false, 272]);
  assert.match(go.note, /Pluxee.*Trendyol kuryesi/);
});

test('yanlış anahtar kaydedilmez, doğru anahtar şifreli saklanır', async () => {
  const bad = await link({ credentials: { ...creds, api_secret: 'yanlis' } });
  assert.equal(bad.status, 422); assert.match(bad.data.error, /anahtarları kabul etmedi/);
  assert.equal((await link()).status, 200);
  const row = await one(s.central, 'select credentials from platform_links');
  assert.ok(!row.credentials.includes('gizli') && !Buffer.from(row.credentials, 'base64').toString().includes('gizli'));
  const { data } = await s.panel('/platforms');
  assert.ok(!JSON.stringify(data).includes('"anahtar"'));
  assert.deepEqual([data.links[0].products, data.links[0].unmatched], [2, 1], 'LAHMACUN adından eşleşir');
  assert.equal((await link({ credentials: {}, prep_minutes: 20 })).status, 200, 'boş bırakılan anahtar korunur');
});

test('sipariş kasaya düşer; onay, hazır, yolda ve teslim platforma bir kez gider', async () => {
  fake.packages = [pkg('p1', { lines: [...pkg('').lines, { unitSellingPrice: 300, productId: 2, name: 'Şefin Tabağı', items: [item('c', { coupon: { amount: { seller: 20 } } })] }] }), pkg('baska', { storeId: 999 })];
  await cycle(); await cycle();
  const [o] = (await s.api('/incoming')).data;
  assert.equal((await s.api('/incoming')).data.length, 1);
  assert.deepEqual([o.source, o.total, o.items.map((i) => i.name), o.items[0].options], ['trendyol', 57000, ['Lahmacun', 'Şefin Tabağı'], ['Sprite', 'Çıkar: Soğan']]);
  // Ürün kasada tükendi olsa da platformda satılmış sipariş onaylanabilir.
  await s.local.query(`update products set sold_out = true where name = 'Lahmacun'`);
  const order = (await s.api(`/incoming/${o.id}/accept`, {})).data;
  assert.equal(order.status, 'paid');
  const row = await one(s.local, 'select total, discount_amount, delivery_status from orders where id = $1', [order.id]);
  assert.deepEqual(row, { total: 57000, discount_amount: 2000, delivery_status: 'preparing' });
  await cycle(); await cycle();
  assert.deepEqual(sent('/picked').map((c) => c.body), [{ packageId: 'p1', preparationTime: 20 }]);
  assert.deepEqual(sent('/products/1/status').map((c) => c.body.status), ['PASSIVE'], 'tükenen ürün platformda kapanır');
  assert.equal(sent('/invoiced').length, 0);
  await s.local.query(`update products set sold_out = false where name = 'Lahmacun'`);
  await s.local.query(`update order_items set kitchen_status = 'ready' where order_id = $1`, [order.id]);
  await cycle();
  assert.equal(sent('/invoiced').length, 1);
  assert.equal(sent('/products/1/status').at(-1).body.status, 'ACTIVE');
  await s.api(`/orders/${order.id}/delivery`, { status: 'on_way', courier_id: s.ids.garson }); await cycle();
  await s.api(`/orders/${order.id}/delivery`, { status: 'delivered' }); await cycle(); await cycle();
  assert.deepEqual([sent('/p1/manual-shipped').length, sent('/p1/manual-delivered').length, sent('/picked').length], [1, 1, 1]);
});

test('red sebebiyle bildirilir; geçici hatada yeniden denenir', async () => {
  fake.packages = [pkg('p2')]; await cycle();
  const [o] = (await s.api('/incoming')).data;
  await s.api(`/incoming/${o.id}/reject`, { reason: 'Ürün tükendi' });
  fake.fail = { path: '/unsupplied', reply: [503, 'bakım'] }; await cycle();
  assert.match((await s.panel('/platforms')).data.links[0].order_error, /503/);
  fake.fail = null; await s.central.query('update web_orders set platform_retry_at = null'); await cycle(); await cycle();
  assert.deepEqual(sent('/unsupplied').map((c) => c.body), [{ packageId: 'p2', itemIdList: ['a', 'b'], reasonId: 621 }]);
});

test('platform iptali: bekleyen düşer, onaylanmış olan kasada uyarı verir', async () => {
  fake.packages = [pkg('p3'), pkg('p4')]; await cycle();
  const list = (await s.api('/incoming')).data; const ref = async (r) => (await one(s.local, 'select id from incoming_orders where external_ref = $1', [r])).id;
  assert.equal(list.length, 2);
  await s.api(`/incoming/${await ref('p3')}/accept`, {}); await cycle();
  fake.packages.forEach((p) => { p.packageStatus = 'Cancelled'; }); await cycle(); await cycle();
  assert.equal((await s.api('/incoming')).data.length, 0);
  assert.deepEqual([(await s.api('/status')).data.platform_cancels, (await s.api('/incoming/cancelled')).data.map((x) => x.external_ref)], [1, ['p3']]);
  assert.equal((await s.api(`/incoming/${await ref('p3')}/seen`, {})).status, 200);
  assert.equal((await s.api('/status')).data.platform_cancels, 0);
  assert.equal(sent('/unsupplied').length, 1, 'platformun iptal ettiği sipariş geri reddedilmez');
});

test('eksik ürün çıkarılıp onaylanır, kısmi iptal platforma gider; yeni paket numarası ikinci sipariş açmaz', async () => {
  const line2 = { unitSellingPrice: 300, productId: 2, name: 'Şefin Tabağı', items: [item('m3', { coupon: { amount: { seller: 20 } } })] };
  fake.packages = [pkg('k1', { lines: [{ ...pkg('').lines[0], items: [item('m1', { coupon: { amount: { seller: 5 } } }), item('m2', { coupon: { amount: { seller: 7 } } })] }, line2] })]; fake.calls = [];
  await cycle();
  const [o] = (await s.api('/incoming')).data;
  assert.deepEqual(o.items.map((i) => [i.line, i.removable, i.qty]), [[0, 'any', 2], [1, 'any', 1]]);
  for (const bad of [[{ line: 0, qty: 3 }], [{ line: 9, qty: 1 }], [{ line: 0, qty: 2 }, { line: 1, qty: 1 }], [{ line: 0, qty: 1 }, { line: 0, qty: 1 }]]) assert.ok((await s.api(`/incoming/${o.id}/accept`, { missing: bad })).status >= 400);
  const order = (await s.api(`/incoming/${o.id}/accept`, { missing: [{ line: 0, qty: 1 }] })).data;
  assert.deepEqual([order.status, order.total, order.items.map((i) => i.qty)], ['paid', 14500 + 30000 - 500 - 2000, [1, 1]]);
  assert.match(order.delivery_note, /Çıkarıldı: 1 × LAHMACUN/);
  await cycle();
  assert.deepEqual(sent('/unsupplied').map((c) => c.body), [{ packageId: 'k1', itemIdList: ['m2'], reasonId: 621 }]);
  assert.equal(sent('/picked').length, 1);
  fake.packages = [pkg('k2', { lines: [{ ...pkg('').lines[0], items: [item('m1')] }, line2] })]; await cycle();
  assert.equal((await s.api('/incoming')).data.length, 0);
  assert.deepEqual([sent('/picked').at(-1).body.packageId, sent('/unsupplied').length], ['k2', 1]);
});

test('platform kısmi iptali reddederse kasada uyarı çıkar', async () => {
  fake.packages = [pkg('k5')]; await cycle();
  const [o] = (await s.api('/incoming')).data;
  await s.api(`/incoming/${o.id}/accept`, { missing: [{ line: 0, qty: 1 }] });
  fake.fail = { path: '/unsupplied', reply: [400, { message: 'olmaz' }] }; await cycle(); fake.fail = null; await cycle();
  assert.equal((await s.api('/status')).data.platform_notices, 1);
  const [n] = (await s.api('/incoming/cancelled')).data; assert.match(n.notice, /bildirilemedi.*olmaz/); assert.equal(n.cancelled_at, null);
  await s.api(`/incoming/${n.id}/seen`, {}); assert.equal((await s.api('/status')).data.platform_notices, 0);
});

test('eşleştirme elle değişir, bağlantı kaldırılır; sipariş geçmişi kalır', async () => {
  const path = `/platforms/${s.branchId}/trendyol/products`;
  await s.panel(path, { items: [{ external_id: '2', product_id: s.products['Izgara Köfte'].id }] }, 'PUT');
  assert.equal((await s.panel(path)).data.items.find((i) => i.external_id === '2').product_id, s.products['Izgara Köfte'].id);
  fake.packages = [pkg('p5', { lines: [{ unitSellingPrice: 300, productId: 2, name: 'Şefin Tabağı', items: [item('c')] }] })]; await cycle();
  assert.equal((await s.api('/incoming')).data[0].items[0].name, 'Izgara Köfte');
  assert.equal((await s.panel(`/platforms/${s.branchId}/trendyol`, null, 'DELETE')).status, 200);
  assert.equal((await s.panel('/platforms')).data.links.length, 0);
});
