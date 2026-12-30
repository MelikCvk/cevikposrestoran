import express from 'express';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { HttpError } from '../shared/util.js';
import { parseImage, sendImage } from '../shared/image.js';
import { parseIncoming, estimateTotal, rateLimit } from '../shared/incoming.js';

const page = fileURLToPath(new URL('../shared/menu-page', import.meta.url));
const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const hash = (s) => createHash('sha256').update(s).digest('hex');

export function mountPublicApi(app, db) {
  app.use('/m', express.static(page, { index: false }));
  app.get('/m/:slug', (req, res) => res.sendFile('index.html', { root: page }));

  const branch = async (slug) => {
    const r = (await db.query('select id, name, profile, last_seen_at > now() - interval \'3 minutes\' online from restaurants where slug = $1 and active', [slug])).rows[0];
    if (!r) throw new HttpError(404, 'Menü bulunamadı');
    return r;
  };
  const menuOf = async (id) => {
    const [categories, products] = await Promise.all([
      db.query('select id, name, name_en from categories where restaurant_id = $1 order by sort, name', [id]),
      db.query(`select id, category_id, name, name_en, description, description_en, price, coalesce(options, '[]') options, coalesce(sold_out, false) sold_out,
        (select hash from product_images m where m.restaurant_id = products.restaurant_id and m.product_id = products.id) image from products where restaurant_id = $1 and active order by name`, [id])]);
    return { categories: categories.rows, products: products.rows };
  };
  const tableOf = async (id, tableId) => (UUID.test(tableId ?? '')
    ? (await db.query(`select id, area || ' ' || name as label from dining_tables where restaurant_id = $1 and id = $2 and coalesce(active, true)`, [id, tableId])).rows[0] : null);

  app.get('/api/public/:slug/menu', rateLimit(120, 60_000), async (req, res) => {
    const r = await branch(req.params.slug);
    const table = await tableOf(r.id, req.query.t);
    const modes = table ? (r.profile.qr_ordering ? ['table'] : []) : r.profile.web_ordering ? ['takeaway', 'delivery'] : [];
    res.json({ name: r.profile.name || r.name, privacy_text: r.profile.privacy_text ?? '', ...(await menuOf(r.id)), table: table?.label ?? null, modes: r.online ? modes : [], offline: !r.online && modes.length > 0 });
  });
  app.get('/api/public/:slug/images/:id', async (req, res) => {
    if (!UUID.test(req.params.id)) throw new HttpError(400, 'Geçersiz ürün');
    sendImage(res, (await db.query('select m.data from product_images m join restaurants r on r.id = m.restaurant_id where r.slug = $1 and r.active and m.product_id = $2', [req.params.slug, req.params.id])).rows[0]);
  });
  app.post('/api/public/:slug/orders', rateLimit(6, 60_000), express.json({ limit: '50kb' }), async (req, res) => {
    const r = await branch(req.params.slug);
    const o = parseIncoming(req.body);
    if (!r.online) throw new HttpError(409, 'Restoran şu an çevrimiçi sipariş alamıyor');
    if (!(o.type === 'table' ? r.profile.qr_ordering : r.profile.web_ordering)) throw new HttpError(403, 'Bu restoran buradan sipariş almıyor');
    if (o.type === 'table' && !(await tableOf(r.id, o.table_id))) throw new HttpError(404, 'Masa bulunamadı');
    o.total = estimateTotal((await menuOf(r.id)).products, o.items);
    // Sahte sipariş yığılmasın: masa veya telefon başına en fazla 3 bekleyen sipariş.
    const waiting = await db.query(`select count(*)::int n from web_orders where restaurant_id = $1 and status = 'pending' and created_at > now() - interval '30 minutes'
      and ($2::uuid is not null and table_id = $2 or $2::uuid is null and payload->>'phone' = $3)`, [r.id, o.table_id, o.phone]);
    if (waiting.rows[0].n >= 3) throw new HttpError(429, 'Bekleyen siparişleriniz var. Onaylanmasını bekleyin.');
    const { id } = (await db.query('insert into web_orders(restaurant_id, source, table_id, payload) values ($1, $2, $3, $4) returning id',
      [r.id, o.type === 'table' ? 'qr' : 'web', o.table_id, JSON.stringify(o)])).rows[0];
    res.status(201).json({ id });
  });
  app.get('/api/public/:slug/orders/:id', rateLimit(120, 60_000), async (req, res) => {
    if (!UUID.test(req.params.id)) throw new HttpError(400, 'Geçersiz sipariş');
    const o = (await db.query('select w.status, w.reason, w.order_no::int from web_orders w join restaurants r on r.id = w.restaurant_id where r.slug = $1 and w.id = $2', [req.params.slug, req.params.id])).rows[0];
    if (!o) throw new HttpError(404, 'Sipariş bulunamadı');
    res.json(o);
  });

  // Yemek platformu köprüleri için ortak kapı. Her şubenin kendi entegrasyon anahtarı vardır.
  const integration = async (req, res, next) => {
    const key = /^Bearer (\S+)$/.exec(req.get('authorization') ?? '')?.[1];
    req.branch = key && (await db.query('select id from restaurants where integration_key_hash = $1 and active', [hash(key)])).rows[0];
    if (!req.branch) throw new HttpError(401, 'Geçersiz entegrasyon anahtarı');
    next();
  };
  app.post('/api/integration/orders', integration, express.json({ limit: '100kb' }), async (req, res) => {
    const b = req.body ?? {};
    const source = String(b.source ?? '').trim();
    const ref = String(b.external_ref ?? '').trim();
    if (!/^[a-z0-9_-]{2,30}$/.test(source) || ['pos', 'qr', 'web', 'kiosk'].includes(source) || !ref || ref.length > 100) throw new HttpError(400, 'source veya external_ref hatalı');
    if (!Array.isArray(b.items)) throw new HttpError(400, 'items eksik');
    const { products } = await menuOf(req.branch.id);
    const byName = new Map(products.map((p) => [p.name.toLocaleLowerCase('tr'), p]));
    const missing = [];
    const items = b.items.map((i) => {
      const p = i?.product_id ? products.find((x) => x.id === i.product_id) : byName.get(String(i?.name ?? '').trim().toLocaleLowerCase('tr'));
      if (!p) { missing.push(i?.name ?? i?.product_id); return null; }
      if (i.price !== undefined && (!Number.isInteger(i.price) || i.price < 0 || i.price > 10_000_000)) throw new HttpError(400, 'price kuruş cinsinden tam sayı olmalı');
      // Platformlar bizim seçenek numaralarımızı bilmez; zorunlu gruplarda ilk seçenek alınır, ayrıntı nota yazılır.
      const options = p.options.flatMap((g, n) => (g.required ? [[n, 0]] : []));
      return { product_id: p.id, qty: i.qty, note: i.note, options, price: i.price ?? p.price };
    });
    if (missing.length) throw new HttpError(422, `Menüde karşılığı olmayan ürünler: ${missing.join(', ')}`);
    const o = parseIncoming({ ...b, type: b.type ?? 'delivery', items });
    if (o.type === 'table') throw new HttpError(400, 'type takeaway veya delivery olmalı');
    // Platformda satılan fiyat esas alınır (entegrasyon anahtarı güvenilir kaynaktır).
    o.items = o.items.map((i, n) => ({ ...i, unit_price: items[n].price }));
    o.total = o.items.reduce((a, i) => a + i.unit_price * i.qty, 0);
    o.prepaid = b.prepaid === true;
    const r = await db.query(`insert into web_orders(restaurant_id, source, external_ref, payload) values ($1, $2, $3, $4)
      on conflict (restaurant_id, source, external_ref) do nothing returning id`, [req.branch.id, source, ref, JSON.stringify(o)]);
    const id = r.rows[0]?.id ?? (await db.query('select id from web_orders where restaurant_id = $1 and source = $2 and external_ref = $3', [req.branch.id, source, ref])).rows[0].id;
    res.status(r.rowCount ? 201 : 200).json({ id });
  });
  // Köprü tükenen ürünü ve fiyatı buradan izleyip platformda kapatır.
  app.get('/api/integration/menu', integration, async (req, res) => res.json(await menuOf(req.branch.id)));
  app.post('/api/integration/orders/:id/cancel', integration, async (req, res) => {
    const { id } = req.params;
    const o = UUID.test(id) && (await db.query('select status, pulled_at from web_orders where id = $1 and restaurant_id = $2', [id, req.branch.id])).rows[0];
    if (!o) throw new HttpError(404, 'Sipariş bulunamadı');
    if (o.status === 'accepted') throw new HttpError(409, 'Sipariş onaylanmış; restoranı arayın');
    const direct = await db.query(`update web_orders set status = 'rejected', reason = 'Platform iptal etti', payload = null where id = $1 and status = 'pending' and pulled_at is null`, [id]);
    if (!direct.rowCount && o.status === 'pending') await db.query(`insert into commands(restaurant_id, type, payload) values ($1, 'incoming_cancel', $2)`, [req.branch.id, JSON.stringify({ id })]);
    // Kesin sonuç siparişin durumundan okunur; şube o anda onaylamış olabilir.
    res.status(202).json({ requested: true });
  });
  app.get('/api/integration/orders/:id', integration, async (req, res) => {
    const o = UUID.test(req.params.id) && (await db.query(`select w.status, w.reason, w.order_no::int, o.delivery_status, o.status order_status from web_orders w
      left join orders o on o.restaurant_id = w.restaurant_id and o.order_no = w.order_no where w.id = $1 and w.restaurant_id = $2`, [req.params.id, req.branch.id])).rows[0];
    if (!o) throw new HttpError(404, 'Sipariş bulunamadı');
    res.json(o);
  });
}

