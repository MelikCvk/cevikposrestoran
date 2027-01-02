// Satış kolaylıkları: kiosk önerisi, bekleme videosu, saatli menü ekranı ve tezgâh satışı ayarı.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startSystem } from './helpers.js';
import { activeMenu } from '../src/local/ekran.js';
import { syncOnce } from '../src/local/sync.js';
import { pollInbox } from '../src/local/inbox.js';

let s; let cats; const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data).slice(0, 300)); return r.data; };
before(async () => { s = await startSystem(); cats = ok(await s.api('/menu')).categories.map((c) => c.id); }); after(() => s?.stop());

test('öneri kategorileri kioska ve merkezdeki menüye gider', async () => {
  ok(await s.api('/settings', { kiosk_enabled: true, suggest_category_ids: [cats[0]], counter_start: true }, 'PUT')); const k = ok(await s.call(s.posUrl, '/api/public/menu', {})); assert.deepEqual(k.suggest, [cats[0]]); assert.equal(k.video, null);
  const T = { db: s.local, url: s.hubUrl, apiKey: s.apiKey }; await syncOnce(T); await pollInbox(T); const { slug } = (await s.central.query('select slug from restaurants')).rows[0]; assert.deepEqual(ok(await s.web(`/api/public/${slug}/menu`)).suggest, [cats[0]]); assert.equal((await s.api('/settings', { suggest_category_ids: ['x'] }, 'PUT')).status, 400);
});

test('video yalnız sahip tarafından ve gerçek video dosyasıyla yüklenir', async () => {
  const send = (cookie, body) => fetch(`${s.posUrl}/api/kiosk-video`, { method: 'PUT', headers: { cookie, 'content-type': 'video/mp4', origin: s.posUrl }, body }); const login = async (id, pin) => (await fetch(`${s.posUrl}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user_id: id, pin }) })).headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const users = ok(await s.call(s.posUrl, '/api/session', {})).users; const boss = await login(users.find((u) => u.name === 'Sahip').id, '1111'); const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42'), Buffer.alloc(200_000)]);
  assert.equal((await send('', mp4)).status, 401); assert.equal((await send(boss, Buffer.from('<html>merhaba dünya</html>'))).status, 400);
  try { assert.equal((await send(boss, mp4)).status, 200); const v = await fetch(`${s.posUrl}/api/public/kiosk-video`); assert.equal(v.headers.get('content-type'), 'video/mp4'); assert.equal((await v.arrayBuffer()).byteLength, mp4.length); } finally { ok(await s.api('/kiosk-video', undefined, 'DELETE')); }
  assert.equal((await fetch(`${s.posUrl}/api/public/kiosk-video`)).status, 404);
});

test('menü ekranı saate göre kategori gösterir; gece yarısını geçen takvim de çalışır', async () => {
  const m = (x) => ({ name: 'K', screen: 1, days: [1], start: '08:00', end: '12:00', category_ids: ['a'], ...x }); const at = (t) => new Date(`${t}+03:00`); // 4 Ocak 2027 pazartesi
  assert.deepEqual([...activeMenu([m()], 1, at('2027-01-04T08:00'))], ['a']); for (const t of ['2027-01-04T12:00', '2027-01-05T09:00']) assert.equal(activeMenu([m()], 1, at(t)), null); assert.equal(activeMenu([m()], 2, at('2027-01-04T09:00')), null);
  const night = [m({ start: '22:00', end: '02:00' })]; assert.ok(activeMenu(night, 1, at('2027-01-05T01:00'))); assert.equal(activeMenu(night, 1, at('2027-01-04T01:00')), null); assert.deepEqual([...activeMenu([m(), m({ category_ids: ['b'] })], 1, at('2027-01-04T09:00'))], ['a', 'b']);
  const all = { name: 'Hep', screen: 2, days: [1, 2, 3, 4, 5, 6, 7], start: '00:00', end: '23:59', category_ids: [cats[0]] }; ok(await s.api('/settings', { display_enabled: true, display_menus: [all] }, 'PUT')); const count = async (e) => ok(await s.call(s.posUrl, `/api/display/menu?e=${e}`, {})).categories.length; assert.equal(await count(2), 1); assert.equal(await count(1), cats.length);
  for (const x of [{ days: [] }, { days: [8] }, { start: '9' }, { category_ids: [] }, { screen: 7 }]) assert.equal((await s.api('/settings', { display_menus: [{ ...all, ...x }] }, 'PUT')).status, 400);
});
