import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem, one } from './helpers.js';
import { syncOnce } from '../src/local/sync.js';
import { pollInbox } from '../src/local/inbox.js';
import { readCode, newCode } from '../src/shared/aktivasyon.js';
import { licenseState, parseActivation } from '../src/local/lisans.js';

let s; let saved = []; let ready = true;
before(async () => { s = await startSystem({ local: () => ({ license: { link: { ready: () => ready, save: async (x) => { saved.push(x); } } } }) }); });
after(() => s?.stop());
const host = () => s.hubUrl.replace('http://', '');
const newActivation = async (body = {}) => (await s.panel(`/branches/${s.branchId}/activation`, body)).data.code;
const setUntil = (days) => s.local.query(`insert into settings values ('paid_until', to_jsonb((current_date + $1::int)::text)) on conflict (key) do update set value = excluded.value`, [days]);

test('kod okunur, hatalı kod ve adres reddedilir', () => {
  const c = newCode(); assert.match(c, /^([2-9A-HJKMNP-Z]{4}-){2}[2-9A-HJKMNP-Z]{4}$/);
  assert.equal(readCode(c.toLowerCase().replaceAll('-', ' ')), c); assert.equal(readCode('ABCD-EFGH-JK10'), null); assert.equal(readCode(null), null);
  assert.deepEqual(parseActivation(`Merkez.Ornek.com/${c}`), { url: 'https://merkez.ornek.com', code: c });
  assert.deepEqual(parseActivation(c, 'https://m.ornek.com'), { url: 'https://m.ornek.com', code: c });
  assert.throws(() => parseActivation(c, ''), /adresiyle/); assert.throws(() => parseActivation(`http://ornek.com/${c}`), /adresi hatalı/);
});

test('aktivasyon kasayı bağlar, eski anahtar düşer, kod ikinci kez kullanılamaz', async () => {
  assert.equal((await s.api('/license')).data.linked, false);
  assert.equal((await s.as('garson', '/license')).status, 403);
  const old = await newActivation(); const code = await newActivation({ trial_days: 30 });
  assert.match((await s.api('/license/activate', { code: `${host()}/${old}` })).data.error, /geçersiz/, 'yeni kod eskisini düşürür');
  assert.equal((await s.as('mudur', '/license/activate', { code: `${host()}/${code}` })).status, 403);
  const r = await s.api('/license/activate', { code: `${host()}/${code.toLowerCase()}` });
  assert.equal(r.status, 200); assert.equal(r.data.restaurant, 'Çiğ Köfteci'); assert.ok(r.data.paid_until);
  assert.equal(saved.length, 1); const key = saved[0].api_key;
  assert.equal(saved[0].central_url, s.hubUrl);
  await assert.rejects(syncOnce({ db: s.local, url: s.hubUrl, apiKey: s.apiKey }), /401/);
  await syncOnce({ db: s.local, url: s.hubUrl, apiKey: key });
  const l = (await s.api('/license')).data; assert.equal(l.linked, true); assert.equal(l.locked, false);
  const same = await s.call(s.hubUrl, '/api/activate', { body: { code, api_key: key } }); assert.equal(same.status, 200, 'yanıt kaybolduysa aynı kasa yeniden sorabilir');
  assert.equal((await s.call(s.hubUrl, '/api/activate', { body: { code, api_key: `rp_${'a'.repeat(43)}` } })).status, 409);
  const row = await one(s.central, 'select code_hash from activations'); assert.ok(!row.code_hash.includes(code));
  s.apiKey = key;
});

test('süre dolunca satış sürer, ek süreden sonra yalnız menü ve masa kilitlenir', async () => {
  const p = s.products['Çay']; const cat = { name: 'Yeni', course: 1 };
  await setUntil(-10); assert.equal((await s.api('/categories', cat)).status, 201, 'ek sürede açık');
  assert.equal((await s.api('/status')).data.subscription_locked, false); assert.ok((await s.api('/status')).data.subscription_lock_in > 0);
  await setUntil(-20); assert.equal((await s.api('/license')).data.locked, true);
  for (const [path, body, m] of [['/categories', cat], [`/products/${p.id}`, p, 'PUT'], ['/products/', p], ['/price-plans', { value: 10 }], ['/menu/import', { text: 'x' }], ['/dining-tables', { area: 'A', count: 1 }]]) assert.equal((await s.api(path, body, m)).status, 402, path);
  const { data: o } = await s.add(0, 'Çay'); assert.equal((await s.pay(o, o.total)).status, 200);
  assert.equal((await s.api(`/products/${p.id}/sold-out`, { sold_out: false })).status, 200);
  assert.equal((await s.api('/reports/day')).status, 200); assert.equal((await s.api('/settings', (await s.api('/settings')).data, 'PUT')).status, 200);
  await s.central.query(`update restaurants set paid_until = current_date + 30`);
  await pollInbox({ db: s.local, url: s.hubUrl, apiKey: s.apiKey });
  assert.equal((await s.api('/categories', { ...cat, name: 'Yeni 2' })).status, 201, 'ödeme girilince kendiliğinden açılır');
});

test('aktive edilmemiş kasa: adres tanımlı değilse kilitlenmez, tanımlıysa deneme süresi işler', async () => {
  assert.deepEqual(await licenseState(s.local, {}, ''), { linked: false, days: null, locked: false, lock_in: null });
  const a = await licenseState(s.local, {}, 'https://m.ornek.com'); assert.ok(a.days >= 29 && a.days <= 30, String(a.days));
  const old = { query: async () => ({ rows: [{ d: '2020-01-01' }] }) }; // denetim kaydı değiştirilemez, eski kurulum taklit edilir
  assert.equal((await licenseState(old, {}, 'https://m.ornek.com')).locked, true);
});

test('deneme süresi var olan aboneliği değiştirmez; yanlış istekler reddedilir', async () => {
  await s.central.query(`update restaurants set paid_until = '2030-01-01'`);
  const code = await newActivation({ trial_days: 5 });
  assert.equal((await s.api('/license/activate', { code: `${host()}/${code}` })).data.paid_until, '2030-01-01');
  assert.equal((await s.panel(`/branches/${s.branchId}/activation`, { trial_days: 0 })).status, 400);
  assert.equal((await s.api('/license/activate', { code: '127.0.0.1:1/ABCD-EFGH-JKMN' })).status, 502);
  ready = false; assert.equal((await s.api('/license/activate', { code: `${host()}/${code}` })).status, 409); ready = true;
});

test('başka şubeye bağlanan kasa geçmişini de gönderir', async () => {
  const b = (await s.panel('/branches', { name: 'İkinci' })).data;
  await syncOnce({ db: s.local, url: s.hubUrl, apiKey: b.apiKey });
  assert.ok((await one(s.central, 'select count(*)::int n from payments where restaurant_id = $1', [b.id])).n >= 1);
});

test('kod denemesi sınırlanır', async () => {
  let last; for (let i = 0; i < 12; i++) last = await s.call(s.hubUrl, '/api/activate', { body: { code: newCode(), api_key: `rp_${'b'.repeat(43)}` } });
  assert.equal(last.status, 429);
});
