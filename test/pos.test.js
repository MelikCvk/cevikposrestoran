import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { randomUUID, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createPool } from '../src/shared/util.js';
import { migrate, LOCAL_MIGRATIONS, CENTRAL_MIGRATIONS } from '../src/shared/migrate.js';
import { createLocalApp } from '../src/local/app.js';
import { createCentralApp, addRestaurant } from '../src/central/app.js';
import { syncOnce, checkCentralUrl } from '../src/local/sync.js';
import { printOnce, toEscPos } from '../src/local/printing.js';
import { seedDemo } from '../scripts/seed.js';

const adminUrl = process.env.PG_ADMIN_URL || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
const suffix = randomBytes(4).toString('hex');
const names = ['l', 'c', 'u'].map((x) => `postest_${x}_${suffix}`);
const PANEL = 'test-panel-sifresi';
let admin, local, central, upgraded, pos, hub, posUrl, hubUrl, apiKey, tables, products, roles;
const cookies = {}; const ids = {};

const listen = (app) => new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
const urlOf = (s) => `http://127.0.0.1:${s.address().port}`;
async function as(who, path, body, method = body ? 'POST' : 'GET') {
  const res = await fetch(`${posUrl}/api${path}`, { method, headers: { 'content-type': 'application/json', cookie: cookies[who] ?? '' }, body: body && JSON.stringify(body) });
  return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
const api = (path, body, method) => as('sahip', path, body, method);
const add = (t, p, extra = {}) => api(`/tables/${tables[t].id}/items`, { product_id: products[p].id, ...extra });
const pay = (o, amount, method = 'cash', id = randomUUID()) => api(`/orders/${o.id}/payments`, { id, amount, method });
const send = async (o) => (await api(`/orders/${o.id}/send`, {})).data;
const sync = (extra) => syncOnce({ db: local, url: hubUrl, apiKey, ...extra });
const one = async (db, sql, args) => (await db.query(sql, args)).rows[0];
const PINS = { sahip: '1111', mudur: '2222', kasiyer: '3333', garson: '4444' };
const approve = (who) => ({ approval: { user_id: ids[who], pin: PINS[who] } });
async function assertInSync() {
  for (const t of ['orders', 'order_items', 'payments', 'audit_log', 'cash_shifts', 'cash_movements', 'users', 'roles', 'products']) {
    const q = `select count(*)::int n from ${t}`;
    assert.deepEqual(await one(central, q), await one(local, q), t);
  }
  const q = 'select coalesce(sum(amount),0)::int total from payments';
  assert.deepEqual(await one(central, q), await one(local, q));
}

before(async () => {
  admin = createPool(adminUrl);
  for (const n of names) await admin.query(`create database ${n}`);
  [local, central, upgraded] = names.map((n) => { const u = new URL(adminUrl); u.pathname = `/${n}`; return createPool(u.href); });
  await Promise.all([migrate(local, LOCAL_MIGRATIONS), migrate(central, CENTRAL_MIGRATIONS)]);
  await seedDemo(local);
  apiKey = (await addRestaurant(central, 'Test')).apiKey;
  pos = await listen(createLocalApp(local));
  hub = await listen(createCentralApp(central, { panelPassword: PANEL }));
  posUrl = urlOf(pos); hubUrl = urlOf(hub);

  assert.equal((await as(null, '/tables')).status, 401);
  const s = await as(null, '/setup', { restaurant_name: 'Test', name: 'Sahip', pin: PINS.sahip });
  await local.query(`insert into settings values ('office_lock', 'false')`);
  assert.equal(s.status, 200);
  cookies.sahip = s.cookie; ids.sahip = s.data.user.id;
  roles = Object.fromEntries((await api('/admin')).data.roles.map((r) => [r.name, r]));
  for (const [who, role] of [['mudur', 'Müdür'], ['kasiyer', 'Kasiyer'], ['garson', 'Garson']]) {
    ids[who] = (await api('/users', { name: who, role_id: roles[role].id, pin: PINS[who] })).data.id;
    cookies[who] = (await as(null, '/login', { user_id: ids[who], pin: PINS[who] })).cookie;
  }
  tables = (await api('/tables')).data.tables;
  products = Object.fromEntries((await api('/menu')).data.products.map((p) => [p.name, p]));
});
after(async () => {
  pos?.close(); hub?.close();
  await Promise.all([local, central, upgraded].map((d) => d?.end()));
  for (const n of names) await admin.query(`drop database if exists ${n} with (force)`);
  await admin.end();
});

test('kasa açılmadan ödeme alınamaz', async () => {
  const { data: o } = await add(0, 'Su');
  assert.equal((await pay(o, 2000)).status, 409);
  assert.equal((await api('/cash/open', { amount: 50000 })).status, 201);
  assert.equal((await api('/cash/open', { amount: 1 })).status, 409);
  assert.equal((await pay(o, 2000)).data.status, 'paid');
});

test('sipariş, parçalı ödeme ve masanın kapanması', async () => {
  await add(0, 'Adana Kebap');
  let { data: o } = await add(0, 'Adana Kebap');
  assert.equal(o.items.length, 1);
  assert.equal(o.total, 76000);
  o = (await pay(o, 26000)).data;
  assert.equal(o.status, 'open');
  assert.equal((await pay(o, 50001)).status, 409, 'fazla ödeme reddedilmeli');
  o = (await pay(o, 50000, 'card')).data;
  assert.equal(o.status, 'paid');
  assert.equal(o.items[0].kitchen_status, 'sent', 'unutulan ürün mutfağa gitmeli');
  assert.equal((await api(`/tables/${tables[0].id}/order`)).data, null);
});

test('hızlı kullanım: gönderilmeyen uyarısı, hazırı geri alma, sık satılanlar', async () => {
  const o = (await add(tables.length - 1, 'Su')).data; const row = async () => (await api('/tables')).data.tables.find((t) => t.id === tables.at(-1).id);
  assert.equal((await row()).unsent, true); await send(o); assert.equal((await row()).unsent, false);
  const id = o.items[0].id; const inKitchen = async () => (await api('/kitchen')).data.some((i) => i.id === id);
  assert.equal((await api(`/kitchen/${id}/undo`, {})).status, 409, 'hazır olmayan ürün geri alınmaz');
  await api(`/kitchen/${id}/ready`, {}); assert.equal(await inKitchen(), false);
  assert.equal((await api(`/kitchen/${id}/undo`, {})).status, 200); assert.equal(await inKitchen(), true);
  await api(`/kitchen/${id}/ready`, {}); await api(`/kitchen/${id}/served`, {});
  assert.equal((await api(`/kitchen/${id}/undo`, {})).status, 409, 'servis edilen ürün geri alınmaz');
  assert.ok(Array.isArray((await api('/menu')).data.top));
  assert.equal((await api('/settings', { quick_pay: true }, 'PUT')).data.quick_pay, true); await api('/settings', { quick_pay: false }, 'PUT');
  assert.equal((await pay(o, o.total)).data.status, 'paid');
});

test('aynı ödeme isteği iki kez gelirse tek kayıt oluşur', async () => {
  const { data: o } = await add(1, 'Çay', { qty: 4 });
  const id = randomUUID();
  const r = await Promise.all([pay(o, 5000, 'cash', id), pay(o, 5000, 'cash', id)]);
  assert.deepEqual(r.map((x) => x.status), [200, 200]);
  assert.equal(r[1].data.paid, 5000);
  assert.equal((await pay(o, 6000, 'cash', id)).status, 409);
  await pay(o, 5000);
});

test('eşzamanlı istekler: tek adisyon açılır, fazla tahsilat olmaz', async () => {
  const r = await Promise.all(Array.from({ length: 8 }, () => add(2, 'Su')));
  assert.ok(r.every((x) => x.status === 201));
  const { data: o } = await api(`/tables/${tables[2].id}/order`);
  assert.equal(o.total, 16000);
  const p = await Promise.all([pay(o, 16000), pay(o, 16000, 'card')]);
  assert.deepEqual(p.map((x) => x.status).sort(), [200, 409]);
});

test('yetki: garson ödeme alamaz, mutfaktaki ürünü ancak onayla iptal eder', async () => {
  let { data: o } = await as('garson', `/tables/${tables[3].id}/items`, { product_id: products['Künefe'].id, qty: 2 });
  assert.equal((await as('garson', `/orders/${o.id}/payments`, { id: randomUUID(), amount: 1, method: 'cash' })).status, 403);
  assert.equal((await as('garson', `/orders/${o.id}/discount`, { kind: 'percent', value: 5, reason: 'x', ...approve('mudur') })).status, 403, 'yasak işlem onayla da yapılamaz');
  for (const path of ['/admin', '/reports/day', '/cash']) assert.equal((await as('garson', path)).status, 403, path);
  assert.equal((await as('mudur', '/admin')).status, 403);
  o = await send(o);
  const path = `/items/${o.items[0].id}/void`;
  const body = { qty: 1, reason: 'Yanlış girildi' };
  assert.equal((await api(path, { qty: 1 })).status, 400, 'sebep zorunlu');
  const ask = await as('garson', path, body);
  assert.equal(ask.status, 403);
  assert.deepEqual(ask.data.approvers.map((a) => a.name).sort(), ['Sahip', 'mudur']);
  assert.equal((await as('garson', path, { ...body, approval: { user_id: ids.mudur, pin: '0000' } })).status, 403);
  assert.equal((await as('garson', path, { ...body, ...approve('kasiyer') })).status, 403, 'yetkisiz kişi onaylayamaz');
  const ok = await as('garson', path, { ...body, ...approve('mudur') });
  assert.equal(ok.data.total, 21000);
  const log = await one(local, `select * from audit_log where action = 'item_void'`);
  assert.equal(log.user_name, 'garson');
  assert.equal(log.approver_name, 'mudur');
  await assert.rejects(local.query('delete from audit_log'), /değiştirilemez/);
  await assert.rejects(local.query(`update audit_log set user_name = 'x'`), /değiştirilemez/);
  await pay(o, 10000);
  assert.equal((await api(path, body)).status, 409, 'ödenenin altına inilemez');
  await pay(o, 11000);
});

test('rol ayarı değişince yetki hemen değişir', async () => {
  const g = roles.Garson;
  const set = (v) => api(`/roles/${g.id}`, { ...g, permissions: { ...g.permissions, void_sent: v } }, 'PUT');
  assert.equal((await set('allow')).status, 200);
  let { data: o } = await add(4, 'Su');
  o = await send(o);
  const r = await as('garson', `/items/${o.items[0].id}/void`, { qty: 1, reason: 'x' });
  assert.equal(r.data.status, 'cancelled', 'boşalan adisyon masayı serbest bırakır');
  await set('approve');
  assert.equal((await api(`/roles/${roles.Sahip.id}`, { ...roles.Sahip, name: 'x' }, 'PUT')).status, 409);
});

test('indirim sınırı, ikram ve borçsuz hesabın kapanması', async () => {
  let { data: o } = await add(5, 'Adana Kebap', { qty: 1 });
  ({ data: o } = await add(5, 'Çay', { qty: 2 }));
  const d = (who, value, extra) => as(who, `/orders/${o.id}/discount`, { kind: 'percent', value, reason: 'Müdavim', ...extra });
  assert.equal((await d('kasiyer', 10)).data.total, 43000 - 4300);
  assert.equal((await d('kasiyer', 11)).data.approval_required, true);
  assert.equal((await d('kasiyer', 50, approve('mudur'))).data.total, 21500);
  assert.equal((await as('kasiyer', `/orders/${o.id}/discount`, { kind: 'amount', value: 40000, reason: 'x' })).data.approval_required, true, 'tutar indirimi de sınıra takılır');
  await api(`/orders/${o.id}/discount`, { kind: 'percent', value: 0 });
  const tea = o.items.find((i) => i.product_name === 'Çay');
  o = (await api(`/items/${tea.id}/comp`, { qty: 1, reason: 'Gecikme' })).data;
  assert.equal(o.total, 40500);
  assert.equal((await api(`/orders/${o.id}/close`, {})).status, 409);
  o = (await api(`/orders/${o.id}/discount`, { kind: 'percent', value: 100, reason: 'Patron misafiri' })).data;
  assert.equal(o.status, 'open');
  assert.equal((await api(`/orders/${o.id}/close`, {})).data.status, 'paid');
});

test('porsiyon ve ekstra fiyatı sunucuda hesaplanır', async () => {
  const k = products['Adana Kebap'];
  const options = [{ name: 'Porsiyon', required: true, multi: false, choices: [{ name: 'Tam', price: 0 }, { name: 'Bir buçuk', price: 15000 }] },
    { name: 'Ekstra', required: false, multi: true, choices: [{ name: 'Acı', price: 0 }, { name: 'Kaşar', price: 3000 }] }];
  assert.equal((await api(`/products/${k.id}`, { ...k, options }, 'PUT')).status, 200);
  assert.equal((await add(6, 'Adana Kebap')).status, 400, 'zorunlu seçim');
  assert.equal((await add(6, 'Adana Kebap', { options: [[0, 0], [0, 1]] })).status, 400);
  assert.equal((await add(6, 'Adana Kebap', { options: [[0, 9]] })).status, 400);
  await add(6, 'Adana Kebap', { options: [[0, 1], [1, 1]] });
  const { data: o } = await add(6, 'Adana Kebap', { options: [[0, 0]], note: 'az pişmiş' });
  assert.equal(o.items.length, 2);
  assert.equal(o.total, 38000 + 15000 + 3000 + 38000);
  await pay(o, o.total);
  await api(`/products/${k.id}`, { ...k, options: [] }, 'PUT');
});

test('masa taşıma ve birleştirme ödemeleri korur', async () => {
  let { data: a } = await add(7, 'Kola', { qty: 2 });
  a = (await api(`/orders/${a.id}/move`, { table_id: tables[8].id })).data;
  assert.equal(a.table_id, tables[8].id);
  await pay(a, 4000);
  const { data: b } = await add(9, 'Lahmacun');
  const m = (await api(`/orders/${a.id}/move`, { table_id: tables[9].id })).data;
  assert.equal(m.id, b.id);
  assert.equal(m.total, 28000);
  assert.equal(m.paid, 4000);
  assert.equal((await api(`/orders/${a.id}`)).data.status, 'merged');
  assert.equal((await api(`/tables/${tables[8].id}/order`)).data, null);
  assert.equal((await pay(m, 24000)).data.status, 'paid');
});

test('gel-al siparişi', async () => {
  let { data: o } = await api('/takeaway/items', { label: 'Ayşe', product_id: products.Lahmacun.id, qty: 2 });
  o = (await api(`/orders/${o.id}/items`, { product_id: products.Ayran.id })).data;
  assert.equal(o.customer_label, 'Ayşe');
  assert.equal((await api('/tables')).data.takeaway[0].due, 32500);
  assert.equal((await pay(o, 32500, 'card')).data.status, 'paid');
});

test('iade ve ödeme türü düzeltme', async () => {
  let { data: o } = await add(10, 'Sütlaç');
  o = (await pay(o, 14000, 'cash')).data;
  const p = o.payments[0];
  assert.equal((await as('kasiyer', `/payments/${p.id}/refund`, { method: 'card' })).data.approval_required, true);
  o = (await api(`/payments/${p.id}/refund`, { method: 'card' })).data;
  assert.equal(o.paid, 14000);
  assert.equal(o.status, 'paid');
  assert.equal((await api(`/payments/${p.id}/refund`, { reason: 'x' })).status, 409, 'iki kez iade edilemez');
  const card = o.payments.find((x) => x.method === 'card');
  const twice = await Promise.all([1, 2].map(() => api(`/payments/${card.id}/refund`, { reason: 'Şikayet' })));
  assert.deepEqual(twice.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await api(`/orders/${o.id}`)).data.status, 'refunded');
  assert.equal((await api('/reports/day')).data.refunds, 14000);
});

