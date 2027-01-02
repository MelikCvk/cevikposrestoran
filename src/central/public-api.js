import express from 'express';
import { relay } from './stok.js';
import { slots, slotOk } from '../shared/saat.js';
import { mountOrderPage, WEB_CLOSED, WEB_NOW, WEB_HOURS } from './siparis.js';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { HttpError } from '../shared/util.js';
import { OPEN_MODULES, closedBase, DUE } from './satis.js';
import { parseImage, sendImage } from '../shared/image.js';
import { parseIncoming, estimateTotal, rateLimit, normalizePhone } from '../shared/incoming.js';

const page = fileURLToPath(new URL('../shared/menu-page', import.meta.url));
const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const hash = (s) => createHash('sha256').update(s).digest('hex');

export function mountPublicApi(app, db) {
  app.use('/marka', express.static(fileURLToPath(new URL('../shared/marka', import.meta.url))));
  app.use('/m', express.static(page, { index: false }));
  app.get('/m/:slug', (req, res) => res.sendFile('index.html', { root: page }));

  const branch = async (slug) => {
    const r = (await db.query(`select r.id, r.name, r.profile, r.last_seen_at > now() - interval '3 minutes' online, ${OPEN_MODULES} modules, r.slug, r.web_address, r.web_phone, r.web_areas, r.web_min, to_char(r.web_from, 'HH24:MI') web_from, to_char(r.web_to, 'HH24:MI') web_to, ${WEB_HOURS} hours, ${WEB_CLOSED} closed, (select c.web_slug from companies c where c.id = r.company_id and c.web_open and c.active and r.web_listed) firm
      from restaurants r ${WEB_NOW} where r.slug = $1 and r.active`, [slug])).rows[0];
    if (!r) throw new HttpError(404, 'Menü bulunamadı');
    // Satın alınmayan veya ödemesi geciken modül burada kapanır; sipariş durumu sorgusu açık kalır.
    const has = (k) => !r.modules || r.modules.includes(k);
    if (!has('qr') && !has('online')) throw new HttpError(404, 'Bu menü şu an yayında değil');
    r.profile = { ...r.profile, qr_ordering: r.profile.qr_ordering && has('qr'), web_ordering: r.profile.web_ordering && has('online'), online_reservations: r.profile.online_reservations && has('online') };
    return r;
  };
  mountOrderPage(app, db, branch);
  // takeaway: true paket ve al götür menüsü, false masa menüsü.
  const menuOf = async (id, takeaway = true) => {
    const [categories, products] = await Promise.all([
      db.query('select id, name, name_en from categories where restaurant_id = $1 order by sort, name', [id]),
      db.query(`select id, category_id, name, name_en, description, description_en, contents, allergens, kcal, case when $2 then coalesce(takeaway_price, price) else price end price, coalesce(options, '[]') options, coalesce(sold_out, false) sold_out,
        (select hash from product_images m where m.restaurant_id = products.restaurant_id and m.product_id = products.id) image from products where restaurant_id = $1 and active and coalesce(unit, 'adet') = 'adet' and coalesce(channel, 'all') in ('all', case when $2 then 'takeaway' else 'table' end) order by name`, [id, takeaway])]);
    const out = new Set((await db.query('select id from products where restaurant_id = $1 and (sold_out or not active)', [id])).rows.map((p) => p.id));
    for (const p of products.rows) p.options = p.options.map((g) => ({ ...g, choices: g.choices.map((x) => (out.has(x.product_id) ? { ...x, out: true } : x)) }));
    return { categories: categories.rows, products: products.rows };
  };
  const tableOf = async (id, tableId) => (UUID.test(tableId ?? '')
    ? (await db.query(`select id, area || ' ' || name as label from dining_tables where restaurant_id = $1 and id = $2 and coalesce(active, true)`, [id, tableId])).rows[0] : null);

  app.get('/api/public/:slug/menu', rateLimit(120, 60_000), async (req, res) => {
    const r = await branch(req.params.slug);
    const table = await tableOf(r.id, req.query.t);
    const modes = table ? (r.profile.qr_ordering ? ['table'] : []) : r.profile.web_ordering ? ['takeaway', 'delivery'] : [];
    res.json({ name: r.profile.name || r.name, privacy_text: r.profile.privacy_text ?? '', ...(await menuOf(r.id, !table && modes.length > 0)), reservations: r.profile.online_reservations === true && r.online, table: table?.label ?? null, modes: r.online && (table || !r.closed || r.profile.web_schedule) ? modes : [], slots: !table && r.online && modes.length && r.profile.web_schedule ? slots(r.web_from, r.web_to) : [], later: !table && r.closed && r.online && r.profile.web_schedule === true, offline: !r.online && modes.length > 0, closed: !table && modes.length > 0 && r.closed ? r.hours : null, min: r.web_min, firm: table ? null : r.firm, suggest: r.profile.suggest ?? [] });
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
    if (o.type !== 'table' && req.body.at != null && req.body.at !== '') {
      if (!r.profile.web_schedule) throw new HttpError(409, 'Bu restoran ileri saatli sipariş almıyor'); if (!slotOk(req.body.at, r.web_from, r.web_to)) throw new HttpError(409, 'Seçtiğiniz saat artık uygun değil, başka saat seçin'); o.at = new Date(req.body.at).toISOString();
    }
    if (o.type !== 'table' && r.closed && !o.at) throw new HttpError(409, `Sipariş saatlerimiz: ${r.hours}`);
    if (o.type === 'table' && !(await tableOf(r.id, o.table_id))) throw new HttpError(404, 'Masa bulunamadı');
    o.total = estimateTotal((await menuOf(r.id, o.type !== 'table')).products, o.items);
    if (o.type === 'delivery' && o.total < r.web_min) throw new HttpError(409, `Paket siparişi en az ${(r.web_min / 100).toLocaleString('tr-TR')} TL olmalı`);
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

  // Rezervasyon talebi şubeye komut olarak gider, personel onaylar. İletişim bilgisi teslimden sonra silinir.
  app.post('/api/public/:slug/reservations', rateLimit(5, 10 * 60_000), express.json({ limit: '10kb' }), async (req, res) => {
    const r = await branch(req.params.slug); const b = req.body ?? {};
    if (!r.online || !r.profile.online_reservations) throw new HttpError(409, 'Restoran şu an çevrimiçi rezervasyon almıyor');
    const at = new Date(b.at); const phone = normalizePhone(b.phone); const name = String(b.name ?? '').trim();
    if (!name || name.length > 60) throw new HttpError(400, 'Adınızı yazın');
    if (!/^\d{10}$/.test(phone)) throw new HttpError(400, 'Telefon 5xx xxx xx xx biçiminde olmalı');
    if (Number.isNaN(at.getTime()) || at < Date.now() || at > Date.now() + 90 * 864e5) throw new HttpError(400, 'Önümüzdeki 90 gün içinden bir zaman seçin');
    if (!Number.isInteger(b.party) || b.party < 1 || b.party > 50) throw new HttpError(400, 'Kişi sayısı 1 ile 50 arasında olmalı');
    const waiting = await db.query(`select count(*)::int n from commands where restaurant_id = $1 and type = 'reservation' and payload->>'phone' = $2 and created_at > now() - interval '1 day'`, [r.id, phone]);
    if (waiting.rows[0].n >= 3) throw new HttpError(429, 'Talebiniz alındı, restoranın aramasını bekleyin');
    await db.query(`insert into commands(restaurant_id, type, payload) values ($1, 'reservation', $2)`, [r.id, JSON.stringify({ name, phone, at: at.toISOString(), party: b.party, note: String(b.note ?? '').trim().slice(0, 300) })]);
    res.status(201).json({ ok: true });
  });
  // Bağlantıdaki anahtar adres çubuğunda '#' sonrasındadır; sunucu günlüğüne düşmesin diye gövdede gelir.
  app.post('/api/public/:slug/balance', rateLimit(20, 60_000), express.json({ limit: '1kb' }), async (req, res) => {
    const r = await branch(req.params.slug); const token = String(req.body?.token ?? '').slice(0, 100);
    const b = (await db.query('select balance, points, updated_at from card_balances where restaurant_id = $1 and token_hash = $2', [r.id, hash(token)])).rows[0];
    if (!b) throw new HttpError(404, 'Bakiye bulunamadı. Bağlantı yeni verildiyse bir dakika sonra yeniden deneyin.');
    res.set('cache-control', 'no-store').json({ ...b, checked_at: r.online ? new Date() : b.updated_at });
  });
  app.post('/api/public/:slug/feedback', rateLimit(5, 10 * 60_000), express.json({ limit: '10kb' }), async (req, res) => {
    const r = await branch(req.params.slug); const { score, comment, contact } = req.body ?? {};
    if (!Number.isInteger(score) || score < 1 || score > 5) throw new HttpError(400, 'Puan seçin');
    // İletişim bilgisi 6 ay sonra silinir.
    await db.query(`update feedback set contact = '' where contact <> '' and created_at < now() - interval '180 days'`);
    await db.query('insert into feedback(restaurant_id, score, comment, contact) values ($1, $2, $3, $4)', [r.id, score, String(comment ?? '').trim().slice(0, 1000), String(contact ?? '').trim().slice(0, 100)]);
    res.status(201).json({ ok: true });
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
  // Muhasebe ve raporlama yazılımları için bir iş gününün satışları. Ayrı anahtar ister: sipariş köprüsü ciroyu göremez.
  app.get('/api/data/sales', async (req, res) => {
    const key = /^Bearer (rd_\S+)$/.exec(req.get('authorization') ?? '')?.[1];
    const branch = key && (await db.query('select id, name from restaurants where data_key_hash = $1 and active', [hash(key)])).rows[0];
    if (!branch) throw new HttpError(401, 'Geçersiz veri anahtarı');
    const { day } = req.query;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? '') || Number.isNaN(Date.parse(day))) throw new HttpError(400, 'day=YYYY-AA-GG yazın');
    const orders = await db.query(`select o.id, o.order_no::int, o.type, o.source, o.status, o.opened_at, o.closed_at,
        (select coalesce(json_agg(json_build_object('product_id', i.product_id, 'name', i.product_name, 'qty', i.qty, 'unit_price', i.unit_price, 'vat_rate', i.vat_rate, 'status', i.status) order by i.created_at), '[]') from order_items i where i.restaurant_id = o.restaurant_id and i.order_id = o.id) items,
        (select coalesce(json_agg(json_build_object('method', p.method, 'amount', p.amount, 'at', p.created_at) order by p.created_at), '[]') from payments p where p.restaurant_id = o.restaurant_id and p.order_id = o.id and p.business_day = $2) payments
      from orders o where o.restaurant_id = $1 and exists (select 1 from payments p where p.restaurant_id = o.restaurant_id and p.order_id = o.id and p.business_day = $2) order by o.order_no`, [branch.id, day]);
    res.json({ restaurant: branch.name, day, orders: orders.rows });
  });
}

const PEERS = `select r.id, r.name from restaurants r where r.active and r.id <> $1 and (r.company_id = (select company_id from restaurants where id = $1)
  or exists (select 1 from owner_branches a join owners o on o.id = a.owner_id and o.active join owner_branches b on b.owner_id = a.owner_id where a.restaurant_id = $1 and b.restaurant_id = r.id)) order by r.name`;
// Şubenin çektiği kutu: yeni siparişler ve merkezden gelen menü değişiklikleri.
export function mountInbox(sync, db) {
  sync.post('/profile', async (req, res) => {
    const b = req.body ?? {};
    await db.query('update restaurants set profile = $2 where id = $1', [req.restaurant.id,
      JSON.stringify({ name: String(b.name ?? '').slice(0, 80), qr_ordering: b.qr_ordering === true, web_ordering: b.web_ordering === true, web_schedule: b.web_schedule === true, online_reservations: b.online_reservations === true, suggest: Array.isArray(b.suggest) ? b.suggest.filter((x) => UUID.test(x)).slice(0, 10) : [], privacy_text: String(b.privacy_text ?? '').slice(0, 5000) })]);
    if (Array.isArray(b.devices)) await db.query('update restaurants set devices = $2, devices_at = now() where id = $1', [req.restaurant.id, JSON.stringify(b.devices.slice(0, 500).map((d) => ({ name: String(d?.name ?? '').slice(0, 40), main: d?.main === true, kind: ['main', 'till', 'mobile', 'kitchen'].includes(d?.kind) ? d.kind : undefined, last_seen_at: String(d?.last_seen_at ?? '').slice(0, 30) })))]);
    // Eski sürüm şube fotoğraf listesi göndermez; o zaman hiçbir şeye dokunulmaz.
    let missing = [];
    if (Array.isArray(b.images)) {
      const list = b.images.slice(0, 2000).filter((x) => UUID.test(x?.id ?? '') && typeof x.hash === 'string');
      const have = new Map((await db.query('select product_id, hash from product_images where restaurant_id = $1', [req.restaurant.id])).rows.map((r) => [r.product_id, r.hash]));
      missing = list.filter((x) => have.get(x.id) !== x.hash).map((x) => x.id).slice(0, 5);
      const keep = new Set(list.map((x) => x.id)); const gone = [...have.keys()].filter((k) => !keep.has(k));
      if (gone.length) await db.query('delete from product_images where restaurant_id = $1 and product_id = any($2::uuid[])', [req.restaurant.id, gone]);
    }
    const sub = (await db.query(`select r.paid_until::text, r.device_rights, ${OPEN_MODULES} modules, ${DUE} due from restaurants r where r.id = $1`, [req.restaurant.id])).rows[0];
    // Aynı firmanın veya aynı patronun şubeleri birbirine malzeme gönderebilir; başka işletmenin şubesi görünmez.
    const peers = (await db.query(PEERS, [req.restaurant.id])).rows;
    res.json({ peers, slug: req.restaurant.slug, paid_until: sub.paid_until, device_limit: null, device_rights: sub.device_rights, modules: sub.modules, closed_modules: await closedBase(db, sub.modules), due: sub.due, missing_images: missing });
  });
  sync.post('/tickets', async (req, res) => {
    const { id, body, user_name: name } = req.body ?? {};
    if (!UUID.test(id ?? '') || typeof body !== 'string' || !body.trim() || body.length > 2000) throw new HttpError(400, 'Geçersiz talep');
    await db.query('insert into tickets(id, restaurant_id, user_name, body) values ($1, $2, $3, $4) on conflict (id) do nothing', [id, req.restaurant.id, String(name ?? '').slice(0, 60), body.trim()]);
    res.json({ ok: true });
  });
  // Şubeden şubeye iletim (istek, sevkiyat, teslim sonucu).
  sync.post('/relay', async (req, res) => {
    const { to, type, payload } = req.body ?? {};
    if (!['transfer', 'transfer_result'].includes(type) || !UUID.test(payload?.id ?? '') || JSON.stringify(payload).length > 100_000) throw new HttpError(400, 'Geçersiz ileti');
    if (type === 'transfer' ? !['request', 'shipment'].includes(payload.kind) || !Array.isArray(payload.items) : !['done', 'rejected'].includes(payload.status)) throw new HttpError(400, 'Geçersiz ileti');
    if (!(await db.query(PEERS, [req.restaurant.id])).rows.some((p) => p.id === to)) throw new HttpError(403, 'Bu şubeye gönderilemez');
    await relay(db, req.restaurant, { to, type, payload });
    res.json({ ok: true });
  });
  sync.post('/balances', async (req, res) => {
    const list = Array.isArray(req.body?.items) ? req.body.items.slice(0, 500) : [];
    if (list.some((x) => !/^[0-9a-f]{64}$/.test(x?.token_hash ?? '') || (!x.gone && (!Number.isInteger(x.balance) || !Number.isInteger(x.points))))) throw new HttpError(400, 'Geçersiz bakiye');
    for (const x of list) {
      if (x.gone) await db.query('delete from card_balances where restaurant_id = $1 and token_hash = $2', [req.restaurant.id, x.token_hash]);
      else await db.query('insert into card_balances values ($1, $2, $3, $4) on conflict (restaurant_id, token_hash) do update set balance = excluded.balance, points = excluded.points, updated_at = now()', [req.restaurant.id, x.token_hash, x.balance, x.points]);
    }
    res.json({ ok: true });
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
    for (const c of list(req.body?.commands)) await db.query(`update commands set done_at = now(), error = $3, payload = case when type = 'reservation' then '{}' when type = 'staff' then payload - 'pin_hash' else payload end where restaurant_id = $1 and id = $2`, [id, c.id, c.error ?? null]);
    res.json({ ok: true });
  });
}
