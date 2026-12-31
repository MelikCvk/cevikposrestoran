import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startSystem, one, PANEL } from './helpers.js';
import { pollInbox } from '../src/local/inbox.js';
import { syncOnce } from '../src/local/sync.js';

let s; let plans; const ok = (r, c = 200) => { assert.equal(r.status, c, JSON.stringify(r.data)); return r.data; };
const conn = () => ({ db: s.local, url: s.hubUrl, apiKey: s.apiKey });
// Ağdaki tablet: başka adresten gelir (127.0.0.5 kasa bilgisayarı sayılmaz).
const lan = (path, body, cookie = '', method = body ? 'POST' : 'GET') => new Promise((done, fail) => { const u = new URL(`${s.posUrl}/api${path}`);
  const r = http.request({ host: u.hostname, port: u.port, path: u.pathname, method, localAddress: '127.0.0.5', headers: { 'content-type': 'application/json', cookie, 'user-agent': 'Mozilla/5.0 (iPad; CPU OS 17)' } }, (res) => { let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => done({ status: res.statusCode, data: JSON.parse(t), cookie: (res.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ') })); }); r.on('error', fail); r.end(body && JSON.stringify(body)); });
const tablet = (cookie) => lan('/login', { user_id: s.ids.garson, pin: '4444' }, cookie);
const enter = (body, headers = { 'x-panel': '1' }) => s.web('/api/panel-giris', { body, headers });
const as = (cookie, path, body, method) => s.call(s.hubUrl, `/api/panel${path}`, { body, method, headers: { cookie, 'x-panel': '1' } });
before(async () => { s = await startSystem(); await syncOnce(conn()); await pollInbox(conn()); plans = ok(await s.panel('/plans')); });
after(() => s?.stop());

test('kurucu ve firma ayrı panele girer; oturum çıkışta ve şifre değişince düşer', async () => {
  assert.equal((await enter({ username: 'a', password: PANEL }, {})).status, 403, 'özel başlık şart'); assert.equal((await enter({ username: 'a', password: 'yanlis' })).status, 403);
  const boss = await enter({ username: 'yonetici', password: PANEL }); assert.equal(ok(boss).go, '/kurucu/'); ok(await as(boss.cookie, '/home'));
  assert.equal((await s.call(s.hubUrl, '/api/panel/plans', { body: { name: 'X', monthly_fee: 0 }, headers: { cookie: boss.cookie } })).status, 403, 'çerezle CSRF olmaz');
  const { company_id: firm } = await one(s.central, 'select company_id from restaurants where id = $1', [s.branchId]);
  const u = ok(await s.panel('/users', { username: 'ofis', name: 'Ofis', company_id: firm, sections: ['summary', 'reports'] }), 201); const office = await enter({ username: 'ofis', password: u.password }); assert.equal(ok(office).go, '/');
  ok(await as(office.cookie, '/summary'));
  for (const [p, b, m] of [['/home'], ['/licenses'], ['/plans'], ['/licenses/check', { code: 'ABCD-EFGH-JKMN' }], [`/branches/${s.branchId}`], [`/branches/${s.branchId}/license`, { plan_id: plans[0].id }, 'PUT'], [`/branches/${s.branchId}/extend`, { days: 30, note: 'x' }], [`/branches/${s.branchId}/notes`, { body: 'x' }], [`/branches/${s.branchId}/keys/sync`, null, 'DELETE'], [`/licenses/${s.branchId}`, null, 'DELETE']]) assert.equal((await as(office.cookie, p, b, m)).status, 403, p);
  const id = ok(await s.panel('/users')).users[0].id; ok(await s.panel(`/users/${id}/password`, {})); assert.equal((await as(office.cookie, '/summary')).status, 401, 'yeni şifre oturumu kapatır');
  await s.call(s.hubUrl, '/api/panel-cikis', { method: 'POST', headers: { cookie: boss.cookie } }); assert.equal((await as(boss.cookie, '/home')).status, 401);
  for (const p of ['/', '/kurucu/']) assert.equal((await fetch(s.hubUrl + p)).status, 200); assert.equal((await fetch(`${s.hubUrl}/api/panel/home`)).status, 401);
});

test('lisans üret: tür, cihaz hakkı, sayımlar', async () => {
  const std = plans.find((p) => p.name === 'Standart'); ok(await s.panel(`/plans/${std.id}`, { name: 'Standart', device_limit: 5, monthly_fee: 100000 }, 'PUT'));
  const { code } = ok(await s.panel(`/branches/${s.branchId}/activation`, { plan_id: std.id, device_limit: 2, trial_days: 30 }), 201);
  let d = ok(await s.panel('/licenses')); let p = d.plans.find((x) => x.id === std.id); assert.deepEqual([p.companies, p.branches, p.rights, p.devices], [1, 1, 2, 1]); assert.equal(d.codes[0].state, 'waiting'); assert.equal(JSON.stringify(d).includes(code), false, 'kod saklanmaz');
  assert.equal((await one(s.central, 'select monthly_fee from restaurants where id = $1', [s.branchId])).monthly_fee, 100000);
  const found = ok(await s.panel('/licenses/check', { code: `merkez.ornek.com/${code.toLowerCase()}` })); assert.equal(found.id, s.branchId); assert.equal((await s.panel('/licenses/check', { code: 'AAAA-AAAA-AAAA' })).status, 404); assert.equal((await s.panel('/licenses/check', { code: 5 })).status, 400);
  ok(await s.panel(`/licenses/${s.branchId}`, null, 'DELETE')); assert.equal((await s.web('/api/activate', { body: { code, api_key: `rp_${'a'.repeat(43)}` } })).status, 404, 'iptal edilen kod çalışmaz');
  assert.equal((await s.panel('/plans', { name: 'standart', monthly_fee: 0 })).status, 409); assert.equal((await s.panel(`/branches/${s.branchId}/license`, { plan_id: std.id, device_limit: 0 }, 'PUT')).status, 400);
  ok(await s.panel(`/plans/${std.id}`, { name: 'Standart', device_limit: 5, monthly_fee: 120000, apply: false }, 'PUT')); assert.equal((await one(s.central, 'select device_limit from restaurants where id = $1', [s.branchId])).device_limit, 2, 'eski müşteri eski şartla sürer');
});

test('kasada cihaz hakkı: yeni cihaz durur, kayıtlı cihaz ve kasa durmaz', async () => {
  await pollInbox(conn()); const a = await tablet(); ok(a); assert.match(a.cookie, /pos_session=.*pos_cihaz=/);
  const full = await tablet(); assert.equal(full.status, 403); assert.match(full.data.error, /Cihaz hakkınız dolu \(2\)/); assert.equal(full.cookie, '');
  ok(await tablet(a.cookie)); ok(await s.as(null, '/login', { user_id: s.ids.sahip, pin: '1111' }));
  let d = ok(await s.api('/devices')); assert.equal(d.limit, 2); assert.equal(d.plan, 'Standart'); assert.deepEqual(d.list.map((x) => x.name), ['Kasa bilgisayarı', 'iPad']); assert.equal((await s.as('garson', '/devices')).status, 403);
  assert.equal((await s.api(`/devices/${d.list[0].id}`, null, 'DELETE')).status, 404, 'kasa kaldırılamaz');
  ok(await s.api(`/devices/${d.list[1].id}`, { name: 'Bahçe tableti' }, 'PUT')); await pollInbox(conn()); const card = ok(await s.panel(`/branches/${s.branchId}`)); assert.deepEqual(card.devices.map((x) => x.name), ['Kasa bilgisayarı', 'Bahçe tableti']);
  assert.equal(ok(await s.panel('/licenses')).companies.find((c) => c.branches).devices, 2);
  ok(await s.api(`/devices/${d.list[1].id}`, null, 'DELETE')); assert.equal((await lan('/tables', null, a.cookie)).status, 401, 'kaldırılan cihazın oturumu kapanır'); ok(await tablet());
  await s.local.query(`update devices set last_seen_at = now() - interval '31 days' where token_hash <> 'ana'`); ok(await tablet());
  await s.panel(`/branches/${s.branchId}/license`, { plan_id: plans.find((p) => p.name === 'Sınırsız').id }, 'PUT'); await pollInbox(conn()); ok(await tablet()); ok(await tablet());
});

test('şube kartı: not, ücretsiz süre, anahtar iptali, takip', async () => {
  ok(await s.panel(`/branches/${s.branchId}/notes`, { body: 'Yazıcı Epson' }), 201); const today = (await one(s.central, 'select (current_date + 7)::text d')).d;
  await s.central.query('update restaurants set paid_until = current_date - 3 where id = $1', [s.branchId]); assert.equal(ok(await s.panel('/home')).ending.length, 1);
  assert.equal(ok(await s.panel(`/branches/${s.branchId}/extend`, { days: 7, note: 'Kurulum gecikti' })).paid_until, today, 'gecikmişse bugünden başlar'); assert.equal((await s.panel(`/branches/${s.branchId}/extend`, { days: 7 })).status, 400);
  ok(await s.panel(`/branches/${s.branchId}/info`, { phone: '0532', address: 'Kadıköy', contact: 'Ali' }, 'PUT'));
  const { key } = ok(await s.panel(`/branches/${s.branchId}/keys/data`, {})); const read = () => s.web('/api/data/sales?day=2026-01-01', { headers: { authorization: `Bearer ${key}` } }); ok(await read()); ok(await s.panel(`/branches/${s.branchId}/keys/data`, null, 'DELETE')); assert.equal((await read()).status, 401);
  const c = ok(await s.panel(`/branches/${s.branchId}`)); assert.equal(c.phone, '0532'); assert.equal(c.notes.length, 2); assert.equal(c.has_data, false); assert.ok(c.log.length); assert.equal(c.payments.length, 0); assert.equal((await s.panel('/branches/00000000-0000-4000-8000-000000000000')).status, 404);
  ok(await s.panel(`/branches/${s.branchId}/keys/sync`, null, 'DELETE')); await assert.rejects(pollInbox(conn()), /401/); assert.equal((await s.api('/tables')).status, 200, 'satış sürer');
  await s.panel('/branches', { name: 'Yeni' }); assert.equal(ok(await s.panel('/home')).setup.at(-1).name, 'Yeni');
});
