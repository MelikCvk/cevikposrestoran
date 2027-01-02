// Modüller: sahibin aç/kapatı, kurucunun şube bazında vermesi, kapalıyken kilit ve satışın sürmesi.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { pollInbox } from '../src/local/inbox.js';
import { MODULES, CLOSABLE, moduleOpen } from '../src/local/public/moduller.js';

let s; before(async () => { s = await startSystem(); }); after(() => s.stop());
const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data)); return r.data; };
const conn = () => ({ db: s.local, url: s.hubUrl, apiKey: s.apiKey });
const off = (...keys) => s.api('/settings', { modules_off: keys }, 'PUT');

test('modül tanımları tutarlıdır', () => {
  const views = MODULES.flatMap((m) => m.views); assert.equal(new Set(views).size, views.length, 'bir ekran tek modüldedir');
  for (const m of MODULES) assert.ok(m.core || m.closing, `${m.key}: kapatma açıklaması yok`);
  assert.equal(moduleOpen(null, 'crm'), true); assert.equal(moduleOpen({ modules: [] }, 'crm'), true, 'eski merkez bildirmez, açık kalır'); assert.equal(moduleOpen({ modules: [] }, 'stock'), false); assert.equal(moduleOpen({ closed_modules: ['crm'] }, 'crm'), false); assert.equal(moduleOpen({ modules_off: ['cash'] }, 'cash'), true, 'temel modül kapanmaz');
});

test('sahip modülü kapatır ve açar; satış ve tahsilat sürer', async () => {
  const c = ok(await s.api('/customers', { name: 'Ayşe', phone: '5321112233' }), 201);
  assert.equal((await s.as('mudur', '/settings', { modules_off: ['crm'] }, 'PUT')).status, 403, 'yalnız sahip'); assert.deepEqual(ok(await off('crm', 'cash', 'yok')).modules_off, ['crm'], 'temel ve bilinmeyen modül yok sayılır');
  let r = await s.api('/customers', { name: 'Ali', phone: '5321112234' }); assert.equal(r.status, 409); assert.match(r.data.error, /Müşteri \(CRM\)/);
  let o = ok(await s.add(0, 'Lahmacun'), 201); assert.equal((await s.api(`/orders/${o.id}/customer`, { customer_id: c.id })).status, 409); assert.ok((await s.pay(o, o.total)).status < 300, 'satış sürer');
  assert.notEqual((await s.api(`/customers/${c.id}/collect`, { amount: 1, method: 'cash' })).data.error?.includes('modülü'), true, 'borç tahsilatı kilitlenmez');
  assert.deepEqual(ok(await s.api('/status')).modules_off, ['crm']); ok(await s.api('/settings', { ask_guests: true }, 'PUT')); assert.deepEqual(ok(await s.api('/settings')).modules_off, ['crm'], 'başka ayar modülü açmaz');
  ok(await off()); ok(await s.api('/customers', { name: 'Ali', phone: '5321112234' }), 201);
  ok(await off('stock', 'finance', 'staff')); for (const [p, b, m] of [['/ingredients', { name: 'Un', unit: 'g' }], ['/expenses', {}], ['/shifts', {}, 'PUT'], ['/purchases', {}]]) assert.equal((await s.api(p, b, m)).status, 409, p);
  ok(await s.api('/clock', {})); ok(await off());
});

test('açık işi olan modül kapanmaz; kapalıyken yeni iş açılmaz', async () => {
  const pack = { product_id: s.products.Lahmacun.id, type: 'delivery', label: 'Veli', address: 'Ev' }; const d = ok(await s.api('/takeaway/items', pack), 201);
  let r = await off('delivery'); assert.equal(r.status, 409); assert.match(r.data.error, /Açık paket/); assert.equal(ok(await s.api('/status')).open_deliveries, 1); assert.ok((await s.pay(d, d.total)).status < 300);
  await s.local.query(`update orders set status = 'paid' where id = $1 and status = 'open'`, [d.id]);
  ok(await s.api('/settings', { web_ordering: true }, 'PUT')); r = await off('delivery'); assert.equal(r.status, 409); assert.match(r.data.error, /web siparişini/); ok(await s.api('/settings', { web_ordering: false }, 'PUT'));
  ok(await off('delivery')); assert.equal((await s.api('/takeaway/items', pack)).status, 409); ok(await s.api('/takeaway/items', { ...pack, type: 'takeaway' }), 201); assert.equal((await s.api('/settings', { web_ordering: true }, 'PUT')).status, 409); ok(await off());
  const b = { name: 'Can', phone: '5321112235', at: new Date(Date.now() + 864e5).toISOString(), party: 2 }; const rez = ok(await s.api('/reservations', b), 201); r = await off('reservations'); assert.equal(r.status, 409); assert.match(r.data.error, /Bekleyen rezervasyon/);
  await s.local.query(`update reservations set status = 'cancelled' where id = $1`, [rez.id]); ok(await s.api('/settings', { online_reservations: true }, 'PUT')); assert.equal(ok(await off('reservations')).online_reservations, false); assert.equal((await s.api('/reservations', b)).status, 409);
  await pollInbox(conn()); assert.equal((await one(s.central, 'select profile from restaurants where id = $1', [s.branchId])).profile.online_reservations, false); ok(await off());
});

test('kurucu modülü şube şube verir; ücretsiz modül faturaya girmez, gecikmede kapanmaz', async () => {
  const sale = (modules) => s.panel(`/branches/${s.branchId}/sale`, { devices: {}, modules }, 'PUT'); const base = CLOSABLE.filter((k) => k !== 'stock');
  await pollInbox(conn()); assert.deepEqual(ok(await s.api('/status')).closed_modules, [], 'satış kaydı yoksa hepsi açık');
  ok(await s.panel('/prices', { main: 1000000, stock: 50000 }, 'PUT')); assert.equal(ok(await s.panel('/prices')).filter((p) => p.base).length, base.length, 'kasa ve merkez aynı temel modülleri bilir'); assert.deepEqual(ok(await s.panel('/prices')).filter((p) => p.base).map((p) => p.key).sort(), [...base].sort());
  assert.equal((await sale(['qr'])).status, 409, 'fiyatsız ücretli modül satılmaz'); ok(await sale(['stock', ...base.filter((k) => k !== 'crm')])); await pollInbox(conn());
  const st = ok(await s.api('/status')); assert.deepEqual(st.closed_modules, ['crm']); assert.equal((await s.api('/customers', { name: 'Ece', phone: '5321112236' })).status, 402, 'lisans yoksa satıcıya yönlendirir'); ok(await s.api('/customers'));
  const { issueMonthly } = await import('../src/central/satis.js'); const next = (await one(s.central, `select (date_trunc('month', now() at time zone 'Europe/Istanbul') + interval '1 month')::date::text d`)).d; await issueMonthly(s.central, next);
  const m = ok(await s.panel('/invoices')).list.find((i) => i.kind === 'monthly'); assert.deepEqual([m.net, m.lines.length], [50000, 1]);
  await s.central.query('update invoices set due_date = current_date - 20 where id = $1', [m.id]); await pollInbox(conn()); const late = ok(await s.api('/status')); assert.equal(late.modules.includes('stock'), false); assert.deepEqual(late.closed_modules, ['crm'], 'ücretsiz olan açık kalır');
  ok(await sale(['stock', ...base])); await pollInbox(conn()); ok(await s.api('/customers', { name: 'Ece', phone: '5321112236' }), 201);
});
