import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startSystem } from './helpers.js';
import { createCourier } from '../src/local/kurye/index.js';

let s; let server; let courier; const orders = new Map(); let mode = ''; const bodies = [];
before(async () => {
  server = http.createServer((req, res) => { let raw = ''; req.on('data', (d) => { raw += d; }).on('end', () => {
    const reply = (c, b) => res.writeHead(c, { 'content-type': 'application/json' }).end(JSON.stringify(b)); const u = new URL(req.url, 'http://x'); const body = raw ? JSON.parse(raw) : null; const number = u.searchParams.get('orderNumber');
    if (u.pathname === '/auth/token') return body.clientSecret === 'sir' ? reply(200, { token: 'j', expiresAt: Math.floor(Date.now() / 1000) + 3600 }) : reply(400, { message: 'Hatalı' });
    if (req.headers['x-auth-token'] !== 'j') return reply(401, {});
    if (u.pathname === '/pickupPoint') return reply(200, { pickupPoints: [{ id: 'p1', name: 'Kadıköy', onboardingStatus: 'approved' }, { id: 'p2', name: 'Yeni', onboardingStatus: 'pending' }] });
    if (u.pathname === '/order' && req.method === 'POST') {
      if (mode === 'red') return reply(400, { message: 'no couriers to assign' });
      bodies.push(body); const o = { id: `v${orders.size}`, orderNumber: body.orderNumber, state: 'inQueue', assignedCourier: null, tracking: { url: '' } }; orders.set(body.orderNumber, o);
      if (mode === 'kopuk') { mode = ''; return req.socket.destroy(); } return reply(200, { order: o });
    }
    if (u.pathname === '/order') return orders.has(number) ? reply(200, { order: orders.get(number) }) : reply(400, { message: 'yok' });
    if (u.pathname === '/order/cancel') { orders.get(number).state = 'canceled'; return reply(200, { success: true }); }
    if (u.pathname === '/order/prepared') { orders.get(number).prepared = true; return reply(200, { success: true }); }
    reply(404, {});
  }); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
  s = await startSystem({ local: (db) => ({ courier: (courier = createCourier(db, { base: { test: base, canli: base } })) }) });
});
after(async () => { await s?.stop(); server.close(); });
const pack = async (name) => (await s.api('/takeaway/items', { type: 'delivery', label: name, address: 'Lale Sk. 5 Kadıköy', product_id: s.products.Lahmacun.id })).data;
const view = async (o) => ({ job: (await s.api('/courier')).data.jobs.find((j) => j.order_id === o.id), order: (await s.api('/delivery')).data.orders.find((x) => x.id === o.id) });

test('ayar: yalnız onaylı alım noktası seçilir, şifre dönmez', async () => {
  const o = await pack('A'); assert.equal((await s.api(`/orders/${o.id}/courier`, { phone: '05321112233', payment: 'cash' })).status, 409);
  const put = (b) => s.api('/courier/settings', { env: 'test', client_id: 'c', client_secret: 'sir', ...b }, 'PUT');
  assert.equal((await put({ client_secret: 'x' })).status, 422); assert.equal((await put({ pickup_id: 'p2' })).status, 409);
  assert.equal((await put({})).data.pickup_id, 'p1'); assert.ok(!JSON.stringify((await s.api('/courier/settings')).data).includes('sir'));
});

test('kurye çağrılır, durumu pakete yansır', async () => {
  const o = await pack('B'); assert.equal((await s.api(`/orders/${o.id}/courier`, { phone: '05321112233' })).status, 400, 'kapıda ödeme türü seçilmeli');
  assert.equal((await s.api(`/orders/${o.id}/courier`, { phone: '05321112233', payment: 'cash' })).status, 201);
  const b = bodies.at(-1); assert.deepEqual([b.paymentMethod, b.paymentType, b.price, b.receiverPhone, b.pickupPoint.id], ['cod', 'cash', (o.total / 100).toFixed(2), '05321112233', 'p1']);
  assert.equal((await s.api(`/orders/${o.id}/courier`, { phone: '05321112233', payment: 'cash' })).status, 409);
  await s.api(`/orders/${o.id}/courier/ready`, {}); const v = orders.get(b.orderNumber); assert.ok(v.prepared);
  Object.assign(v, { state: 'onDelivery', assignedCourier: { fullname: 'Fırat T.' }, tracking: { url: 'https://izle.example/1' } }); await courier.tick();
  let x = await view(o); assert.deepEqual([x.job.courier_name, x.job.label, x.order.delivery_status], ['Fırat T.', 'Kurye yolda', 'on_way']);
  v.state = 'delivered'; await courier.tick(); x = await view(o); assert.equal(x.order.delivery_status, 'delivered');
});

test('yanıt kaybolursa ikinci kurye çağrılmaz; ret ve iptalden sonra yeniden çağrılır', async () => {
  const o = await pack('C'); const go = () => s.api(`/orders/${o.id}/courier`, { phone: '5321112233', payment: 'creditCard' });
  mode = 'kopuk'; assert.equal((await go()).status, 503); const n = bodies.length; assert.equal((await go()).status, 201); assert.equal(bodies.length, n);
  assert.equal((await s.api(`/orders/${o.id}/courier/cancel`, { reason: 'müşteri vazgeçti' })).status, 200);
  mode = 'red'; assert.equal((await go()).status, 422); mode = ''; assert.equal((await go()).status, 201); assert.equal(bodies.length, n + 1);
});
