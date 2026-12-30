import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, readFile, writeFile, rm, readdir, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { startSystem, one, adminUrl, dbUrl, PANEL } from './helpers.js';
import { createPool } from '../src/shared/util.js';
import { LOCAL_MIGRATIONS } from '../src/shared/migrate.js';
import { createBackup, restoreBackup, dailyBackup, listBackups } from '../src/shared/backup.js';
import { signRelease, sha256 } from '../src/shared/release.js';
import { extractPackage } from '../src/shared/package.js';
import { updateOnce, download } from '../src/local/updater.js';

let s; let dir;
before(async () => { s = await startSystem(); dir = await mkdtemp(join(tmpdir(), 'yedek-')); });
after(async () => { await s?.stop(); await rm(dir, { recursive: true, force: true }); });

test('yedek alınır, geri yüklenir ve kayıtlar birebir aynıdır', async () => {
  const { data: o } = await s.add(0, 'Adana Kebap', { note: 'İçine "çift\ttırnak"\nsatır' });
  await s.pay(o, 38000);
  await s.add(1, 'Çay');
  const file = await createBackup(s.local, { dir });
  const target = `${s.names[0]}_x`;
  const admin = createPool(adminUrl);
  let copy;
  try {
    await restoreBackup({ url: dbUrl(target), file, migrationsDir: LOCAL_MIGRATIONS });
    copy = createPool(dbUrl(target));
    const tables = (await s.local.query(`select tablename t from pg_tables where schemaname = 'public' and tablename not in ('sessions', 'print_jobs', 'schema_migrations')`)).rows;
    assert.ok(tables.length > 20);
    for (const { t } of tables) {
      const sql = `select md5(coalesce(string_agg(x::text, '|' order by x::text), '')) h from "${t}" x`;
      assert.equal((await one(copy, sql)).h, (await one(s.local, sql)).h, t);
    }
    const next = `select last_value::text v from pg_sequences where schemaname = 'public' and sequencename = 'outbox_seq_seq'`;
    assert.equal((await one(copy, next))?.v, (await one(s.local, next))?.v);
    const before1 = (await one(copy, 'select count(*)::int n from outbox')).n;
    await copy.query(`update dining_tables set name = name || 'x' where id = $1`, [s.tables[0].id]);
    assert.equal((await one(copy, 'select count(*)::int n from outbox')).n, before1 + 1, 'geri yüklenen kasa merkeze göndermeyi sürdürür');

    // Bozuk ve yabancı dosya mevcut veritabanına dokunmaz
    const raw = await readFile(file);
    const bad = join(dir, 'bozuk'); await writeFile(bad, raw.subarray(0, raw.length - 200));
    await assert.rejects(restoreBackup({ url: dbUrl(target), file: bad, migrationsDir: LOCAL_MIGRATIONS }), /eksik|bozuk|unexpected/i);
    const alien = join(dir, 'yabanci'); await writeFile(alien, gzipSync('merhaba\n'));
    await assert.rejects(restoreBackup({ url: dbUrl(target), file: alien, migrationsDir: LOCAL_MIGRATIONS }), /yedeği değil/);
    assert.ok((await one(copy, 'select count(*)::int n from orders')).n > 0);
    await copy.end(); copy = null;
    const { old } = await restoreBackup({ url: dbUrl(target), file, migrationsDir: LOCAL_MIGRATIONS });
    assert.equal((await admin.query('select 1 from pg_database where datname = $1', [old])).rowCount, 1, 'önceki veritabanı saklanır');
  } finally {
    await copy?.end();
    for (const r of (await admin.query('select datname from pg_database where datname like $1', [`${target}%`])).rows) await admin.query(`drop database "${r.datname}" with (force)`);
    await admin.end();
  }
});

test('günlük yedek: tekrar almaz, kasa kapanınca alır, ikinci klasöre kopyalar', async () => {
  const d = join(dir, 'gunluk'); const d2 = join(dir, 'usb');
  assert.ok(await dailyBackup(s.local, { dir: d, dir2: d2 }));
  assert.equal(await dailyBackup(s.local, { dir: d }), null);
  assert.equal((await listBackups(d2)).length, 1);
  await new Promise((r) => setTimeout(r, 1100));
  assert.ok(await dailyBackup(s.local, { dir: d, since: new Date(Date.now() + 1000) }));
  assert.equal((await s.as('mudur', '/system')).status, 403);
});

test('güncelleme: pilot aşaması, imza, kaldığı yerden indirme ve açık kasada bekleme', async () => {
  const keys = generateKeyPairSync('ed25519');
  const pem = (k) => k.publicKey.export({ type: 'spki', format: 'pem' });
  const pack = gzipSync(JSON.stringify({ files: { 'package.json': Buffer.from('{"version":"9.0.0"}').toString('base64'), 'src/a.js': Buffer.from('x'.repeat(5000)).toString('base64') } }));
  const publish = (version, k = keys, signed = pack) => fetch(`${s.hubUrl}/api/panel/releases`, { method: 'POST', body: pack, headers: {
    'content-type': 'application/octet-stream', 'x-panel': '1', authorization: `Basic ${Buffer.from(`a:${PANEL}`).toString('base64')}`,
    'x-version': version, 'x-signature': signRelease(k.privateKey, version, sha256(signed)), 'x-public-key': Buffer.from(pem(k)).toString('base64') } });
  assert.equal((await publish('9.0.0', keys, Buffer.from('baska'))).status, 403);
  assert.equal((await publish('9.0.0')).status, 201);
  assert.equal((await publish('9.0.0')).status, 409);
  assert.equal((await publish('9.0.1', generateKeyPairSync('ed25519'))).status, 403, 'başka anahtarla yayın yapılamaz');

  const dataDir = join(dir, 'veri'); await mkdir(dataDir);
  const opts = { db: s.local, url: s.hubUrl, apiKey: s.apiKey, dataDir };
  assert.equal(await updateOnce(opts), 'guncel', 'pilot olmayan şube almaz');
  await s.panel('/releases/9.0.0', { stage: 'all' }, 'PUT');
  const { release, public_key: offered } = (await s.web('/api/sync/update', { headers: { authorization: `Bearer ${s.apiKey}` } })).data;
  // Yarım kalmış indirme
  await mkdir(join(dataDir, 'indirilen'));
  await writeFile(join(dataDir, 'indirilen', `9.0.0-${release.sha256.slice(0, 12)}.part`), pack.subarray(0, 40));
  assert.equal(await updateOnce(opts), 'bekliyor', 'kasa açıkken kurulmaz');
  assert.equal((await readFile(join(dataDir, 'surumler', '9.0.0', 'src', 'a.js'), 'utf8')).length, 5000);
  assert.deepEqual(await readdir(join(dataDir, 'surumler')), ['9.0.0']);
  // Merkez ele geçirilip başka anahtar sunulsa da sabitlenen anahtar geçerlidir
  const evil = generateKeyPairSync('ed25519');
  await assert.rejects(download({ ...opts, offered: pem(evil), release: { ...release, version: '9.9.9', signature: signRelease(evil.privateKey, '9.9.9', release.sha256) } }), /imzası geçersiz/);
  assert.ok(offered);
  await assert.rejects(extractPackage(gzipSync(JSON.stringify({ files: { '../kac.js': '' } })), join(dir, 'kac')), /geçersiz yol/);
});
