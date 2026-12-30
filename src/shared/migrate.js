import { readdir, readFile } from 'node:fs/promises';
import { withTx } from './util.js';

// Uygulanmamış veritabanı değişikliklerini sırayla çalıştırır. Uzun süre kapalı kalan
// bir şube aradaki sürümleri atlasa bile bütün adımlar aynı sırayla uygulanır.
// Yayınlanmış bir dosya DEĞİŞTİRİLMEZ; yeni değişiklik yeni numarayla eklenir.
export async function migrate(db, dir, only = null) {
  const files = (await migrationFiles(dir)).filter((f) => !only || only.includes(f));
  const applied = [];
  for (const file of files) {
    const ran = await withTx(db, async (c) => {
      await c.query('select pg_advisory_xact_lock(727401)');
      await c.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
      if ((await c.query('select 1 from schema_migrations where name = $1', [file])).rowCount) return false;
      await c.query(await readFile(new URL(file, dir), 'utf8'));
      await c.query('insert into schema_migrations(name) values ($1)', [file]);
      return true;
    });
    if (ran) applied.push(file);
  }
  return applied;
}
export const migrationFiles = async (dir) => (await readdir(dir)).filter((f) => /^\d{3}_\w+\.sql$/.test(f)).sort();
export const LOCAL_MIGRATIONS = new URL('../local/migrations/', import.meta.url);
export const CENTRAL_MIGRATIONS = new URL('../central/migrations/', import.meta.url);
