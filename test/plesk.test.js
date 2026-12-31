import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPool } from '../src/shared/util.js';
import { adminUrl, dbUrl } from './helpers.js';

const name = `postest_p_${randomBytes(4).toString('hex')}`; const dir = mkdtempSync(join(tmpdir(), 'plesk-')); const sock = join(dir, 's'); let child, admin, log = '';
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
// iisnode gibi: port yerine kanal, başlıklarda https ve istemci adresi.
const call = (path, { method = 'GET', body, headers = {}, host = 'merkez.ornek.com' } = {}) => new Promise((ok, no) => { const r = request({ socketPath: sock, path, method, headers: { host, 'x-iisnode-https': 'on', 'x-forwarded-for': '203.0.113.9', ...headers } }, (res) => { let t = ''; res.on('data', (d) => { t += d; }).on('end', () => ok({ status: res.statusCode, text: t, headers: res.headers })); }); r.on('error', no); r.end(body); });
async function run() { rmSync(sock, { force: true }); child = spawn(process.execPath, ['app.cjs'], { env: { ...process.env, PORT: sock, CEVIKPOS_BAK_OZET: createHash('sha256').update('onizleme-anahtari').digest('hex'), CEVIKPOS_AYAR: join(dir, 'App_Data') } }); child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; }); for (let i = 0; i < 100; i++) { if (await call('/').catch(() => null)) return; await sleep(100); } throw new Error(log); }
const stop = () => new Promise((r) => { child.once('exit', r); child.kill(); });
const post = (o) => call('/', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() });
before(async () => { admin = createPool(adminUrl); await admin.query(`create database ${name}`); await run(); });
after(async () => { await stop(); for (const n of [name, `${name}_deneme`]) await admin.query(`drop database if exists ${n} with (force)`); await admin.end(); rmSync(dir, { recursive: true, force: true }); });

test('önizleme yalnız anahtarla açılır, üç ekran da dolu gelir', async () => {
  assert.match((await call('/bak/yanlis-anahtar')).text, /Kurulum kodu/); assert.equal((await call('/api/panel/me', { headers: { cookie: 'bak=yanlis-anahtar.kurucu' } })).status, 503);
  const open = async (v) => { const r = await call(`/bak/onizleme-anahtari/${v}`); assert.equal(r.status, 302, r.text); assert.match(r.headers['set-cookie'][0], /HttpOnly.*Secure/); return { cookie: r.headers['set-cookie'][0].split(';')[0] }; };
  const pos = await open('kasa'); assert.match((await call('/api/session', { headers: pos })).text, /ÇevikPOS Deneme/);
  const founder = await open('kurucu'); assert.equal(JSON.parse((await call('/api/panel/me', { headers: founder })).text).company, null); const branches = JSON.parse((await call('/api/panel/branches', { headers: founder })).text); assert.equal(branches.length, 3); assert.ok(branches.some((b) => b.last_seen_at));
  const link = new URL(JSON.parse((await call('/api/panel/demo', { headers: founder })).text).link); assert.equal(link.host, 'merkez.ornek.com'); assert.match((await call(link.pathname + link.search, { headers: founder })).headers['set-cookie'][0], /\.kasa;/);
  assert.equal(JSON.parse((await call('/api/panel/me', { headers: await open('firma') })).text).company, 'Örnek Lezzet Grubu');
});

test('kurulum sayfası kodsuz kurmaz, hatayı söyler, sonra merkez açılır', async () => {
  assert.match((await call('/kurucu/')).text, /Kurulum kodu/); assert.equal((await call('/api/panel/me')).status, 503);
  const code = readFileSync(join(dir, 'App_Data', 'kurulum-kodu.txt'), 'utf8'); const good = { code, database_url: dbUrl(name), panel_password: 'cok-gizli-sifre-1' };
  assert.equal((await post({ ...good, code: 'yanlis' })).status, 403); assert.match((await post({ ...good, database_url: 'mysql://x/y' })).text, /postgresql:/); assert.match((await post({ ...good, panel_password: 'kisa' })).text, /12 karakter/);
  const bad = await post({ ...good, database_url: 'postgresql://x:gizlisifre@127.0.0.1:1/y' }); assert.match(bad.text, /Kurulamadı/); assert.ok(!bad.text.includes('gizlisifre')); assert.ok(!existsSync(join(dir, 'App_Data', 'ayar.json')));
  const r = await post(good); assert.equal(r.status, 303, r.text); assert.equal(r.headers.location, '/kurucu/'); assert.match((await call('/kurucu/')).text, /data-alan="kurucu"/); assert.doesNotMatch((await call('/bak/onizleme-anahtari')).text, /önizleme/, 'merkez kurulunca önizleme kapanır'); assert.ok(!existsSync(join(dir, 'App_Data', 'kurulum-kodu.txt')));
  assert.equal((await post(good)).status !== 303, true, 'ikinci kez kurulamaz');
});

test('giriş çerezi güvenli, yeniden başlayınca açılır, deneme kasası merkeze bağlanır', async () => {
  await stop(); await run(); const r = await call('/api/panel-giris', { method: 'POST', headers: { 'content-type': 'application/json', 'x-panel': '1' }, body: JSON.stringify({ username: 'yonetici', password: 'cok-gizli-sifre-1' }) }); assert.equal(r.status, 200, r.text); const set = r.headers['set-cookie'][0]; assert.match(set, /Secure/); const headers = { cookie: set.split(';')[0] };
  const link = new URL(JSON.parse((await call('/api/panel/demo', { headers })).text).link); assert.equal(link.host, 'deneme.ornek.com'); assert.equal((await call('/')).status, 200);
  let d; for (let i = 0; i < 80 && (d = await call('/', { host: link.host })).status === 503; i++) await sleep(100); assert.equal(d.status, 401); const g = await call(link.pathname + link.search, { host: link.host }); assert.equal(g.status, 302);
  assert.match((await call('/api/session', { host: link.host, headers: { cookie: g.headers['set-cookie'][0].split(';')[0] } })).text, /ÇevikPOS Deneme/);
  let b; for (let i = 0; i < 80; i++) { b = JSON.parse((await call('/api/panel/branches', { headers })).text)[0]; if (b.last_seen_at) break; await sleep(100); } assert.equal(b.name, 'ÇevikPOS Deneme'); assert.ok(b.last_seen_at, log);
});
