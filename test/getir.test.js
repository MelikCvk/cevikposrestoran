import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startSystem } from './helpers.js';
import { createPlatforms } from '../src/central/platform/index.js';
import { getir, parseOrder } from '../src/central/platform/getir.js';
import { getirKey } from '../src/central/platform/kancalar.js';
import { pollInbox } from '../src/local/inbox.js';
import { syncOnce } from '../src/local/sync.js';

const KEY = 'test-anahtari-0123456789';
let s; let platforms; let server; const calls = []; let unapproved = []; let courierHere = false;
const order = (id, extra = {}) => ({ id, status: 400, isScheduled: false, confirmationId: 'q123', client: { name: 'Oya M.', clientPhoneNumber: '+90 (850) 000-0000 / 000000', deliveryAddress: { address: 'Lale Sk.', aptNo: '5', floor: '2', doorNo: '3', district: 'Beşiktaş', city: 'İstanbul', description: 'Mavi kapı' } },
  products: [{ id: 'satir1', product: 'g-lah', count: 2, name: { tr: 'Lahmacun', en: 'Lahmacun' }, price: 90, optionPrice: 5, priceWithOption: 95, totalPriceWithOption: 190, displayInfo: { title: { tr: 'Lahmacun' }, options: { tr: ['Acılı', 'Bol maydanoz'] } }, note: 'Çıtır olsun' }],
  clientNote: 'Zile basmayın', doNotKnock: true, totalPrice: 190, totalDiscountedPrice: 170, deliveryType: 2, paymentMethod: 1, paymentMethodText: { tr: 'Online' }, restaurant: { id: 'rest-1' }, ...extra });
const send = (path, body, key = getirKey(KEY)) => s.web(`/api/platform/getir/${path}`, { body, headers: { 'x-api-key': key } });
const cycle = async () => { const o = { db: s.local, url: s.hubUrl, apiKey: s.apiKey }; await platforms.tick(); await syncOnce(o); await pollInbox(o); await syncOnce(o); await s.central.query('update web_orders set platform_retry_at = null'); await platforms.tick(); };
const paths = () => calls.map((c) => c.path).filter((p) => !p.includes('periodic'));

before(async () => {
  server = http.createServer((req, res) => { let raw = ''; req.on('data', (d) => { raw += d; }).on('end', () => {
    const reply = (code, body) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body)); const body = raw ? JSON.parse(raw) : null;
    if (req.url === '/auth/login') return body.appSecretKey === 'app' && body.restaurantSecretKey === 'rest' ? reply(200, { restaurantId: 'rest-1', token: 'jeton' }) : reply(401, {});
    if (req.headers.token !== 'jeton') return reply(401, {});
    calls.push({ path: `${req.method} ${req.url}`, body });
    if (req.url.endsWith('unapproved')) return reply(200, unapproved);
    if (req.url.endsWith('/cancelled')) return reply(200, []);
    if (req.url === '/restaurants/menu') return reply(200, { productCategories: [{ products: [{ id: 'g-lah', name: { tr: 'Lahmacun' }, price: 90 }, { id: 'g-x', name: { tr: 'Getir Özel' }, price: 10 }] }] });
    if (req.url.endsWith('cancel-options')) return reply(200, [{ id: 'c1', message: 'Restoran kapalı' }, { id: 'c2', message: 'Ürün stokta yok' }]);
    if (req.url.endsWith('handover') && !courierHere) return reply(400, { code: 15, error: 'CourierNotReachedToRestaurant' });
    if (req.url.endsWith('g9/verify-scheduled')) return reply(400, { code: 3, error: 'FoodOrderStatusInvalidError' });
    reply(200, { result: true });
  }); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
  s = await startSystem({ central: (db) => ({ platforms: platforms = createPlatforms(db, { key: KEY, adapters: { getir: getir({ base: { canli: base, test: base }, backupMs: 0 }) } }) }) });
  await syncOnce({ db: s.local, url: s.hubUrl, apiKey: s.apiKey });
});
after(async () => { await s?.stop(); server.close(); });

test('sipariş, ödeme ve kurye türü doğru okunur', () => {
  const o = parseOrder(order('g0'));
  assert.deepEqual([o.type, o.prepaid, o.discount, o.items], ['delivery', true, 2000, [{ qty: 2, unit_price: 9500, external_id: 'g-lah', name: 'Lahmacun', extras: ['Acılı', 'Bol maydanoz'], note: 'Çıtır olsun' }]]);
  const cash = parseOrder(order('g0', { paymentMethod: 4, paymentMethodText: { tr: 'Nakit' } }));
  assert.equal(cash.prepaid, false); assert.match(cash.note, /Kapıda ödeme: Nakit, alınacak 170,00 TL/);
  const courier = parseOrder(order('g0', { deliveryType: 1, paymentMethod: 4 }));
  assert.deepEqual([courier.type, courier.prepaid, courier.address], ['takeaway', true, '']);
  assert.match(parseOrder(order('g0', { isScheduled: true, status: 325, scheduledDate: '2027-01-02T17:30:00.000Z' })).note, /İLERİ TARİHLİ SİPARİŞ: 02[./]01 20:30/);
});

