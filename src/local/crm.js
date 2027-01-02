// Müşteri kartlarını merkezdeki ortak CRM ile eşitler. Merkez yokken kasa kendi kopyasıyla çalışır, değişiklikler birikir.
import { randomUUID } from 'node:crypto';
import { HttpError, withTx } from '../shared/util.js';
import { FIELDS, clean, same } from '../shared/musteri.js';
import { moduleOpen } from './public/moduller.js';
import { eraseCustomer } from './customers.js';

const CENTRAL = { user: { id: '00000000-0000-0000-0000-000000000000', name: 'Merkez' } };
const LABEL = { phone: 'telefon', card_no: 'kart numarası' };
const put = (c, key, value) => c.query('insert into settings values ($1, $2) on conflict (key) do update set value = excluded.value', [key, JSON.stringify(value)]);
async function card(c, id) {
  const r = (await c.query(`select name, phone, note, card_no, to_char(birthday, 'YYYY-MM-DD') birthday, active, credit_limit, (select coalesce(json_agg(json_build_object('label', label, 'address', address)), '[]') from customer_addresses where customer_id = $1 and active) addresses,
    (select coalesce(sum(amount), 0)::int from customer_ledger where customer_id = $1) balance, (select coalesce(sum(amount), 0)::int from points_ledger where customer_id = $1) points from customers where id = $1`, [id])).rows[0];
  return r && { fields: clean(r), credit_limit: r.credit_limit, balance: r.balance, points: r.points };
}
// Adsız hediye kartı kişi değildir, merkeze gitmez.
const plainCard = (f) => !f.phone && f.card_no && f.name === `Kart ${f.card_no}`;

// Öbür şubelerin toplamı; ortak hesap kapalıysa satır silinir.
async function pool(c, id, s) {
  if (!s || !(s.share_points || s.share_credit)) return c.query('delete from customer_pool where customer_id = $1', [id]);
  return c.query(`insert into customer_pool values ($1, $2, $3, $4, $5, $6) on conflict (customer_id) do update set balance = excluded.balance, points = excluded.points, credit_limit = excluded.credit_limit, share_points = excluded.share_points, share_credit = excluded.share_credit`, [id, s.balance, s.points, s.credit_limit, s.share_points, s.share_credit]);
}

// Merkezin kaydını yazar. baseline'dan sonra kasada değişmiş alan korunur ve sonraki turda merkeze gider.
// Telefon veya kart kasadaki başka müşteride bekliyorsa false döner; o müşteri gönderilince yeniden denenir.
async function apply(c, id, centralId, baseline, record) {
  const old = (await c.query('select 1 from customers where id = $1 for update', [id])).rowCount ? (await card(c, id)).fields : null;
  const base = clean(record); const next = { ...base };
  if (old) for (const k of FIELDS) if (!baseline || !same(old[k], baseline[k])) next[k] = old[k];
  for (const k of ['phone', 'card_no']) {
    const other = next[k] && (await c.query(`select c.id, s.base from customers c left join customer_sync s on s.customer_id = c.id where c.${k} = $1 and c.id <> $2 for update of c`, [next[k], id])).rows[0];
    if (!other) continue;
    if (!other.base || !same(other.base[k], next[k])) return false;
    await c.query(`update customers set ${k} = null where id = $1`, [other.id]); // merkezde el değiştirmiş; onun yeni kaydı da gelecek
    await c.query(`update customer_sync set base = jsonb_set(base, array[$2::text], 'null') where customer_id = $1`, [other.id, k]);
  }
  const f = [id, next.name, next.phone, next.note, next.card_no, next.birthday, next.active];
  if (!old) await c.query('insert into customers(id, name, phone, note, card_no, birthday, active) values ($1, $2, $3, $4, $5, $6, $7)', f);
  else if (FIELDS.some((k) => k !== 'addresses' && !same(old[k], next[k]))) await c.query('update customers set name = $2, phone = $3, note = $4, card_no = $5, birthday = $6, active = $7 where id = $1', f);
  if (!same(old?.addresses ?? [], next.addresses)) {
    await c.query('update customer_addresses set active = false where customer_id = $1 and active', [id]);
    for (const a of next.addresses) await c.query('insert into customer_addresses(customer_id, label, address) values ($1, $2, $3)', [id, a.label, a.address]);
  }
  await c.query('insert into customer_sync(customer_id, central_id, base) values ($1, $2, $3) on conflict (customer_id) do update set central_id = excluded.central_id, base = excluded.base', [id, centralId, JSON.stringify(base)]);
  await pool(c, id, record.shared);
  return true;
}
const fromCentral = (db, fn) => withTx(db, async (c) => { await c.query(`select set_config('pos.from_central', '1', true)`); return fn(c); });

// Şube başka firmaya geçtiyse eski firmanın ortak kartları yenisine taşınmaz; yalnız bu kasada işlemi olanlar gider.
const changeCompany = (db, company) => withTx(db, async (c) => {
  await c.query('update customer_sync set central_id = null, base = null where not erased');
  await c.query('delete from customer_changes'); await c.query('delete from customer_pool');
  await c.query(`insert into customer_changes(customer_id) select id from customers c where not exists (select 1 from customer_sync s where s.customer_id = c.id and s.erased)
    and (not exists (select 1 from customer_sync s where s.customer_id = c.id) or exists (select 1 from orders where customer_id = c.id) or exists (select 1 from customer_ledger where customer_id = c.id) or exists (select 1 from points_ledger where customer_id = c.id))`);
  await put(c, 'crm_state', { company, rev: 0 });
});

