import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHmac } from 'node:crypto';
import { startSystem } from './helpers.js';
import { createPlatforms } from '../src/central/platform/index.js';
import { yemeksepeti, parseOrder, verifyToken } from '../src/central/platform/yemeksepeti.js';
import { splitLine } from '../src/central/platform/ortak.js';
import { pollInbox } from '../src/local/inbox.js';
import { syncOnce } from '../src/local/sync.js';

let s; let platforms; let server; const calls = []; let conflict = null; let logins = 0; let valid = 't1';
const jwt = (secret, claims = { service: 'middleware' }, alg = 'HS512') => { const h = [{ typ: 'JWT', alg }, claims].map((x) => Buffer.from(JSON.stringify(x)).toString('base64url')).join('.'); return `Bearer ${h}.${createHmac('sha512', secret).update(h).digest('base64url')}`; };
const creds = { username: 'cevik', password: 'gizli', secret: 'imza-anahtari', chain_code: 'zincir-tr', entity: 'YS_TEST', api_url: 'test' };
const order = (token, extra = {}) => ({
  token, code: 'n0s1-w0k1', shortCode: '42', test: false, preOrder: false, comments: { customerComment: 'Zili çalmayın' }, customer: { firstName: 'Oya', lastName: 'M', mobilePhone: '+90 212 000 00 00' },
  expeditionType: 'delivery', delivery: { riderPickupTime: null, expectedDeliveryTime: new Date(Date.now() + 40 * 60_000).toISOString(), address: { street: 'Lale Sk.', number: '5', floor: '2', flatNumber: '3', city: 'İstanbul' } },
  payment: { status: 'paid', type: 'online' }, discounts: [{ name: 'Kampanya', amount: '30.00', sponsorships: [{ sponsor: 'PLATFORM', amount: '10.00' }, { sponsor: 'VENDOR', amount: '20.00' }] }],
  price: { grandTotal: '265.00', deliveryFees: [{ name: 'Teslimat', value: 15 }] }, bilinmeyenYeniAlan: { a: 1 },
  products: [{ id: 'p-1', name: 'Lahmacun Menü', paidPrice: '280.00', quantity: '2', remoteCode: s?.products.Lahmacun.id, comment: 'Acısız', selectedToppings: [{ name: 'Ayran', price: '0', quantity: 1, type: 'PRODUCT', children: [{ name: 'Büyük boy', quantity: 1, children: [] }] }] }],
  callbackUrls: { orderPreparedUrl: null, orderPickedUpUrl: 'https://x/y' }, ...extra });
const dispatch = (o, token = jwt(creds.secret), remote = s.branchId) => s.web(`/api/platform/yemeksepeti/order/${remote}`, { body: o, headers: { authorization: token } });
const cycle = async () => { const o = { db: s.local, url: s.hubUrl, apiKey: s.apiKey }; await platforms.tick(); await syncOnce(o); await pollInbox(o); await syncOnce(o); await platforms.tick(); };

