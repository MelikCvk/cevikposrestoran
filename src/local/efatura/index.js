// e-Fatura / e-Arşiv kuyruğu. İnternet yoksa fatura bekler, gelince gönderilir.
import { randomUUID } from 'node:crypto';
import { HttpError, withTx } from '../../shared/util.js';
import { uuid, text, audit, dayParam } from '../lib.js';
import { need, ownerOnly } from '../auth.js';
import { share } from '../okc/sepet.js';
import { loadConfig, saveConfig, secretField, outside } from '../integrations.js';
import { nilvera } from './nilvera.js';

const digits = (s) => [...s].map(Number);
export function validTaxNo(no) {
  if (/^\d{10}$/.test(no)) {
    const d = digits(no);
    const sum = d.slice(0, 9).reduce((a, x, i) => { const t = (x + 9 - i) % 10; return a + (t === 0 ? 0 : (t * 2 ** (9 - i)) % 9 || 9); }, 0);
    return (10 - (sum % 10)) % 10 === d[9];
  }
  if (no === '11111111111') return true; // kimliğini vermeyen nihai tüketici
  if (!/^[1-9]\d{10}$/.test(no)) return false;
  const d = digits(no); const odd = d[0] + d[2] + d[4] + d[6] + d[8]; const even = d[1] + d[3] + d[5] + d[7];
  return (((odd * 7 - even) % 10) + 10) % 10 === d[9] && d.slice(0, 10).reduce((a, x) => a + x, 0) % 10 === d[10];
}
// KDV dahil satırları matrah + KDV'ye ayırır. Toplam, adisyon toplamına kuruşu kuruşuna eşittir.
export function invoiceLines(items, total) {
  const list = items.filter((i) => i.status === 'active' && i.unit_price > 0);
  if (!list.length || total <= 0) throw new HttpError(409, 'Faturaya yazılacak ürün yok');
  const zero = list.find((i) => i.vat_rate === 0);
  if (zero) throw new HttpError(409, `${zero.product_name} KDV'siz. Muafiyet sebebi gerektiren faturayı Nilvera ekranından kesin.`);
  const gross = list.map((i) => i.unit_price * i.qty); const paid = share(total, gross);
  return list.map((i, n) => {
    const net = Math.round((paid[n] * 100) / (100 + i.vat_rate)); const full = Math.round((gross[n] * 100) / (100 + i.vat_rate));
    return { name: [i.product_name, ...(i.options ?? []).map((o) => o.name)].join(' ').slice(0, 200), qty: i.qty, rate: i.vat_rate, net, vat: paid[n] - net, allowance: Math.max(0, full - net) };
  });
}
const customerFields = (b = {}) => {
  const c = { tax_no: String(b.tax_no ?? '').replace(/\s/g, ''), name: text(b.name, 200, 'ad veya ünvan'), tax_office: text(b.tax_office, 60, 'vergi dairesi', false), address: text(b.address, 300, 'adres'), district: text(b.district, 60, 'ilçe'), city: text(b.city, 60, 'il'), email: text(b.email, 120, 'e-posta', false) };
  if (!validTaxNo(c.tax_no)) throw new HttpError(400, 'Vergi veya T.C. kimlik numarası hatalı');
  if (c.tax_no.length === 10 && !c.tax_office) throw new HttpError(400, 'Vergi dairesini yazın');
  if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) throw new HttpError(400, 'E-posta hatalı');
  return c;
};
const SERIES = /^[A-Z0-9]{3}$/;

