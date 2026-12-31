import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createPool } from '../src/shared/util.js';
import { addRestaurant } from '../src/central/app.js';
import { ensureDemoBranch } from '../src/central/deneme.js';
import { createDemoApp, prepareDemo, PEOPLE } from '../src/deneme/server.js';
import { demoApiKey, makeTicket, validTicket } from '../src/shared/bilet.js';
import { syncOnce } from '../src/local/sync.js';
import { startSystem, adminUrl, dbUrl, one } from './helpers.js';

const secret = randomBytes(24).toString('hex'); const name = `postest_d_${randomBytes(4).toString('hex')}`; let s, db, srv, url, admin;
before(async () => {
  s = await startSystem({ central: () => ({ demo: { url: 'https://ornek:8443', secret } }) }); admin = createPool(adminUrl); await admin.query(`create database ${name}`); db = createPool(dbUrl(name)); await prepareDemo(db); await prepareDemo(db);
  srv = await new Promise((r) => { const x = createDemoApp(db, { secret }).listen(0, '127.0.0.1', () => r(x)); }); url = `http://127.0.0.1:${srv.address().port}`;
});
after(async () => { srv?.close(); srv?.closeAllConnections(); await db?.end(); await admin?.query(`drop database if exists ${name} with (force)`); await admin?.end(); await s?.stop(); });
const get = (p, o = {}) => fetch(url + p, { redirect: 'manual', ...o });

test('bilet: süresi dolan, değiştirilen ve başka işe verilen geçmez', () => {
  const t = makeTicket(secret, 'giris', 1000); assert.ok(validTicket(secret, 'giris', t)); assert.ok(!validTicket(secret, 'oturum', t)); assert.ok(!validTicket('x'.repeat(48), 'giris', t)); assert.ok(!validTicket(secret, 'giris', makeTicket(secret, 'giris', -1)));
  assert.ok(!validTicket(secret, 'giris', t.replace(/^\d/, '9'))); for (const bad of [undefined, '', '.', '1.2', ['a'], t.split('.')[0]]) assert.ok(!validTicket(secret, 'giris', bad));
});

test('deneme kasası yalnız kurucu biletiyle açılır, satış merkeze ayrı şube olarak gider', async () => {
  for (const p of ['/', '/api/session', '/marka/marka.css', '/giris?b=1.x', '/kiosk/']) assert.equal((await get(p)).status, 401, p);
  assert.equal((await s.web('/api/panel/demo')).status, 401); const link = new URL((await s.panel('/demo')).data.link); assert.equal(link.host, 'ornek:8443');
  const r = await get(link.pathname + link.search); assert.equal(r.status, 302); const set = r.headers.get('set-cookie'); assert.match(set, /HttpOnly; Secure/); let cookie = set.split(';')[0];
  const api = async (p, body) => { const x = await get(`/api${p}`, { method: body ? 'POST' : 'GET', headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }); const c = x.headers.getSetCookie().map((v) => v.split(';')[0]); if (c.length) cookie = [cookie, ...c].join('; '); return { status: x.status, data: await x.json() }; };
  const { users, restaurant_name: rn } = (await api('/session')).data; assert.equal(rn, 'ÇevikPOS Deneme'); assert.deepEqual(users.map((u) => u.name).sort(), PEOPLE.map((p) => p[0]).sort());
  assert.equal((await api('/login', { user_id: users.find((u) => u.name === 'Sahip').id, pin: '1234' })).status, 200); assert.equal((await api('/cash/open', { amount: 0 })).status < 300, true);
  const t = (await api('/tables')).data.tables[0]; const p = (await api('/menu')).data.products[0]; const o = (await api(`/tables/${t.id}/items`, { product_id: p.id })).data; assert.equal((await api(`/orders/${o.id}/payments`, { id: crypto.randomUUID(), amount: o.total, method: 'cash' })).status < 300, true);
  await ensureDemoBranch(s.central, secret, addRestaurant); await ensureDemoBranch(s.central, secret, addRestaurant); await syncOnce({ db, url: s.hubUrl, apiKey: demoApiKey(secret) });
  const rows = (await s.panel('/summary')).data.restaurants.filter((x) => x.name === 'ÇevikPOS Deneme'); assert.equal(rows.length, 1); assert.equal(rows[0].total, o.total);
});

test('Windows kurulumu: yükle, indir, bağlantı değiştir, son üçü kalır', async () => {
  const auth = `Basic ${Buffer.from('a:test-panel-sifresi').toString('base64')}`; const put = (file, body) => fetch(`${s.hubUrl}/api/panel/installers`, { method: 'POST', headers: { 'x-panel': '1', authorization: auth, 'content-type': 'application/octet-stream', 'x-file-name': file }, body });
  const big = Buffer.concat([Buffer.from('MZ'), randomBytes(9_000_000)]); assert.equal((await put('virus.exe', big)).status, 400); assert.equal((await put('CevikPOS-Kurulum-0.9.0.exe', Buffer.from('merhaba'))).status, 400); assert.equal((await put('CevikPOS-Kurulum-0.9.0.zip', big)).status, 400);
  assert.equal((await fetch(`${s.hubUrl}/api/panel/installers`, { method: 'POST', body: big })).status, 401); assert.equal((await s.panel('/installers')).data.path, null);
  for (const v of ['0.8.0', '0.9.0', '0.10.0', '0.10.1']) assert.equal((await put(`CevikPOS-Kurulum-${v}.exe`, big)).status, 201);
  const d = (await s.panel('/installers')).data; assert.deepEqual(d.list.map((x) => x.version), ['0.10.1', '0.10.0', '0.9.0']);
  const f = await fetch(s.hubUrl + d.path); assert.equal(f.status, 200); assert.match(f.headers.get('content-disposition'), /CevikPOS-Kurulum-0\.10\.1\.exe/); assert.ok(Buffer.from(await f.arrayBuffer()).equals(big));
  const next = (await s.panel('/installers/link', {})).data.path; assert.notEqual(next, d.path); assert.equal((await fetch(s.hubUrl + d.path)).status, 404); assert.equal((await fetch(s.hubUrl + next, { method: 'HEAD' })).status, 200);
  assert.equal((await one(s.central, 'select count(*)::int n from installers')).n, 3);
});
