// Firmanın tek sipariş sayfası (/s/<adres>): müşteri şubesini seçer, o şubenin menüsünde sipariş verir.
import express from 'express';
import QRCode from 'qrcode';
import { fileURLToPath } from 'node:url';
import { HttpError } from '../shared/util.js';
import { rateLimit } from '../shared/incoming.js';

const page = fileURLToPath(new URL('./siparis', import.meta.url));
const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
// Şubenin sipariş saati dışında mıyız? Gece yarısını geçen saatler de olur (18:00 - 02:00).
export const WEB_CLOSED = `(r.web_from is not null and r.web_to is not null and not (case when r.web_from < r.web_to then n.t >= r.web_from and n.t < r.web_to else n.t >= r.web_from or n.t < r.web_to end))`;
export const WEB_NOW = `cross join lateral (select (now() at time zone 'Europe/Istanbul')::time t) n`;
export const WEB_HOURS = `to_char(r.web_from, 'HH24:MI') || ' - ' || to_char(r.web_to, 'HH24:MI')`;

export function mountOrderPage(app, db, branch) {
  app.use('/s', express.static(page, { index: false }));
  app.get('/s/:slug', (req, res) => res.sendFile('index.html', { root: page }));
  app.get('/api/siparis/:slug', rateLimit(120, 60_000), async (req, res) => {
    const c = (await db.query('select id, name, web_title, web_note from companies where web_slug = $1 and web_open and active', [req.params.slug])).rows[0];
    if (!c) throw new HttpError(404, 'Bu sayfa yayında değil');
    const { rows } = await db.query('select slug from restaurants where company_id = $1 and active and web_listed order by name', [c.id]);
    // Menüsü yayında olmayan şube listeye girmez.
    const list = (await Promise.all(rows.map((r) => branch(r.slug).catch((e) => { if (e.status === 404) return null; throw e; })))).filter(Boolean);
    res.json({ name: c.web_title || c.name, note: c.web_note, branches: list.map((r) => ({ name: r.profile.name || r.name, slug: r.slug, address: r.web_address, phone: r.web_phone, areas: r.web_areas, hours: r.hours, min: r.web_min, ordering: !!r.profile.web_ordering, open: !!r.profile.web_ordering && r.online && !r.closed, closed: r.closed, later: !!r.profile.web_ordering && r.online && r.closed && r.profile.web_schedule === true, reservations: !!r.profile.online_reservations && r.online })) });
  });
}

export function mountOrderPageAdmin(app, db) {
  const json = express.json({ limit: '20kb' }); const firm = (req) => { if (!req.company) throw new HttpError(400, 'Önce firma seçin'); return req.company; };
  const text = (v, max, label) => { const s = String(v ?? '').trim(); if (s.length > max) throw new HttpError(400, `${label} en çok ${max} harf olabilir`); return s; };
  const plain = (s) => s.toLocaleLowerCase('tr').replace(/[çğıöşü]/g, (c) => ({ ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' })[c]).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  app.get('/api/panel/orderpage', async (req, res) => {
    const company = firm(req); const [c, b] = await Promise.all([db.query('select name, web_slug slug, web_open open, web_title title, web_note note from companies where id = $1', [company]),
      db.query(`select r.id, r.name, r.slug, r.web_address address, r.web_phone phone, r.web_areas areas, to_char(r.web_from, 'HH24:MI') "from", to_char(r.web_to, 'HH24:MI') "to", r.web_min min, r.web_listed listed, coalesce((r.profile->>'web_ordering')::boolean, false) ordering from restaurants r where r.company_id = $1 and r.active order by r.name`, [company])]);
    const k = c.rows[0]; const url = k.slug && `${req.protocol}://${req.get('host')}/s/${k.slug}`;
    res.json({ ...k, slug: k.slug ?? plain(k.name), url, svg: url && await QRCode.toString(url, { type: 'svg', margin: 1 }), branches: b.rows });
  });
  app.put('/api/panel/orderpage', json, async (req, res) => {
    const company = firm(req); const b = req.body ?? {}; const slug = plain(String(b.slug ?? '')); if (slug.length < 3) throw new HttpError(400, 'Sayfa adresi en az 3 harf olmalı');
    await db.query('update companies set web_slug = $2, web_open = $3, web_title = $4, web_note = $5 where id = $1', [company, slug, b.open === true, text(b.title, 80, 'Başlık'), text(b.note, 300, 'Açıklama')])
      .catch((e) => { throw e.code === '23505' ? new HttpError(409, 'Bu adresi başka bir firma kullanıyor') : e; });
    res.json({ ok: true });
  });
  app.put('/api/panel/orderpage/:id', json, async (req, res) => {
    const company = firm(req); const b = req.body ?? {}; const hour = (v) => { if (!v) return null; if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new HttpError(400, 'Saati 10:00 gibi yazın'); return v; };
    const from = hour(b.from); const to = hour(b.to); if (!from !== !to) throw new HttpError(400, 'Açılış ve kapanış saatini birlikte yazın'); if (from && from === to) throw new HttpError(400, 'Açılış ve kapanış aynı olamaz; hep açıksa ikisini de boş bırakın');
    if (!Number.isInteger(b.min) || b.min < 0 || b.min > 10_000_000) throw new HttpError(400, 'En az sipariş tutarı hatalı'); const phone = text(b.phone, 20, 'Telefon'); if (phone && !/^\+?[\d ()-]{7,20}$/.test(phone)) throw new HttpError(400, 'Telefonu rakamla yazın');
    const r = UUID.test(req.params.id) && await db.query('update restaurants set web_address = $3, web_phone = $4, web_areas = $5, web_from = $6, web_to = $7, web_min = $8, web_listed = $9 where id = $1 and company_id = $2', [req.params.id, company, text(b.address, 300, 'Adres'), phone, text(b.areas, 1000, 'Teslimat bölgeleri'), from, to, b.min, b.listed !== false]);
    if (!r?.rowCount) throw new HttpError(404, 'Şube bulunamadı'); res.json({ ok: true });
  });
}
