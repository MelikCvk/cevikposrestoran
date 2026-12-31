import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startSystem, one, PANEL } from './helpers.js';
import { pollInbox } from '../src/local/inbox.js';
import { issueMonthly } from '../src/central/satis.js';
import { syncOnce } from '../src/local/sync.js';

let s; const ok = (r, c = 200) => { assert.equal(r.status, c, JSON.stringify(r.data)); return r.data; };
const conn = () => ({ db: s.local, url: s.hubUrl, apiKey: s.apiKey });
// Ağdaki tablet: başka adresten gelir (127.0.0.5 kasa bilgisayarı sayılmaz).
const lan = (path, body, cookie = '', method = body ? 'POST' : 'GET', ua = 'Mozilla/5.0 (iPad; CPU OS 17)') => new Promise((done, fail) => { const u = new URL(`${s.posUrl}/api${path}`);
  const r = http.request({ host: u.hostname, port: u.port, path: u.pathname, method, localAddress: '127.0.0.5', headers: { 'content-type': 'application/json', cookie, 'user-agent': ua } }, (res) => { let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => done({ status: res.statusCode, data: JSON.parse(t), cookie: (res.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ') })); }); r.on('error', fail); r.end(body && JSON.stringify(body)); });
const tablet = (cookie, kind, ua) => lan('/login', { user_id: s.ids.garson, pin: '4444', device_kind: kind }, cookie, 'POST', ua);
const enter = (body, headers = { 'x-panel': '1' }) => s.web('/api/panel-giris', { body, headers });
const as = (cookie, path, body, method) => s.call(s.hubUrl, `/api/panel${path}`, { body, method, headers: { cookie, 'x-panel': '1' } });
before(async () => { s = await startSystem(); await syncOnce(conn()); await pollInbox(conn()); });
after(() => s?.stop());

test('kurucu ve firma ayrı panele girer; oturum çıkışta ve şifre değişince düşer', async () => {
  assert.equal((await enter({ username: 'a', password: PANEL }, {})).status, 403, 'özel başlık şart'); assert.equal((await enter({ username: 'a', password: 'yanlis' })).status, 403);
  const boss = await enter({ username: 'yonetici', password: PANEL }); assert.equal(ok(boss).go, '/kurucu/'); ok(await as(boss.cookie, '/home'));
  assert.equal((await s.call(s.hubUrl, '/api/panel/prices', { method: 'PUT', body: { main: 1 }, headers: { cookie: boss.cookie } })).status, 403, 'çerezle CSRF olmaz');
  const { company_id: firm } = await one(s.central, 'select company_id from restaurants where id = $1', [s.branchId]);
  const u = ok(await s.panel('/users', { username: 'ofis', name: 'Ofis', company_id: firm, sections: ['summary', 'reports'] }), 201); const office = await enter({ username: 'ofis', password: u.password }); assert.equal(ok(office).go, '/');
  ok(await as(office.cookie, '/summary'));
  for (const [p, b, m] of [['/home'], ['/licenses'], ['/prices'], ['/invoices'], ['/licenses/check', { code: 'ABCD-EFGH-JKMN' }], [`/branches/${s.branchId}`], [`/branches/${s.branchId}/sale`, {}, 'PUT'], ['/prices', { main: 1 }, 'PUT'], [`/branches/${s.branchId}/extend`, { days: 30, note: 'x' }], [`/branches/${s.branchId}/notes`, { body: 'x' }], [`/branches/${s.branchId}/keys/sync`, null, 'DELETE'], [`/licenses/${s.branchId}`, null, 'DELETE']]) assert.equal((await as(office.cookie, p, b, m)).status, 403, p);
  const id = ok(await s.panel('/users')).users[0].id; ok(await s.panel(`/users/${id}/password`, {})); assert.equal((await as(office.cookie, '/summary')).status, 401, 'yeni şifre oturumu kapatır');
  await s.call(s.hubUrl, '/api/panel-cikis', { method: 'POST', headers: { cookie: boss.cookie } }); assert.equal((await as(boss.cookie, '/home')).status, 401);
  for (const p of ['/', '/kurucu/']) assert.equal((await fetch(s.hubUrl + p)).status, 200); assert.equal((await fetch(`${s.hubUrl}/api/panel/home`)).status, 401);
});

const sale = (devices, modules = [], extra = {}) => s.panel(`/branches/${s.branchId}/sale`, { devices, modules, ...extra }, 'PUT');
const month = (n) => s.central.query("select to_char(date_trunc('month', (now() at time zone 'Europe/Istanbul')) + make_interval(months => $1), 'YYYY-MM') m", [n]).then((r) => r.rows[0].m);
const setting = async (k) => (await s.local.query('select value from settings where key = $1', [k])).rows[0]?.value;
const PC = 'Mozilla/5.0 (Windows NT 10.0)';

test('fiyat yazılmadan satılmaz; cihaz bir kez, yalnız eklenen kadar faturalanır', async () => {
  assert.equal((await sale({ till: 1 })).status, 409, 'fiyat yok'); await pollInbox(conn()); assert.equal(await setting('device_rights'), null); assert.equal(await setting('modules'), null, 'satış yoksa her şey açık');
  ok(await s.panel('/prices', { main: 1000000, till: 400000, mobile: 200000, kitchen: 200000, qr: 30000, stock: 50000, invoice: 20000 }, 'PUT')); assert.equal((await s.panel('/prices', { yok: 5 }, 'PUT')).status, 400); assert.equal((await s.panel('/prices', { main: -1 }, 'PUT')).status, 400);
  const { code } = ok(await s.panel(`/branches/${s.branchId}/activation`, { trial_days: 30, sale: { devices: { mobile: 1, kitchen: 1 }, modules: ['qr', 'stock', 'invoice'], discount: 100000, bill_from: await month(1) } }), 201);
  let inv = ok(await s.panel('/invoices')); assert.equal(inv.list.length, 1); assert.deepEqual([inv.list[0].kind, inv.list[0].net, inv.list[0].vat, inv.list[0].total], ['license', 1300000, 260000, 1560000]); assert.deepEqual([inv.open, inv.late, inv.monthly], [1560000, 0, 100000]);
  let d = ok(await s.panel('/licenses')); assert.deepEqual(d.total.devices, { main: { rights: 1, used: 1 }, till: { rights: 0, used: 0 }, mobile: { rights: 1, used: 0 }, kitchen: { rights: 1, used: 0 } }); assert.equal(d.modules.length, 3); assert.equal(d.codes[0].trial_days, 30); assert.equal(JSON.stringify(d).includes(code), false, 'kod saklanmaz');
  const found = ok(await s.panel('/licenses/check', { code: `merkez.ornek.com/${code.toLowerCase()}` })); assert.equal(found.id, s.branchId); assert.equal((await s.panel('/licenses/check', { code: 'AAAA-AAAA-AAAA' })).status, 404); assert.equal((await s.panel('/licenses/check', { code: 5 })).status, 400);
  await s.central.query('update restaurants set paid_until = current_date + 20 where id = $1', [s.branchId]); ok(await s.panel(`/invoices/${inv.list[0].id}/pay`, { note: 'Havale' })); assert.equal((await s.panel(`/invoices/${inv.list[0].id}/pay`, {})).status, 409, 'iki kez ödenmez');
  assert.equal((await one(s.central, 'select paid_until from restaurants where id = $1', [s.branchId])).paid_until, null, 'lisans ödenince süre sınırı kalkar'); assert.equal(ok(await s.panel('/licenses')).codes[0].trial_days, null); assert.equal((await s.panel(`/branches/${s.branchId}/extend`, { days: 5, note: 'x' })).status, 409);
  ok(await s.panel('/prices', { mobile: 250000, qr: 99000 }, 'PUT')); assert.equal(ok(await sale({ mobile: 2, kitchen: 1 }, ['qr', 'stock', 'invoice'])).invoice.total, 300000, 'yalnız eklenen, yeni fiyatla'); assert.equal(ok(await s.panel('/invoices')).monthly, 100000, 'eski modül eski fiyatla');
  assert.equal(ok(await sale({ mobile: 1, kitchen: 1 }, ['qr', 'stock', 'invoice'])).invoice, null, 'azaltınca fatura çıkmaz'); assert.equal((await sale({ till: 1.5 })).status, 400); assert.equal((await sale({ till: 1, mobile: 1, kitchen: 1 }, [], { discount: 400001 })).status, 400); assert.equal((await sale({}, ['main'])).status, 400);
  ok(await s.panel(`/licenses/${s.branchId}`, null, 'DELETE')); assert.equal((await s.web('/api/activate', { body: { code, api_key: `rp_${'a'.repeat(43)}` } })).status, 404, 'iptal edilen kod çalışmaz');
});

test('aylık fatura: ayda bir çıkar, gecikince yalnız modüller kapanır, ödenince açılır', async () => {
  const next = `${await month(1)}-01`; assert.equal(await issueMonthly(s.central), 0, 'ilk fatura gelecek ay'); assert.equal(await issueMonthly(s.central, next), 1); assert.equal(await issueMonthly(s.central, next), 0, 'aynı ay iki kez kesilmez');
  const m = ok(await s.panel('/invoices')).list.find((i) => i.kind === 'monthly'); assert.deepEqual([m.period, m.net, m.total, m.lines.length], [next, 100000, 120000, 3]);
  const slug = (await one(s.central, 'select slug from restaurants where id = $1', [s.branchId])).slug; const menu = () => s.web(`/api/public/${slug}/menu`); await pollInbox(conn()); ok(await menu()); ok(await s.api('/ingredients', { name: 'Un', unit: 'g' }), 201);
  await s.central.query('update invoices set due_date = current_date - 10 where id = $1', [m.id]); await pollInbox(conn()); assert.deepEqual(await setting('modules'), ['invoice', 'qr', 'stock'], '15 güne kadar açık'); assert.equal(ok(await s.panel('/home')).late.length, 1); assert.equal(ok(await s.api('/status')).license_due.days_left < 0, true);
  await s.central.query('update invoices set due_date = current_date - 20 where id = $1', [m.id]); await pollInbox(conn()); assert.deepEqual(await setting('modules'), ['invoice']); assert.equal((await menu()).status, 404);
  assert.equal((await s.api('/ingredients', { name: 'Şeker', unit: 'g' })).status, 402); ok(await s.api('/stock')); const o = ok(await s.add(0, 'Lahmacun'), 201); assert.ok((await s.pay(o, o.total)).status < 300, 'satış sürer');
  ok(await s.panel(`/invoices/${m.id}`, { invoice_no: 'CEV2027000000001' }, 'PUT')); ok(await s.panel(`/invoices/${m.id}/pay`, { note: 'Kart' })); await pollInbox(conn()); ok(await menu()); ok(await s.api('/ingredients', { name: 'Şeker', unit: 'g' }), 201);
  assert.equal((await s.panel(`/invoices/${m.id}/cancel`, {})).status, 409, 'ödenmiş fatura iptal edilmez'); ok(await s.panel(`/invoices/${m.id}/unpay`, {})); ok(await s.panel(`/invoices/${m.id}/cancel`, {})); assert.equal(await issueMonthly(s.central, next), 0, 'iptal edilen ay yeniden kesilmez');
  ok(await sale({ mobile: 1, kitchen: 1 }, ['qr'])); await pollInbox(conn()); assert.equal((await s.api('/ingredients', { name: 'Tuz', unit: 'g' })).status, 402, 'alınmayan modül kapalı');
});

test('kasada cihaz lisansı: tür sorulur, dolu türe girilmez, kayıtlı cihaz ve kasa durmaz', async () => {
  await pollInbox(conn()); const ask = await tablet(); assert.equal(ask.status, 409); assert.deepEqual(ask.data.device_choices.map((x) => [x.kind, x.free]), [['till', 0], ['mobile', 1], ['kitchen', 1]]); assert.equal(ask.cookie, '');
  assert.deepEqual((await tablet('', null, PC)).data.device_choices.map((x) => x.kind), ['till', 'kitchen'], 'bilgisayar garson terminali olamaz'); assert.equal((await tablet('', 'mobile', PC)).status, 409); assert.equal((await tablet('', 'till')).status, 409, 'ek kasa satılmamış');
  const a = await tablet('', 'mobile'); ok(a); assert.equal((await tablet('', 'mobile')).status, 409, 'dolu'); ok(await tablet(a.cookie)); ok(await s.as(null, '/login', { user_id: s.ids.sahip, pin: '1111' }));
  const k = await tablet('', 'kitchen'); assert.equal(ok(k).user.device_kind, 'kitchen'); assert.equal((await lan('/kitchen', null, k.cookie)).status, 200); assert.ok((await lan('/clock', {}, k.cookie)).status < 300, 'mesai başlatılır'); for (const p of ['/tables', '/license/devices']) assert.equal((await lan(p, null, k.cookie)).status, 403, 'mutfak lisansı satış yapamaz');
  assert.match((await tablet('', 'mobile')).data.error, /boş lisans yok/);
  const d = ok(await s.api('/license/devices')); assert.deepEqual(d.list.map((x) => x.kind), ['main', 'kitchen', 'mobile']); assert.deepEqual(d.rights, { till: 0, mobile: 1, kitchen: 1 }); assert.equal((await s.as('garson', '/license/devices')).status, 403); assert.ok(Array.isArray(ok(await s.api('/devices')).addresses), 'tablet adresleri ekranı çalışır');
  assert.equal((await s.api(`/license/devices/${d.list[0].id}`, null, 'DELETE')).status, 404, 'kasa kaldırılamaz'); const mob = d.list[2]; ok(await s.api(`/license/devices/${mob.id}`, { name: 'Bahçe tableti' }, 'PUT')); await pollInbox(conn());
  assert.ok(ok(await s.panel(`/branches/${s.branchId}`)).devices.some((x) => x.name === 'Bahçe tableti' && x.kind === 'mobile')); assert.deepEqual(ok(await s.panel('/licenses')).total.devices.mobile, { rights: 1, used: 1 });
  ok(await s.api(`/license/devices/${mob.id}`, null, 'DELETE')); assert.equal((await lan('/tables', null, a.cookie)).status, 401, 'kaldırılan cihazın oturumu kapanır'); ok(await tablet('', 'mobile'));
  await s.local.query(`update devices set last_seen_at = now() - interval '31 days' where kind = 'mobile'`); ok(await tablet('', 'mobile'));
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
