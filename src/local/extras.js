import QRCode from 'qrcode';
import { moduleOpen } from './public/moduller.js';
import { networkInterfaces } from 'node:os';
import { sendImage } from '../shared/image.js';
import { HttpError, withTx } from '../shared/util.js';
import { parseIncoming, estimateTotal, rateLimit, normalizePhone } from '../shared/incoming.js';
import { uuid, optUuid, int, text, audit, getSettings } from './lib.js';
import { need, needHere, ownerOnly, levelOf } from './auth.js';
import { acceptIncoming, eventToOrder } from './orders.js';
import { randomUUID } from 'node:crypto';
import { campaignRule } from '../shared/kampanya.js';
import { videoVersion } from './medya.js';
import { planIncoming } from './ileri.js';

const found = (r, what) => { if (!r.rowCount) throw new HttpError(404, `${what} bulunamadı`); return r.rows[0]; };

// Giriş istemeyen uçlar: kiosk ekranı ve caller ID.
let lastCall = null;
// Gizli numara geçilir. Cihazın aynı çalış için art arda bildirdiği numara tek arama sayılır.
export function incomingCall(raw) {
  const phone = normalizePhone(raw);
  if (!/^\d{7,12}$/.test(phone)) return false;
  if (lastCall?.phone === phone && Date.now() - lastCall.at < 15_000) lastCall.at = Date.now();
  else lastCall = { id: randomUUID(), phone, at: Date.now() };
  return true;
}
export function mountPublic(app, db) {
  const kioskOn = async (req, res, next) => { const s = await getSettings(db); if (!s.kiosk_enabled || !moduleOpen(s, 'kiosk')) throw new HttpError(404, 'Kiosk kapalı'); next(); };
  app.get('/api/public/menu', kioskOn, async (req, res) => res.json({ ...(await publicMenu(db)), modes: ['takeaway'], kiosk: true, video: videoVersion() }));
  app.get('/api/public/images/:id', async (req, res) => sendImage(res, (await db.query('select data from product_images where product_id = $1', [uuid(req.params.id)])).rows[0]));
  app.post('/api/public/orders', kioskOn, rateLimit(20, 60_000), async (req, res) => {
    const order = parseIncoming({ ...req.body, type: 'takeaway' });
    const { products } = await publicMenu(db);
    const id = randomUUID();
    await saveIncoming(db, { ...order, id, source: 'kiosk', total: estimateTotal(products, order.items) });
    res.status(201).json({ id });
  });
  app.get('/api/public/orders/:id', async (req, res) => res.json(found(await db.query(
    `select i.status, i.reason, o.order_no::int from incoming_orders i left join orders o on o.id = i.order_id where i.id = $1 and i.source = 'kiosk'`, [uuid(req.params.id)]), 'Sipariş')));
  // Caller ID programı gelen aramada bu adresi çağırır: http://127.0.0.1:3000/api/caller?phone=05xxxxxxxxx
  app.get('/api/caller', async (req, res) => {
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) throw new HttpError(403, 'Yalnızca kasa bilgisayarından');
    if (!incomingCall(req.query.phone)) throw new HttpError(400, 'Telefon hatalı');
    res.json({ ok: true });
  });
}
export async function publicMenu(db) {
  const [s, categories, products] = await Promise.all([getSettings(db), db.query('select id, name, name_en from categories order by sort, name'),
    db.query('select id, category_id, name, name_en, description, description_en, contents, allergens, kcal, coalesce(takeaway_price, price) price, options, sold_out, (select hash from product_images where product_id = products.id) image from products where active and unit = \'adet\' and channel <> \'table\' order by name')]);
  // Tükenen kombo parçası menüde seçilemez.
  const out = new Set((await db.query('select id from products where sold_out or not active')).rows.map((p) => p.id));
  for (const p of products.rows) p.options = p.options.map((g) => ({ ...g, choices: g.choices.map((x) => (out.has(x.product_id) ? { ...x, out: true } : x)) }));
  return { suggest: s.suggest_category_ids, name: s.restaurant_name, privacy_text: s.privacy_text, categories: categories.rows, products: products.rows };
}
export const saveIncoming = (c, o) => c.query(
  `insert into incoming_orders(id, source, external_ref, type, table_id, name, phone, address, note, prepaid, items, total, discount, due_at)
   values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) on conflict (id) do nothing`,
  [o.id, o.source, o.external_ref ?? null, o.type, o.table_id, o.name, o.phone, o.address, o.note, o.prepaid === true, JSON.stringify(o.items), o.total, o.discount ?? 0, o.at ?? null]);

export const recentCall = async (db) => {
  if (!lastCall || Date.now() - lastCall.at > 60_000) return null;
  const c = (await db.query('select id, name from customers where phone = $1 and active', [lastCall.phone])).rows[0];
  return { id: lastCall.id, phone: lastCall.phone, customer: c ?? null };
};