// Şubenin çektiği kutu: yeni siparişler ve merkezden gelen menü değişiklikleri.
export function mountInbox(sync, db) {
  sync.post('/profile', async (req, res) => {
    const b = req.body ?? {};
    await db.query('update restaurants set profile = $2 where id = $1', [req.restaurant.id,
      JSON.stringify({ name: String(b.name ?? '').slice(0, 80), qr_ordering: b.qr_ordering === true, web_ordering: b.web_ordering === true, privacy_text: String(b.privacy_text ?? '').slice(0, 5000) })]);
    // Eski sürüm şube fotoğraf listesi göndermez; o zaman hiçbir şeye dokunulmaz.
    let missing = [];
    if (Array.isArray(b.images)) {
      const list = b.images.slice(0, 2000).filter((x) => UUID.test(x?.id ?? '') && typeof x.hash === 'string');
      const have = new Map((await db.query('select product_id, hash from product_images where restaurant_id = $1', [req.restaurant.id])).rows.map((r) => [r.product_id, r.hash]));
      missing = list.filter((x) => have.get(x.id) !== x.hash).map((x) => x.id).slice(0, 5);
      const keep = new Set(list.map((x) => x.id)); const gone = [...have.keys()].filter((k) => !keep.has(k));
      if (gone.length) await db.query('delete from product_images where restaurant_id = $1 and product_id = any($2::uuid[])', [req.restaurant.id, gone]);
    }
    const sub = (await db.query('select paid_until::text from restaurants where id = $1', [req.restaurant.id])).rows[0];
    res.json({ slug: req.restaurant.slug, paid_until: sub.paid_until, missing_images: missing });
  });
  sync.post('/images', async (req, res) => {
    if (!UUID.test(req.body?.id ?? '')) throw new HttpError(400, 'Geçersiz ürün');
    const { data, hash: h } = parseImage(req.body.data);
    await db.query(`insert into product_images values ($1, $2, $3, $4) on conflict (restaurant_id, product_id) do update set hash = excluded.hash, data = excluded.data`, [req.restaurant.id, req.body.id, h, data]);
    res.json({ ok: true });
  });
  sync.get('/inbox', async (req, res) => {
    const id = req.restaurant.id;
    // Saatlerce kapalı kalan şubeye bayat sipariş düşmesin.
    await db.query(`update web_orders set status = 'rejected', reason = 'Restoran yanıt vermedi', payload = null where restaurant_id = $1 and status = 'pending' and pulled_at is null and created_at < now() - interval '30 minutes'`, [id]);
    const [orders, commands] = await Promise.all([
      db.query(`select id, source, external_ref, payload from web_orders where restaurant_id = $1 and status = 'pending' and pulled_at is null order by created_at limit 50`, [id]),
      db.query('select id, type, payload from commands where restaurant_id = $1 and done_at is null order by created_at limit 200', [id])]);
    res.json({ orders: orders.rows, commands: commands.rows });
  });
  sync.post('/inbox/ack', async (req, res) => {
    const id = req.restaurant.id;
    const list = (v) => (Array.isArray(v) ? v.slice(0, 500) : []);
    await db.query('update web_orders set pulled_at = now() where restaurant_id = $1 and id = any($2::uuid[]) and pulled_at is null', [id, list(req.body?.pulled)]);
    for (const s of list(req.body?.statuses)) {
      if (!['accepted', 'rejected'].includes(s?.status)) throw new HttpError(400, 'Geçersiz durum');
      const missing = list(s.missing).filter((m) => Number.isInteger(m?.line) && Number.isInteger(m.qty) && m.line >= 0 && m.qty > 0).map(({ line, qty }) => ({ line, qty }));
      await db.query('update web_orders set status = $3, reason = $4, order_no = $5, platform_missing = $6, payload = null where restaurant_id = $1 and id = $2', [id, s.id, s.status, s.reason ?? null, s.order_no ?? null, missing.length ? JSON.stringify(missing) : null]);
    }
    for (const c of list(req.body?.commands)) await db.query('update commands set done_at = now(), error = $3 where restaurant_id = $1 and id = $2', [id, c.id, c.error ?? null]);
    res.json({ ok: true });
  });
}
