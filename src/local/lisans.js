// Aktivasyon ve abonelik durumu. Satış, ödeme, kasa, rapor ve yedek hiçbir durumda durmaz.
import { randomBytes } from 'node:crypto';
import { HttpError } from '../shared/util.js';
import { readCode } from '../shared/aktivasyon.js';
import { checkCentralUrl } from './sync.js';
import { getSettings, audit } from './lib.js';
import { ownerOnly } from './auth.js';
import { requestLauncher } from './system.js';

// Alan adı belli olunca buraya yazılır (ör. 'https://merkez.ornek.com'); müşteri o zaman yalnız kodu girer
// ve aktive edilmeyen kurulum deneme süresi sonunda kilitlenir. Boşken aktive edilmemiş kasa kilitlenmez.
export const CENTRAL = '';
export const TRIAL_DAYS = 30;
export const GRACE_DAYS = 15;

const daysLeft = (date) => Math.ceil((Date.parse(`${date}T23:59:59+03:00`) - Date.now()) / 864e5) - 1;
export async function licenseState(db, s, central = CENTRAL) {
  const linked = !!(s.license || s.public_url);
  let days = null;
  if (linked) days = s.paid_until ? daysLeft(s.paid_until) : null;
  else if (central) {
    const at = (await db.query(`select (min(at) at time zone 'Europe/Istanbul')::date + $1::int as d from audit_log where action = 'setup'`, [TRIAL_DAYS])).rows[0].d;
    if (at) days = daysLeft(at instanceof Date ? at.toLocaleDateString('sv-SE') : at);
  }
  return { linked, days, locked: days !== null && days < -GRACE_DAYS, lock_in: days !== null && days < 0 ? Math.max(0, days + GRACE_DAYS + 1) : null };
}

// Süre dolunca yalnız bunları değiştirmek kapanır. Personel açık kalır: işten ayrılanın PIN'i kapatılabilmeli.
const LOCKED = [/^\/api\/products(\/[^/]+(\/image)?)?$/, /^\/api\/categories(\/|$)/, /^\/api\/menu\/import$/, /^\/api\/price-plans$/, /^\/api\/(campaigns|dining-tables)(\/|$)/];

// Kod "ABCD-EFGH-JKMN" ya da adresiyle "merkez.ornek.com/ABCD-EFGH-JKMN".
export function parseActivation(input, central = CENTRAL) {
  const m = /^(?:(https?):\/\/)?([^/\s]+)\/([^/]+)\/?$/i.exec(String(input ?? '').trim());
  const code = readCode(m ? m[3] : input);
  if (!code) throw new HttpError(400, 'Kod hatalı. Örnek: ABCD-EFGH-JKMN');
  const local = m && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(m[2]);
  const url = m ? `${m[1]?.toLowerCase() ?? (local ? 'http' : 'https')}://${m[2].toLowerCase()}` : central;
  if (!url) throw new HttpError(400, 'Kodu adresiyle birlikte girin. Örnek: merkez.ornek.com/ABCD-EFGH-JKMN');
  try { return { url: checkCentralUrl(url), code }; } catch { throw new HttpError(400, 'Merkez adresi hatalı'); }
}

// Başlatıcı yeni bağlantıyı ayar dosyasına yazıp aktarımı başlatır. Eski başlatıcı bu isteği tanımaz.
const viaLauncher = { ready: () => !!process.env.POS_BAGLAN, save: (x) => requestLauncher('baglan', x) };

export function mountLicense(app, db, { link = viaLauncher, central = CENTRAL } = {}) {
  app.use('/api', async (req, res, next) => {
    const path = req.originalUrl.split('?')[0].toLowerCase().replace(/\/+$/, '');
    if (req.method === 'GET' || !LOCKED.some((r) => r.test(path))) return next();
    if ((await licenseState(db, await getSettings(db), central)).locked) throw new HttpError(402, 'Abonelik süresi doldu. Satış sürer; menü ve masa düzenleme yenileyince açılır (Ayarlar > Lisans).');
    next();
  });
  app.get('/api/license', ownerOnly, async (req, res) => {
    const s = await getSettings(db);
    res.json({ ...(await licenseState(db, s, central)), paid_until: s.paid_until ?? null, restaurant: s.license?.restaurant ?? null, company: s.license?.company ?? null, address: s.license?.url ?? (s.public_url ? new URL(s.public_url).origin : null), can_activate: link.ready(), needs_address: !central });
  });
  let last = null; // yanıt gelmezse aynı kod aynı anahtarla yeniden denenir
  app.post('/api/license/activate', ownerOnly, async (req, res) => {
    if (!link.ready()) throw new HttpError(409, 'Bu kasada aktivasyon için son kurulum dosyasını yeniden çalıştırın');
    const { url, code } = parseActivation(req.body?.code, central);
    if (last?.code !== code || last.url !== url) last = { url, code, key: `rp_${randomBytes(32).toString('base64url')}` };
    const { key } = last;
    const r = await fetch(`${url}/api/activate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, api_key: key }), redirect: 'error', signal: AbortSignal.timeout(15_000) })
      .catch(() => { throw new HttpError(502, 'Merkeze ulaşılamadı. İnterneti ve adresi kontrol edip yeniden deneyin.'); });
    const data = await r.json().catch(() => null);
    if (!r.ok || typeof data?.restaurant !== 'string') throw new HttpError(r.status >= 400 && r.status < 500 && data?.error ? 400 : 502, data?.error ?? 'Bu adreste ÇevikPOS merkezi bulunamadı');
    await link.save({ central_url: url, api_key: key });
    const put = (k, v) => db.query('insert into settings values ($1, $2) on conflict (key) do update set value = excluded.value', [k, JSON.stringify(v)]);
    await put('license', { url, restaurant: data.restaurant, company: typeof data.company === 'string' ? data.company : null, at: new Date().toISOString() });
    await put('paid_until', data.paid_until ?? null);
    await audit(db, req, 'settings_save', null, { name: `Aktivasyon: ${data.restaurant}` });
    last = null;
    res.json({ restaurant: data.restaurant, paid_until: data.paid_until ?? null });
  });
}
