// Yedek dosyası: gzip'li metin. "#" ile başlayan satırlar bilgi, diğerleri "tablo<TAB>[satırlar]".
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, rename, rm, stat, copyFile } from 'node:fs/promises';
import { createGzip, createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { join } from 'node:path';
import { createPool, withTx, APP_VERSION } from './util.js';
import { migrate, migrationFiles } from './migrate.js';

const NAME = /^cevikpos-(kasa|merkez)-\d{8}-\d{6}(-\w+)?\.yedek$/;
const quote = (n) => `"${n.replaceAll('"', '""')}"`;
const tablesOf = async (c) => (await c.query(`select tablename from pg_tables where schemaname = 'public' and tablename <> 'schema_migrations' order by 1`)).rows.map((r) => r.tablename);

async function* dump(c, app, exclude) {
  const migrations = (await c.query('select name from schema_migrations order by name')).rows.map((r) => r.name);
  yield `#${JSON.stringify({ format: 1, app, version: APP_VERSION, created_at: new Date().toISOString(), migrations })}\n`;
  const counts = {};
  for (const t of await tablesOf(c)) {
    if (exclude.includes(t)) continue;
    counts[t] = 0;
    await c.query(`declare yedek no scroll cursor for select to_jsonb(x)::text r from ${quote(t)} x`);
    for (;;) {
      const { rows } = await c.query('fetch 250 from yedek');
      if (!rows.length) break;
      counts[t] += rows.length;
      yield `${t}\t[${rows.map((r) => r.r).join(',')}]\n`;
    }
    await c.query('close yedek');
  }
  const seqs = (await c.query(`select sequencename name, last_value::text value from pg_sequences where schemaname = 'public'`)).rows;
  yield `#${JSON.stringify({ end: true, counts, seqs })}\n`;
}

export async function createBackup(db, { dir, app = 'kasa', exclude = ['sessions', 'print_jobs'], tag = '' }) {
  await mkdir(dir, { recursive: true });
  const stamp = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Istanbul' }).replace(/[-:]/g, '').replace(' ', '-');
  const file = join(dir, `cevikpos-${app}-${stamp}${tag && `-${tag}`}.yedek`);
  const part = `${file}.part`;
  try {
    // Satış sürerken bile bütün tablolar aynı andan okunur.
    await withTx(db, async (c) => {
      await c.query('set transaction isolation level repeatable read, read only');
      await pipeline(dump(c, app, exclude), createGzip(), createWriteStream(part, { mode: 0o600, flush: true }));
    });
    await rename(part, file);
  } catch (e) { await rm(part, { force: true }); throw e; }
  return file;
}
export async function listBackups(dir) {
  const files = (await readdir(dir).catch(() => [])).filter((f) => NAME.test(f)).sort().reverse();
  return Promise.all(files.map(async (file) => { const s = await stat(join(dir, file)); return { file, size: s.size, at: s.mtime }; }));
}
export async function dailyBackup(db, { dir, dir2, app = 'kasa', exclude, keep = 14, since = null }) {
  const last = (await listBackups(dir))[0];
  if (last && Date.now() - last.at < 24 * 3600_000 && !(since && since > last.at)) return null;
  const file = await createBackup(db, { dir, app, ...(exclude && { exclude }) });
  await prune(dir, keep);
  if (dir2) await copyBackup(file, dir2, keep);
  return file;
}
export async function prune(dir, keep) {
  for (const b of (await listBackups(dir)).slice(keep)) await rm(join(dir, b.file), { force: true });
}
export async function copyBackup(file, dir2, keep) {
  await mkdir(dir2, { recursive: true });
  const target = join(dir2, file.split(/[\\/]/).at(-1));
  await copyFile(file, `${target}.part`);
  await rename(`${target}.part`, target);
  await prune(dir2, keep);
}

// Yedeği önce ayrı veritabanına yükler; ancak eksiksizse eskisiyle yer değiştirir. Eskisi silinmez.
export async function restoreBackup({ url, file, migrationsDir, app = 'kasa' }) {
  const target = new URL(url).pathname.slice(1);
  if (!/^[a-z0-9_]{1,40}$/.test(target)) throw new Error('Veritabanı adı desteklenmiyor');
  const at = (name) => { const u = new URL(url); u.pathname = `/${name}`; return u.href; };
  const temp = `${target}_geri`;
  const admin = createPool(at('postgres'));
  let db;
  try {
    await admin.query(`drop database if exists ${temp} with (force)`);
    await admin.query(`create database ${temp}`);
    db = createPool(at(temp));
    const lines = createInterface({ input: createReadStream(file).pipe(createGunzip()).on('error', () => {}), crlfDelay: Infinity });
    let end;
    let c;
    const counts = {};
    try {
      for await (const line of lines) {
        if (!c) {
          let head; try { head = JSON.parse(line.slice(1)); } catch { throw new Error('Bu bir ÇevikPOS yedeği değil'); }
          if (head.format !== 1 || head.app !== app) throw new Error('Yedek bu program için değil');
          const known = await migrationFiles(migrationsDir);
          if (head.migrations.some((m) => !known.includes(m))) throw new Error(`Yedek daha yeni bir sürümden (${head.version}). Önce programı güncelleyin.`);
          await migrate(db, migrationsDir, head.migrations);
          c = await db.connect();
          await c.query('begin');
          await c.query(`set local session_replication_role = replica`);
          await c.query(`truncate ${(await tablesOf(c)).map(quote).join(', ')}`);
        } else if (line[0] === '#') end = JSON.parse(line.slice(1));
        else {
          const i = line.indexOf('\t');
          const t = line.slice(0, i);
          // Boş bırakılmış ayar JSON null'dır; genel yol onu SQL NULL yapar ve kolon kabul etmez.
          const r = await c.query(t === 'settings' ? `insert into settings(key, value) select x->>'key', x->'value' from jsonb_array_elements($1::jsonb) x` : `insert into ${quote(t)} overriding system value select * from jsonb_populate_recordset(null::${quote(t)}, $1::jsonb)`, [line.slice(i + 1)]);
          counts[t] = (counts[t] ?? 0) + r.rowCount;
        }
      }
      if (!end?.end || Object.entries(end.counts).some(([t, n]) => (counts[t] ?? 0) !== n)) throw new Error('Yedek dosyası eksik veya bozuk');
      for (const s of end.seqs) if (s.value !== null) await c.query('select setval($1::regclass, $2::bigint)', [quote(s.name), s.value]);
      await c.query('commit');
    } finally { c?.release(true); }
    await db.end(); db = null;
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    const old = `${target}_eski_${stamp}`;
    const drop = (name) => admin.query('select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()', [name]);
    if ((await admin.query('select 1 from pg_database where datname = $1', [target])).rowCount) {
      await drop(target);
      await admin.query(`alter database ${target} rename to ${old}`);
    }
    try { await drop(temp); await admin.query(`alter database ${temp} rename to ${target}`); }
    catch (e) { await admin.query(`alter database ${old} rename to ${target}`).catch(() => {}); throw e; }
    // Yer dolmasın: geri dönüşlerden kalan eski veritabanlarının son ikisi tutulur.
    const olds = (await admin.query(`select datname from pg_database where datname ~ $1 order by datname desc offset 2`, [`^${target}_eski_[0-9]{14}$`])).rows;
    for (const o of olds) await admin.query(`drop database if exists ${o.datname} with (force)`);
    return { old, counts };
  } catch (e) {
    await db?.end().catch(() => {});
    await admin.query(`drop database if exists ${temp} with (force)`).catch(() => {});
    throw /unexpected end|incorrect|invalid/i.test(e.message) && e.code?.startsWith?.('Z_') ? new Error('Yedek dosyası eksik veya bozuk') : e;
  } finally { await admin.end(); }
}
