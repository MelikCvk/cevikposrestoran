// Cihaz hakkı: lisansta sayı varsa yeni cihaz ancak yer varken eklenir. Kasa bilgisayarı ve kayıtlı cihazlar hiçbir zaman engellenmez.
import { createHash, randomBytes } from 'node:crypto';
import { HttpError, withTx } from '../shared/util.js';
import { ownerOnly } from './auth.js';
import { getSettings, audit } from './lib.js';
import { licensed, moduleOpen } from './public/moduller.js';

const COOKIE = 'pos_cihaz'; const DAYS = 30; // 30 gün girmeyen cihaz yerini boşaltır
const sha = (s) => createHash('sha256').update(s).digest('hex');
const LOOPBACK = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
const ACTIVE = `last_seen_at > now() - interval '${DAYS} days'`;
const kindOf = (ua = '') => (/iPad/.test(ua) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android telefon' : 'Android tablet') : /Windows/.test(ua) ? 'Windows bilgisayar' : /Macintosh/.test(ua) ? 'Mac veya iPad' : /Linux/.test(ua) ? 'Linux bilgisayar' : 'Diğer cihaz');

export const KINDS = { till: 'Ek kasa', mobile: 'Garson terminali', kitchen: 'Mutfak ekranı' };
const portable = (ua = '') => /iPad|iPhone|Android|Macintosh/.test(ua);
const has = (o, k) => Object.hasOwn(o, k);

// Lisans varsa yeni cihaz türünü seçer ve o türde yer olmalıdır. Kayıtlı cihaz ve kasa bilgisayarı hiçbir zaman durmaz.
export async function useDevice(db, req, res) {
  if (LOOPBACK.includes(req.socket.remoteAddress)) return (await db.query(`insert into devices(token_hash, name, kind) values ('ana', 'Kasa bilgisayarı', 'main') on conflict (token_hash) do update set last_seen_at = now() returning id`)).rows[0];
  const old = /(?:^|;\s*)pos_cihaz=([\w-]{43})(?:;|$)/.exec(req.get('cookie') ?? '')?.[1]; const token = old ?? randomBytes(32).toString('base64url'); const ua = req.get('user-agent');
  const d = await withTx(db, async (c) => {
    await c.query('select pg_advisory_xact_lock(727415)');
    const known = (await c.query(`select id, ${ACTIVE} active from devices where token_hash = $1`, [sha(token)])).rows[0];
    if (known?.active) { await c.query('update devices set last_seen_at = now() where id = $1', [known.id]); return known; }
    const rights = (await getSettings(c)).device_rights; const wanted = req.body?.device_kind; let kind = portable(ua) ? 'mobile' : 'till';
    if (rights) {
      const used = Object.fromEntries((await c.query(`select kind, count(*)::int n from devices where ${ACTIVE} group by kind`)).rows.map((r) => [r.kind, r.n]));
      // Bilgisayar garson terminali lisansıyla açılamaz.
      const choices = Object.entries(KINDS).filter(([k]) => k !== 'mobile' || portable(ua)).map(([k, label]) => ({ kind: k, label, free: Math.max(0, (rights[k] ?? 0) - (used[k] ?? 0)) }));
      if (!choices.some((x) => x.free)) throw new HttpError(403, 'Bu cihaz için boş lisans yok. Kasada Ayarlar > Lisans ekranından kullanılmayan bir cihazı kaldırın veya ek lisans için satıcınızı arayın.');
      const pick = choices.find((x) => x.kind === wanted);
      if (!pick?.free) { const e = new HttpError(409, pick ? `${pick.label} lisansı dolu` : 'Bu cihaz ne için kullanılacak?'); e.extra = { device_choices: choices }; throw e; }
      kind = wanted;
    } else if (typeof wanted === 'string' && has(KINDS, wanted)) kind = wanted;
    return (await c.query('insert into devices(token_hash, name, kind) values ($1, $2, $3) on conflict (token_hash) do update set last_seen_at = now(), kind = excluded.kind returning id', [sha(token), kindOf(ua), kind])).rows[0];
  });
  return { id: d.id, cookie: () => res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', path: '/', maxAge: 400 * 864e5 }) };
}
export const activeDevices = async (db) => (await db.query(`select id, name, kind, token_hash = 'ana' main, created_at, last_seen_at from devices where ${ACTIVE} order by token_hash = 'ana' desc, kind, last_seen_at desc`)).rows;

// Modül kapalıyken o bölümde yeni kayıt açılamaz; eski kayıtlar, satış ve kesilmiş belgeler etkilenmez.
// Alacak tahsilatı, iade ve kişisel veri silme modül kapalıyken de yapılabilir.
const LOCKS = [
  ['stock', 'Stok', (p) => /^\/api\/(stock|ingredients|depots|suppliers|purchases|purchase-orders)(\/|$)|^\/api\/products\/[^/]+\/recipe$/.test(p)],
  ['finance', 'Alış ve Gider', (p) => /^\/api\/(expenses|suppliers|purchases|purchase-orders|finance|bank|cheques)(\/|$)/.test(p)],
  ['crm', 'Müşteri (CRM)', (p) => /^\/api\/customers(\/|$)|^\/api\/orders\/[^/]+\/customer$/.test(p) && !/\/(collect|deposit-refund|erase)$/.test(p)],
  ['reservations', 'Rezervasyon', (p) => p === '/api/reservations'],
  ['delivery', 'Paket Servis', (p, b) => p === '/api/takeaway/items' && b?.type === 'delivery'],
  ['staff', 'Personel', (p) => /^\/api\/(shifts|staff|assets|payslips|payroll-years)(\/|$)|^\/api\/checklists(\/[^/]+)?$/.test(p)],
  ['invoice', 'e-Fatura ve e-Arşiv', (p) => p === '/api/efatura'],
];
// Mutfak ekranı lisansı yalnız mutfak ekranını açar.
const KITCHEN = /^\/api\/(kitchen(\/|$)|status$|settings$|clock$|logout$)/;

export function mountDevices(app, db) {
  app.use('/api', async (req, res, next) => {
    const path = req.originalUrl.split('?')[0].toLowerCase().replace(/\/+$/, '');
    if (req.user.device_kind === 'kitchen' && (!KITCHEN.test(path) || (path === '/api/settings' && req.method !== 'GET'))) throw new HttpError(403, 'Bu cihaz mutfak ekranı olarak kayıtlı');
    const locks = req.method === 'GET' ? [] : LOCKS.filter(([, , on]) => on(path, req.body));
    if (locks.length) {
      const s = await getSettings(db); const m = locks.find(([k]) => !moduleOpen(s, k));
      if (m) throw licensed(s, m[0]) ? new HttpError(409, `${m[1]} modülü kapalı. İşletme sahibi Arka Ofis > Modüller ekranından açabilir.`) : new HttpError(402, `${m[1]} modülü açık değil. Satış sürer; açtırmak için satıcınızı arayın.`);
    }
    next();
  });
  app.get('/api/license/devices', ownerOnly, async (req, res) => { const s = await getSettings(db); res.json({ rights: s.device_rights ?? null, modules: s.modules ?? null, due: s.license_due ?? null, kinds: KINDS, list: await activeDevices(db) }); });
  const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i; const id = (v) => { if (!UUID.test(v ?? '')) throw new HttpError(400, 'Geçersiz cihaz'); return v; };
  app.put('/api/license/devices/:id', ownerOnly, async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''; if (!name || name.length > 40) throw new HttpError(400, 'Cihaz adı yazın');
    if (!(await db.query('update devices set name = $2 where id = $1', [id(req.params.id), name])).rowCount) throw new HttpError(404, 'Cihaz bulunamadı'); res.json({ ok: true });
  });
  // Oturumu da kapanır; cihaz yeniden girerse yeni cihaz sayılır.
  app.delete('/api/license/devices/:id', ownerOnly, async (req, res) => {
    const r = (await db.query(`delete from devices where id = $1 and token_hash <> 'ana' returning name`, [id(req.params.id)])).rows[0]; if (!r) throw new HttpError(404, 'Cihaz bulunamadı');
    await audit(db, req, 'settings_save', null, { name: `Cihaz kaldırıldı: ${r.name}` }); res.json({ ok: true });
  });
}
