import express from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { mountPublicApi, mountInbox } from './public-api.js';
import { mountUpdates, mountReleaseAdmin } from './releases.js';
import { mountOwner, mountOwnerAdmin } from './owner.js';
import { createSessions } from './oturum.js';
import { mountSales } from './satis.js';
import { mountPrivacyPage, mountLegalAdmin } from './yasal.js';
import { mountTaskSync, mountTaskAdmin, alertRules } from './gorev.js';
import { mountOrderPageAdmin } from './siparis.js';
import { leaveCompany, mountCrm, mountCrmSync } from './crm.js';
import { mountTemplates, mountTemplateSync } from './sablon.js';
import { mountStockAdmin } from './stok.js';
import { mountStaffSync, mountStaffPage, mountStaffAdmin } from './personel.js';
import { mountDemo, mountDownload } from './deneme.js';
import { mountFounder } from './kurucu.js';
import { mountPanelReport, mountReportFiles } from './rapor.js';
import { companyScope, ownBranches, only, mountCompanies } from './firma.js';
import { mountActivation, mountActivationAdmin } from './aktivasyon.js';
import { mountManagement, branchAlerts } from './yonetim.js';
import { dailyBrief } from './karne.js';
import { createPanelUsers, mountPanelUsers } from './kullanici.js';
import { createPlatforms } from './platform/index.js';
import { rateLimit } from '../shared/incoming.js';
import { HttpError, withTx, errorHandler, BUSINESS_DAY_SQL } from '../shared/util.js';

const sha256 = (s) => createHash('sha256').update(s).digest();

// Kabul edilen tablolar ve kolonlar. Bu listenin dışındaki hiçbir şey SQL'e giremez.
const ENTITIES = {
  categories: 'id uuid, name text, sort int, name_en text',
  products: 'id uuid, category_id uuid, name text, price int, vat_rate int, active boolean, options jsonb, sold_out boolean, name_en text, description text, description_en text, channel text, takeaway_price int, unit text, contents text, allergens jsonb, kcal int, half_price int, takeaway_vat_rate int',
  dining_tables: 'id uuid, area text, name text, sort int, active boolean',
  orders: 'id uuid, order_no bigint, table_id uuid, table_name text, status text, opened_at timestamptz, closed_at timestamptz, business_day date, type text, discount_kind text, discount_value int, discount_reason text, subtotal int, discount_amount int, total int, opened_by uuid, closed_by uuid, source text, courier_id uuid, delivery_status text, delivered_at timestamptz, guests int, customer_id uuid',
  order_items: 'id uuid, order_id uuid, product_id uuid, product_name text, unit_price int, vat_rate int, qty int, note text, status text, void_reason text, kitchen_status text, created_at timestamptz, sent_at timestamptz, options jsonb, created_by uuid, list_price int, campaign text, ready_at timestamptz, weight int',
  payments: 'id uuid, order_id uuid, method text, amount int, created_at timestamptz, business_day date, shift_id uuid, created_by uuid, refund_of uuid, reason text, detail text',
  roles: 'id uuid, name text, is_owner boolean, permissions jsonb, discount_limit int',
  users: 'id uuid, name text, role_id uuid, active boolean, is_courier boolean',
  ingredients: 'id uuid, name text, unit text, stock numeric, min_stock numeric, avg_cost numeric, active boolean',
  audit_log: 'id uuid, at timestamptz, business_day date, user_id uuid, user_name text, approver_id uuid, approver_name text, action text, order_id uuid, detail jsonb',
  cash_shifts: 'id uuid, business_day date, opened_at timestamptz, opened_by uuid, opening_amount int, closed_at timestamptz, closed_by uuid, expected_cash int, counted_cash int, note text, expected_card int, counted_card int',
  cash_movements: 'id uuid, shift_id uuid, kind text, amount int, reason text, user_id uuid, created_at timestamptz',
};
const UPSERT = new Map(Object.entries(ENTITIES).map(([table, def]) => {
  const cols = def.split(', ').map((c) => c.split(' ')[0]);
  const set = ['version', ...cols.filter((c) => c !== 'id')].map((c) => `${c} = excluded.${c}`).join(', ');
  return [table, `insert into ${table}(restaurant_id, version, ${cols.join(', ')})
    select $1, $2, ${cols.map((c) => `r.${c}`).join(', ')} from jsonb_to_record($3::jsonb) as r(${def})
    on conflict (restaurant_id, id) do update set ${set} where ${table}.version < excluded.version`];
}));

