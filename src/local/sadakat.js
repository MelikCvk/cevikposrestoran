import { randomInt, randomBytes, createHash } from 'node:crypto';
import QRCode from 'qrcode';
import { HttpError, withTx, BUSINESS_DAY_SQL } from '../shared/util.js';
import { MAX_KURUS, uuid, int, text, audit, getSettings, dayParam } from './lib.js';
import { openDrawer } from './printing.js';
import { need, ownerHere } from './auth.js';
import { parseTable } from './menu-import.js';

// Müşterinin puan oranı (seviyeye göre), seviyesi, damga durumu ve doğum günü.
export async function loyaltyOf(c, customerId) {
  const s = await getSettings(c);
  const out = { percent: s.loyalty_percent, tier: null, stamps: null, birthday_today: false };
  out.birthday_today = !!(await c.query(`select 1 from customers where id = $1 and to_char(birthday, 'MMDD') = to_char(${BUSINESS_DAY_SQL}, 'MMDD')`, [customerId])).rowCount;
  if (s.loyalty_tiers.length) {
    const { spent } = (await c.query(`select coalesce(sum(total), 0)::float8 spent from orders where customer_id = $1 and status = 'paid' and business_day > ${BUSINESS_DAY_SQL} - 365`, [customerId])).rows[0];
    const tier = s.loyalty_tiers.filter((t) => spent >= t.min).at(-1);
    if (tier) { out.tier = tier.name; out.percent = tier.percent; }
  }
  if (s.stamp_every && s.stamp_category_id) {
    const r = (await c.query(`select coalesce(sum(i.qty) filter (where i.status = 'active' and o.status = 'paid'), 0)::int bought, coalesce(sum(i.qty) filter (where i.status = 'comp' and i.void_reason = 'Damga kartı'), 0)::int used
      from order_items i join orders o on o.id = i.order_id join products p on p.id = i.product_id
      where o.customer_id = $1 and o.status in ('open', 'paid') and p.category_id = $2`, [customerId, s.stamp_category_id])).rows[0];
    const left = Math.max(0, r.bought - r.used * s.stamp_every);
    out.stamps = { free: Math.floor(left / s.stamp_every), count: left % s.stamp_every, every: s.stamp_every, category_id: s.stamp_category_id };
  }
  return out;
}

export async function checkVoucher(c, v, orderId, subtotal) {
  if (!v || !v.active) throw new HttpError(404, 'Kupon bulunamadı');
  if ((await c.query(`select 1 from vouchers where id = $1 and expires_on < ${BUSINESS_DAY_SQL}`, [v.id])).rowCount) throw new HttpError(409, 'Kuponun süresi dolmuş');
  const { n } = (await c.query(`select count(*)::int n from orders where voucher_id = $1 and status in ('open', 'paid') and id <> $2`, [v.id, orderId])).rows[0];
  if (n >= v.max_uses) throw new HttpError(409, 'Kupon daha önce kullanılmış');
  if (subtotal < v.min_total) throw new HttpError(409, `Kupon en az ${(v.min_total / 100).toLocaleString('tr-TR')} TL'lik adisyonda geçerli`);
}
// Karıştırılan harfler (0/O, 1/I/L) kullanılmaz.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const newCode = () => Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
const cardNo = (v) => { const s = text(v, 40, 'kart numarası').toUpperCase(); if (!/^[A-Z0-9-]{4,40}$/.test(s)) throw new HttpError(400, 'Kart numarası en az 4 harf veya rakam olmalı'); return s; };

export async function saveVouchers(c, b = {}) {
  if (!['percent', 'amount'].includes(b.kind)) throw new HttpError(400, 'Geçersiz kupon türü');
  const f = [text(b.name, 60, 'kupon adı', false), b.kind, int(b.value, 1, b.kind === 'percent' ? 100 : MAX_KURUS, 'indirim'), int(b.min_total ?? 0, 0, MAX_KURUS, 'en az tutar'), int(b.max_uses ?? 1, 1, 100_000, 'kullanım hakkı'), b.expires_on ? await dayParam(c, b.expires_on) : null];
  const codes = b.code ? [text(b.code, 40, 'kupon kodu').toUpperCase()] : Array.from({ length: int(b.count ?? 1, 1, 500, 'kupon adedi') }, newCode);
  for (const code of codes) await c.query('insert into vouchers(code, name, kind, value, min_total, max_uses, expires_on) values ($1, $2, $3, $4, $5, $6, $7)', [code, ...f]);
  return codes;
}