before(async () => {
  server = http.createServer((req, res) => { let raw = ''; req.on('data', (d) => { raw += d; }).on('end', () => {
    const reply = (code, body) => res.writeHead(code, { 'content-type': 'application/json' }).end(body && JSON.stringify(body));
    if (req.url === '/v2/login') { const f = new URLSearchParams(raw); logins++; return f.get('username') === 'cevik' && f.get('password') === 'gizli' && f.get('grant_type') === 'client_credentials' ? reply(200, { access_token: valid, expires_in: 1800, token_type: 'bearer' }) : reply(401, { code: 'POS_ERROR' }); }
    if (req.headers.authorization !== `Bearer ${valid}`) return reply(401, {});
    if (conflict) { const c = conflict; conflict = null; return reply(409, c); }
    calls.push({ path: `${req.method} ${req.url}`, body: raw ? JSON.parse(raw) : null }); return req.url.endsWith('availability') ? reply(204) : reply(200, { message: 'ok' });
  }); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  s = await startSystem({ central: (db) => ({ platforms: platforms = createPlatforms(db, { key: 'test-anahtari-0123456789', adapters: { yemeksepeti: yemeksepeti({ base: `http://127.0.0.1:${server.address().port}` }) } }) }) });
  await syncOnce({ db: s.local, url: s.hubUrl, apiKey: s.apiKey });
});
after(async () => { await s?.stop(); server.close(); });
const put = (c = creds) => s.panel(`/platforms/${s.branchId}/yemeksepeti`, { credentials: c, prep_minutes: 25 }, 'PUT');

test('imza, tutar ve sipariş türü doğru okunur', () => {
  // Belgede "123" ile imzalandığı yazan örnek jeton.
  assert.ok(verifyToken(jwt('123'), '123'));
  for (const bad of [jwt('124'), jwt('123', { service: 'baska' }), jwt('123', { service: 'middleware', exp: 1 }), jwt('123', undefined, 'none'), undefined, 'Bearer a.b.c']) assert.equal(verifyToken(bad, '123'), false);
  assert.deepEqual(splitLine(1000, 3), [{ qty: 2, unit_price: 333 }, { qty: 1, unit_price: 334 }]);
  const own = parseOrder(order('t'));
  assert.deepEqual([own.type, own.discount, own.items[0].qty * own.items[0].unit_price, own.items[0].extras], ['delivery', 2000, 28000, ['Ayran', 'Büyük boy']]);
  const unit = parseOrder(order('t', { products: [{ id: 'x', name: 'A', paidPrice: '140.00', quantity: '2' }] }));
  assert.equal(unit.items[0].unit_price, 14000, 'genel toplam birim fiyata göre tutuyorsa adetle çarpılır');
  const rider = parseOrder(order('t', { payment: { status: 'pending', type: 'cash' }, price: { grandTotal: '265.00', payRestaurant: '260.00', deliveryFees: [{ value: 15 }] }, delivery: { riderPickupTime: '2027-01-01T10:00:00Z', address: null } }));
  assert.deepEqual([rider.type, rider.address, rider.prepaid], ['takeaway', '', false]); assert.match(rider.note, /260,00 TL verecek/);
  assert.match(parseOrder(order('t', { expeditionType: 'pickup', delivery: undefined })).note, /gelip alacak/);
});

test('imzasız istek ve yanlış şifre reddedilir', async () => {
  assert.equal((await dispatch(order('t0'))).status, 401, 'bağlantı yokken');
  assert.equal((await put({ ...creds, password: 'x' })).status, 422);
  assert.equal((await put({ ...creds, api_url: 'https://kotu.example.com' })).status, 422);
  assert.equal((await put()).status, 200);
  assert.equal((await dispatch(order('t0'), jwt('yanlis'))).status, 401);
  assert.equal((await dispatch(order('t0'), jwt(creds.secret), '00000000-0000-0000-0000-000000000000')).status, 401);
  assert.equal((await dispatch({ token: 'x' })).status, 400);
});

test('sipariş kasaya düşer, onay ve yola çıkış bildirilir', async () => {
  const a = await dispatch(order('t1')); const again = await dispatch(order('t1'));
  assert.equal(a.status, 200); assert.ok(a.data.remoteResponse.remoteOrderId);
  assert.deepEqual(again.data, a.data, 'yeniden gönderilen sipariş çoğalmaz');
  await cycle();
  const [i] = (await s.api('/incoming')).data;
  assert.deepEqual([i.total, i.items[0].name, i.items[0].note], [26000, 'Lahmacun', 'Acısız']);
  const o = (await s.api(`/incoming/${i.id}/accept`, {})).data; assert.equal(o.status, 'paid');
  valid = 't2'; // jeton erken geçersiz olursa bir kez yenilenir
  conflict = null; const before = logins; await cycle();
  assert.equal(logins, before + 1);
  assert.equal(calls[0].path, 'POST /v2/order/status/t1');
  assert.deepEqual([calls[0].body.status, calls[0].body.remoteOrderId], ['order_accepted', a.data.remoteResponse.remoteOrderId]);
  assert.ok(Date.parse(calls[0].body.acceptanceTime) > Date.now() + 120_000);
  await s.api(`/orders/${o.id}/delivery`, { status: 'on_way', courier_id: s.ids.garson }); await cycle();
  assert.equal(calls.at(-1).body.status, 'order_picked_up');
});

test('Yemeksepeti kuryesinde hazır bildirimi gider, çakışma yeniden denenir', async () => {
  await dispatch(order('t2', { delivery: { riderPickupTime: new Date(Date.now() + 9e5).toISOString(), address: null }, callbackUrls: { orderPreparedUrl: 'https://x' } })); await cycle();
  const [i] = (await s.api('/incoming')).data; const o = (await s.api(`/incoming/${i.id}/accept`, {})).data;
  conflict = { code: 'INVALID_REQUEST', currentState: 'WAITING_FOR_ACKNOWLEDGEMENT' }; calls.length = 0; await cycle();
  assert.equal(calls.length, 0);
  await s.central.query('update web_orders set platform_retry_at = null'); await s.local.query(`update order_items set kitchen_status = 'ready' where order_id = $1`, [o.id]); await cycle();
  assert.deepEqual(calls.map((c) => c.path), ['POST /v2/order/status/t2', 'POST /v2/orders/t2/preparation-completed']);
});

test('eksik ürün müşterinin seçtiği kurala göre çıkarılır ve onayla birlikte bildirilir', async () => {
  const p = (id, qty, paid, rule) => ({ id, name: `Ürün ${id}`, paidPrice: paid, quantity: String(qty), remoteCode: `kod-${id}`, itemUnavailabilityHandling: rule });
  const body = order('t9', { price: { grandTotal: '585.00', deliveryFees: [{ value: 15 }] }, products: [p('a', 3, '100.00', 'REDUCE_QUANTITY'), p('b', 2, '200.00', 'REMOVE'), p('c', 1, '300.00', 'CANCEL_ORDER')] });
  const id = (await dispatch(body)).data.remoteResponse.remoteOrderId; await cycle();
  const [i] = (await s.api('/incoming')).data;
  assert.deepEqual(i.items.map((x) => [x.line, x.removable, x.qty]), [[0, 'reduce', 2], [0, 'reduce', 1], [1, 'all', 2], [2, null, 1]]);
  for (const bad of [{ line: 0, qty: 3 }, { line: 1, qty: 1 }, { line: 2, qty: 1 }]) assert.equal((await s.api(`/incoming/${i.id}/accept`, { missing: [bad] })).status, 409);
  const o = (await s.api(`/incoming/${i.id}/accept`, { missing: [{ line: 0, qty: 2 }, { line: 1, qty: 2 }] })).data;
  assert.equal(o.status, 'paid'); assert.deepEqual(o.items.map((x) => [x.product_name, x.qty]), [['Ürün a', 1], ['Ürün c', 1]]);
  calls.length = 0; await cycle();
  assert.deepEqual(calls.find((c) => c.path.endsWith('/status/t9')).body.modifications, { products: [
    { id: 'a', remoteCode: 'kod-a', quantity: '1', modification: { type: 'CHANGE', properties: ['quantity'] } }, { id: 'b', remoteCode: 'kod-b', modification: { type: 'REMOVAL' } }] });
  const url = `/api/platform/yemeksepeti/remoteId/${s.branchId}/remoteOrder/${id}/posOrderStatus`; const send = (b) => s.web(url, { method: 'PUT', body: b, headers: { authorization: jwt(creds.secret) } });
  const notice = async () => (await s.api('/incoming/cancelled')).data[0]?.notice;
  await send({ status: 'PRODUCT_ORDER_MODIFICATION_SUCCESSFUL', message: '', updatedOrder: order('t9', { discounts: [], price: { grandTotal: String(o.total / 100) }, products: [{ id: 'c', name: 'C', quantity: '1', paidPrice: String(o.total / 100) }] }) }); await cycle();
  assert.equal(await notice(), undefined, 'tutar aynıysa uyarı çıkmaz');
  await send({ status: 'PRODUCT_ORDER_MODIFICATION_FAILED', message: 'UNKNOWN_PRODUCT_ID' }); await cycle();
  assert.match(await notice(), /UNKNOWN_PRODUCT_ID/);
});

test('iptal bildirimi kasaya ulaşır; tükenen ürün kapanır', async () => {
  const id = (await dispatch(order('t3'))).data.remoteResponse.remoteOrderId; await cycle();
  const url = `/api/platform/yemeksepeti/remoteId/${s.branchId}/remoteOrder/${id}/posOrderStatus`; const headers = { authorization: jwt(creds.secret) };
  assert.equal((await s.web(url, { method: 'PUT', body: { status: 'ORDER_CANCELLED' }, headers: { authorization: jwt('x') } })).status, 401);
  assert.equal((await s.web(url, { method: 'PUT', body: { status: 'COURIER_ARRIVED_AT_VENDOR' }, headers })).status, 200);
  assert.equal((await s.web(url, { method: 'PUT', body: { status: 'ORDER_CANCELLED' }, headers })).status, 200);
  await cycle(); assert.equal((await s.api('/incoming')).data.length, 0);
  calls.length = 0; await s.local.query(`update products set sold_out = true where name = 'Lahmacun'`); await cycle();
  assert.deepEqual(calls, [{ path: `PUT /v2/chains/zincir-tr/vendors/${s.branchId}/catalog/items/availability`, body: { globalEntityId: 'YS_TEST', type: 'ITEM', items: [s.products.Lahmacun.id], isAvailable: false } }]);
});
