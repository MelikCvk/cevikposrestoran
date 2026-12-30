// Kurulum klasörünü toplar: node windows/hazirla.mjs <çıktı> [node.exe] [postgres paketinin native klasörü] [VC++ DLL klasörü]
import { cp, mkdir, readFile, rm, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const [out, node, pg, vc] = process.argv.slice(2).map((x) => resolve(x));
await rm(out, { recursive: true, force: true });
const app = join(out, 'app');
await mkdir(join(app, 'scripts'), { recursive: true });
for (const f of ['src', 'scripts/yedek.js', 'package.json', 'package-lock.json']) await cp(join(root, f), join(app, f), { recursive: true });
execFileSync('npm ci --omit=dev --ignore-scripts --no-audit --no-fund', { cwd: app, stdio: 'inherit', shell: true });
await cp(join(root, 'windows', 'baslatici.mjs'), join(out, 'baslatici', 'baslatici.mjs'));
if (node) await cp(node, join(out, 'node', 'node.exe'));
if (pg) {
  await cp(pg, join(out, 'pgsql'), { recursive: true, filter: (s) => !/[\\/](wx\w*\.dll|include|doc|pgAdmin.*|symbols)$/i.test(s) });
  // PostgreSQL'in ihtiyaç duyduğu Microsoft çalışma zamanı, ayrı kurulum gerekmesin diye yanına konur.
  for (const d of ['vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll']) await cp(join(vc, d), join(out, 'pgsql', 'bin', d));
  // npm paketinde sembolik bağlar ayrı listede tutulur; gerçek dosya olarak yerine koyulur.
  const links = JSON.parse(await readFile(join(pg, 'pg-symlinks.json'), 'utf8').catch(() => '[]'));
  for (const l of links) {
    const at = (p) => join(out, 'pgsql', p.replace(/^native[\\/]/, ''));
    if (!(await stat(at(l.target)).catch(() => null))) await cp(at(l.source), at(l.target)).catch(() => {});
  }
}
console.log(`Hazır: ${out}`);