export function mountExtras(app, db) {
  // Tabletlerin bağlanacağı adresler. Sanal ağ kartları da görünebildiği için hepsi listelenir.
  app.get('/api/devices', ownerOnly, async (req, res) => {
    const lan = !!process.env.POS_HOST && process.env.POS_HOST !== '127.0.0.1';
    const ips = lan ? Object.values(networkInterfaces()).flat().filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => a.address) : [];
    res.json({ lan, addresses: await Promise.all(ips.map(async (ip) => { const url = `http://${ip}:${req.socket.localPort}/`; return { url, svg: await QRCode.toString(url, { type: 'svg', margin: 1 }) }; })) });
  });
  // Onay bekleyen siparişler ------------------------------------------------------
  app.get('/api/incoming', need('order'), async (req, res) => {
    const { rows } = await db.query(
      `select i.id, i.source, i.type, i.name, i.phone, i.address, i.note, i.prepaid, i.total, i.created_at, i.due_at, i.status, i.reason, t.area || ' ' || t.name table_name,
         (select json_agg(json_build_object('qty', x->'qty', 'line', x->'line', 'removable', x->'removable', 'note', x->'note', 'name', coalesce(p.name, x->>'name'),
            'options', coalesce(x->'extras', (select jsonb_agg(p.options->((s->>0)::int)->'choices'->((s->>1)::int)->>'name') from jsonb_array_elements(x->'options') s))))
          from jsonb_array_elements(i.items) x left join products p on p.id = (x->>'product_id')::uuid) items
       from incoming_orders i left join dining_tables t on t.id = i.table_id where i.status in ('pending', 'planned') order by i.status, coalesce(i.due_at, i.created_at)`);
    res.json(rows);
  });
  // Onaylandıktan sonra platformun iptal ettiği siparişler; kasiyer görene kadar uyarı kalır.
  app.get('/api/incoming/cancelled', need('order'), async (req, res) => res.json((await db.query(
    `select i.id, i.source, i.name, i.external_ref, i.cancelled_at, i.notice, o.id order_id, o.order_no::int, o.status from incoming_orders i left join orders o on o.id = i.order_id
     where (i.cancelled_at is not null or i.notice is not null) and not i.cancel_seen order by i.created_at`)).rows));
  app.post('/api/incoming/:id/seen', need('order'), async (req, res) => res.json(found(await db.query(
    'update incoming_orders set cancel_seen = true where id = $1 and (cancelled_at is not null or notice is not null) returning id', [uuid(req.params.id)]), 'Sipariş')));
  app.post('/api/incoming/:id/accept', need('order'), async (req, res) => {
    const id = uuid(req.params.id); res.json((req.body?.now !== true && (await planIncoming(db, id, req.user))) || await acceptIncoming(db, id, req.user, req.body?.missing));
  });
  app.post('/api/incoming/:id/reject', need('order'), async (req, res) => {
    const reason = text(req.body?.reason, 100, 'red sebebi');
    const id = uuid(req.params.id);
    await withTx(db, async (c) => {
      const o = (await c.query(`update incoming_orders set status = 'rejected', reason = $2, reported = false where id = $1 and status in ('pending', 'planned') returning source, total`, [id, reason])).rows[0];
      if (!o) throw new HttpError(409, 'Sipariş zaten işlenmiş');
      await audit(c, req, 'incoming_reject', null, { name: o.source, amount: o.total, reason });
    });
    res.json({ ok: true });
  });

  // Kampanyalar ---------------------------------------------------------------------
  const campaign = (b = {}) => {
    const time = (v) => { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v ?? '')) throw new HttpError(400, 'Saat 14:30 gibi olmalı'); return v; };
    if (!Array.isArray(b.days) || !b.days.length || b.days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) throw new HttpError(400, 'En az bir gün seçin');
    const r = campaignRule(b); const product = optUuid(b.product_id); const gift = r.kind === 'gift' ? uuid(b.gift_product_id) : null;
    if (gift && gift === product) throw new HttpError(400, 'Aynı ürün hediye edilecekse “3 al 2 öde” türünü seçin');
    return [text(b.name, 60, 'kampanya adı'), r.percent, product ? null : optUuid(b.category_id), b.days, time(b.start_time), time(b.end_time), b.active !== false, r.kind, r.buy_qty, r.pay_qty, r.gift_qty, product, gift];
  };
  app.get('/api/campaigns', need('menu'), async (req, res) => res.json((await db.query(
    `select id, name, kind, percent, buy_qty, pay_qty, gift_qty, product_id, gift_product_id, category_id, days, to_char(start_time, 'HH24:MI') start_time, to_char(end_time, 'HH24:MI') end_time, active from campaigns order by active desc, name`)).rows));
  app.post('/api/campaigns', need('menu'), async (req, res) => res.status(201).json((await db.query(
    'insert into campaigns(name, percent, category_id, days, start_time, end_time, active, kind, buy_qty, pay_qty, gift_qty, product_id, gift_product_id) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id', campaign(req.body))).rows[0]));
  app.put('/api/campaigns/:id', need('menu'), async (req, res) => res.json(found(await db.query(
    'update campaigns set name = $1, percent = $2, category_id = $3, days = $4, start_time = $5, end_time = $6, active = $7, kind = $8, buy_qty = $9, pay_qty = $10, gift_qty = $11, product_id = $12, gift_product_id = $13 where id = $14 returning id', [...campaign(req.body), uuid(req.params.id)]), 'Kampanya')));

  // Rezervasyon -----------------------------------------------------------------------
  const reservation = (b = {}) => {
    const at = new Date(b.at);
    if (typeof b.at !== 'string' || Number.isNaN(at.getTime())) throw new HttpError(400, 'Geçersiz tarih');
    const kind = b.kind ?? 'table';
    if (!['table', 'event', 'wait'].includes(kind)) throw new HttpError(400, 'Geçersiz tür');
    const customer = optUuid(b.customer_id);
    if (kind === 'event' && !customer) throw new HttpError(400, 'Etkinlik için müşteri seçin');
    return [text(b.name, 60, 'ad'), text(b.phone, 20, 'telefon', false), at, int(b.party, 1, 500, 'kişi sayısı'), optUuid(b.table_id), text(b.note, 300, 'not', false),
      kind, customer, int(b.price ?? 0, 0, 100_000_000, 'tutar'), text(b.menu, 2000, 'menü', false), text(b.place, 200, 'yer', false)];
  };
  app.get('/api/reservations', need('order'), async (req, res) => res.json((await db.query(
    `select r.id, r.name, r.phone, r.at, r.party, r.table_id, t.area || ' ' || t.name table_name, r.note, r.status, r.kind, r.customer_id, r.price, r.menu, r.place, r.source, r.created_at,
       coalesce((select -balance from customer_money(r.customer_id)), 0) credit
     from reservations r left join dining_tables t on t.id = r.table_id where r.at > now() - interval '12 hours' or r.status = 'requested' order by r.at limit 300`)).rows));
  // Etkinlikte fiyat da belirlendiği için fiyat yetkisi gerekir.
  const mayPrice = async (req, id = null) => {
    const old = id && (await db.query('select kind from reservations where id = $1', [id])).rows[0];
    if ((req.body?.kind === 'event' || old?.kind === 'event') && levelOf(req.user, 'menu') !== 'allow') throw new HttpError(403, 'Etkinlik kaydı için fiyat değiştirme yetkisi gerekir');
  };
  app.post('/api/reservations/:id/order', needHere('menu'), async (req, res) => res.status(201).json(await eventToOrder(db, uuid(req.params.id), uuid(req.body?.product_id), req)));
  const noClash = async (f, id = null) => {
    if (!f[4] || f[6] === 'wait') return;
    const r = await db.query(`select name from reservations where table_id = $1 and status = 'booked' and at > $2::timestamptz - interval '2 hours' and at < $2::timestamptz + interval '2 hours' and id is distinct from $3`, [f[4], f[2], id]);
    if (r.rowCount) throw new HttpError(409, `Bu masada yakın saatte rezervasyon var: ${r.rows[0].name}`);
  };
  app.post('/api/reservations', need('order'), async (req, res) => {
    await mayPrice(req);
    const f = reservation(req.body);
    await noClash(f);
    res.status(201).json((await db.query('insert into reservations(name, phone, at, party, table_id, note, kind, customer_id, price, menu, place) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning id', f)).rows[0]);
  });
  app.put('/api/reservations/:id', need('order'), async (req, res) => {
    const id = uuid(req.params.id);
    await mayPrice(req, id);
    const f = reservation(req.body);
    const status = req.body.status ?? 'booked';
    if (!['requested', 'booked', 'seated', 'cancelled', 'no_show'].includes(status)) throw new HttpError(400, 'Geçersiz durum');
    if (status === 'booked') await noClash(f, id);
    res.json(found(await db.query('update reservations set name = $1, phone = $2, at = $3, party = $4, table_id = $5, note = $6, kind = $7, customer_id = $8, price = $9, menu = $10, place = $11, status = $12 where id = $13 returning id', [...f, status, id]), 'Rezervasyon'));
  });

  // Mesai ---------------------------------------------------------------------------------
  app.post('/api/clock', async (req, res) => {
    const out = await db.query('update time_entries set out_at = now() where user_id = $1 and out_at is null returning id', [req.user.id]);
    if (!out.rowCount) await db.query('insert into time_entries(user_id) values ($1) on conflict do nothing', [req.user.id]);
    res.json({ working: !out.rowCount });
  });

  // Masa QR kodları -----------------------------------------------------------------------
  app.get('/api/qr-codes', ownerOnly, async (req, res) => {
    const base = (await db.query(`select value from settings where key = 'public_url'`)).rows[0]?.value;
    if (!base) throw new HttpError(409, 'QR menü adresi merkeze ilk bağlantıdan sonra oluşur');
    const { rows } = await db.query('select id, area, name from dining_tables where active order by sort');
    const make = async (label, url) => ({ label, url, svg: await QRCode.toString(url, { type: 'svg', margin: 1 }) });
    res.json(await Promise.all([make('Paket ve gel-al', base), ...rows.map((t) => make(`${t.area} ${t.name}`, `${base}?t=${t.id}`))]));
  });
}
