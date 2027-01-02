// İşlem kayıtları: her uç kayda düşer, kayıt değiştirilemez, ürün taşıma iki masada da izlenir.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem } from './helpers.js';
import { createLocalApp } from '../src/local/app.js';
import { ROUTES, UNLOGGED, ACTIONS, AREAS } from '../src/local/public/islemler.js';
import { DEFAULT_SETTINGS } from '../src/local/lib.js';
import { settingLabels } from '../src/local/gunluk.js';
let s; before(async () => { s = await startSystem(); }); after(() => s.stop());
const log = async (q = '') => (await s.api(`/log?${q}`)).data.rows;
const find = async (title, q) => (await log(q)).find((r) => r.title === title);

test('veri değiştiren her adresin kayıt adı vardır', () => {
  const miss = []; for (const l of createLocalApp(s.local).router.stack) if (l.route) for (const m of Object.keys(l.route.methods)) { const k = `${m.toUpperCase()} ${l.route.path}`; if (m !== 'get' && !ROUTES[k] && !UNLOGGED.includes(k)) miss.push(k); }
  assert.deepEqual(miss, []); for (const [a] of [...Object.values(ROUTES), ...Object.values(ACTIONS)]) assert.ok(AREAS.includes(a), a);
  assert.deepEqual(Object.keys(DEFAULT_SETTINGS).filter((k) => !settingLabels[k]), []);
});
test('sipariş, gönderme ve ödeme masası ve ürünüyle yazılır', async () => {
  let o = (await s.add(0, 'Lahmacun', { qty: 2 })).data; o = (await s.add(0, 'Ayran')).data;
  await s.as('garson', `/orders/${o.id}/send`, {}); await s.pay(o, o.total, 'card');
  const add = (await log()).find((r) => r.title === 'Ürün eklendi' && /Lahmacun/.test(r.detail)); assert.match(add.detail, /Salon 1, 2 × Lahmacun/); assert.equal(add.order_id, o.id); assert.equal(add.device, 'Kasa');
  const send = await find('Mutfağa gönderildi'); assert.equal(send.user, 'garson'); assert.match(send.detail, /2 × Lahmacun, 1 × Ayran/);
  assert.match((await find('Ödeme alındı')).detail, /Kart/);
  assert.deepEqual((await s.api(`/orders/${o.id}/log`)).data.map((r) => r.title), ['Ürün eklendi', 'Ürün eklendi', 'Mutfağa gönderildi', 'Ödeme alındı']);
});
test('masa taşınınca giden ürünler yazılır, işlem iki kez kaydedilmez', async () => {
  const o = (await s.add(1, 'Künefe', { qty: 3 })).data; await s.api(`/orders/${o.id}/move`, { table_id: s.tables[2].id });
  const rows = (await log()).filter((r) => r.title === 'Masa taşıma'); assert.equal(rows.length, 1); assert.match(rows[0].detail, /Salon 2 → Salon 3: 3 × Künefe/);
});
test('seçilen ürün başka masaya taşınır, tutar korunur', async () => {
  let o = (await s.add(4, 'Lahmacun', { qty: 3 })).data; o = (await s.add(4, 'Künefe')).data; const t = o.total; const lah = o.items.find((i) => i.product_name === 'Lahmacun');
  const bad = await s.api(`/orders/${o.id}/move-items`, { table_id: s.tables[5].id, items: [{ id: lah.id, qty: 4 }] }); assert.equal(bad.status, 409);
  const all = await s.api(`/orders/${o.id}/move-items`, { table_id: s.tables[5].id, items: o.items.map((i) => ({ id: i.id, qty: i.qty })) }); assert.equal(all.status, 409);
  const r = await s.api(`/orders/${o.id}/move-items`, { table_id: s.tables[5].id, items: [{ id: lah.id, qty: 2 }] }); assert.equal(r.status, 200, JSON.stringify(r.data));
  const other = (await s.api('/tables')).data.tables.find((x) => x.id === s.tables[5].id).order_id; const x = (await s.api(`/orders/${other}`)).data;
  assert.equal(r.data.total + x.total, t); assert.equal(x.items[0].qty, 2); assert.equal(r.data.items.find((i) => i.product_name === 'Lahmacun').qty, 1);
  for (const id of [o.id, other]) assert.ok((await s.api(`/orders/${id}/log`)).data.some((l) => l.title === 'Ürün taşıma' && /Salon 5 → Salon 6: 2 × Lahmacun/.test(l.detail)));
  assert.equal((await log()).filter((l) => l.title === 'Ürün taşıma').length, 1);
  await s.pay(r.data, 1000); const rest = r.data.items.find((i) => i.product_name === 'Künefe');
  const low = await s.api(`/orders/${o.id}/move-items`, { table_id: s.tables[5].id, items: [{ id: rest.id, qty: 1 }] }); assert.equal(low.status, 200);
  await s.pay(low.data, low.data.total - 2000); const left = (await s.api(`/orders/${o.id}`)).data; assert.equal(left.total - left.paid, 1000);
  await s.add(4, 'Ayran'); const now = (await s.api(`/orders/${o.id}`)).data; const l2 = now.items.find((i) => i.product_name === 'Lahmacun');
  assert.equal((await s.api(`/orders/${o.id}/move-items`, { table_id: s.tables[5].id, items: [{ id: l2.id, qty: 1 }] })).status, 409, 'ödenmiş tutarın altına inmez');
});
test('ayar, yetki ve ürün değişikliği eskisi ve yenisiyle yazılır; kişisel bilgi yazılmaz', async () => {
  await s.api('/settings', { auto_lock_minutes: 9 }, 'PUT'); assert.match((await find('Ayar değişikliği')).detail, /Otomatik kilit: 5 → 9/);
  const g = s.roles.Garson; await s.api(`/roles/${g.id}`, { name: g.name, discount_limit: 5, permissions: { ...g.permissions, discount: 'approve' } }, 'PUT'); assert.match((await find('Rol ve yetki')).detail, /İndirim: kapalı → onaylı/);
  const c = (await s.api('/customers', { name: 'Ayşe Yılmaz', phone: '5321112210' })).data.id; await s.api(`/customers/${c}`, { name: 'Ayşe Yılmaz', phone: '5321112299' }, 'PUT');
  const r = await find('Müşteri değişti'); assert.match(r.detail, /Ayşe Yılmaz, Telefon değişti/); assert.equal((await s.local.query(`select count(*)::int n from activity_log where detail ~ '5321112|Ayşe'`)).rows[0].n, 0);
  await s.api(`/customers/${c}/erase`, {}); assert.doesNotMatch((await find('Müşteri değişti')).detail, /Ayşe/);
});
test('hatalı PIN ve girişler yazılır, başarısız istek yazılmaz', async () => {
  await s.as(null, '/login', { user_id: s.ids.garson, pin: '9999' }); await s.as(null, '/login', { user_id: s.ids.garson, pin: '4444' });
  const rows = await log('area=Giri%C5%9F'); assert.equal(rows[1].title, 'Hatalı PIN'); assert.equal(rows[0].title, 'Giriş yapıldı'); assert.equal(rows[0].user, 'garson');
  const n = (await log()).length; await s.api('/expenses', { category: '', amount: -1 }); assert.equal((await log()).length, n);
});
test('süzme, sayfalama, dışa aktarma ve yetki', async () => {
  assert.ok((await log('q=lahmacun')).every((r) => /lahmacun/i.test(r.detail))); assert.ok((await log('user=garson')).every((r) => r.user === 'garson'));
  const day = (await s.api('/reports/day')).data.day; await s.local.query(`insert into activity_log(business_day, user_name, area, title, detail) select $1, 'toplu', 'Stok', 'Deneme', g::text from generate_series(1, 450) g`, [day]);
  const seen = new Set(); let q = 'user=toplu'; for (let i = 0; i < 5; i++) { const r = (await s.api(`/log?${q}`)).data; r.rows.forEach((x) => seen.add(x.id)); if (!r.more) break; const l = r.rows.at(-1); q = `user=toplu&before=${encodeURIComponent(l.cursor)}&before_id=${l.id}`; } assert.equal(seen.size, 450);
  assert.match((await s.api('/log.csv?user=toplu')).data ?? '', /Deneme/); assert.equal((await s.as('garson', '/log')).status, 403); assert.equal((await s.api('/log?from=2026-13-01')).status, 400);
});
test('kayıt değiştirilemez ve silinemez', async () => {
  await assert.rejects(s.local.query(`update activity_log set detail = 'x'`), /değiştirilemez/); await assert.rejects(s.local.query('delete from activity_log'), /değiştirilemez/);
});
