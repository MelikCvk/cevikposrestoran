import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { APP_VERSION } from '../shared/util.js';
import { VERSION, compareVersions, sha256, verifyRelease } from '../shared/release.js';
import { extractPackage } from '../shared/package.js';
import { centralClient, checkCentralUrl } from './sync.js';
import { DATA_DIR, launcherState, readyUpdate, requestLauncher } from './system.js';

// Merkezdeki yeni sürümü indirir, imzasını doğrular, kasa kapalıyken kurulmasını ister.
export async function updateOnce({ db, url, apiKey, dataDir = DATA_DIR }) {
  if (!dataDir) return 'kapali';
  const { release, public_key: offered } = await centralClient(url, apiKey)('/api/sync/update');
  if (!release || !VERSION.test(release.version) || compareVersions(release.version, APP_VERSION) <= 0) return 'guncel';
  if (launcherState()?.failed?.version === release.version) return 'basarisiz';
  if (readyUpdate()?.version !== release.version) await download({ url, apiKey, dataDir, release, offered });
  const busy = (await db.query(`select exists(select 1 from orders where status = 'open') or exists(select 1 from cash_shifts where closed_at is null) busy`)).rows[0].busy;
  if (busy) return 'bekliyor';
  await requestLauncher('guncelle', { version: release.version });
  return 'kuruluyor';
}
export async function download({ url, apiKey, dataDir, release, offered }) {
  // İlk görülen yayıncı anahtarı sabitlenir. Merkez ele geçirilse bile başka anahtarla sürüm kurulmaz.
  const keyFile = join(dataDir, 'yayinci-anahtari.pem');
  const pinned = await readFile(keyFile, 'utf8').catch(() => null);
  const key = pinned ?? offered;
  if (!key || !verifyRelease(key, release.version, release.sha256, release.signature)) throw new Error('Güncelleme imzası geçersiz, kurulmadı');
  if (!pinned) await writeFile(keyFile, key);
  const dir = join(dataDir, 'indirilen');
  await mkdir(dir, { recursive: true });
  const part = join(dir, `${release.version}-${release.sha256.slice(0, 12)}.part`);
  const have = (await stat(part).catch(() => null))?.size ?? 0;
  if (have < release.size) {
    const res = await fetch(`${checkCentralUrl(url)}/api/sync/update/package?version=${release.version}`, {
      headers: { authorization: `Bearer ${apiKey}`, ...(have && { range: `bytes=${have}-` }) }, signal: AbortSignal.timeout(20 * 60_000), redirect: 'error',
    });
    if (!res.ok) throw new Error(`Güncelleme indirilemedi (${res.status})`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(part, { flags: res.status === 206 ? 'a' : 'w' }));
  }
  const buf = await readFile(part);
  if (sha256(buf) !== release.sha256) { await rm(part, { force: true }); throw new Error('İndirilen güncelleme bozuk, yeniden indirilecek'); }
  await extractPackage(buf, join(dataDir, 'surumler', release.version));
  const ready = join(dataDir, 'hazir-guncelleme.json');
  await writeFile(`${ready}.tmp`, JSON.stringify({ version: release.version, urgent: release.urgent }));
  await rename(`${ready}.tmp`, ready);
  await rm(dir, { recursive: true, force: true });
}
