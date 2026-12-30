// Geliştirme kurulumu: veritabanlarını, tabloları, örnek menüyü ve .env dosyasını hazırlar.
// Tekrar çalıştırmak güvenlidir; mevcut veriyi silmez.
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createPool } from '../src/shared/util.js';
import { migrate, LOCAL_MIGRATIONS, CENTRAL_MIGRATIONS } from '../src/shared/migrate.js';
import { addRestaurant } from '../src/central/app.js';
import { seedDemo } from './seed.js';

const adminUrl = process.env.PG_ADMIN_URL || 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
const withDb = (name) => { const u = new URL(adminUrl); u.pathname = `/${name}`; return u.href; };
const localUrl = process.env.LOCAL_DATABASE_URL || withDb('pos_yerel');
const centralUrl = process.env.CENTRAL_DATABASE_URL || withDb('pos_merkez');

const admin = createPool(adminUrl);
for (const url of [localUrl, centralUrl]) {
  const name = new URL(url).pathname.slice(1);
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`Geçersiz veritabanı adı: ${name}`);
  if (!(await admin.query('select 1 from pg_database where datname = $1', [name])).rowCount) {
    await admin.query(`create database ${name}`);
    console.log(`Veritabanı oluşturuldu: ${name}`);
  }
}
await admin.end();

const local = createPool(localUrl);
const central = createPool(centralUrl);
await migrate(local, LOCAL_MIGRATIONS);
await migrate(central, CENTRAL_MIGRATIONS);
if (await seedDemo(local)) console.log('Örnek menü ve masalar eklendi');

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) {
  console.log('.env zaten var, değiştirilmedi');
} else {
  const { apiKey } = await addRestaurant(central, 'Demo Restoran');
  const values = {
    PG_ADMIN_URL: adminUrl, LOCAL_DATABASE_URL: localUrl, CENTRAL_DATABASE_URL: centralUrl,
    SYNC_API_KEY: apiKey, PANEL_PASSWORD: randomBytes(12).toString('base64url'), PLATFORM_KEY: randomBytes(24).toString('base64url'),
  };
  let env = await readFile(new URL('../.env.example', import.meta.url), 'utf8');
  for (const [k, v] of Object.entries(values)) env = env.replace(new RegExp(`^${k}=.*$`, 'm'), () => `${k}=${v}`);
  await writeFile(envFile, env, { mode: 0o600 });
  console.log('.env oluşturuldu (merkez panel şifresi: PANEL_PASSWORD satırında)');
}
await local.end();
await central.end();
console.log('Kurulum tamam. Başlatmak için: npm run dev');
