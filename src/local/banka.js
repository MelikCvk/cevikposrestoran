// Banka hesapları, hareketleri ve çek/senet takibi.
import { randomUUID } from 'node:crypto';
import { HttpError, withTx, BUSINESS_DAY_SQL } from '../shared/util.js';
import { MAX_KURUS, uuid, optUuid, int, text, audit, dayParam } from './lib.js';
import { need } from './auth.js';
import { assertOpenDay } from './satinalma.js';
import { takeCash } from './tedarik.js';

const MAX = MAX_KURUS * 10; const DUE_SOON = 3;
export const CHEQUES_DUE = `(select count(*)::int from cheques where status = 'open' and due <= ${BUSINESS_DAY_SQL} + ${DUE_SOON})`;
const move = (c, account, amount, day, kind, note, user, ref = null) => c.query('insert into bank_moves(account_id, amount, day, kind, note, user_id, ref) values ($1, $2, $3, $4, $5, $6, $7)', [account, amount, day, kind, note.slice(0, 200), user, ref]);
// "Havale" seçilen ödeme ana hesaptan düşer. Banka hesabı tanımlanmadıysa hiçbir şey yazılmaz.
export async function bankPayment(c, amount, reason, user, day, ref) {
  const a = (await c.query('select id from bank_accounts where main for share')).rows[0]; if (a) await move(c, a.id, -amount, day, 'payment', reason, user, ref);
}
export const dropMoves = (c, ref) => c.query('delete from bank_moves where ref = $1', [ref]);