test('bağlantı kurulur; anahtarsız ve tanımsız restoran reddedilir', async () => {
  const put = (c) => s.panel(`/platforms/${s.branchId}/getir`, { credentials: c, prep_minutes: 20 }, 'PUT');
  assert.equal((await put({ app_key: 'app', restaurant_key: 'yanlis', env: 'test' })).status, 422);
  assert.equal((await put({ app_key: 'app', restaurant_key: 'rest', env: 'test' })).status, 200);
  const list = (await s.panel('/platforms')).data; assert.equal(list.links[0].products, 2); assert.equal(list.platforms[0].setup[2][1], getirKey(KEY));
  assert.equal((await send('yeni', order('g1'), 'x')).status, 401);
  assert.equal((await send('yeni', order('g1', { restaurant: { id: 'baska' } }))).status, 404);
  assert.equal((await send('yeni', order('g1', { products: [] }))).status, 400);
});

test('restoran kuryesi: onay > hazır > teslim, aralarda en az bir dakika', async () => {
  await send('yeni', order('g1')); await send('yeni', order('g1')); await cycle();
  const [i] = (await s.api('/incoming')).data; assert.equal(i.total, 17000);
  const o = (await s.api(`/incoming/${i.id}/accept`, {})).data; await s.local.query(`update order_items set kitchen_status = 'ready' where order_id = $1`, [o.id]);
  calls.length = 0; const x = { db: s.local, url: s.hubUrl, apiKey: s.apiKey }; await syncOnce(x); await pollInbox(x); await platforms.tick(); await platforms.tick();
  assert.deepEqual(paths(), ['POST /food-orders/g1/verify'], 'hazır bildirimi bir dakika bekler');
  await cycle(); assert.deepEqual(paths().slice(1), ['POST /food-orders/g1/prepare']);
  await s.api(`/orders/${o.id}/delivery`, { status: 'on_way', courier_id: s.ids.garson }); await s.api(`/orders/${o.id}/delivery`, { status: 'delivered' });
  await cycle(); await cycle(); assert.deepEqual(paths().slice(2), ['POST /food-orders/g1/deliver']);
});

test('Getir kuryesi: teslim bildirimi kurye gelene kadar bekler', async () => {
  await send('yeni', order('g2', { deliveryType: 1 })); await cycle();
  const [i] = (await s.api('/incoming')).data; const o = (await s.api(`/incoming/${i.id}/accept`, {})).data; await s.local.query(`update order_items set kitchen_status = 'ready' where order_id = $1`, [o.id]);
  await cycle(); await cycle(); await cycle(); courierHere = true; await cycle(); calls.length = 0; await cycle(); assert.deepEqual(paths(), []);
  assert.deepEqual((await s.central.query(`select platform_sent from web_orders where external_ref = 'g2'`)).rows[0].platform_sent, ['accept', 'ready', 'on_way']);
});

test('red sebebi eşlenir, ileri tarihli onaylanır, kaçan sipariş yakalanır, iptal ulaşır', async () => {
  calls.length = 0; unapproved = [order('g3'), order('g9', { status: 325, isScheduled: true })]; await cycle(); unapproved = [];
  const list = (await s.api('/incoming')).data; assert.equal(list.length, 2); const id = (n) => list.find((x) => n ? x.note.includes('İLERİ') : !x.note.includes('İLERİ')).id;
  await s.api(`/incoming/${id(false)}/reject`, { reason: 'Ürün tükendi' }); await s.api(`/incoming/${id(true)}/accept`, {}); await cycle();
  assert.deepEqual(calls.find((c) => c.path.endsWith('g3/cancel')).body, { cancelNote: 'Ürün tükendi', cancelReasonId: 'c2' });
  assert.ok(paths().includes('POST /food-orders/g9/verify'), 'saati gelmişse normal onaya geçilir');
  await send('yeni', order('g4')); await cycle(); assert.equal((await send('iptal', order('g4'))).status, 200); await cycle();
  assert.equal((await s.api('/incoming')).data.length, 0);
  calls.length = 0; await s.local.query(`update products set sold_out = true where name = 'Lahmacun'`); await cycle();
  assert.deepEqual(calls.find((c) => c.path.startsWith('PUT')), { path: 'PUT /products/g-lah/status', body: { status: 200 } });
});