export function mountLoyalty(app, db) {
  app.get('/api/vouchers', need('menu'), async (req, res) => res.json((await db.query(
    `select v.id, v.code, v.name, v.kind, v.value, v.min_total, v.max_uses, v.expires_on::text, v.active, (select count(*)::int from orders o where o.voucher_id = v.id and o.status = 'paid') used from vouchers v order by v.active desc, v.created_at desc limit 500`)).rows));
  app.post('/api/vouchers', need('menu'), async (req, res) => res.status(201).json({ codes: await withTx(db, async (c) => {
    const codes = await saveVouchers(c, req.body);
    await audit(c, req, 'voucher_create', null, { name: req.body.name, value: req.body.value, kind: req.body.kind, count: codes.length });
    return codes;
  }).catch((e) => { throw e.code === '23505' ? new HttpError(409, 'Bu kupon kodu zaten var') : e; }) }));
  app.post('/api/vouchers/:id/active', need('menu'), async (req, res) => {
    const r = await db.query('update vouchers set active = $2 where id = $1', [uuid(req.params.id), req.body?.active === true]);
    if (!r.rowCount) throw new HttpError(404, 'Kupon bulunamadı');
    res.json({ ok: true });
  });

  // Ön ödemeli / hediye kart: kart numarası olan müşteri hesabıdır, yüklenen tutar kapora gibi alacak yazılır.
  app.post('/api/cards', need('payment'), async (req, res) => {
    const no = cardNo(req.body?.card_no); const name = text(req.body.name, 60, 'ad', false) || `Kart ${no}`;
    const amount = int(req.body.amount, 1, MAX_KURUS, 'tutar'); const { method } = req.body;
    if (!['cash', 'card'].includes(method)) throw new HttpError(400, 'Geçersiz ödeme türü');
    res.status(201).json(await withTx(db, async (c) => {
      const shift = (await c.query('select id from cash_shifts where closed_at is null for share')).rows[0];
      if (!shift) throw new HttpError(409, 'Önce kasayı açın (Kasa ekranı)');
      const { id } = (await c.query('insert into customers(name, card_no) values ($1, $2) on conflict (card_no) do update set active = true returning id', [name, no])).rows[0];
      await c.query(`insert into customer_ledger(customer_id, amount, method, shift_id, note, user_id) values ($1, $2, $3, $4, 'Kapora', $5)`, [id, -amount, method, shift.id, req.user.id]);
      if (method === 'cash') await openDrawer(c, req.user);
      await audit(c, req, 'card_load', null, { amount, method });
      return { id };
    }));
  });
  // Excel'den toplu yükleme (firma personel kartları): kasaya para girmez, bedeli firmadan ayrıca alınır.
  app.post('/api/cards/import', ownerHere, async (req, res) => {
    const rows = parseTable(text(req.body?.text, 90_000, 'tablo'));
    if (/kart/i.test(rows[0]?.[0] ?? '')) rows.shift();
    if (!rows.length || rows.length > 1000) throw new HttpError(400, 'Tabloda 1 ile 1000 arası satır olmalı');
    const list = rows.map((r, n) => {
      const kurus = Math.round(Number((r[2] ?? '').replace(/₺|TL|\s/gi, '').replace(/\.(?=\d{3})/g, '').replace(',', '.')) * 100);
      if (!Number.isInteger(kurus) || kurus < 1 || kurus > MAX_KURUS) throw new HttpError(400, `${n + 1}. satır: tutar anlaşılamadı`);
      return [cardNo(r[0]), text(r[1], 60, 'ad', false) || `Kart ${r[0]}`, kurus];
    });
    await withTx(db, async (c) => {
      for (const [no, name, kurus] of list) {
        const { id } = (await c.query('insert into customers(name, card_no) values ($1, $2) on conflict (card_no) do update set active = true returning id', [name, no])).rows[0];
        await c.query(`insert into customer_ledger(customer_id, amount, note, user_id) values ($1, $2, 'Toplu yükleme', $3)`, [id, -kurus, req.user.id]);
      }
      await audit(c, req, 'card_import', null, { count: list.length, amount: list.reduce((a, r) => a + r[2], 0) });
    });
    res.json({ count: list.length });
  });
  app.get('/api/customers/birthdays', need('customers'), async (req, res) => res.json((await db.query(
    `select id, name, phone, to_char(birthday, 'DD.MM') as day from customers, generate_series(0, 6) g where active and to_char(birthday, 'MMDD') = to_char(${BUSINESS_DAY_SQL} + g, 'MMDD') order by g, name limit 100`)).rows));

  // Müşteri bakiyesini telefondan görür. Merkeze ad veya telefon gitmez: yalnız bağlantının özeti, bakiye ve puan.
  app.post('/api/customers/:id/balance-link', need('customers'), async (req, res) => {
    const id = uuid(req.params.id); const base = (await getSettings(db)).public_url;
    if (!base) throw new HttpError(409, 'Bunun için merkeze bağlı olmak gerekir');
    if (!(await db.query('select 1 from customers where id = $1 and active', [id])).rowCount) throw new HttpError(404, 'Müşteri bulunamadı');
    const token = randomBytes(18).toString('base64url');
    // renew: eski bağlantı kapanır (telefon kaybolduysa).
    if (req.body?.renew === true) await db.query('update balance_links set customer_id = null where customer_id = $1', [id]);
    await db.query('insert into balance_links(token, customer_id) values ($1, $2) on conflict (customer_id) do nothing', [token, id]);
    const own = (await db.query('select token from balance_links where customer_id = $1', [id])).rows[0].token; const url = `${base}#bakiye=${own}`;
    res.json({ url, svg: await QRCode.toString(url, { type: 'svg', margin: 1 }) });
  });
}

// Değişen bakiyeleri merkeze yazar; silinen müşterinin bağlantısını kapatır.
export async function pushBalances(db, call) {
  const { rows } = await db.query(`select * from (select l.token, l.sent, case when c.active then json_build_object('balance', (select coalesce(sum(amount), 0) from customer_ledger where customer_id = c.id), 'points', (select coalesce(sum(amount), 0) from points_ledger where customer_id = c.id))::text else 'yok' end now
    from balance_links l left join customers c on c.id = l.customer_id) x where sent is distinct from now limit 200`);
  if (!rows.length) return;
  const hash = (t) => createHash('sha256').update(t).digest('hex');
  await call('/api/sync/balances', { items: rows.map((r) => (r.now === 'yok' ? { token_hash: hash(r.token), gone: true } : { token_hash: hash(r.token), ...JSON.parse(r.now) })) });
  for (const r of rows) { if (r.now === 'yok') await db.query('delete from balance_links where token = $1', [r.token]); else await db.query('update balance_links set sent = $2 where token = $1', [r.token, r.now]); }
}
