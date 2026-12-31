// Kurulu kasayı uçtan uca dener: node windows/deneme.mjs <veri klasörü>
// Linux'ta başlatıcıyı kendisi çalıştırır, Windows'ta zamanlanmış görevi kullanır.
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { setTimeout as sleep } from 'node:timers/promises';
import { createPool } from '../src/shared/util.js';
import { migrate, CENTRAL_MIGRATIONS } from '../src/shared/migrate.js';
import { createCentralApp, addRestaurant } from '../src/central/app.js';
import { signRelease, sha256 } from '../src/shared/release.js';
import { buildPackage } from '../src/shared/package.js';

const [data, home] = process.argv.slice(2);
const win = process.platform === 'win32' && !home; // kurulum klasörü verilirse başlatıcı doğrudan çalıştırılır
const configFile = join(data, 'ayar.json');
const readConfig = () => JSON.parse(readFileSync(configFile, 'utf8').replace(/^\ufeff/, ''));
let config = readConfig();
const base = `http://127.0.0.1:${config.port}`;
const step = (t) => console.log(`${new Date().toISOString().slice(11, 19)} ${t}`);
async function until(what, fn, seconds = 90) {
  for (let i = 0; i < seconds * 2; i++) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; await sleep(500); }
  throw new Error(`Zaman aşımı: ${what}`);
}
// DENEME_BASLAT: başlatıcıyı açan başka bir komut (ör. Wine içinde).
const boot = () => { if (process.env.DENEME_BASLAT) spawn(process.env.DENEME_BASLAT, { shell: true, stdio: 'ignore', detached: true }).unref(); else if (win) execFileSync('schtasks', ['/run', '/tn', 'CevikPOS']); else spawn(process.execPath, [join(home, 'baslatici', 'baslatici.mjs'), data], { stdio: 'inherit' }); };
const halt = async () => { writeFileSync(join(data, 'istek', 'kapat.json'), '{}'); await until('kapanma', () => existsSync(join(data, 'kapandi'))); await sleep(1500); };
const version = () => fetch(`${base}/healthz`).then((r) => r.json()).then((h) => h.version, () => null);
let cookie = '';
async function api(path, body) {
  const r = await fetch(`${base}/api${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', cookie }, body: body && JSON.stringify(body) });
  cookie = r.headers.get('set-cookie')?.split(';')[0] ?? cookie;
  const d = await r.json();
  if (!r.ok) throw new Error(`${path}: ${d.error}`);
  return d;
}
const login = async () => { const { users } = await api('/session'); await api('/login', { user_id: (users ?? [])[0].id, pin: '1234' }); await api('/office', { user_id: (users ?? [])[0].id, pin: '1234' }); };

if (!win) boot();
try {
  const v0 = await until('ilk açılış', version, 180);
  step(`Kasa açıldı, sürüm ${v0}`);
  await api('/setup', { restaurant_name: 'Deneme', name: 'Sahip', pin: '1234' });
  const cat = await api('/categories', { name: 'Yemek', sort: 1 });
  const product = await api('/products', { category_id: cat.id, name: 'İşkembe Çorbası', price: 15000, vat_rate: 10 });
  await api('/dining-tables', { area: 'Salon', count: 2 });
  await api('/cash/open', { amount: 0 });
  const table = (await api('/tables')).tables[0];
  const sell = async () => { const o = await api(`/tables/${table.id}/items`, { product_id: product.id }); return api(`/orders/${o.id}/payments`, { id: randomUUID(), amount: 15000, method: 'cash' }); };
  await sell();
  const revenue = async () => (await api('/reports/range')).revenue;
  assert.equal(await revenue(), 15000);
  step('Satış yapıldı');

  const pg = `postgres://cevikpos:${config.db_password}@127.0.0.1:${config.db_port}`;
  const admin = createPool(`${pg}/postgres`);
  await admin.query('create database merkez_deneme');
  const central = createPool(`${pg}/merkez_deneme`);
  await migrate(central, CENTRAL_MIGRATIONS);
  const { id } = await addRestaurant(central, 'Deneme');
  let hub = await new Promise((r) => { const s = createCentralApp(central, { panelPassword: 'deneme-sifresi' }).listen(0, '127.0.0.1', () => r(s)); });
  const hubUrl = `http://127.0.0.1:${hub.address().port}`;
  const panel = (path, opt) => fetch(`${hubUrl}/api/panel${path}`, { ...opt, headers: { authorization: `Basic ${Buffer.from('a:deneme-sifresi').toString('base64')}`, 'x-panel': '1', ...opt?.headers } });
  config = { ...config, sync_sec: 5 };
  // Merkez bağlantıları kapanışı geciktirmesin diye havuzlar boşaltılır; pg yeniden bağlanır.
  await halt(); writeFileSync(configFile, JSON.stringify(config)); boot();
  await until('yeniden açılış', version, 120);
  // Kasa çalışırken aktivasyon koduyla bağlanır; başlatıcı ayarı yazar ve aktarımı başlatır.
  const { code } = await (await panel(`/branches/${id}/activation`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } })).json();
  await login();
  assert.equal((await api('/license/activate', { code: `127.0.0.1:${hub.address().port}/${code}` })).restaurant, 'Deneme');
  await until('bağlantı ayara yazıldı', () => readConfig().central_url === hubUrl);
  await until('veri aktarımı', async () => (await central.query('select 1 from payments where restaurant_id = $1', [id])).rowCount === 1);
  step('Aktivasyon koduyla bağlandı, satış merkeze ulaştı');

  const keys = generateKeyPairSync('ed25519');
  const original = JSON.parse(gunzipSync(await buildPackage(join(home ?? join(process.env.ProgramFiles, 'CevikPOS'), 'app'))));
  const b64 = (x) => Buffer.from(x).toString('base64');
  const publish = async (ver, extra) => {
    const files = { ...original.files, ...extra };
    files['package.json'] = b64(JSON.stringify({ ...JSON.parse(Buffer.from(files['package.json'], 'base64')), version: ver }));
    const pack = gzipSync(JSON.stringify({ files }));
    const r = await panel('/releases', { method: 'POST', body: pack, headers: { 'content-type': 'application/octet-stream', 'x-version': ver, 'x-signature': signRelease(keys.privateKey, ver, sha256(pack)), 'x-public-key': b64(keys.publicKey.export({ type: 'spki', format: 'pem' })) } });
    assert.equal(r.status, 201);
    await panel(`/releases/${ver}`, { method: 'PUT', body: JSON.stringify({ stage: 'all' }), headers: { 'content-type': 'application/json' } });
  };
  const reboot = async () => { await halt(); boot(); await until('açılış', version, 120); await login(); };
  await publish('99.0.0', { 'src/local/migrations/900_deneme.sql': b64('create table deneme_yeni (id int);') });
  await login();
  await reboot();
  await until('güncelleme hazır', async () => (await api('/system')).update?.version === '99.0.0');
  assert.equal(await version(), v0, 'kasa açıkken kendiliğinden kurulmaz');
  await api('/system/update', {});
  await until('güncelleme', async () => (await version()) === '99.0.0');
  await login();
  assert.equal(await revenue(), 15000);
  step('Güncelleme kuruldu, veri yerinde');

  await sell();
  await publish('99.0.1', { 'src/local/migrations/901_bozuk.sql': b64('delete from payments; delete from audit_log where false; create table bozuk (id int);'), 'src/local/app.js': b64('export function createLocalApp(db) { return { listen: async () => { throw new Error(`bozuk surum, kalan odeme ${(await db.query("select count(*) n from payments")).rows[0].n}`); } }; }') });
  await reboot();
  await until('bozuk sürüm hazır', async () => (await api('/system')).update?.version === '99.0.1');
  await api('/system/update', {});
  await until('geri dönüş', () => JSON.parse(readFileSync(join(data, 'durum.json'), 'utf8')).failed?.version === '99.0.1', 150);
  assert.match(JSON.parse(readFileSync(join(data, 'durum.json'), 'utf8')).failed.error, /kalan odeme 0/, 'bozuk sürüm veriyi gerçekten silmiş olmalı');
  await until('eski sürüm', async () => (await version()) === '99.0.0');
  await login();
  assert.equal(await revenue(), 30000, 'bozuk sürüm veriyi silse de geri gelir');
  await until('hata merkeze bildirildi', async () => (await central.query('select update_error from restaurants')).rows[0].update_error?.includes('99.0.1'));
  step('Bozuk sürüm geri alındı, veri yerinde');

  await api('/system/backup', {});
  const file = (await api('/system')).backups[0].file;
  await sell();
  assert.equal(await revenue(), 45000);
  await api('/system/restore', { file });
  await until('yedeğe dönüş', async () => { await login(); return (await revenue()) === 30000; }, 120);
  step('Yedeğe dönüldü');
  await until('geri dönüş sonrası aktarım', async () => { const s = await api('/status'); return s.pending === 0 && s.last_success_at; }, 120);
  await sell();
  await until('yeni satış merkeze ulaştı', async () => (await central.query(`select count(*)::int n from orders where status = 'paid'`)).rows[0].n >= 3, 120);
  step('Yedekten sonra aktarım sürüyor');
  hub.close(); hub.closeAllConnections(); hub = null;
  await central.end(); await admin.end();
  await halt();
  step('TÜM ADIMLAR GEÇTİ');
  process.exit(0);
} catch (e) {
  console.error(e);
  try { console.error(readFileSync(join(data, 'gunluk', 'cevikpos.log'), 'utf8').slice(-6000)); } catch { /* yok */ }
  if (!win) writeFileSync(join(data, 'istek', 'kapat.json'), '{}');
  await sleep(4000);
  process.exit(1);
}
