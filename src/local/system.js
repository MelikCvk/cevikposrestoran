import { mkdir, writeFile, rename } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { HttpError, APP_VERSION } from '../shared/util.js';
import { compareVersions } from '../shared/release.js';
import { createBackup, dailyBackup, listBackups, copyBackup, prune } from '../shared/backup.js';
import { getSettings, audit } from './lib.js';
import { ownerOnly } from './auth.js';

// Windows kurulumunda başlatıcı POS_DATA_DIR verir. Geliştirmede güncelleme ve geri dönüş kapalıdır.
export const DATA_DIR = process.env.POS_DATA_DIR || null;
const KEEP = 21;
const backupDir = () => (DATA_DIR ? join(DATA_DIR, 'yedek') : resolve('yedek'));
let backupError = null;

const readJson = (name) => { try { return JSON.parse(readFileSync(join(DATA_DIR, name), 'utf8')); } catch { return null; } };
export const launcherState = () => (DATA_DIR ? readJson('durum.json') : null);
export const readyUpdate = () => { const u = DATA_DIR && readJson('hazir-guncelleme.json'); return u && compareVersions(u.version, APP_VERSION) > 0 && launcherState()?.failed?.version !== u.version ? u : null; };
export const systemStatus = () => ({ backup_error: backupError, update_urgent: readyUpdate()?.urgent === true });

// Başlatıcı istek klasörünü izler. Yarım dosya okunmasın diye yazıp adını değiştiririz.
export async function requestLauncher(name, body) {
  if (!DATA_DIR) throw new HttpError(409, 'Bu işlem yalnızca kurulu kasada yapılır');
  const dir = join(DATA_DIR, 'istek');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${name}.tmp`), JSON.stringify(body));
  await rename(join(dir, `${name}.tmp`), join(dir, `${name}.json`));
}

export async function backupOnce(db) {
  const s = await getSettings(db);
  const closed = (await db.query('select max(closed_at) at from cash_shifts')).rows[0].at;
  return dailyBackup(db, { dir: backupDir(), dir2: s.backup_dir2, keep: KEEP, since: closed });
}
// Günde en az bir kez ve her kasa kapanışından sonra yedek alır.
export function backupLoop(db) {
  const run = () => backupOnce(db).then(() => purgeOld(db)).then(() => { backupError = null; }, (e) => { backupError = e.message; console.error('Yedek alınamadı:', e.message); });
  setTimeout(run, 20_000);
  setInterval(run, 10 * 60_000);
}

// Onaylanan siparişin müşteri bilgisi adisyonda kalır; bekleme kutusundaki kopya 90 günde temizlenir.
export const purgeOld = (db) => db.query(`update incoming_orders set name = '', phone = '', address = '', note = ''
  where status <> 'pending' and created_at < now() - interval '90 days' and (name <> '' or phone <> '' or address <> '' or note <> '')`);

export function mountSystem(app, db) {
  app.get('/api/system', ownerOnly, async (req, res) => res.json({
    version: APP_VERSION, dir: backupDir(), backups: (await listBackups(backupDir())).slice(0, 10), error: backupError,
    managed: !!DATA_DIR, update: readyUpdate(), failed: launcherState()?.failed ?? null,
  }));
  app.post('/api/system/backup', ownerOnly, async (req, res) => {
    const file = await createBackup(db, { dir: backupDir() });
    await prune(backupDir(), KEEP);
    const { backup_dir2: second } = await getSettings(db);
    if (second) await copyBackup(file, second, KEEP).catch((e) => { throw new HttpError(409, `Yedek alındı ama ikinci klasöre kopyalanamadı: ${e.message}`); });
    backupError = null;
    res.status(201).json({ ok: true });
  });
  app.post('/api/system/restore', ownerOnly, async (req, res) => {
    const b = (await listBackups(backupDir())).find((x) => x.file === req.body?.file);
    if (!b) throw new HttpError(404, 'Yedek bulunamadı');
    await requestLauncher('geri-yukle', { file: join(backupDir(), b.file) });
    await audit(db, req, 'backup_restore', null, { name: b.file });
    res.status(202).json({ ok: true });
  });
  app.post('/api/system/update', ownerOnly, async (req, res) => {
    const u = readyUpdate();
    if (!u) throw new HttpError(409, 'Hazır güncelleme yok');
    await requestLauncher('guncelle', { version: u.version });
    res.status(202).json({ ok: true });
  });
}
