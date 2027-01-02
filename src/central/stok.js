// Merkez stok: bütün şubelerin stoğu, ortak malzeme listesi, şube siparişlerinin onayı ve sevkiyat takibi.
import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { HttpError, withTx } from '../shared/util.js';
import { ownBranches } from './firma.js';

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const id = (v) => { if (typeof v !== 'string' || !UUID.test(v)) throw new HttpError(400, 'Geçersiz kayıt'); return v; };
const str = (v, max, label, required = true) => { const s = typeof v === 'string' ? v.trim() : ''; if ((required && !s) || s.length > max) throw new HttpError(400, `Eksik veya hatalı: ${label}`); return s; };
const qty = (v, label, min = 0) => { if (typeof v !== 'number' || !(v >= min && v <= 1e9)) throw new HttpError(400, `Geçersiz miktar: ${label}`); return Math.round(v * 1000) / 1000; };
const unit = (v) => { if (!['g', 'ml', 'adet'].includes(v)) throw new HttpError(400, 'Geçersiz birim'); return v; };
const amount = (q, u) => `${(u === 'adet' || q < 1000 ? q : q / 1000).toLocaleString('tr-TR')} ${u === 'adet' || q < 1000 ? u : u === 'g' ? 'kg' : 'lt'}`;
const text = (items) => items.map((i) => `${i.name} ${amount(i.qty, i.unit)}`).join(', ');

// Komut numarası gövdeden türetilir: aynı ileti yeniden gelirse ikinci kayıt açılmaz.
export async function forward(c, { to, from, type, payload }) {
  const h = createHash('sha256').update(`${from.id}|${type}|${payload.id}`).digest('hex');
  await c.query('insert into commands(id, restaurant_id, type, payload) values ($1, $2, $3, $4) on conflict (id) do nothing', [`${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`, to, type, JSON.stringify({ ...payload, from })]);
}
// Şubeden gelen ileti önce izlenir. Onay isteyen firmada istek, merkez onaylayana kadar karşı şubeye gitmez.
export const relay = (db, me, { to, type, payload }) => withTx(db, async (c) => {
  if (type === 'transfer_result') await c.query(`update supply_orders set status = $2, received = $3, done_at = now() where id = $1 and to_id = $4 and status = 'sent'`, [payload.id, payload.status, payload.received ? JSON.stringify(payload.received) : null, me.id]);
  else {
    const r = (await c.query(`insert into supply_orders(id, company_id, from_id, to_id, kind, items, note, user_name, status) select $1, c.id, r.id, $3, $4, $5, $6, $7, case when $4 = 'request' and c.approve_orders then 'waiting' else 'sent' end
      from restaurants r join companies c on c.id = r.company_id where r.id = $2 on conflict (id) do update set id = excluded.id returning status, from_id`, [payload.id, me.id, to, payload.kind, JSON.stringify(payload.items), String(payload.note ?? '').slice(0, 300), String(payload.user_name ?? '').slice(0, 60)])).rows[0];
    if (r.from_id !== me.id) throw new HttpError(409, 'Bu kayıt başka şubeye ait'); if (r.status !== 'sent') return;
  }
  await forward(c, { to, from: { id: me.id, name: me.name }, type, payload });
});

