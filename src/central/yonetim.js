// Şube yönetimi: duyuru, kampanya, kupon, menü kopyalama, denetim, değerlendirme, destek, franchise bedeli.
import { campaignRule } from '../shared/kampanya.js';
import express from 'express';
import { randomInt } from 'node:crypto';
import { HttpError, withTx } from '../shared/util.js';
import { hashPin } from '../shared/pin.js';
import { ownBranches, only } from './firma.js';
import { branchMenu } from './sablon.js';
import { parseImage, sendImage } from '../shared/image.js';

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const id = (v) => { if (!UUID.test(v ?? '')) throw new HttpError(400, 'Geçersiz kayıt'); return v; };
const str = (v, max, required = true) => { const s = typeof v === 'string' ? v.trim() : ''; if ((required && !s) || s.length > max) throw new HttpError(400, 'Eksik veya hatalı bilgi'); return s; };
const num = (v, min, max, label = 'sayı') => { if (!Number.isInteger(v) || v < min || v > max) throw new HttpError(400, `Geçersiz ${label}`); return v; };
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const grade = (score) => (score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : 'D');

export function mountManagement(app, db) {
  const json = express.json({ limit: '500kb' });
  const ids = async (req, mixed) => { const b = req.body; if (!Array.isArray(b?.restaurant_ids) || !b.restaurant_ids.length) throw new HttpError(400, 'Şube seçin'); return ownBranches(db, req, b.restaurant_ids, mixed); };
  // Kaynak ve hedef aynı firmada olmalı.
  const fromTo = async (req) => { const from = id(req.body?.from); const to = (await ids(req)).filter((x) => x !== from); if (!to.length) throw new HttpError(400, 'Hedef şube seçin'); await ownBranches(db, req, [from, ...to]); return [from, to]; };
  const OF = '($1::uuid is null or r.company_id = $1)';
  const send = async (c, to, type, payload) => (await c.query('insert into commands(restaurant_id, type, payload) select id, $2, $3 from restaurants where id = any($1::uuid[]) and active', [to, type, JSON.stringify(payload)])).rowCount;

  app.get('/api/panel/sent', async (req, res) => res.json((await db.query(`select c.id, c.type, r.name restaurant, coalesce(c.payload->>'title', nullif(c.payload->>'name', ''), c.payload->>'code', '') title, c.created_at, c.done_at, c.error
    from commands c join restaurants r on r.id = c.restaurant_id where c.type in ('message', 'campaign', 'voucher', 'menu_copy', 'roles', 'staff', 'printer', 'branch_settings', 'customer_limit', 'stock_items') and ${OF} order by c.created_at desc limit 100`, [req.company])).rows));
  app.post('/api/panel/messages', json, async (req, res) => res.json({ sent: await send(db, await ids(req, true), 'message', { title: str(req.body.title, 200), body: str(req.body.body, 4000, false) }) }));
  app.post('/api/panel/campaigns', json, async (req, res) => {
    const b = req.body ?? {}; const time = (v) => { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v ?? '')) throw new HttpError(400, 'Saat 14:30 gibi olmalı'); return v; };
    if (!Array.isArray(b.days) || !b.days.length || b.days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) throw new HttpError(400, 'En az bir gün seçin'); const rule = campaignRule(b);
    res.json({ sent: await send(db, await ids(req), 'campaign', { name: str(b.name, 60), ...rule, product: str(b.product, 80, false), gift_product: str(b.gift_product, 80, rule.kind === 'gift'), category: str(b.category, 60, false), days: b.days, start_time: time(b.start_time), end_time: time(b.end_time), active: b.active !== false }) });
  });
  // Aynı kod her şubede açılır. Kullanım hakkı şube başınadır: şubeler birbirinin kullanımını görmez.
  app.post('/api/panel/vouchers', json, async (req, res) => {
    const b = req.body ?? {}; if (!['percent', 'amount'].includes(b.kind)) throw new HttpError(400, 'Geçersiz kupon türü');
    const code = str(b.code, 40, false).toUpperCase() || Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
    if (b.expires_on && !/^\d{4}-\d{2}-\d{2}$/.test(b.expires_on)) throw new HttpError(400, 'Geçersiz tarih');
    const v = { code, name: str(b.name, 60, false), kind: b.kind, value: num(b.value, 1, b.kind === 'percent' ? 100 : 100_000_000, 'indirim'), min_total: num(b.min_total ?? 0, 0, 100_000_000, 'en az tutar'), max_uses: num(b.max_uses ?? 1, 1, 100_000, 'kullanım hakkı'), expires_on: b.expires_on || null };
    res.json({ code, sent: await send(db, await ids(req), 'voucher', v) });
  });
  // Personel, yetki, yazıcı ve ayar. Şube, Ayarlar > Genel bölümünden izin vermediyse uygulamaz ve hata döner.
  app.get('/api/panel/push/roles/:id', async (req, res) => { const [branch] = await ownBranches(db, req, [req.params.id]); res.json((await db.query('select name from roles where restaurant_id = $1 and not is_owner order by name', [branch])).rows); });
  app.post('/api/panel/push/roles', json, async (req, res) => {
    const [from, to] = await fromTo(req);
    const roles = (await db.query('select name, permissions, discount_limit from roles where restaurant_id = $1 and not is_owner order by name', [from])).rows; if (!roles.length) throw new HttpError(409, 'Kaynak şubede rol yok');
    res.json({ sent: await send(db, to, 'roles', { title: roles.map((r) => r.name).join(', ').slice(0, 200), roles }) });
  });
  app.post('/api/panel/push/staff', json, async (req, res) => {
    const b = req.body ?? {};
    res.json({ sent: await send(db, await ids(req), 'staff', { name: str(b.name, 60), role: str(b.role, 40), active: b.active !== false, is_courier: b.is_courier === true, ...(b.pin && { pin_hash: await hashPin(b.pin) }) }) });
  });
  app.post('/api/panel/push/printer', json, async (req, res) => {
    const b = req.body ?? {}; const host = str(b.host, 100); if (!/^[A-Za-z0-9.-]+$/.test(host)) throw new HttpError(400, 'Yazıcı adresi 192.168.1.50 gibi olmalı');
    if (![32, 42, 48].includes(b.width)) throw new HttpError(400, 'Geçersiz kağıt genişliği');
    res.json({ sent: await send(db, await ids(req), 'printer', { name: str(b.name, 40), host, port: num(b.port, 1, 65535, 'port'), width: b.width, active: b.active !== false, per_item: b.per_item === true, kitchen: b.kitchen === true, receipt: b.receipt === true, categories: Array.isArray(b.categories) ? b.categories.slice(0, 50).map((k) => str(k, 60)) : [] }) });
  });
  app.post('/api/panel/push/settings', json, async (req, res) => {
    const b = req.body ?? {}; const p = {};
    if (b.receipt_footer) p.receipt_footer = str(b.receipt_footer, 120);
    if (Array.isArray(b.void_reasons) && b.void_reasons.length) p.void_reasons = b.void_reasons.slice(0, 12).map((x) => str(x, 60));
    for (const k of ['require_shift', 'ask_guests', 'serve_tracking']) if (typeof b[k] === 'boolean') p[k] = b[k];
    if (!Object.keys(p).length) throw new HttpError(400, 'Değiştirilecek en az bir ayar seçin');
    res.json({ sent: await send(db, await ids(req), 'branch_settings', { title: `${Object.keys(p).length} ayar`, ...p }) });
  });
  app.post('/api/panel/menu/copy', json, async (req, res) => {
    const [from, to] = await fromTo(req);
    // Reçete yalnız menü şablonuyla gider.
    const categories = (await branchMenu(db, from)).map((k) => ({ ...k, products: k.products.map(({ recipe: _, ...p }) => p) }));
    if (!categories.length) throw new HttpError(409, 'Kaynak şubede satışta ürün yok');
    res.json({ sent: await send(db, to, 'menu_copy', { title: `${categories.reduce((a, k) => a + k.products.length, 0)} ürün`, prices: req.body.prices === true, categories }) });
  });

  // Denetim -------------------------------------------------------------------------
  app.get('/api/panel/audits', async (req, res) => {
    const [forms, audits] = await Promise.all([db.query('select id, name, items, active from audit_forms order by active desc, name'),
      db.query(`select a.id, (select coalesce(json_agg(json_build_object('id', f.id, 'item', f.item) order by f.item), '[]') from audit_photos f where f.audit_id = a.id) photos, a.auditor, a.answers, a.score, a.grade, a.note, a.created_at, f.name form, r.name restaurant from audits a join audit_forms f on f.id = a.form_id join restaurants r on r.id = a.restaurant_id where ${OF} order by a.created_at desc limit 200`, [req.company])]);
    res.json({ forms: forms.rows, audits: audits.rows });
  });
  const form = (b = {}) => {
    if (!Array.isArray(b.items) || !b.items.length || b.items.length > 100) throw new HttpError(400, 'En az bir soru yazın');
    return [str(b.name, 80), JSON.stringify(b.items.map((i) => ({ label: str(i?.label, 200), weight: num(i.weight ?? 1, 1, 100, 'puan') }))), b.active !== false];
  };
  app.post('/api/panel/audit-forms', json, async (req, res) => res.status(201).json((await db.query('insert into audit_forms(name, items, active) values ($1, $2, $3) returning id', form(req.body))).rows[0]));
  app.put('/api/panel/audit-forms/:id', json, async (req, res) => {
    if (!(await db.query('update audit_forms set name = $1, items = $2, active = $3 where id = $4', [...form(req.body), id(req.params.id)])).rowCount) throw new HttpError(404, 'Form bulunamadı');
    res.json({ ok: true });
  });
  // Her soru: tam (1), kısmen (0,5), hayır (0) veya kapsam dışı (null). Puan yüzde olarak hesaplanır; sonuç şubeye mesaj olarak gider.
  app.post('/api/panel/audits', json, async (req, res) => {
    const b = req.body ?? {}; const f = (await db.query('select * from audit_forms where id = $1 and active', [id(b.form_id)])).rows[0]; if (!f) throw new HttpError(404, 'Form bulunamadı');
    if (!Array.isArray(b.answers) || b.answers.length !== f.items.length) throw new HttpError(409, 'Form değişmiş, yeniden açın');
    const answers = f.items.map((q, n) => { const a = b.answers[n] ?? {}; if (![1, 0.5, 0, null].includes(a.value)) throw new HttpError(400, `Yanıt eksik: ${q.label}`); return { ...q, value: a.value, note: str(a.note, 300, false) }; });
    const asked = answers.filter((a) => a.value !== null); if (!asked.length) throw new HttpError(400, 'En az bir soruyu yanıtlayın');
    const score = Math.round((asked.reduce((s, a) => s + a.weight * a.value, 0) * 100) / asked.reduce((s, a) => s + a.weight, 0)); const g = grade(score);
    const auditor = str(b.auditor, 60); const note = str(b.note, 1000, false); const branch = id(b.restaurant_id);
    const audit = await withTx(db, async (c) => {
      const row = (await c.query('insert into audits(form_id, restaurant_id, auditor, answers, score, grade, note) values ($1, $2, $3, $4, $5, $6, $7) returning id', [f.id, branch, auditor, JSON.stringify(answers), score, g, note])).rows[0];
      const missing = asked.filter((a) => a.value < 1).map((a) => `- ${a.label}${a.note ? `: ${a.note}` : ''}`).join('\n');
      await send(c, [branch], 'message', { title: `Denetim sonucu: ${f.name}, ${score} puan (${g})`, body: [note, missing && `Düzeltilecekler:\n${missing}`].filter(Boolean).join('\n\n').slice(0, 4000) });
      return row;
    });
    res.status(201).json({ id: audit.id, score, grade: g });
  });
  app.post('/api/panel/audits/:id/photos', json, async (req, res) => {
    const a = (await db.query('select answers from audits where id = $1', [id(req.params.id)])).rows[0]; if (!a) throw new HttpError(404, 'Denetim bulunamadı');
    const { data } = parseImage(req.body?.data);
    if ((await db.query('select count(*)::int n from audit_photos where audit_id = $1', [req.params.id])).rows[0].n >= 100) throw new HttpError(409, 'Bir denetime en fazla 100 fotoğraf eklenir');
    await db.query(`delete from audit_photos where created_at < now() - interval '1 year'`);
    await db.query('insert into audit_photos(audit_id, item, data) values ($1, $2, $3)', [req.params.id, num(req.body.item, 0, a.answers.length - 1, 'soru'), data]);
    res.status(201).json({ ok: true });
  });
  app.get('/api/panel/audit-photos/:id', async (req, res) => sendImage(res, (await db.query('select data from audit_photos where id = $1', [id(req.params.id)])).rows[0], 'private'));

  app.get('/api/panel/feedback', async (req, res) => {
    const [list, summary] = await Promise.all([
      db.query(`select f.score, f.comment, f.contact, f.created_at, r.name restaurant from feedback f join restaurants r on r.id = f.restaurant_id where ${OF}${only(req)} order by f.created_at desc limit 200`, [req.company]),
      db.query(`select r.name restaurant, count(*)::int n, round(avg(f.score), 1)::float score from feedback f join restaurants r on r.id = f.restaurant_id where f.created_at > now() - interval '30 days' and ${OF}${only(req)} group by r.id order by score`, [req.company])]);
    res.json({ list: list.rows, summary: summary.rows });
  });
  app.get('/api/panel/tickets', async (req, res) => res.json((await db.query(`select t.id, t.user_name, t.body, t.reply, t.closed_at, t.created_at, r.name restaurant from tickets t join restaurants r on r.id = t.restaurant_id where ${OF} order by t.closed_at is not null, t.created_at desc limit 200`, [req.company])).rows));
  app.post('/api/panel/tickets/:id/reply', json, async (req, res) => {
    const reply = str(req.body?.reply, 4000);
    await withTx(db, async (c) => {
      const t = (await c.query('update tickets set reply = $2, closed_at = now() where id = $1 returning restaurant_id, body', [id(req.params.id), reply])).rows[0]; if (!t) throw new HttpError(404, 'Talep bulunamadı');
      await send(c, [t.restaurant_id], 'message', { title: `Destek yanıtı: ${t.body.slice(0, 60)}`, body: reply });
    });
    res.json({ ok: true });
  });

  // Franchise bedeli: aylık KDV hariç satış üzerinden.
  app.get('/api/panel/royalty', async (req, res) => {
    const m = req.query.month || new Date(Date.now() - 2 * 3600_000).toISOString().slice(0, 7); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new HttpError(400, 'Geçersiz ay');
    const { rows } = await db.query(`select r.id, r.name, r.royalty_percent::float, r.ad_percent::float, coalesce(x.net, 0)::float8 net from restaurants r left join lateral (
        select sum(i.qty * i.unit_price * (1 - coalesce(o.discount_amount, 0)::numeric / nullif(o.subtotal, 0)) * 100 / (100 + i.vat_rate)) net from orders o join order_items i on i.restaurant_id = o.restaurant_id and i.order_id = o.id and i.status = 'active'
        where o.restaurant_id = r.id and o.status = 'paid' and o.business_day >= $1::date and o.business_day < $1::date + interval '1 month') x on true where r.active and ($2::uuid is null or r.company_id = $2) order by r.name`, [`${m}-01`, req.company]);
    res.json({ month: m, list: rows.map((r) => ({ ...r, royalty: Math.round((r.net * r.royalty_percent) / 100), ad: Math.round((r.net * r.ad_percent) / 100) })) });
  });
  app.put('/api/panel/royalty/:id', json, async (req, res) => {
    const pct = (v) => { if (typeof v !== 'number' || !(v >= 0 && v <= 100)) throw new HttpError(400, 'Oran 0 ile 100 arasında olmalı'); return v; };
    if (!(await db.query('update restaurants set royalty_percent = $2, ad_percent = $3 where id = $1', [id(req.params.id), pct(req.body?.royalty_percent), pct(req.body.ad_percent)])).rowCount) throw new HttpError(404, 'Şube bulunamadı');
    res.json({ ok: true });
  });
}

