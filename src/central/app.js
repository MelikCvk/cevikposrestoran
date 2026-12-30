import express from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { HttpError, withTx, errorHandler, BUSINESS_DAY_SQL } from '../shared/util.js';

const sha256 = (s) => createHash('sha256').update(s).digest();

// Kabul edilen tablolar ve kolonlar. Bu listenin dışındaki hiçbir şey SQL'e giremez.
const ENTITIES = {
  categories: 'id uuid, name text, sort int',
  products: 'id uuid, category_id uuid, name text, price int, vat_rate int, active boolean, options jsonb',
  dining_tables: 'id uuid, area text, name text, sort int, active boolean',
  orders: 'id uuid, order_no bigint, table_id uuid, table_name text, status text, opened_at timestamptz, closed_at timestamptz, business_day date, type text, discount_kind text, discount_value int, discount_reason text, subtotal int, discount_amount int, total int, opened_by uuid, closed_by uuid',
  order_items: 'id uuid, order_id uuid, product_id uuid, product_name text, unit_price int, vat_rate int, qty int, note text, status text, void_reason text, kitchen_status text, created_at timestamptz, sent_at timestamptz, options jsonb, created_by uuid',
  payments: 'id uuid, order_id uuid, method text, amount int, created_at timestamptz, business_day date, shift_id uuid, created_by uuid, refund_of uuid, reason text',
  roles: 'id uuid, name text, is_owner boolean, permissions jsonb, discount_limit int',
  users: 'id uuid, name text, role_id uuid, active boolean',
  audit_log: 'id uuid, at timestamptz, business_day date, user_id uuid, user_name text, approver_id uuid, approver_name text, action text, order_id uuid, detail jsonb',
  cash_shifts: 'id uuid, business_day date, opened_at timestamptz, opened_by uuid, opening_amount int, closed_at timestamptz, closed_by uuid, expected_cash int, counted_cash int, note text',
  cash_movements: 'id uuid, shift_id uuid, kind text, amount int, reason text, user_id uuid, created_at timestamptz',
};
const UPSERT = new Map(Object.entries(ENTITIES).map(([table, def]) => {
  const cols = def.split(', ').map((c) => c.split(' ')[0]);
  const set = ['version', ...cols.filter((c) => c !== 'id')].map((c) => `${c} = excluded.${c}`).join(', ');
  return [table, `insert into ${table}(restaurant_id, version, ${cols.join(', ')})
    select $1, $2, ${cols.map((c) => `r.${c}`).join(', ')} from jsonb_to_record($3::jsonb) as r(${def})
    on conflict (restaurant_id, id) do update set ${set} where ${table}.version < excluded.version`];
}));

export async function addRestaurant(db, name) {
  const apiKey = `rp_${randomBytes(32).toString('base64url')}`;
  const { rows } = await db.query(
    'insert into restaurants(name, api_key_hash) values ($1, $2) returning id', [name, sha256(apiKey).toString('hex')]);
  return { id: rows[0].id, apiKey };
}

export function createCentralApp(db, { panelPassword }) {
  if (!panelPassword || panelPassword.length < 12) throw new Error('PANEL_PASSWORD en az 12 karakter olmalı');
  const passwordHash = sha256(panelPassword);
  const app = express();
  app.disable('x-powered-by');

  // --- Restoranlardan veri alma ---
  const sync = express.Router();
  // Restoran, gövdeden değil anahtardan belirlenir: kimse başkası adına veri yazamaz.
  sync.use(async (req, res, next) => {
    const key = /^Bearer (\S+)$/.exec(req.get('authorization') ?? '')?.[1];
    const { rows } = key
      ? await db.query('update restaurants set last_seen_at = now(), app_version = $2 where api_key_hash = $1 and active returning id, name, last_seq::int, last_entity_id',
        [sha256(key).toString('hex'), req.get('x-app-version')?.slice(0, 20) ?? null])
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
      `select business_day::text as day, count(*)::int n, sum(amount)::int total from payments
       where restaurant_id = $1 and business_day >= ${BUSINESS_DAY_SQL} - $2::int group by 1`, [req.restaurant.id, days]);
    res.json({ days: rows });
  });
  app.use('/api/sync', sync);

  // --- Yönetim paneli ---
  app.use((req, res, next) => {
    const encoded = /^Basic (\S+)$/.exec(req.get('authorization') ?? '')?.[1] ?? '';
    const given = Buffer.from(encoded, 'base64').toString();
    const password = given.slice(given.indexOf(':') + 1);
    if (timingSafeEqual(sha256(password), passwordHash)) return next();
    res.set('WWW-Authenticate', 'Basic realm="Merkez Panel", charset="UTF-8"').status(401).send('Giriş gerekli');
  });
  app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));

  app.get('/api/panel/summary', async (req, res) => {
    const day = req.query.day || (await db.query(`select ${BUSINESS_DAY_SQL}::text d`)).rows[0].d;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw new HttpError(400, 'Geçersiz tarih');
    const [restaurants, products] = await Promise.all([
      db.query(
        `select r.id, r.name, r.app_version, r.last_seen_at, coalesce(r.last_seen_at < now() - interval '15 minutes', true) stale,
           coalesce(sum(p.amount), 0)::int total,
           coalesce(sum(p.amount) filter (where p.method = 'cash'), 0)::int cash,
           coalesce(sum(p.amount) filter (where p.method = 'card'), 0)::int card,
           (select count(*)::int from orders o where o.restaurant_id = r.id and o.business_day = $1 and o.status = 'paid') orders,
           (select coalesce(sum(discount_amount), 0)::int from orders o where o.restaurant_id = r.id and o.business_day = $1 and o.status = 'paid') discounts,
           (select coalesce(sum((detail->>'amount')::int), 0)::int from audit_log a where a.restaurant_id = r.id and a.business_day = $1 and a.action = 'item_void') voids,
           (select coalesce(sum((detail->>'amount')::int), 0)::int from audit_log a where a.restaurant_id = r.id and a.business_day = $1 and a.action = 'item_comp') comps,
           (select sum(counted_cash - expected_cash)::int from cash_shifts s where s.restaurant_id = r.id and s.business_day = $1 and s.closed_at is not null) cash_diff
         from restaurants r left join payments p on p.restaurant_id = r.id and p.business_day = $1
         where r.active group by r.id order by total desc, r.name`, [day]),
      db.query(
        `select i.product_name name, sum(i.qty)::int qty, sum(i.qty * i.unit_price)::int total
         from order_items i join orders o on o.restaurant_id = i.restaurant_id and o.id = i.order_id
         where o.business_day = $1 and o.status = 'paid' and i.status = 'active'
         group by 1 order by total desc limit 10`, [day]),
    ]);
    res.json({ day, restaurants: restaurants.rows, products: products.rows });
  });

  app.use('/api', () => { throw new HttpError(404, 'Bulunamadı'); });
  app.use(errorHandler);
  return app;
}