function slugOf(name) {
  const map = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };
  const base = name.toLocaleLowerCase('tr').replace(/[çğıöşü]/g, (c) => map[c]).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return `${base || 'sube'}-${randomBytes(3).toString('hex')}`;
}
// Firma verilmezse şubenin adıyla yeni firma açılır.
export async function addRestaurant(db, name, companyId = null) {
  const apiKey = `rp_${randomBytes(32).toString('base64url')}`;
  const { rows } = await db.query(
    `with firma as (insert into companies(name) select $1 where $4::uuid is null returning id)
     insert into restaurants(name, api_key_hash, slug, company_id) values ($1, $2, $3, coalesce($4::uuid, (select id from firma))) returning id, company_id`, [name, sha256(apiKey).toString('hex'), slugOf(name), companyId]);
  return { id: rows[0].id, company_id: rows[0].company_id, apiKey };
}

export function createCentralApp(db, { panelPassword, platforms = createPlatforms(db), demo = {} }) {
  if (!panelPassword || panelPassword.length < 12) throw new Error('PANEL_PASSWORD en az 12 karakter olmalı');
  const passwordHash = sha256(panelPassword);
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY)); // Caddy arkasında 1
  app.use((req, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' }); next(); });
  app.get('/healthz', async (req, res) => { await db.query('select 1'); res.json({ ok: true }); });

  // --- Restoranlardan veri alma ---
  const sync = express.Router();
  // Restoran, gövdeden değil anahtardan belirlenir: kimse başkası adına veri yazamaz.
  sync.use(async (req, res, next) => {
    const key = /^Bearer (\S+)$/.exec(req.get('authorization') ?? '')?.[1];
    const { rows } = key
      ? await db.query('update restaurants set last_seen_at = now(), app_version = $2, update_error = $3 where api_key_hash = $1 and active returning id, name, slug, pilot, last_seq::int, last_entity_id',
        [sha256(key).toString('hex'), req.get('x-app-version')?.slice(0, 20) ?? null, req.get('x-update-error')?.slice(0, 200) ?? null])
      : { rows: [] };
    if (!rows[0]) throw new HttpError(401, 'Geçersiz API anahtarı');
    req.restaurant = rows[0];
    next();
  });
  sync.use(express.json({ limit: '5mb' }));

  sync.get('/hello', (req, res) => {
    const r = req.restaurant;
    res.json({ restaurant: r.name, last: { seq: r.last_seq, entity_id: r.last_entity_id } });
  });

  sync.post('/events', async (req, res) => {
    const events = req.body?.events;
    if (!Array.isArray(events) || !events.length || events.length > 500) throw new HttpError(400, 'Geçersiz kayıt listesi');
    for (const e of events) {
      if (!UPSERT.has(e?.entity) || !Number.isSafeInteger(e.seq) || e.seq < 1 || !e.payload || e.payload.id !== e.entity_id) {
        throw new HttpError(400, 'Geçersiz kayıt');
      }
    }
    const last = events.reduce((a, b) => (b.seq > a.seq ? b : a));
    try {
      await withTx(db, async (c) => {
        for (const e of events) await c.query(UPSERT.get(e.entity), [req.restaurant.id, e.seq, JSON.stringify(e.payload)]);
        await c.query('update restaurants set last_seq = $2, last_entity_id = $3 where id = $1 and last_seq < $2',
          [req.restaurant.id, last.seq, last.entity_id]);
      });
    } catch (err) {
      // 22xxx / 23xxx: verinin kendisi hatalı (tip, boş alan)
      if (/^2[23]/.test(err.code ?? '')) throw new HttpError(422, `Kayıt işlenemedi: ${err.message}`);
      throw err;
    }
    res.json({ accepted: events.length });
  });

  sync.get('/daily', async (req, res) => {
    const days = Math.min(Math.max(Number.parseInt(req.query.days, 10) || 7, 1), 90);
    const { rows } = await db.query(
      `select business_day::text as day, count(*)::float8 n, sum(amount)::float8 total from payments
       where restaurant_id = $1 and business_day >= ${BUSINESS_DAY_SQL} - $2::int group by 1`, [req.restaurant.id, days]);
    res.json({ days: rows });
  });
  mountInbox(sync, db);
  mountCrmSync(sync, db);
  mountTemplateSync(sync, db);
  mountStaffSync(sync, db);
  mountTaskSync(sync, db);
  mountUpdates(sync, db);
  app.use('/api/sync', sync);
  mountPublicApi(app, db);
  platforms.mountHooks(app);
  mountReportFiles(app);
  mountPrivacyPage(app, db);
  mountOwner(app, db);
  mountStaffPage(app, db);
  mountActivation(app, db);
  mountDownload(app, db);

  // --- Yönetim paneli ---
  const failures = rateLimit(10, 60_000, true);
  const users = createPanelUsers(db); const sessions = createSessions(db, passwordHash, users);
  sessions.mount(app, failures);
  // Sayfaların kendisi gizli değildir; veri yalnızca girişten sonra gelir.
  app.use('/kurucu', express.static(fileURLToPath(new URL('./kurucu', import.meta.url))));
  app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));
  app.use(failures, async (req, res, next) => {
    const encoded = /^Basic (\S+)$/.exec(req.get('authorization') ?? '')?.[1] ?? '';
    const given = Buffer.from(encoded, 'base64').toString();
    const password = given.slice(given.indexOf(':') + 1);
    const session = encoded ? null : await sessions.read(req); if (session?.user) req.panelUser = session.user;
    const master = session ? !session.user : timingSafeEqual(sha256(password), passwordHash);
    if (encoded && !master) req.panelUser = await users.verify(given.slice(0, Math.max(0, given.indexOf(':'))), password);
    if (master || req.panelUser) {
      // Tarayıcı şifreyi başka sitelerin isteklerine de ekler; değişiklikler özel başlık ister (CSRF).
      if (req.method !== 'GET' && req.get('x-panel') !== '1') throw new HttpError(403, 'Geçersiz istek');
      if (req.panelUser && !users.allowed(req.panelUser, req)) throw new HttpError(403, 'Bu bölüm için yetkiniz yok');
      // Kim neyi değiştirdi: gövde kaydedilmez, içinde şifre veya anahtar olabilir.
      if (req.method !== 'GET') { const [who, path] = [req.panelUser?.name ?? 'Kurucu', req.path.slice(0, 200)]; res.on('finish', () => { db.query('insert into panel_log(who, method, path, status) values ($1, $2, $3, $4)', [who, req.method, path, res.statusCode]).catch(() => {}); }); }
      return next();
    }
    if (encoded) failures.hit(req.ip);
    res.status(401).json({ error: 'Giriş yapın' });
  });

  app.use('/api/panel', companyScope);
  mountDemo(app, db, demo);
  mountOrderPageAdmin(app, db);
  mountTaskAdmin(app, db);
  app.get('/api/panel/summary', async (req, res) => {
    const day = req.query.day || (await db.query(`select ${BUSINESS_DAY_SQL}::text d`)).rows[0].d;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw new HttpError(400, 'Geçersiz tarih');
    const [restaurants, products] = await Promise.all([
      db.query(
        `select r.id, r.name, (select name from companies where id = r.company_id) company, r.app_version, r.update_error,
           (select count(*)::int from ingredients g where g.restaurant_id = r.id and g.active and g.min_stock > 0 and g.stock <= g.min_stock) low_stock, r.last_seen_at, coalesce(r.last_seen_at < now() - interval '15 minutes', true) stale,
           coalesce(sum(p.amount), 0)::float8 total,
           coalesce(sum(p.amount) filter (where p.method = 'cash'), 0)::float8 cash,
           coalesce(sum(p.amount) filter (where p.method = 'card'), 0)::float8 card,
           (select count(*)::int from orders o where o.restaurant_id = r.id and o.business_day = $1 and o.status = 'paid') orders,
           (select coalesce(sum(discount_amount), 0)::float8 from orders o where o.restaurant_id = r.id and o.business_day = $1 and o.status = 'paid') discounts,
           (select coalesce(sum((detail->>'amount')::float8), 0)::float8 from audit_log a where a.restaurant_id = r.id and a.business_day = $1 and a.action = 'item_void') voids,
           (select coalesce(sum((detail->>'amount')::float8), 0)::float8 from audit_log a where a.restaurant_id = r.id and a.business_day = $1 and a.action = 'item_comp') comps,
           (select sum(counted_cash - expected_cash)::float8 from cash_shifts s where s.restaurant_id = r.id and s.business_day = $1 and s.closed_at is not null) cash_diff,
           (select coalesce(sum(p2.amount), 0)::float8 / 4 from payments p2 where p2.restaurant_id = r.id and p2.business_day in ($1::date - 7, $1::date - 14, $1::date - 21, $1::date - 28)) avg_total, $1::date < ${BUSINESS_DAY_SQL} day_over,
           (select alert_rules from companies where id = r.company_id) rules, (select s.data->'checks' from staff_snapshots s where s.restaurant_id = r.id) checks,
           (select count(*)::int from tasks t where t.restaurant_id = r.id and t.status = 'open' and t.due_day < (now() at time zone 'Europe/Istanbul')::date) late_tasks,
           (select count(*)::int from web_orders w where w.restaurant_id = r.id and w.status = 'pending' and w.created_at between now() - interval '3 hours' and now() - interval '10 minutes') waiting_orders
         from restaurants r left join payments p on p.restaurant_id = r.id and p.business_day = $1
         where r.active and ($2::uuid is null or r.company_id = $2)${only(req)} group by r.id order by total desc, r.name`, [day, req.company]),
      db.query(
        `select i.product_name name, sum(i.qty)::float8 qty, sum(i.qty * i.unit_price)::float8 total
         from order_items i join orders o on o.restaurant_id = i.restaurant_id and o.id = i.order_id
         where o.business_day = $1 and o.status = 'paid' and i.status = 'active' and ($2::uuid is null or o.restaurant_id in (select id from restaurants where company_id = $2))${only(req, 'o.restaurant_id')}
         group by 1 order by total desc limit 10`, [day, req.company]),
    ]);
    const today = (await db.query(`select ${BUSINESS_DAY_SQL}::text d`)).rows[0].d;
    res.json({ day, brief: req.company && day === today ? await dailyBrief(db, restaurants.rows.map((r) => r.id), today) : null, rules: req.company && !req.branches ? alertRules(restaurants.rows[0]?.rules) : null, restaurants: restaurants.rows.map(({ rules, checks, ...r }) => ({ ...r, alerts: branchAlerts({ ...r, checks: checks ?? [], day }, alertRules(rules)) })), products: products.rows });
  });

  const text = (v, max) => { const s = typeof v === 'string' ? v.trim() : ''; if (!s || s.length > max) throw new HttpError(400, 'Eksik veya hatalı bilgi'); return s; };
  const UUID = /^[0-9a-f-]{36}$/i;
  const branchId = (v) => { if (!UUID.test(v ?? '')) throw new HttpError(400, 'Geçersiz şube'); return v; };
  const json = express.json({ limit: '200kb' });
  app.get('/api/panel/branches', async (req, res) => res.json((await db.query(
    `select r.id, r.name, r.company_id, c.name company, r.slug, r.active, r.pilot, r.app_version, r.update_error, r.last_seen_at, r.integration_key_hash is not null has_integration, r.data_key_hash is not null has_data, r.profile
     from restaurants r join companies c on c.id = r.company_id where ($1::uuid is null or r.company_id = $1)${only(req)} order by r.active desc, c.name, r.name`, [req.company])).rows));
  app.post('/api/panel/branches', json, async (req, res) => {
    const name = text(req.body?.name, 80); const company = req.body.company_id ? branchId(req.body.company_id) : null;
    if (company && !(await db.query('select 1 from companies where id = $1 and active', [company])).rowCount) throw new HttpError(404, 'Firma bulunamadı veya kapalı');
    res.status(201).json(await addRestaurant(db, name, company));
  });
  app.put('/api/panel/branches/:id', json, async (req, res) => {
    const id = branchId(req.params.id); const f = [id, text(req.body?.name, 80), req.body.active !== false, req.body.pilot === true]; const to = req.body.company_id ? branchId(req.body.company_id) : null;
    await withTx(db, async (c) => {
      const old = (await c.query('select company_id from restaurants where id = $1 for update', [id])).rows[0]; if (!old) throw new HttpError(404, 'Şube bulunamadı');
      await c.query('update restaurants set name = $2, active = $3, pilot = $4 where id = $1', f);
      if (!to || to === old.company_id) return;
      if (!(await c.query('select 1 from companies where id = $1 and active', [to])).rowCount) throw new HttpError(404, 'Firma bulunamadı veya kapalı');
      await c.query('update restaurants set company_id = $2 where id = $1', [id, to]); await leaveCompany(c, old.company_id, id);
      await c.query('delete from owner_restaurants where restaurant_id = $1', [id]); // eski patron yeni firmanın şubesini görmesin
      await c.query('update companies set active = false where id = $1 and not exists (select 1 from restaurants where company_id = $1)', [old.company_id]);
    });
    res.json({ ok: true });
  });
  // Eski anahtar anında geçersiz olur; yeni anahtar yalnızca bu yanıtta görünür.
  app.post('/api/panel/branches/:id/keys/:kind', async (req, res) => {
    const column = { sync: 'api_key_hash', integration: 'integration_key_hash', data: 'data_key_hash' }[req.params.kind];
    if (!column) throw new HttpError(404, 'Bulunamadı');
    const key = `${{ sync: 'rp', integration: 'ri', data: 'rd' }[req.params.kind]}_${randomBytes(32).toString('base64url')}`;
    const r = await db.query(`update restaurants set ${column} = $2${req.params.kind === 'sync' ? '' : `, ${req.params.kind}_key_at = now()`} where id = $1`, [branchId(req.params.id), sha256(key).toString('hex')]);
    if (!r.rowCount) throw new HttpError(404, 'Şube bulunamadı');
    res.json({ key });
  });
  app.get('/api/panel/menu', async (req, res) => {
    const [products, waiting] = await Promise.all([
      db.query(`select p.name, c.name company, json_agg(json_build_object('restaurant_id', r.id, 'restaurant', r.name, 'price', p.price, 'active', p.active) order by r.name) branches
        from products p join restaurants r on r.id = p.restaurant_id join companies c on c.id = r.company_id where r.active and ($1::uuid is null or r.company_id = $1) group by c.id, p.name order by p.name, c.name`, [req.company]),
      db.query('select count(*)::int n from commands k join restaurants r on r.id = k.restaurant_id where k.done_at is null and ($1::uuid is null or r.company_id = $1)', [req.company])]);
    res.json({ products: products.rows, waiting: waiting.rows[0].n });
  });
  app.post('/api/panel/menu', json, async (req, res) => {
    const name = text(req.body?.name, 80);
    const { price, active } = req.body;
    if (!Number.isInteger(price) || price < 0 || price > 10_000_000 || typeof active !== 'boolean') throw new HttpError(400, 'Fiyat hatalı');
    if (!Array.isArray(req.body.restaurant_ids) || !req.body.restaurant_ids.length) throw new HttpError(400, 'Şube seçin');
    const r = await db.query(`insert into commands(restaurant_id, type, payload)
      select restaurant_id, 'product_update', jsonb_build_object('product_id', id, 'price', $2::int, 'active', $3::boolean) from products where name = $1 and restaurant_id = any($4::uuid[])`,
    [name, price, active, await ownBranches(db, req, req.body.restaurant_ids)]);
    res.json({ sent: r.rowCount });
  });
  // Yeni ürün menü kopyası olarak gider: şube kategoriyi bulur, yoksa açar. Aynı adlı ürünün üstüne yazılmaz.
  app.get('/api/panel/categories', async (req, res) => res.json((await db.query('select distinct k.name from categories k join restaurants r on r.id = k.restaurant_id where $1::uuid is null or r.company_id = $1 order by 1', [req.company])).rows.map((r) => r.name)));
  app.post('/api/panel/products', json, async (req, res) => {
    const b = req.body ?? {}; const name = text(b.name, 80); const category = text(b.category, 60);
    if (!Number.isInteger(b.price) || b.price < 0 || b.price > 10_000_000) throw new HttpError(400, 'Fiyat hatalı');
    if (![0, 1, 10, 20].includes(b.vat_rate)) throw new HttpError(400, 'KDV oranı hatalı');
    if (!Array.isArray(b.restaurant_ids) || !b.restaurant_ids.length) throw new HttpError(400, 'Şube seçin');
    const ids = await ownBranches(db, req, b.restaurant_ids);
    const has = (await db.query('select r.name from products p join restaurants r on r.id = p.restaurant_id where lower(p.name) = lower($1) and r.id = any($2::uuid[])', [name, ids])).rows.map((r) => r.name);
    if (has.length) throw new HttpError(409, `Bu ürün zaten var: ${has.join(', ')}. Listeden düzenleyin.`);
    const product = { name, price: b.price, vat_rate: b.vat_rate, description: typeof b.description === 'string' ? b.description.trim().slice(0, 300) : '' };
    const r = await db.query(`insert into commands(restaurant_id, type, payload) select id, 'menu_copy', $1 from restaurants where active and id = any($2::uuid[])`, [JSON.stringify({ prices: true, only_new: true, categories: [{ name: category, products: [product] }] }), ids]);
    res.status(201).json({ sent: r.rowCount });
  });
  platforms.mountPanel(app);
  mountCompanies(app, db);
  mountFounder(app, db);
  mountSales(app, db);
  mountLegalAdmin(app, db);
  mountCrm(app, db);
  mountTemplates(app, db);
  mountStockAdmin(app, db);
  mountStaffAdmin(app, db);
  mountPanelReport(app, db);
  mountOwnerAdmin(app, db);
  mountActivationAdmin(app, db);
  mountManagement(app, db);
  mountReleaseAdmin(app, db);
  mountPanelUsers(app, db);

  app.use('/api', () => { throw new HttpError(404, 'Bulunamadı'); });
  app.use(errorHandler);
  return app;
}