export function mountStockAdmin(app, db) {
  const json = express.json({ limit: '500kb' });
  const firm = async (req) => { const c = req.company; if (!c) throw new HttpError(400, 'Önce firma seçin'); return c; };
  const message = (c, to, title, body) => c.query(`insert into commands(restaurant_id, type, payload) values ($1, 'message', $2)`, [to, JSON.stringify({ title: title.slice(0, 200), body: body.slice(0, 4000) })]);

  app.get('/api/panel/stock', async (req, res) => {
    const [rows, branches, items] = await Promise.all([
      db.query(`select min(g.name) name, g.unit, json_agg(json_build_object('id', r.id, 'stock', g.stock::float, 'min', g.min_stock::float, 'cost', g.avg_cost::float)) branches from ingredients g join restaurants r on r.id = g.restaurant_id
        where g.active and r.active and ($1::uuid is null or r.company_id = $1) group by lower(g.name), g.unit order by 1`, [req.company]),
      db.query('select id, name from restaurants where active and ($1::uuid is null or company_id = $1) order by name', [req.company]),
      db.query('select id, name, unit, min_stock::float, target_stock::float, pack_qty::float from stock_items where company_id = $1 order by name', [req.company])]);
    res.json({ rows: rows.rows, branches: branches.rows, items: items.rows, approve: req.company ? (await db.query('select approve_orders from companies where id = $1', [req.company])).rows[0]?.approve_orders ?? false : null });
  });
  // Liste bütün halinde kaydedilir. fill: şubelerdeki malzemelerden başlar, var olana dokunmaz.
  app.put('/api/panel/stock/items', json, async (req, res) => {
    const company = await firm(req);
    await withTx(db, async (c) => {
      if (req.body?.fill) { await c.query(`insert into stock_items(company_id, name, unit, pack_qty) select distinct on (lower(g.name)) $1::uuid, g.name, g.unit, 1 from ingredients g join restaurants r on r.id = g.restaurant_id where r.company_id = $1 and g.active order by lower(g.name), g.stock desc on conflict do nothing`, [company]); return; }
      if (!Array.isArray(req.body?.items) || req.body.items.length > 2000) throw new HttpError(400, 'Geçersiz liste');
      const items = req.body.items.map((i) => [str(i?.name, 60, 'malzeme adı'), unit(i.unit), i.min_stock == null ? null : qty(i.min_stock, i.name), i.target_stock == null ? null : qty(i.target_stock, i.name), qty(i.pack_qty ?? 1, i.name, 0.001)]);
      if (new Set(items.map((i) => i[0].toLocaleLowerCase('tr'))).size !== items.length) throw new HttpError(409, 'Listede aynı malzeme iki kez var');
      await c.query('delete from stock_items where company_id = $1', [company]); for (const i of items) await c.query('insert into stock_items(company_id, name, unit, min_stock, target_stock, pack_qty) values ($1, $2, $3, $4, $5, $6)', [company, ...i]);
    }).catch((e) => { throw e.code === '23505' ? new HttpError(409, 'Listede aynı malzeme iki kez var') : e; });
    res.json({ ok: true });
  });
  app.post('/api/panel/stock/send', json, async (req, res) => {
    const company = await firm(req); if (!Array.isArray(req.body?.restaurant_ids) || !req.body.restaurant_ids.length) throw new HttpError(400, 'Şube seçin'); const ids = await ownBranches(db, req, req.body.restaurant_ids);
    const items = (await db.query('select name, unit, min_stock::float, target_stock::float, pack_qty::float from stock_items where company_id = $1 order by name', [company])).rows; if (!items.length) throw new HttpError(409, 'Malzeme listesi boş');
    res.json({ sent: (await db.query(`insert into commands(restaurant_id, type, payload) select id, 'stock_items', $3 from restaurants where id = any($1::uuid[]) and active and company_id = $2`, [ids, company, JSON.stringify({ title: `${items.length} malzeme`, items })])).rowCount });
  });
  app.put('/api/panel/supply/settings', json, async (req, res) => {
    const company = await firm(req); const on = req.body?.approve === true; await db.query('update companies set approve_orders = $2 where id = $1', [company, on]); res.json({ ok: true });
  });
  app.get('/api/panel/supply', async (req, res) => res.json((await db.query(`select s.id, s.kind, s.items, s.approved, s.received, s.note, s.user_name, s.status, s.decided_by, s.created_at, s.decided_at, s.done_at, s.from_id, s.to_id, f.name from_name, t.name to_name from supply_orders s join restaurants f on f.id = s.from_id join restaurants t on t.id = s.to_id
    where ($1::uuid is null or s.company_id = $1) and (s.status in ('waiting', 'sent') or s.created_at > now() - interval '60 days') order by s.status = 'waiting' desc, s.created_at desc limit 300`, [req.company])).rows));
  // Onayda miktar değiştirilebilir; isteyen şube sonucu mesajla öğrenir.
  app.post('/api/panel/supply/:id/:action', json, async (req, res) => {
    const ok = req.params.action === 'approve'; if (!ok && req.params.action !== 'reject') throw new HttpError(404, 'Bulunamadı');
    await withTx(db, async (c) => {
      const s = (await c.query(`select s.*, f.name from_name, t.name to_name from supply_orders s join restaurants f on f.id = s.from_id join restaurants t on t.id = s.to_id where s.id = $1 and ($2::uuid is null or s.company_id = $2) for update of s`, [id(req.params.id), req.company])).rows[0];
      if (!s) throw new HttpError(404, 'Sipariş bulunamadı'); if (s.status !== 'waiting') throw new HttpError(409, 'Bu sipariş zaten yanıtlanmış');
      const who = req.panelUser?.name ?? 'Merkez'; const note = str(req.body?.note, 300, 'not', false);
      if (!ok) {
        await c.query(`update supply_orders set status = 'rejected', decided_by = $2, decided_at = now(), done_at = now() where id = $1`, [s.id, who]);
        await forward(c, { to: s.from_id, from: { id: s.to_id, name: s.to_name }, type: 'transfer_result', payload: { id: s.id, status: 'rejected' } });
        await message(c, s.from_id, 'Malzeme isteğiniz onaylanmadı', [text(s.items), note && `Merkezin notu: ${note}`].filter(Boolean).join('\n')); return;
      }
      if (!Array.isArray(req.body?.qtys) || req.body.qtys.length !== s.items.length) throw new HttpError(400, 'Miktarları yazın');
      const items = s.items.map((i, n) => ({ ...i, qty: qty(req.body.qtys[n], i.name) })).filter((i) => i.qty > 0); if (!items.length) throw new HttpError(400, 'Hepsi sıfırsa siparişi reddedin');
      await c.query(`update supply_orders set status = 'sent', approved = $2, decided_by = $3, decided_at = now() where id = $1`, [s.id, JSON.stringify(items), who]);
      await forward(c, { to: s.to_id, from: { id: s.from_id, name: s.from_name }, type: 'transfer', payload: { id: s.id, kind: 'request', items, note: [s.note, note].filter(Boolean).join(' / ').slice(0, 300), user_name: s.user_name } });
      if (JSON.stringify(items) !== JSON.stringify(s.items)) await message(c, s.from_id, 'Malzeme isteğiniz değiştirilerek onaylandı', [`Onaylanan: ${text(items)}`, note && `Merkezin notu: ${note}`].filter(Boolean).join('\n'));
    });
    res.json({ ok: true });
  });
  // Merkezin açtığı sipariş: gönderecek şubeye istek olarak düşer.
  app.post('/api/panel/supply', json, async (req, res) => {
    const b = req.body ?? {}; const [from, to] = [id(b.from), id(b.to)]; if (from === to) throw new HttpError(400, 'Farklı iki şube seçin'); await ownBranches(db, req, [from, to]);
    if (!Array.isArray(b.items) || !b.items.length || b.items.length > 200) throw new HttpError(400, 'En az bir malzeme yazın');
    const items = b.items.map((i) => ({ name: str(i?.name, 60, 'malzeme'), unit: unit(i.unit), qty: qty(i.qty, i.name, 0.001) })); const sid = randomUUID(); const who = req.panelUser?.name ?? 'Merkez'; const note = str(b.note, 300, 'not', false);
    await withTx(db, async (c) => {
      const names = new Map((await c.query('select id, name, company_id from restaurants where id = any($1::uuid[]) and active', [[from, to]])).rows.map((r) => [r.id, r])); if (names.size < 2) throw new HttpError(404, 'Şube kapalı veya bulunamadı');
      // from: malı gönderen, to: malı alan. Kayıtta isteyen şube from_id'dir.
      await c.query(`insert into supply_orders(id, company_id, from_id, to_id, kind, items, approved, note, user_name, status, decided_by, decided_at) values ($1, $2, $3, $4, 'request', $5, $5, $6, $7, 'sent', $7, now())`, [sid, names.get(to).company_id, to, from, JSON.stringify(items), note, who]);
      await forward(c, { to: from, from: { id: to, name: names.get(to).name }, type: 'transfer', payload: { id: sid, kind: 'request', items, note: note || 'Merkezin siparişi', user_name: who } });
      await message(c, to, 'Merkez sizin için malzeme istedi', `${names.get(from).name} gönderecek: ${text(items)}`);
    });
    res.status(201).json({ id: sid });
  });
}