test('yazıcı: fiş doğru yazıcıya gider, bozuk yazıcı satışı durdurmaz', async () => {
  const got = [];
  const server = net.createServer((s) => { const parts = []; s.on('data', (d) => parts.push(d)); s.on('end', () => got.push(Buffer.concat(parts))); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const good = (await api('/printers', { name: 'Mutfak', host: '127.0.0.1', port: server.address().port, width: 42 })).data.id;
  const bad = (await api('/printers', { name: 'Bar', host: '127.0.0.1', port: 1, width: 32 })).data.id;
  await api('/settings', { kitchen_printer_id: good }, 'PUT');
  const drinks = (await api('/menu')).data.categories.find((c) => c.name === 'İçecekler');
  await api(`/categories/${drinks.id}`, { name: drinks.name, printer_id: bad }, 'PUT');
  await add(11, 'Izgara Köfte', { note: 'çok pişmiş' });
  let { data: o } = await add(11, 'Ayran');
  o = await send(o);
  await printOnce(local);
  await new Promise((r) => { setTimeout(r, 50); });
  assert.equal(got.length, 1);
  assert.ok(got[0].includes(Buffer.from('Izgara K\x94fte', 'latin1')), 'Türkçe karakter CP857 olmalı');
  assert.ok(!got[0].includes('Ayran'));
  const st = (await api('/status')).data.print_problems;
  assert.equal(st[0].printer, 'Bar');
  assert.equal((await pay(o, o.total)).data.status, 'paid');
  await api(`/categories/${drinks.id}`, { name: drinks.name, printer_id: null }, 'PUT');
  await api('/settings', { kitchen_printer_id: null }, 'PUT');
  const receipt = await api(`/orders/${o.id}/receipt`, {});
  assert.equal(receipt.data.queued, false);
  assert.ok(receipt.data.lines.some((l) => l.t === 'TOPLAM' && l.r === '385,00 TL'));
  assert.ok(toEscPos([{ t: 'çok uzun bir ürün adı '.repeat(4), r: '1 TL' }], 32).length > 80);
  server.close();
});

test('menü fiyatı değişince açık adisyon değişmez', async () => {
  const { data: o } = await add(12, 'Kola');
  await api(`/products/${products.Kola.id}`, { ...products.Kola, price: 9900 }, 'PUT');
  assert.equal((await api(`/tables/${tables[12].id}/order`)).data.total, 7000);
  await pay(o, 7000);
});

test('masa düzeni', async () => {
  await api('/dining-tables', { area: 'Teras', count: 3 });
  await api('/dining-tables', { area: 'Teras', count: 1 });
  const t = (await api('/tables')).data.tables.filter((x) => x.area === 'Teras');
  assert.deepEqual(t.map((x) => x.name), ['1', '2', '3', '4']);
  const { data: o } = await api(`/tables/${t[0].id}/items`, { product_id: products.Su.id });
  assert.equal((await api(`/dining-tables/${t[0].id}`, { ...t[0], active: false }, 'PUT')).status, 409);
  await pay(o, 2000);
  assert.equal((await api(`/dining-tables/${t[0].id}`, { ...t[0], active: false }, 'PUT')).status, 200);
});

test('hatalı girdiler 400 döner', async () => {
  assert.equal((await api('/tables/abc/order')).status, 400);
  assert.equal((await add(6, 'Su', { qty: -1 })).status, 400);
  for (const d of ['2026-13-45', '2026-02-30']) assert.equal((await api(`/reports/day?day=${d}`)).status, 400);
});

test('PIN deneme sınırı, sahip koruması ve ayrılan personel', async () => {
  const tries = await Promise.all(Array.from({ length: 12 }, () => as(null, '/login', { user_id: ids.garson, pin: '9999' })));
  assert.ok(tries.filter((t) => t.status === 403).length <= 5, 'paralel deneme sınırı aşamaz');
  assert.equal((await as(null, '/login', { user_id: ids.garson, pin: PINS.garson })).status, 429);
  assert.equal((await api(`/users/${ids.sahip}`, { name: 'Sahip', role_id: roles.Garson.id }, 'PUT')).status, 409);
  assert.equal((await as('garson', '/tables')).status, 200);
  await api(`/users/${ids.garson}`, { name: 'garson', role_id: roles.Garson.id, active: false }, 'PUT');
  assert.equal((await as('garson', '/tables')).status, 401);
  assert.equal((await as(null, '/setup', { restaurant_name: 'x', name: 'y', pin: '1234' })).status, 409);
});

test('kasa kapanışı farkı doğru hesaplar', async () => {
  await api('/cash/movements', { kind: 'out', amount: 3000, reason: 'Manav' });
  await api('/cash/movements', { kind: 'in', amount: 1000, reason: 'Bozuk para' });
  assert.equal((await as('kasiyer', '/cash')).data.summary, null, 'kasiyer beklenen tutarı görmez');
  const { s } = await one(local, `select sum(amount)::int s from payments where method = 'cash'`);
  const expected = 50000 + s - 3000 + 1000;
  const r = (await as('kasiyer', '/cash/close', { counted: expected - 500 })).data;
  assert.deepEqual(r, { expected, counted: expected - 500, difference: -500 });
  assert.equal((await api('/cash/close', { counted: 1 })).status, 409);
  const rep = (await api('/reports/day')).data;
  assert.equal(rep.cash + rep.card, rep.total);
  assert.equal(rep.shifts[0].counted_cash - rep.shifts[0].expected_cash, -500);
  // Bugün kapanan adisyonların KDV matrahı = kapanış toplamları (kuruş yuvarlaması kadar fark olabilir)
  const { t } = await one(local, `select sum(total)::int t from orders where status = 'paid'`);
  assert.ok(Math.abs(rep.vat.reduce((a, v) => a + v.gross, 0) - t) <= 1);
  await api('/cash/open', { amount: 0 });
});

test('merkez kapalıyken satış sürer, açılınca veriler gider', async () => {
  await assert.rejects(syncOnce({ db: local, url: 'http://127.0.0.1:1', apiKey }), /ulaşılamıyor/);
  const { data: o } = await add(7, 'Lahmacun', { qty: 3 });
  assert.equal((await pay(o, 42000)).data.status, 'paid');
  const st = (await api('/status')).data;
  assert.ok(st.pending > 0 && st.last_error);
  await sync({ batchSize: 7 });
  assert.equal((await api('/status')).data.pending, 0);
  await assertInSync();
  assert.equal((await one(local, `select count(*)::int n from outbox where payload::text ~ 'pin_hash'`)).n, 0, 'PIN bilgisi merkeze gitmez');
});

test('tekrar gönderim çift kayıt oluşturmaz, eski kayıt yeniyi ezmez', async () => {
  await local.query('update outbox set sent_at = null');
  await sync();
  await assertInSync();
  const old = await one(local, `select seq::int, entity, entity_id, payload from outbox where entity = 'orders' and payload->>'status' = 'open' order by seq limit 1`);
  const res = await fetch(`${hubUrl}/api/sync/events`, {
    method: 'POST', headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' }, body: JSON.stringify({ events: [old] }),
  });
  assert.equal(res.status, 200);
  assert.equal((await one(central, 'select status from orders where id = $1', [old.entity_id])).status, 'paid');
});

test('mutabakat merkezde eksik kalan geçmiş günü onarır', async () => {
  await local.query('update payments set business_day = business_day - 1');
  await sync();
  await central.query('delete from payments');
  await local.query('update sync_state set last_reconciled_day = null');
  assert.equal((await sync()).mismatched.length, 1);
  await assertInSync();
});

test('yedekten dönen yerel veritabanı yeni satışları kaybetmez', async () => {
  const { m } = await one(local, 'select max(seq)::int m from outbox');
  await local.query('delete from outbox where seq > $1', [m - 20]);
  await local.query(`select setval(pg_get_serial_sequence('outbox','seq'), $1)`, [m - 20]);
  const { data: o } = await add(8, 'Ayran', { qty: 2 });
  await pay(o, 9000);
  assert.equal((await sync()).recovered, true);
  await assertInSync();
  assert.equal((await one(central, 'select status from orders where id = $1', [o.id])).status, 'paid');
  assert.equal((await sync()).recovered, false);
});

test('merkez: kimlik doğrulama, restoran ayrımı ve eski sürüm uyumu', async () => {
  await assert.rejects(sync({ apiKey: 'yanlis' }), /401/);
  assert.equal((await fetch(`${hubUrl}/api/panel/summary`)).status, 401);
  const other = await addRestaurant(central, 'Diğer');
  // 0.1 sürümündeki şubenin gönderdiği, yeni kolonları içermeyen kayıt
  const id = randomUUID();
  const old = { seq: 1, entity: 'payments', entity_id: id, payload: { id, order_id: randomUUID(), method: 'cash', amount: 700, created_at: new Date(), business_day: '2020-01-01' } };
  const res = await fetch(`${hubUrl}/api/sync/events`, { method: 'POST', headers: { authorization: `Bearer ${other.apiKey}`, 'content-type': 'application/json' }, body: JSON.stringify({ events: [old] }) });
  assert.equal(res.status, 200);
  const auth = { authorization: `Basic ${Buffer.from(`admin:${PANEL}`).toString('base64')}` };
  const s = await (await fetch(`${hubUrl}/api/panel/summary`, { headers: auth })).json();
  const t = s.restaurants.find((r) => r.name === 'Test');
  assert.equal(s.restaurants.find((r) => r.name === 'Diğer').total, 0);
  assert.equal(t.total, 9000);
  assert.equal(t.cash_diff, -500);
  assert.ok(t.voids > 0 && t.app_version);
  assert.throws(() => checkCentralUrl('http://merkez.example.com'), /https/);
});

test('0.1 sürümündeki veritabanı veri kaybetmeden güncellenir', async () => {
  await upgraded.query(await readFile(new URL('001_ilk_surum.sql', LOCAL_MIGRATIONS), 'utf8'));
  await seedDemo(upgraded);
  await upgraded.query(`insert into orders(table_id, table_name) select id, 'Salon 1' from dining_tables limit 1`);
  await upgraded.query(`with o as (insert into orders(table_id, table_name, status) select id, 'Salon 2', 'paid' from dining_tables limit 1 returning id)
    insert into order_items(order_id, product_id, product_name, unit_price, vat_rate, qty) select o.id, p.id, p.name, 500, 10, 3 from o, (select * from products limit 1) p`);
  const n = await Promise.all([migrate(upgraded, LOCAL_MIGRATIONS), migrate(upgraded, LOCAL_MIGRATIONS)]);
  assert.equal(n.flat().length, 23, 'iki süreç aynı anda başlasa da bir kez uygulanır');
  assert.deepEqual(await one(upgraded, `select type, status from orders where status = 'open'`), { type: 'table', status: 'open' });
  assert.equal((await one(upgraded, `select total from orders where status = 'paid'`)).total, 1500, 'eski adisyon toplamı dolmalı');
});