async function push(db, call, share) {
  for (let after = 0; ;) {
    const { rows } = await db.query(`select x.customer_id id, max(x.seq)::float8 seq, s.central_id, s.base, coalesce(s.erased, false) erased from customer_changes x left join customer_sync s on s.customer_id = x.customer_id
      where $1 or s.erased group by x.customer_id, s.central_id, s.base, s.erased having max(x.seq) > $2 order by 2 limit 100`, [share, after]);
    if (!rows.length) return;
    after = rows.at(-1).seq; const sent = new Map(); const items = []; const done = (c, r) => c.query('delete from customer_changes where customer_id = $1 and seq <= $2', [r.id, r.seq]);
    for (const r of rows) {
      const k = r.erased ? null : await card(db, r.id);
      if (!r.erased && (!k || (plainCard(k.fields) && !r.central_id))) { await done(db, r); continue; }
      sent.set(r.id, { ...r, now: k?.fields });
      items.push({ local_id: r.id, central_id: r.central_id, ...(r.erased ? { erased: true } : { balance: k.balance, points: k.points, credit_limit: k.credit_limit, fields: Object.fromEntries(FIELDS.filter((f) => !r.base || !same(k.fields[f], r.base[f])).map((f) => [f, k.fields[f]])) }) });
    }
    if (!items.length) continue;
    const { results } = await call('/api/sync/customers', { items });
    for (const x of results) {
      const r = sent.get(x.local_id); if (!r) continue;
      await fromCentral(db, async (c) => {
        if (x.unknown) return c.query('update customer_sync set central_id = null, base = null where customer_id = $1', [r.id]); // sırada kalır, bütün alanlarıyla yeniden gider
        if (x.erased) { if (!r.erased) await c.query('insert into customer_sync(customer_id, erase_wanted) values ($1, true) on conflict (customer_id) do update set erase_wanted = true', [r.id]); return done(c, r); }
        if (!(await apply(c, r.id, x.record.id, r.now, x.record))) return null;
        for (const k of x.conflicts) await c.query('insert into messages(id, title, body) values ($1, $2, $3)', [randomUUID(), `Müşteri kaydı: ${LABEL[k]} başka müşteride`, `${x.record.name} için yazılan ${LABEL[k]} firmada başka bir müşteriye kayıtlı olduğundan geri alındı.`]);
        return done(c, r);
      });
    }
  }
}

async function pull(db, call, state) {
  for (;;) {
    const { company, max, customers } = await call(`/api/sync/customers?since=${state.rev}`);
    if (company !== state.company) return company;
    if (max < state.rev) { state.rev = 0; continue; }
    for (const r of customers) {
      const ok = await fromCentral(db, async (c) => {
        const s = (await c.query('select customer_id, base, erased from customer_sync where central_id = $1', [r.id])).rows[0]; const id = s?.customer_id ?? r.local_id;
        if (s?.erased) return true;
        if (r.erased) { await c.query('insert into customer_sync(customer_id, erase_wanted) select id, true from customers where id = $1 on conflict (customer_id) do update set erase_wanted = true where not customer_sync.erased', [id]); return true; }
        // Kasada olup henüz bağlanmamış kayıt gönderilince bağlanır.
        if (!s && (await c.query('select 1 from customers where id = $1', [id])).rowCount) { await c.query('insert into customer_changes(customer_id) select $1 where not exists (select 1 from customer_sync where customer_id = $1 and erased)', [id]); return true; }
        return apply(c, id, r.id, s?.base, r);
      });
      if (!ok) break;
      state.rev = r.rev;
    }
    await put(db, 'crm_state', state);
    if (customers.length < 500 || state.rev !== customers.at(-1).rev) return null;
  }
}

export async function syncCustomers(db, call, settings) {
  const share = settings.crm_central && moduleOpen(settings, 'crm');
  const state = { company: null, rev: 0, ...settings.crm_state };
  const moved = async (company) => { if (state.company) await changeCompany(db, company); else await put(db, 'crm_state', { company, rev: 0 }); Object.assign(state, { company, rev: 0 }); };
  // Firma göndermeden önce öğrenilir: şube başka firmaya geçtiyse eski bağlantılar sıfırlanır.
  if (share && (await db.query('select 1 from customer_changes limit 1')).rowCount) { const { company } = await call(`/api/sync/customers?since=${state.rev}`); if (company !== state.company) await moved(company); }
  await push(db, call, share);
  if (share) { const company = await pull(db, call, state); if (company) { await moved(company); await push(db, call, share); await pull(db, call, state); }
    await db.query('update customer_pool_seen set at = now() where exists (select 1 from customer_pool)');
  } else await db.query('delete from customer_pool');
  // Borcu, açık adisyonu veya rezervasyonu olan müşteri işi bitince silinir.
  for (const { customer_id: id } of (await db.query('select customer_id from customer_sync where erase_wanted and not erased')).rows) await eraseCustomer(db, CENTRAL, id).catch((e) => { if (!(e instanceof HttpError)) throw e; });
}
