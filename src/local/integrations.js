// Dış servis anahtarları. Yalnız sunucu tarafında kullanılır; ekrana değer dönülmez.
import { HttpError } from '../shared/util.js';
import { PlatformError } from '../shared/http.js';
import { audit } from './lib.js';

export const loadConfig = async (db, id) => (await db.query('select config from integrations where id = $1', [id])).rows[0]?.config ?? null;
export async function saveConfig(db, req, id, config) {
  if (config) await db.query('insert into integrations(id, config) values ($1, $2) on conflict (id) do update set config = excluded.config, updated_at = now()', [id, config]);
  else await db.query('delete from integrations where id = $1', [id]);
  await audit(db, req, 'settings_save', null, { reason: `${id} ${config ? 'bağlantısı kaydedildi' : 'bağlantısı kaldırıldı'}` });
}
// Boş bırakılan gizli alan kayıtlı değerini korur.
export function secretField(value, old, label) {
  const v = (typeof value === 'string' ? value.trim() : '') || old || '';
  if (!v || v.length > 500) throw new HttpError(400, `${label} eksik veya hatalı`);
  return v;
}
// Dış servisin reddi kasiyere sebebiyle gösterilir.
export async function outside(fn) {
  try { return await fn(); } catch (e) { if (e instanceof PlatformError) throw new HttpError(422, e.message); throw e; }
}
