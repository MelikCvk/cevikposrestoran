import { readFileSync } from 'node:fs';
import pg from 'pg';

export const APP_VERSION = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function createPool(connectionString, max = 10) {
  if (!connectionString) throw new Error('Veritabanı adresi tanımlı değil. Önce "npm run setup" çalıştırın.');
  const pool = new pg.Pool({ connectionString, max });
  // Boştaki bağlantı koparsa süreç çökmesin; sonraki sorgu yeni bağlantı açar.
  pool.on('error', (err) => console.error('Veritabanı bağlantısı koptu:', err.message));
  return pool;
}

export async function withTx(pool, fn) {
  const client = await pool.connect();
  let broken;
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (err) {
    await client.query('rollback').catch((e) => { broken = e; });
    throw err;
  } finally {
    client.release(broken);
  }
}

// Express hata yakalayıcısı: beklenen hataları mesajıyla, beklenmeyenleri gizleyerek döner.
// Denetimden kaçan hatalı değerler: program hatası değil, anlaşılır uyarıdır.
const BAD_VALUE = { '22021': [400, 'Yazıda geçersiz karakter var'], '22P05': [400, 'Yazıda geçersiz karakter var'], '22003': [400, 'Sayı çok büyük'], '23503': [409, 'Bağlı kayıt bulunamadı. Ekranı yenileyip tekrar deneyin'] };
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  const known = BAD_VALUE[err.code]; if (known) { console.error(err.message); return res.status(known[0]).json({ error: known[1] }); }
  const status = err.status ?? 500;
  if (status >= 500) console.error(err);
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'İstek okunamadı' });
  res.status(status).json({ ...err.extra, error: status >= 500 ? 'Beklenmeyen bir hata oluştu' : err.message });
}

// İş günü 05:00'te döner: gece 01:30'daki satış önceki güne yazılır.
export const BUSINESS_DAY_SQL = `((now() at time zone 'Europe/Istanbul') - interval '5 hours')::date`;