// Özet ekranındaki uyarılar: kural tabanlı, eşikler kasadaki raporla aynıdır.
export function branchAlerts(r, rules) {
  const tl = (k) => (k / 100).toLocaleString('tr-TR', { maximumFractionDigits: 0 }); const out = [];
  if (r.stale) out.push('15 dakikadan uzun süredir bağlantı yok');
  if (r.update_error) out.push(r.update_error);
  const gross = r.total + r.voids + r.comps;
  if (gross > 50_000 && ((r.voids + r.comps) * 100) / gross > rules.void_pct) out.push(`İptal ve ikram oranı %${Math.round(((r.voids + r.comps) * 100) / gross)}`);
  if (Math.abs(r.cash_diff ?? 0) >= rules.cash_diff) out.push(`Kasa farkı ${tl(r.cash_diff)} TL`);
  if (r.avg_total > 0 && r.day_over && r.total < r.avg_total * (1 - rules.drop_pct / 100)) out.push(`Ciro, son 4 haftanın aynı günlerinin %${Math.round((r.total * 100) / r.avg_total)}'i`);
  if (r.low_stock) out.push(`${r.low_stock} malzeme kritik seviyede`);
  for (const c of r.checks ?? []) {
    if (c.day === r.day && c.problems) out.push(`${c.name}: ${c.problems} sorun yazıldı`);
    const before = !r.day_over && c.day < r.day; // dünkü eksikler bugünün özetinde görünür
    if ((before || (r.day_over && c.day === r.day)) && c.done < c.per_day) out.push(`${c.name} ${before ? 'dün ' : ''}${c.done ? `${c.per_day} yerine ${c.done} kez yapıldı` : 'yapılmadı'}`);
  }
  if (!r.day_over && r.waiting_orders) out.push(`${r.waiting_orders} web siparişi 10 dakikadan uzun süredir onay bekliyor`);
  if (!r.day_over && r.late_tasks) out.push(`${r.late_tasks} görev gecikti`);
  return out;
}
