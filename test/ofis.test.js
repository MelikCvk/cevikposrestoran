import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';

let s; const ok = (r, c = 200) => { assert.equal(r.status, c, JSON.stringify(r.data)); return r.data; };
const PIN = { sahip: '1111', garson: '4444' };
const open = (who, by, pin) => s.as(who, '/office', { user_id: s.ids[by], pin });
const put = (who, path, body) => s.as(who, path, body, 'PUT');
before(async () => { s = await startSystem(); await s.local.query(`update settings set value = 'true' where key = 'office_lock'`); });
after(() => s?.stop());

test('arka ofis PIN girilmeden sunucuda da kapalıdır, satış açıktır', async () => {
  ok(await s.as('sahip', '/admin')); ok(await s.as('sahip', '/office/close', {})); // ilk kurulumdan sonra ayarlar bir kez açık gelir
  for (const p of ['/admin', '/stock', '/finance', '/payroll', '/reports/day', '/reports/range', '/campaigns', '/system', '/license', '/menu/export']) { const r = await s.as('sahip', p); assert.equal(r.status, 403, p); assert.equal(r.data.office_locked, true, p); }
  assert.equal((await put('sahip', '/settings', { quick_pay: true })).status, 403); assert.equal((await s.as('sahip', '/categories', { name: 'X', sort: 1 })).status, 403);
  for (const p of ['/tables', '/menu', '/kitchen', '/cash', '/delivery', '/customers', '/reservations', '/settings', '/reports/today', '/status']) ok(await s.as('sahip', p));
  const o = ok(await s.add(0, 'Lahmacun'), 201); assert.ok((await s.pay(o, o.total)).status < 300);
});

test('doğru yetkilinin PIN\'i açar; yetkisi kadarını görür, işlem onun adına yazılır', async () => {
  assert.deepEqual(ok(await s.as('garson', '/office')).map((x) => x.name), ['Sahip', 'mudur']); assert.equal(ok(await s.as('mudur', '/office'))[0].name, 'mudur', 'giriş yapan yetkili ilk sırada');
  assert.equal((await open('garson', 'sahip', '9999')).status, 403); assert.equal((await open('garson', 'garson', PIN.garson)).status, 403, 'garsonun kendi PIN\'i açmaz'); assert.equal((await s.as('garson', '/admin')).status, 403);
  const r = ok(await open('garson', 'sahip', PIN.sahip)); assert.equal(r.user.is_owner, true); ok(await s.as('garson', '/admin')); ok(await put('garson', '/settings', { quick_pay: true }));
  assert.equal((await one(s.local, `select user_name from audit_log where action = 'settings_save' order by id desc limit 1`)).user_name, 'Sahip'); assert.equal(ok(await s.as('garson', '/session')).user.name, 'garson', 'satışta hâlâ garsondur');
  assert.equal((await s.as('kasiyer', '/admin')).status, 403, 'başka cihaz etkilenmez');
  ok(await s.as('garson', '/office/close', {})); assert.equal((await s.as('garson', '/admin')).status, 403);
  const m = ok(await one(s.local, `select 1 ok`).then(() => open('kasiyer', 'mudur', s.approve('mudur').approval.pin))); assert.equal(m.user.is_owner, false); ok(await s.as('kasiyer', '/reports/day')); const no = await s.as('kasiyer', '/admin'); assert.equal(no.status, 403); assert.equal(no.data.office_locked, undefined, 'müdür ayarları açamaz');
});

test('süre dolunca, yetki alınınca ve kapatılınca', async () => {
  ok(await open('garson', 'sahip', PIN.sahip)); await s.local.query(`update sessions set office_until = now() - interval '1 second'`); assert.equal((await s.as('garson', '/admin')).status, 403, 'süre doldu');
  ok(await open('sahip', 'mudur', s.approve('mudur').approval.pin)); await s.local.query('update users set active = false where id = $1', [s.ids.mudur]); assert.equal((await s.as('sahip', '/reports/day')).status, 403, 'işten ayrılan yetkilinin açtığı kilit kapanır');
  ok(await open('sahip', 'sahip', PIN.sahip)); ok(await put('sahip', '/settings', { office_lock: false })); ok(await s.as('sahip', '/office/close', {})); ok(await s.as('sahip', '/admin')); assert.equal((await s.as('garson', '/admin')).status, 403, 'kilit kapalıyken eski yetki kuralı');
});