export function mountBank(app, db) {
  const account = async (c, id) => { const a = (await c.query('select * from bank_accounts where id = $1 and active for share', [uuid(id)])).rows[0]; if (!a) throw new HttpError(404, 'Banka hesabı bulunamadı'); return a; };
  const today = async (c) => (await c.query(`select ${BUSINESS_DAY_SQL}::text d`)).rows[0].d;
  app.get('/api/bank', need('finance'), async (req, res) => {
    const from = await dayParam(db, req.query.from); const to = await dayParam(db, req.query.to); const range = [from, to];
    const [accounts, moves, cheques, card, customers, suppliers] = await Promise.all([
      db.query('select a.*, coalesce((select sum(amount) from bank_moves where account_id = a.id), 0)::float8 balance from bank_accounts a order by a.active desc, a.main desc, a.name'),
      db.query(`select m.id, m.account_id, a.name account, m.amount, m.day::text, m.kind, m.note, m.kind in ('pos', 'in', 'out', 'transfer') removable from bank_moves m join bank_accounts a on a.id = m.account_id where m.day between $1 and $2 order by m.day desc, m.created_at desc limit 500`, range),
      db.query(`select c.id, c.kind, c.type, c.no, c.bank, c.party, c.supplier_id, c.customer_id, c.amount, c.day::text, c.due::text, c.status, c.done_day::text, c.note, s.name endorsed_to, c.status = 'open' and c.due < ${BUSINESS_DAY_SQL} late, c.status = 'open' and c.due <= ${BUSINESS_DAY_SQL} + ${DUE_SOON} soon
        from cheques c left join suppliers s on s.id = c.endorsed_to where c.status = 'open' or c.created_at > now() - interval '1 year' order by c.status = 'open' desc, c.due, c.created_at limit 500`),
      db.query(`select ((select coalesce(sum(amount), 0) from payments where method = 'card' and business_day between $1 and $2) - (select coalesce(sum(amount), 0) from customer_ledger where method = 'card' and ((created_at at time zone 'Europe/Istanbul') - interval '5 hours')::date between $1 and $2))::float8 sold,
        (select coalesce(sum(amount), 0) from bank_moves where kind = 'pos' and day between $1 and $2)::float8 received`, range),
      db.query(`select c.id, c.name, b.total::float8 debt from customers c, lateral (select coalesce(sum(amount), 0) total from customer_ledger where customer_id = c.id) b where c.active and b.total > 0 order by c.name limit 500`),
      db.query('select id, name from suppliers where active order by name')]);
    res.json({ from, to, accounts: accounts.rows, moves: moves.rows, cheques: cheques.rows, card: card.rows[0], customers: customers.rows, suppliers: suppliers.rows });
  });
  const fields = (b = {}) => { const iban = text(b.iban, 40, 'IBAN', false).replace(/\s/g, '').toUpperCase(); if (iban && !/^TR\d{24}$/.test(iban)) throw new HttpError(400, 'IBAN TR ile başlar ve 26 hanedir'); return [text(b.name, 60, 'hesap adı'), iban, b.active !== false && b.main === true, b.active !== false]; };
  const same = (e) => { throw e.code === '23505' ? new HttpError(409, 'Bu adla hesap var') : e; };
  const saveAccount = (id) => async (req, res) => {
    const key = id ? uuid(req.params.id) : randomUUID(); const f = fields(req.body); const opening = id ? 0 : int(req.body?.opening ?? 0, -MAX, MAX, 'açılış bakiyesi');
    await withTx(db, async (c) => {
      await c.query('select 1 from bank_accounts order by id for update'); const list = (await c.query('select id, main from bank_accounts where active')).rows; const old = list.find((a) => a.id === key);
      if (id && !(await c.query('select 1 from bank_accounts where id = $1', [key])).rowCount) throw new HttpError(404, 'Banka hesabı bulunamadı');
      if (!list.length && f[3]) f[2] = true; // ilk hesap ana hesaptır
      if (old?.main && !f[2] && list.length > 1) throw new HttpError(409, 'Önce başka bir hesabı ana hesap yapın'); if (old?.main && f[3]) f[2] = true;
      if (f[2]) await c.query('update bank_accounts set main = false where main and id <> $1', [key]);
      if (id) await c.query('update bank_accounts set name = $2, iban = $3, main = $4, active = $5 where id = $1', [key, ...f]); else await c.query('insert into bank_accounts(id, name, iban, main, active) values ($1, $2, $3, $4, $5)', [key, ...f]);
      if (opening) await move(c, key, opening, await today(c), 'opening', 'Açılış bakiyesi', req.user.id);
      await audit(c, req, 'bank_account', null, { name: f[0], amount: opening });
    }).catch(same);
    res.status(id ? 200 : 201).json({ id: key });
  };
  app.post('/api/bank/accounts', need('finance'), saveAccount(false)); app.put('/api/bank/accounts/:id', need('finance'), saveAccount(true));

  // pos: karttan yatan, in/out: gelen ve giden para, cash_in/cash_out: kasayla bankanın arası, transfer: iki hesabın arası.
  app.post('/api/bank/moves', need('finance'), async (req, res) => {
    const b = req.body ?? {}; const { kind } = b; if (!['pos', 'in', 'out', 'cash_in', 'cash_out', 'transfer'].includes(kind)) throw new HttpError(400, 'Geçersiz işlem');
    const amount = int(b.amount, 1, MAX, 'tutar'); const day = await dayParam(db, b.day); const note = text(b.note, 200, 'not', false); const other = kind === 'transfer' ? uuid(b.to_id) : null; if (other && other === b.account_id) throw new HttpError(400, 'İki ayrı hesap seçin');
    await withTx(db, async (c) => {
      const now = await today(c); if (day > now) throw new HttpError(400, 'İleri tarihli hareket yazılamaz'); if (kind.startsWith('cash') && day !== now) throw new HttpError(400, 'Kasayla banka arasındaki hareket bugünün tarihiyle yazılır'); await assertOpenDay(c, day);
      const a = await account(c, b.account_id); const sign = ['out', 'cash_out', 'transfer'].includes(kind) ? -1 : 1; const ref = other ? randomUUID() : null; let title = note;
      if (kind === 'cash_in') { await takeCash(c, 'cash', amount, `Bankaya yatırıldı: ${a.name}`, req.user.id); title ||= 'Kasadan yatırıldı'; }
      if (kind === 'cash_out') {
        const s = (await c.query('select id from cash_shifts where closed_at is null for share')).rows[0]; if (!s) throw new HttpError(409, 'Önce kasayı açın (Kasa ekranı)'); title ||= 'Kasaya konuldu';
        await c.query(`insert into cash_movements(shift_id, kind, amount, reason, user_id) values ($1, 'in', $2, $3, $4)`, [s.id, amount, `Bankadan çekildi: ${a.name}`.slice(0, 200), req.user.id]);
      }
      if (other) { const t = await account(c, other); await move(c, t.id, amount, day, 'transfer', [`${a.name} hesabından`, note].filter(Boolean).join(', '), req.user.id, ref); title = [`${t.name} hesabına`, note].filter(Boolean).join(', '); }
      await move(c, a.id, sign * amount, day, kind, title, req.user.id, ref); await audit(c, req, 'bank_move', null, { name: a.name, amount: sign * amount, reason: title });
    });
    res.status(201).json({ ok: true });
  });
  app.delete('/api/bank/moves/:id', need('finance'), async (req, res) => {
    await withTx(db, async (c) => {
      const m = (await c.query(`select m.*, m.day::text as on_day, a.name from bank_moves m join bank_accounts a on a.id = m.account_id where m.id = $1 for update of m`, [uuid(req.params.id)])).rows[0]; if (!m) throw new HttpError(404, 'Hareket bulunamadı');
      if (!['pos', 'in', 'out', 'transfer'].includes(m.kind)) throw new HttpError(409, 'Bu hareket kendi ekranından geri alınır'); await assertOpenDay(c, m.on_day);
      if (m.ref) await dropMoves(c, m.ref); else await c.query('delete from bank_moves where id = $1', [m.id]); await audit(c, req, 'bank_move_delete', null, { name: m.name, amount: m.amount, reason: m.note });
    });
    res.json({ ok: true });
  });

  // Çek ve senet -----------------------------------------------------------------------
  const NAME = { cheque: 'Çek', note: 'Senet' }; const title = (q) => [NAME[q.type], q.no].filter(Boolean).join(' ');
  const supplierEntry = (c, id, amount, day, note, user) => c.query('insert into supplier_ledger(supplier_id, amount, day, note, user_id) values ($1, $2, $3, $4, $5)', [id, amount, day, note, user]);
  const customerEntry = (c, id, amount, note, user) => c.query('insert into customer_ledger(customer_id, amount, note, user_id) values ($1, $2, $3, $4)', [id, amount, note, user]);
  // Tedarikçiye verilen çek borcu, müşteriden alınan çek veresiyesini hemen azaltır; karşılıksız kalırsa geri yazılır.
  app.post('/api/cheques', need('finance'), async (req, res) => {
    const b = req.body ?? {}; if (!['given', 'received'].includes(b.kind) || !NAME[b.type]) throw new HttpError(400, 'Çek veya senet türünü seçin'); const supplier = b.kind === 'given' ? optUuid(b.supplier_id) : null; const customer = b.kind === 'received' ? optUuid(b.customer_id) : null;
    const amount = int(b.amount, 1, MAX, 'tutar'); const day = await dayParam(db, b.day); const due = await dayParam(db, text(b.due, 10, 'vade')); if (due < day) throw new HttpError(400, 'Vade, veriliş tarihinden önce olamaz');
    const f = { type: b.type, no: text(b.no, 40, 'numara', false), bank: text(b.bank, 60, 'banka', false), note: text(b.note, 200, 'not', false) }; let party = supplier || customer ? '' : text(b.party, 80, 'kime veya kimden');
    res.status(201).json(await withTx(db, async (c) => {
      if (day > await today(c)) throw new HttpError(400, 'Veriliş tarihi bugünden ileri olamaz'); await assertOpenDay(c, day);
      if (supplier) { party = (await c.query('select name from suppliers where id = $1 for update', [supplier])).rows[0]?.name; if (!party) throw new HttpError(404, 'Tedarikçi bulunamadı'); await supplierEntry(c, supplier, -amount, day, `${title(f)} verildi`, req.user.id); }
      if (customer) {
        party = (await c.query('select name from customers where id = $1 and active for update', [customer])).rows[0]?.name; if (!party) throw new HttpError(404, 'Müşteri bulunamadı');
        const debt = (await c.query('select coalesce(sum(amount), 0)::float8 x from customer_ledger where customer_id = $1', [customer])).rows[0].x; if (amount > debt) throw new HttpError(409, 'Tutar müşterinin borcundan fazla. Borca sayılmayacaksa müşteri seçmeden adını yazın');
        await customerEntry(c, customer, -amount, `${title(f)} alındı`, req.user.id);
      }
      const q = (await c.query('insert into cheques(kind, type, no, bank, party, supplier_id, customer_id, amount, day, due, note, user_id) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id', [b.kind, f.type, f.no, f.bank, party, supplier, customer, amount, day, due, f.note, req.user.id])).rows[0];
      await audit(c, req, `cheque_${b.kind}`, null, { name: party, amount, reason: title(f) }); return q;
    }));
  });
  // paid: bankadan ödendi/tahsil edildi, endorse: ciro, bounce: karşılıksız, cancel: geri alındı, undo: son işlemi geri al.
  app.post('/api/cheques/:id/:action', need('finance'), async (req, res) => {
    const { action } = req.params; const allowed = { paid: ['open'], endorse: ['open'], bounce: ['open', 'endorsed'], cancel: ['open'], undo: ['paid', 'endorsed'] }[action]; if (!allowed) throw new HttpError(404, 'İşlem bulunamadı'); const day = await dayParam(db, req.body?.day);
    await withTx(db, async (c) => {
      const q = (await c.query('select *, done_day::text done_on, day::text given_on from cheques where id = $1 for update', [uuid(req.params.id)])).rows[0]; if (!q) throw new HttpError(404, 'Çek veya senet bulunamadı');
      if (!allowed.includes(q.status)) throw new HttpError(409, 'Bu çek veya senet için işlem yapılmış'); if (['endorse', 'bounce'].includes(action) && q.kind === 'given') throw new HttpError(409, 'Bu işlem yalnız alınan çek ve senette yapılır');
      const on = action === 'undo' ? q.done_on : day; if (on > await today(c)) throw new HttpError(400, 'İleri tarih yazılamaz'); if (on < q.given_on) throw new HttpError(400, 'Tarih, veriliş gününden önce olamaz'); await assertOpenDay(c, on);
      const name = title(q); const user = req.user.id; const back = async (why) => { if (q.supplier_id) await supplierEntry(c, q.supplier_id, q.amount, on, `${name} ${why}`, user); if (q.customer_id) await customerEntry(c, q.customer_id, q.amount, `${name} ${why}`, user); if (q.endorsed_to) await supplierEntry(c, q.endorsed_to, q.amount, on, `${name} ${why}`, user); };
      let status = action; let to = q.endorsed_to;
      if (action === 'paid') { const a = await account(c, req.body?.account_id); await move(c, a.id, q.kind === 'given' ? -q.amount : q.amount, on, 'cheque', `${name}: ${q.party}`, user, q.id); }
      if (action === 'endorse') { status = 'endorsed'; to = uuid(req.body?.supplier_id); if (!(await c.query('select 1 from suppliers where id = $1 and active for update', [to])).rowCount) throw new HttpError(404, 'Tedarikçi bulunamadı'); await supplierEntry(c, to, -q.amount, on, `${name} ciro edildi`, user); }
      if (action === 'bounce') { status = 'bounced'; await back('karşılıksız'); }
      if (action === 'cancel') { status = 'cancelled'; await back('geri alındı'); }
      if (action === 'undo') { status = 'open'; if (q.status === 'paid') await dropMoves(c, q.id); else await supplierEntry(c, q.endorsed_to, q.amount, on, `${name} cirosu geri alındı`, user); to = null; }
      await c.query('update cheques set status = $2, endorsed_to = $3, done_day = $4 where id = $1', [q.id, status, to, action === 'undo' ? null : on]); await audit(c, req, `cheque_${action}`, null, { name: q.party, amount: q.amount, reason: name });
    });
    res.json({ ok: true });
  });
}
