// Güncelleme paketi: { files: { "yol": base64 } } içeren gzip'li JSON. Harici arşiv programı gerekmez.
import { gzipSync, gunzipSync } from 'node:zlib';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

const INCLUDE = ['src', 'scripts/yedek.js', 'package.json', 'node_modules'];
async function walk(root, path, out) {
  const full = join(root, path);
  const entries = await readdir(full, { withFileTypes: true }).catch((e) => { if (e.code === 'ENOTDIR') return null; throw e; });
  if (!entries) out.push(full);
  else for (const e of entries) {
    if (e.name === '.bin' || e.name === '.package-lock.json') continue;
    if (e.isDirectory()) await walk(root, join(path, e.name), out); else if (e.isFile()) out.push(join(full, e.name));
  }
  return out;
}
export async function buildPackage(root) {
  const files = {};
  for (const i of INCLUDE) for (const f of (await walk(root, i, [])).sort()) files[relative(root, f).split(sep).join('/')] = (await readFile(f)).toString('base64');
  return gzipSync(JSON.stringify({ files }), { level: 9 });
}
export async function extractPackage(buf, target) {
  const { files } = JSON.parse(gunzipSync(buf, { maxOutputLength: 300 * 1024 * 1024 }));
  const temp = `${target}.hazirlaniyor`;
  await rm(temp, { recursive: true, force: true });
  for (const [path, data] of Object.entries(files)) {
    if (!/^[\w@.+-]+(\/[\w@.+-]+)*$/.test(path) || path.split('/').some((p) => p === '..' || p === '.')) throw new Error(`Pakette geçersiz yol: ${path}`);
    const file = join(temp, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, Buffer.from(data, 'base64'));
  }
  await rm(target, { recursive: true, force: true });
  await rename(temp, target);
}
