// Cihaz hakkı: lisansta sayı varsa yeni cihaz ancak yer varken eklenir. Kasa bilgisayarı ve kayıtlı cihazlar hiçbir zaman engellenmez.
import { createHash, randomBytes } from 'node:crypto';
import { HttpError, withTx } from '../shared/util.js';
import { ownerOnly } from './auth.js';
import { getSettings, audit } from './lib.js';

const COOKIE = 'pos_cihaz'; const DAYS = 30; // 30 gün girmeyen cihaz yerini boşaltır
const sha = (s) => createHash('sha256').update(s).digest('hex');
const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const ACTIVE = `last_seen_at > now() - interval '${DAYS} days'`;
const kindOf = (ua = '') => (/iPad/.test(ua) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android telefon' : 'Android tablet') : /Windows/.test(ua) ? 'Windows bilgisayar' : /Macintosh/.test(ua) ? 'Mac veya iPad' : /Linux/.test(ua) ? 'Linux bilgisayar' : 'Diğer cihaz');

export async function useDevice(db, req, res) {
  if (LOOPBACK.includes(req.socket.remoteAddress)) return (await db.query(`insert into devices(token_hash, name) values ('ana', 'Kasa bilgisayarı') on conflict (token_hash) do update set last_seen_at = now() returning id`)).rows[0].id;
  const old = /(?:^|;\s*)pos_cihaz=([\w-]{43})(?:;|$)/.exec(req.get('cookie') ?? '')?.[1]; const token = old ?? randomBytes(32).toString('base64url');
  const id = await withTx(db, async (c) => {
    await c.query('select pg_advisory_xact_lock(727415)');
    const known = (await c.query(`select id, ${ACTIVE} active from devices where token_hash = $1`, [sha(token)])).rows[0];
    if (known?.active) { await c.query('update devices set last_seen_at = now() where id = $1', [known.id]); return known.id; }
    const limit = (await getSettings(c)).device_limit;
    if (Number.isInteger(limit) && (await c.query(`select count(*)::int n from devices where ${ACTIVE}`)).rows[0].n >= limit) throw new HttpError(403, `Cihaz hakkınız dolu (${limit}). Kasada Ayarlar > Lisans ekranından kullanılmayan bir cihazı kaldırın veya hak artırmak için satıcınızı arayın.`);
    return (await c.query('insert into devices(token_hash, name) values ($1, $2) on conflict (token_hash) do update set last_seen_at = now() returning id', [sha(token), kindOf(req.get('user-agent'))])).rows[0].id;
  });
  return { id, cookie: () => res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', path: '/', maxAge: 400 * 864e5 }) };
}
export const activeDevices = async (db) => (await db.query(`select id, name, token_hash = 'ana' main, created_at, last_seen_at from devices where ${ACTIVE} order by token_hash = 'ana' desc, last_seen_at desc`)).rows;

export function mountDevices(app, db) {
  app.get('/api/devices', ownerOnly, async (req, res) => { const s = await getSettings(db); res.json({ limit: s.device_limit ?? null, plan: s.license_plan ?? null, list: await activeDevices(db) }); });
  const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i; const id = (v) => { if (!UUID.test(v ?? '')) throw new HttpError(400, 'Geçersiz cihaz'); return v; };
  app.put('/api/devices/:id', ownerOnly, async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''; if (!name || name.length > 40) throw new HttpError(400, 'Cihaz adı yazın');
    if (!(await db.query('update devices set name = $2 where id = $1', [id(req.params.id), name])).rowCount) throw new HttpError(404, 'Cihaz bulunamadı'); res.json({ ok: true });
  });
  // Oturumu da kapanır; cihaz yeniden girerse yeni cihaz sayılır.
  app.delete('/api/devices/:id', ownerOnly, async (req, res) => {
    const r = (await db.query(`delete from devices where id = $1 and token_hash <> 'ana' returning name`, [id(req.params.id)])).rows[0]; if (!r) throw new HttpError(404, 'Cihaz bulunamadı');
    await audit(db, req, 'settings_save', null, { name: `Cihaz kaldırıldı: ${r.name}` }); res.json({ ok: true });
  });
}