export function createInvoices(db, { base } = {}) {
  const config = () => loadConfig(db, 'efatura');
  const client = (c) => nilvera(c, { base });
  let running = null;
  // Gönderilmeden önce deneme sayısı yazılır: sonucu belirsiz kalan fatura iptal edilip ikinci kez kesilemez.
  const claim = async () => (await db.query(`update invoices i set tries = tries + 1, next_try_at = now() + interval '1 minute' from orders o where o.id = i.order_id and i.id =
      (select id from invoices where status = 'queued' and next_try_at <= now() order by created_at limit 1 for update skip locked)
    returning i.*, i.created_at issued_at, o.order_no::int`)).rows[0];
  // e-Adisyon açıldıktan sonra kapanan masa adisyonları sıraya girer.
  const billsOnce = async (c) => {
    if (!c.series_eadisyon) return;
    const { rows } = await db.query(`select o.id, o.total, u.name waiter from orders o left join users u on u.id = o.opened_by where o.type = 'table' and o.status = 'paid' and o.total > 0 and o.closed_at >= $1
      and not exists (select 1 from ebills where order_id = o.id) order by o.closed_at limit 50`, [c.eadisyon_since]);
    for (const o of rows) {
      const items = (await db.query('select product_name, options, qty, unit_price, vat_rate, status from order_items where order_id = $1 order by created_at, id', [o.id])).rows;
      let lines = []; let error = null; try { lines = invoiceLines(items, o.total); } catch (e) { error = e.message; }
      await db.query(`insert into ebills(id, order_id, lines, total, test, waiter, status, error) values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict do nothing`, [randomUUID(), o.id, JSON.stringify(lines), o.total, c.env === 'test', o.waiter ?? '', error ? 'failed' : 'queued', error]);
    }
    for (;;) {
      const b = (await db.query(`update ebills e set tries = tries + 1, next_try_at = now() + interval '1 minute' from orders o where o.id = e.order_id and e.id = (select id from ebills where status = 'queued' and next_try_at <= now() order by created_at limit 1 for update skip locked)
        returning e.*, o.order_no::int, o.table_name`)).rows[0];
      if (!b) return;
      if (b.test !== (c.env === 'test')) { await db.query(`update ebills set status = 'failed', error = 'Ortam değiştirildi, yeniden deneyin' where id = $1`, [b.id]); continue; }
      try { await db.query(`update ebills set status = 'sent', number = $2, error = null where id = $1`, [b.id, await client(c).sendBill(b)]); } catch (e) {
        if (!('permanent' in e)) console.error('e-Adisyon:', e);
        await db.query(`update ebills set error = $2, status = case when $3 then 'failed' else status end, next_try_at = now() + make_interval(secs => least(900, 15 * power(2, least(tries, 6))::int)) where id = $1`, [b.id, e.message.slice(0, 300), e.permanent === true]);
        if (!e.permanent) return;
      }
    }
  };
  const tick = () => (running ??= (async () => {
    const c = await config(); if (!c) return;
    for (let inv; (inv = await claim());) {
      if (inv.test !== (c.env === 'test')) { await db.query(`update invoices set status = 'failed', error = 'Fatura kesildikten sonra ortam değiştirildi. Yeniden deneyin.' where id = $1`, [inv.id]); continue; }
      try {
        const r = await client(c).send(inv);
        await withTx(db, async (t) => {
          await t.query(`update invoices set status = 'sent', kind = $2, number = $3, error = null, sent_at = now() where id = $1`, [inv.id, r.kind, r.number]);
          await t.query('update orders set fiscal_no = $2, fiscal_at = now() where id = $1', [inv.order_id, r.number]);
        });
      } catch (e) {
        if (!('permanent' in e)) console.error('e-Fatura:', e);
        await db.query(`update invoices set error = $2, status = case when $3 then 'failed' else status end, next_try_at = now() + make_interval(secs => least(900, 15 * power(2, least(tries, 6))::int)) where id = $1`, [inv.id, e.message.slice(0, 300), e.permanent === true]);
        if (!e.permanent) return billsOnce(c);
      }
    }
    await billsOnce(c);
  })().finally(() => { running = null; }));
  const kick = () => tick().catch((e) => console.error('e-Fatura:', e.message));
  const VIEW = `select i.id, i.order_id, i.status, i.kind, i.number, i.error, i.test, i.total, i.customer, i.tries, i.created_at, o.order_no::int, o.table_name from invoices i join orders o on o.id = i.order_id`;
  const view = async (id) => { const r = (await db.query(`${VIEW} where i.id = $1`, [uuid(id)])).rows[0]; if (!r) throw new HttpError(404, 'Fatura bulunamadı'); return r; };
  const ready = async () => { const c = await config(); if (!c) throw new HttpError(409, 'e-Fatura bağlantısı tanımlı değil'); return c; };

  return {
    tick,
    start(ms = 15_000) { const t = setInterval(kick, ms); t.unref(); kick(); },
    mount(app) {
      app.get('/api/efatura', ownerOnly, async (req, res) => { const c = await config(); res.json(c ? { enabled: true, env: c.env, series_efatura: c.series_efatura, series_earsiv: c.series_earsiv, series_eadisyon: c.series_eadisyon ?? '', company: c.company } : { enabled: false }); });
      app.put('/api/efatura', ownerOnly, async (req, res) => {
        if (req.body?.enabled === false) { await saveConfig(db, req, 'efatura', null); return res.json({ enabled: false }); }
        const old = await config(); const b = req.body ?? {};
        const c = { env: b.env === 'canli' ? 'canli' : 'test', series_efatura: String(b.series_efatura ?? '').trim().toUpperCase(), series_earsiv: String(b.series_earsiv ?? '').trim().toUpperCase() };
        // Test ve canlı anahtarı ayrıdır; ortam değişince yenisi istenir.
        c.api_key = secretField(b.api_key, old?.env === c.env ? old.api_key : '', 'API anahtarı');
        if (!SERIES.test(c.series_efatura) || !SERIES.test(c.series_earsiv)) throw new HttpError(400, 'Seri üç karakter olmalı (örneğin EFT)');
        c.series_eadisyon = String(b.series_eadisyon ?? '').trim().toUpperCase();
        if (c.series_eadisyon && !SERIES.test(c.series_eadisyon)) throw new HttpError(400, 'e-Adisyon serisi üç karakter olmalı, kullanmıyorsanız boş bırakın');
        c.eadisyon_since = c.series_eadisyon ? (old?.series_eadisyon && old.eadisyon_since) || new Date().toISOString() : null;
        c.company = await outside(() => client(c).company());
        await saveConfig(db, req, 'efatura', c); kick();
        res.json({ enabled: true, company: c.company });
      });
      // Önce bu kasada daha önce fatura kesilen müşteri, yoksa mükellef listesi.
      app.get('/api/tax/:no', need('payment'), async (req, res) => {
        const no = req.params.no; if (!validTaxNo(no)) throw new HttpError(400, 'Vergi veya T.C. kimlik numarası hatalı');
        const last = no === '11111111111' ? null : (await db.query(`select customer from invoices where customer->>'tax_no' = $1 order by created_at desc limit 1`, [no])).rows[0]?.customer;
        const c = await ready();
        const found = last ?? (await outside(() => client(c).taxpayer(no)));
        if (!found) return res.json(null);
        const { name, tax_office, address, district, city, email } = found; res.json({ name, tax_office, address, district, city, email });
      });
      app.get('/api/invoices', need('payment'), async (req, res) => {
        const c = await config(); const day = await dayParam(db, req.query.day);
        const { rows } = await db.query(`${VIEW} where o.business_day = $1 or i.status in ('queued', 'failed') order by i.created_at desc limit 200`, [day]);
        const bills = (await db.query(`select e.id, e.error, o.order_no::int, o.table_name from ebills e join orders o on o.id = e.order_id where e.status = 'failed' order by e.created_at desc limit 50`)).rows;
        const waiting = (await db.query(`select count(*)::int n from ebills where status = 'queued'`)).rows[0].n;
        res.json({ enabled: !!c, test: c?.env === 'test', rows, bills, bills_waiting: waiting });
      });
      app.post('/api/ebills/retry', need('payment'), async (req, res) => {
        const c = await ready();
        await db.query(`update ebills set status = 'queued', next_try_at = now(), test = $1 where status = 'failed' and jsonb_array_length(lines) > 0`, [c.env === 'test']);
        kick(); res.json({ ok: true });
      });
      app.post('/api/orders/:id/invoice', need('payment'), async (req, res) => {
        const id = uuid(req.params.id); const c = await ready(); const customer = customerFields(req.body);
        const inv = await withTx(db, async (t) => {
          const o = (await t.query('select *, order_no::int from orders where id = $1 for update', [id])).rows[0];
          if (!o) throw new HttpError(404, 'Adisyon bulunamadı');
          if (o.status !== 'paid') throw new HttpError(409, 'Fatura, hesap kapandıktan sonra kesilir');
          if (o.fiscal_no) throw new HttpError(409, 'Bu adisyonun fişi veya faturası kesilmiş');
          if ((await t.query(`select 1 from invoices where order_id = $1 and status <> 'cancelled'`, [id])).rowCount) throw new HttpError(409, 'Bu adisyonun faturası zaten sırada');
          if ((await t.query(`select 1 from fiscal_jobs where order_id = $1 and status in ('queued', 'sent', 'done', 'conflict')`, [id])).rowCount) throw new HttpError(409, 'Bu adisyonun bir kısmına yazarkasa fişi kesilmiş. Aynı satışa hem fiş hem fatura kesilemez.');
          const items = (await t.query('select product_name, options, qty, unit_price, vat_rate, status from order_items where order_id = $1 order by created_at, id', [id])).rows;
          const inv = randomUUID();
          await t.query('insert into invoices(id, order_id, customer, lines, total, test, user_id) values ($1, $2, $3, $4, $5, $6, $7)', [inv, id, customer, JSON.stringify(invoiceLines(items, o.total)), o.total, c.env === 'test', req.user.id]);
          await audit(t, req, 'invoice', id, { table: o.table_name, amount: o.total });
          return inv;
        });
        await Promise.race([tick().catch(() => {}), new Promise((r) => setTimeout(r, 6000))]);
        res.status(201).json(await view(inv));
      });
      app.post('/api/invoices/:id/retry', need('payment'), async (req, res) => {
        const c = await ready(); const v = await view(req.params.id);
        const customer = req.body?.tax_no ? customerFields(req.body) : v.customer;
        const r = await db.query(`update invoices set status = 'queued', next_try_at = now(), customer = case when status = 'failed' then $2 else customer end, test = case when status = 'failed' then $3 else test end where id = $1 and status in ('failed', 'queued')`, [v.id, customer, c.env === 'test']);
        if (!r.rowCount) throw new HttpError(409, 'Bu fatura yeniden gönderilemez');
        await Promise.race([tick().catch(() => {}), new Promise((x) => setTimeout(x, 6000))]);
        res.json(await view(v.id));
      });
      app.post('/api/invoices/:id/cancel', need('refund'), async (req, res) => {
        const v = await view(req.params.id); const reason = text(req.body?.reason, 200, 'sebep');
        if (v.status === 'queued' && v.tries > 0) throw new HttpError(409, 'Faturanın gönderilip gönderilmediği henüz belli değil. Bağlantı gelince yeniden deneyin.');
        if (v.status === 'sent') {
          if (v.kind === 'efatura') throw new HttpError(409, 'e-Fatura buradan iptal edilemez. Alıcı iade faturası kesmeli veya iptal GİB portalından karşılıklı onaylanmalı.');
          const c = await ready(); if (v.test !== (c.env === 'test')) throw new HttpError(409, 'Bu fatura diğer ortamda kesilmiş');
          await outside(() => client(c).cancel(v));
        }
        await withTx(db, async (t) => {
          const r = await t.query(`update invoices set status = 'cancelled' where id = $1 and status = $2 and (status <> 'queued' or tries = 0) returning order_id`, [v.id, v.status]);
          if (!r.rowCount) throw new HttpError(409, 'Faturanın durumu değişti, yeniden bakın');
          if (v.number) await t.query('update orders set fiscal_no = null, fiscal_at = null where id = $1 and fiscal_no = $2', [v.order_id, v.number]);
          await audit(t, req, 'invoice_cancel', v.order_id, { amount: v.total, reason: `${v.number ?? 'gönderilmemiş'}: ${reason}` });
        });
        res.json(await view(v.id));
      });
      app.get('/api/invoices/:id/pdf', need('payment'), async (req, res) => {
        const v = await view(req.params.id); const c = await ready(); if (v.status !== 'sent') throw new HttpError(409, 'Fatura henüz kesilmedi');
        if (v.test !== (c.env === 'test')) throw new HttpError(409, 'Bu fatura diğer ortamda kesilmiş');
        const pdf = await outside(() => client(c).pdf(v));
        res.type('application/pdf').set('content-disposition', `inline; filename="${v.number}.pdf"`).send(pdf);
      });
    },
  };
}
