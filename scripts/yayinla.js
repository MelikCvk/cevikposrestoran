// Yeni sürümü imzalayıp merkeze yükler: npm run yayinla -- https://merkez-adresi "Sürüm notu"
import { generateKeyPairSync, createPrivateKey, createPublicKey } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { buildPackage } from '../src/shared/package.js';
import { sha256, signRelease } from '../src/shared/release.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const [address, notes = ''] = process.argv.slice(2);
if (!address) { console.error('Kullanım: npm run yayinla -- https://merkez-adresi "Sürüm notu"'); process.exit(1); }
const base = new URL(address);
if (base.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(base.hostname)) throw new Error('Merkez adresi https:// ile başlamalı');

const dir = process.env.CEVIKPOS_ANAHTAR_KLASORU || join(homedir(), '.cevikpos');
const keyFile = join(dir, 'yayinci-ozel-anahtar.pem');
if (!existsSync(keyFile)) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(keyFile, generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
  console.log(`\nYayıncı anahtarı oluşturuldu: ${keyFile}\nBu dosyayı kimseyle paylaşmayın ve USB belleğe yedekleyin. Kaybolursa şubelere uzaktan güncelleme gönderemezsiniz.\n`);
}
const privateKey = createPrivateKey(await readFile(keyFile));
const publicKey = createPublicKey(privateKey).export({ type: 'spki', format: 'pem' });
const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));

// Geliştirme klasöründeki ek modüller pakete girmesin diye temiz kurulumdan paketlenir.
const temp = await mkdtemp(join(tmpdir(), 'cevikpos-'));
try {
  for (const f of ['src', 'scripts', 'package.json', 'package-lock.json']) await cp(join(root, f), join(temp, f), { recursive: true });
  execFileSync('npm ci --omit=dev --ignore-scripts --no-audit --no-fund', { cwd: temp, stdio: 'inherit', shell: true });
  const pack = await buildPackage(temp);
  let password = process.env.PANEL_PASSWORD;
  if (!password) { const rl = createInterface({ input: process.stdin, output: process.stdout }); password = await rl.question('Merkez panel şifresi: '); rl.close(); }
  const res = await fetch(new URL('/api/panel/releases', base), {
    method: 'POST', body: pack, headers: {
      'content-type': 'application/octet-stream', 'x-panel': '1', authorization: `Basic ${Buffer.from(`yayin:${password}`).toString('base64')}`,
      'x-version': version, 'x-signature': signRelease(privateKey, version, sha256(pack)), 'x-public-key': Buffer.from(publicKey).toString('base64'), 'x-notes': Buffer.from(notes).toString('base64') },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Merkez yanıtı: ${res.status}`);
  console.log(`Sürüm ${version} yüklendi (${(pack.length / 1048576).toFixed(1)} MB). Şimdi yalnızca pilot şubelere gider; sorunsuzsa panelden "Tüm şubeler" seçin.`);
} finally { await rm(temp, { recursive: true, force: true }); }
