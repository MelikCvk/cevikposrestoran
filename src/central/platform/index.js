// Yemek platformu bağlantıları: sipariş alır, onayı ve teslimat durumunu bildirir, tükenen ürünü platformda kapatır.
import express from 'express';
import { HttpError } from '../../shared/util.js';
import { seal, unseal, PlatformError } from './ortak.js';
import { trendyol } from './trendyol.js';
import { yemeksepeti } from './yemeksepeti.js';
import { getir } from './getir.js';
import { mountHooks, getirKey } from './kancalar.js';

export const ADAPTERS = { trendyol: trendyol(), yemeksepeti: yemeksepeti(), getir: getir() };
const MENU_EVERY = '6 hours';
const STEPS = ['accept', 'missing', 'ready', 'on_way', 'delivered'];
const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function createPlatforms(db, { key = process.env.PLATFORM_KEY, adapters = ADAPTERS } = {}) {
  const ready = !!key && key.length >= 16;

  async function receive(l, o) {
    // Aynı sipariş her yoklamada yeniden görünür.
    const known = async () => (await db.query('select id from web_orders where restaurant_id = $1 and source = $2 and external_ref = $3', [l.restaurant_id, l.platform, o.ref])).rows[0]?.id;
    const old = await known();
    if (old) return old;
    // Kısmi iptalden sonra platform kalan ürünleri yeni paket numarasıyla gösterirse aynı sipariş sayılır.
    if (Array.isArray(o.data?.items)) {
      const same = (await db.query(`update web_orders set external_ref = $3, platform_sent = '{missing}' where id = (select id from web_orders where restaurant_id = $1 and source = $2 and platform_missing is not null
        and created_at > now() - interval '1 day' and platform_data->'items' @> $4::jsonb order by created_at desc limit 1) returning id`, [l.restaurant_id, l.platform, o.ref, JSON.stringify(o.data.items)])).rows[0];
      if (same) return same.id;
    }
    if (!o.items.length) throw new Error('Siparişte ürün yok');
    const ids = [...new Set(o.items.map((i) => i.external_id))];
    for (const id of ids) {
      const i = o.items.find((x) => x.external_id === id);
      await db.query('insert into platform_products(restaurant_id, platform, external_id, name) values ($1, $2, $3, $4) on conflict do nothing', [l.restaurant_id, l.platform, id, i.name]);
    }
    await matchByName(l);
    const map = new Map((await db.query('select external_id, product_id from platform_products where restaurant_id = $1 and platform = $2 and external_id = any($3)', [l.restaurant_id, l.platform, ids])).rows.map((r) => [r.external_id, r.product_id]));
    const items = o.items.map(({ external_id: id, note = '', ...i }) => ({ ...i, note, product_id: map.get(id) ?? null }));
    const total = items.reduce((a, i) => a + i.unit_price * i.qty, 0) - o.discount;
    const payload = { type: o.type, table_id: null, name: o.name, phone: '', address: o.address, note: o.note, prepaid: o.prepaid, items, discount: o.discount, total };
    await db.query(`insert into web_orders(restaurant_id, source, external_ref, payload, platform_data) values ($1, $2, $3, $4, $5) on conflict (restaurant_id, source, external_ref) do nothing`,
      [l.restaurant_id, l.platform, o.ref, JSON.stringify(payload), JSON.stringify(o.data)]);
    return known();
  }
  // Platformdaki iptal: şube henüz çekmediyse sessizce düşer, çektiyse kasaya haber gider.
  async function cancel(l, ref) {
    const o = (await db.query(`update web_orders set platform_cancelled = true where restaurant_id = $1 and source = $2 and external_ref = $3 and not platform_cancelled returning id, status`, [l.restaurant_id, l.platform, ref])).rows[0];
    if (!o || o.status === 'rejected') return;
    const direct = await db.query(`update web_orders set status = 'rejected', reason = 'Platform iptal etti', payload = null where id = $1 and status = 'pending' and pulled_at is null`, [o.id]);
    if (!direct.rowCount) await db.query(`insert into commands(restaurant_id, type, payload) values ($1, 'incoming_cancel', $2)`, [l.restaurant_id, JSON.stringify({ id: o.id })]);
  }
  // Kasada kasiyerin görmesi gereken uyarı.
  const notice = (l, id, text) => db.query(`insert into commands(restaurant_id, type, payload) values ($1, 'incoming_notice', $2)`, [l.restaurant_id, JSON.stringify({ id, text })]);
  const matchByName = (l) => db.query(
    `update platform_products x set product_id = (select p.id from products p where p.restaurant_id = x.restaurant_id and p.active and (p.id::text = x.external_id or lower(translate(p.name, 'İI', 'iı')) = lower(translate(x.name, 'İI', 'iı'))) order by p.id::text = x.external_id desc, p.id limit 1)
     where x.restaurant_id = $1 and x.platform = $2 and x.product_id is null and not x.manual`, [l.restaurant_id, l.platform]);

  async function loadMenu(l, a, c) {
    const list = await a.menu(c);
    for (const p of list) await db.query(`insert into platform_products(restaurant_id, platform, external_id, name, price) values ($1, $2, $3, $4, $5)
      on conflict (restaurant_id, platform, external_id) do update set name = excluded.name, price = excluded.price`, [l.restaurant_id, l.platform, p.id, p.name, p.price]);
    if (list.length) await db.query('delete from platform_products where restaurant_id = $1 and platform = $2 and external_id <> all($3)', [l.restaurant_id, l.platform, list.map((p) => p.id)]);
    await matchByName(l);
    await db.query('update platform_links set menu_at = now() where restaurant_id = $1 and platform = $2', [l.restaurant_id, l.platform]);
    return list.length;
  }

  // Şubedeki durumu platforma sırayla bildirir. Her adım bir kez başarılı olunca işaretlenir.
  async function report(l, a, c) {
    const { rows } = await db.query(
      `select w.id, w.external_ref ref, w.status, w.reason, w.platform_data data, w.platform_sent sent, w.platform_missing missing, o.status order_status, o.delivery_status,
         w.status = 'accepted' and (o.delivery_status in ('on_way', 'delivered') or $4 and o.opened_at < now() - make_interval(mins => $3)
           or exists (select 1 from order_items i where i.restaurant_id = o.restaurant_id and i.order_id = o.id and i.status <> 'void')
             and not exists (select 1 from order_items i where i.restaurant_id = o.restaurant_id and i.order_id = o.id and i.status <> 'void' and i.kitchen_status <> 'ready')) is_ready
       from web_orders w left join orders o on o.restaurant_id = w.restaurant_id and o.order_no = w.order_no
       where w.restaurant_id = $1 and w.source = $2 and w.platform_data is not null and w.status <> 'pending' and not w.platform_cancelled
         and not w.platform_sent && '{reject,delivered}' and w.created_at > now() - interval '1 day' and coalesce(w.platform_retry_at < now(), true) 
         and not (w.platform_sent @> '{ready}' and w.platform_data->>'own' = 'false' and (w.platform_data->>'handover' is distinct from 'true' or w.platform_sent @> '{on_way}')) order by w.created_at limit 500`,
      [l.restaurant_id, l.platform, l.prep_minutes, l.auto_ready]);
    for (const w of rows) {
      const cancelled = w.status === 'rejected' || w.order_status === 'cancelled';
      const want = cancelled ? ['reject'] : STEPS.slice(0, w.delivery_status === 'delivered' ? 5 : w.delivery_status === 'on_way' || (w.is_ready && w.data.handover) ? 4 : w.is_ready ? 3 : 2).filter((s) => s !== 'missing' || (a.missing && w.missing?.length));
      for (const step of want.filter((s) => !w.sent.includes(s))) {
        let error = null; let sent;
        try { sent = await a[step]?.(c, { id: w.id, ref: w.ref, data: w.data, reason: w.reason, missing: w.missing, prep_minutes: l.prep_minutes }); } catch (e) {
          error = e.message;
          if (!e.permanent) {
            await db.query(`update web_orders set platform_error = $2, platform_retry_at = now() + make_interval(secs => $3) where id = $1`, [w.id, error, a.gap ?? 20]);
            if (e.status === 401) throw e;
            break;
          }
          if (w.missing?.length && ['accept', 'missing'].includes(step)) await notice(l, w.id, `Eksik ürün platforma bildirilemedi (${e.message}). Platformun kendi ekranından bildirin.`);
        }
        const wait = a.gap && sent !== false;
        await db.query('update web_orders set platform_sent = array_append(platform_sent, $2), platform_error = coalesce($3, platform_error), platform_retry_at = now() + make_interval(secs => $4) where id = $1', [w.id, step, error, wait ? a.gap : 0]);
        if (wait) break;
      }
    }
  }
  // Kasada "tükendi" denen ürün platformda kapanır, geri açılınca açılır. Restoranın platformda kapattığına dokunulmaz.
  async function availability(l, a, c) {
    if (!a.setProduct) return;
    const { rows } = await db.query(`select x.external_id id, p.active and not coalesce(p.sold_out, false) as "on" from platform_products x join products p on p.restaurant_id = x.restaurant_id and p.id = x.product_id
      where x.restaurant_id = $1 and x.platform = $2 and (p.active and not coalesce(p.sold_out, false)) <> coalesce(x.available, true) limit 20`, [l.restaurant_id, l.platform]);
    for (const p of rows) {
      await a.setProduct(c, p.id, p.on, l.restaurant_id);
      await db.query('update platform_products set available = $4 where restaurant_id = $1 and platform = $2 and external_id = $3', [l.restaurant_id, l.platform, p.id, p.on]);
    }
  }

  async function runLink(l) {
    const a = adapters[l.platform]; const errors = [];
    const step = async (f) => { try { await f(); } catch (e) { if (!(e instanceof PlatformError)) console.error(`${l.platform}:`, e); errors.push(e.message); } };
    try {
      const c = unseal(key, l.credentials);
      await step(async () => {
        const r = await a.poll?.(c);
        for (const o of r?.orders ?? []) await step(() => receive(l, o));
        for (const ref of r?.cancelled ?? []) await cancel(l, ref);
      });
      await step(() => report(l, a, c));
      await step(() => availability(l, a, c));
      if (l.menu_due && a.menu) await step(() => loadMenu(l, a, c));
    } catch (e) { errors.push(e.message); }
    await db.query(`update platform_links set last_error = $3, last_ok_at = case when $3::text is null then now() else last_ok_at end where restaurant_id = $1 and platform = $2`, [l.restaurant_id, l.platform, errors[0]?.slice(0, 300) ?? null]);
  }
  let running = null;
  const tick = () => (running ??= (async () => {
    if (!ready) return;
    const { rows } = await db.query(`select l.*, coalesce(l.menu_at < now() - interval '${MENU_EVERY}', true) menu_due from platform_links l join restaurants r on r.id = l.restaurant_id where l.active and r.active`);
    await Promise.all(rows.filter((l) => adapters[l.platform]).map(runLink));
  })().finally(() => { running = null; }));

  const adapterOf = (p) => { if (!Object.hasOwn(adapters, p)) throw new HttpError(404, 'Platform bulunamadı'); return adapters[p]; };
  const find = async (req) => {
    if (!UUID.test(req.params.branch)) throw new HttpError(400, 'Geçersiz şube');
    adapterOf(req.params.platform);
    return (await db.query('select * from platform_links where restaurant_id = $1 and platform = $2', [req.params.branch, req.params.platform])).rows[0];
  };
  const must = async (req) => { const l = await find(req); if (!l) throw new HttpError(404, 'Bağlantı bulunamadı'); return l; };
  return {
    tick,
    start(ms = 10_000) { const t = setInterval(() => tick().catch((e) => console.error('Platform:', e.message)), ms); t.unref(); return () => clearInterval(t); },
    mountHooks: (app) => mountHooks(app, { db, key, ready, receive, cancel, notice, unsealOr }),
    mountPanel(app) {
      const json = express.json({ limit: '100kb' });
      app.get('/api/panel/platforms', async (req, res) => {
        const { rows } = await db.query(`select l.restaurant_id, r.name restaurant, l.platform, l.active, l.prep_minutes, l.auto_ready, l.last_ok_at, l.last_error,
            (select count(*)::int from platform_products x where x.restaurant_id = l.restaurant_id and x.platform = l.platform) products,
            (select count(*)::int from platform_products x where x.restaurant_id = l.restaurant_id and x.platform = l.platform and x.product_id is null) unmatched,
            (select count(*)::int from web_orders w where w.restaurant_id = l.restaurant_id and w.source = l.platform and w.created_at > now() - interval '1 day') orders,
            (select w.platform_error from web_orders w where w.restaurant_id = l.restaurant_id and w.source = l.platform and w.platform_error is not null and w.created_at > now() - interval '1 day' order by w.created_at desc limit 1) order_error
          from platform_links l join restaurants r on r.id = l.restaurant_id where $1::uuid is null or r.company_id = $1 order by r.name, l.platform`, [req.company]);
        res.json({ ready, links: rows, platforms: Object.entries(adapters).map(([id, a]) => ({ id, name: a.name, fields: a.fields, hint: a.hint ?? '', setup: (ready && a.setup?.(getirKey(key))) || [] })) });
      });
      app.put('/api/panel/platforms/:branch/:platform', json, async (req, res) => {
        if (!ready) throw new HttpError(409, 'Sunucuda PLATFORM_KEY tanımlı değil. README > Yemek platformları bölümüne bakın.');
        const old = await find(req); const a = adapterOf(req.params.platform); const b = req.body ?? {};
        const saved = old ? unsealOr(old) : {};
        const c = {};
        for (const [f, label, kind] of a.fields) {
          const v = typeof b.credentials?.[f] === 'string' ? b.credentials[f].trim() : '';
          c[f] = v || saved[f] || (Array.isArray(kind) ? kind[0] : '');
          if (!c[f] || c[f].length > 500 || (Array.isArray(kind) && !kind.includes(c[f]))) throw new HttpError(400, `${label} eksik veya hatalı`);
        }
        if (!Number.isInteger(b.prep_minutes) || b.prep_minutes < 5 || b.prep_minutes > 120) throw new HttpError(400, 'Hazırlama süresi 5 ile 120 dakika arasında olmalı');
        // Yanlış anahtar kaydedilip sipariş beklenmesin.
        let found; try { found = a.check ? await a.check(c) : (await a.menu(c), null); } catch (e) { throw new HttpError(422, `Bağlantı kurulamadı. ${e.message}`); }
        const other = found?.external_id && (await db.query('select r.name from platform_links l join restaurants r on r.id = l.restaurant_id where l.platform = $1 and l.external_id = $2 and l.restaurant_id <> $3', [req.params.platform, found.external_id, req.params.branch])).rows[0];
        if (other) throw new HttpError(409, `Bu platform restoranı zaten ${other.name} şubesine bağlı`);
        await db.query(`insert into platform_links(restaurant_id, platform, credentials, active, prep_minutes, auto_ready, external_id) values ($1, $2, $3, $4, $5, $6, $7)
          on conflict (restaurant_id, platform) do update set credentials = excluded.credentials, active = excluded.active, prep_minutes = excluded.prep_minutes, auto_ready = excluded.auto_ready, external_id = excluded.external_id, menu_at = null, last_error = null`,
        [req.params.branch, req.params.platform, seal(key, c), b.active !== false, b.prep_minutes, b.auto_ready === true, found?.external_id ?? null]);
        if (a.menu) await loadMenu(await must(req), a, c);
        res.json({ ok: true });
      });
      app.delete('/api/panel/platforms/:branch/:platform', async (req, res) => { const l = await must(req); await db.query('delete from platform_links where restaurant_id = $1 and platform = $2', [l.restaurant_id, l.platform]); res.json({ ok: true }); });
      app.get('/api/panel/platforms/:branch/:platform/products', async (req, res) => {
        const l = await must(req);
        const [items, products] = await Promise.all([
          db.query('select external_id, name, price, product_id from platform_products where restaurant_id = $1 and platform = $2 order by product_id is not null, name', [l.restaurant_id, l.platform]),
          db.query('select id, name, price from products where restaurant_id = $1 and active order by name', [l.restaurant_id])]);
        res.json({ items: items.rows, products: products.rows });
      });
      app.put('/api/panel/platforms/:branch/:platform/products', json, async (req, res) => {
        const l = await must(req); const list = req.body?.items;
        if (!Array.isArray(list) || list.length > 2000 || list.some((x) => typeof x?.external_id !== 'string' || (x.product_id !== null && !UUID.test(x.product_id)))) throw new HttpError(400, 'Eşleştirme hatalı');
        for (const x of list) await db.query(`update platform_products set product_id = $4, manual = true, available = null where restaurant_id = $1 and platform = $2 and external_id = $3
          and ($4::uuid is null or exists (select 1 from products where restaurant_id = $1 and id = $4))`, [l.restaurant_id, l.platform, x.external_id, x.product_id]);
        res.json({ ok: true });
      });
    },
  };
  function unsealOr(l) { try { return unseal(key, l.credentials); } catch { return {}; } }
}
