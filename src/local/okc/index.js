// Yazarkasa kuyruğu. Kural: gönderilen sepetin sonucu bilinmeden adisyona dokunulmaz, ödeme iki kez alınmaz.
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { HttpError, withTx } from '../../shared/util.js';
import { MAX_KURUS, uuid, int, text, audit, getSettings } from '../lib.js';
import { need, ownerOnly } from '../auth.js';
import { DATA_DIR } from '../system.js';
import { orderView, totals, lockOpenOrder, insertPayment, currentShift, settle, refreshFiscal, foreignDetail } from '../orders.js';
import { openDrawer } from '../printing.js';
import { buildBasket, paidWith } from './sepet.js';
import { tokenDriver } from './token.js';
import { trialDriver } from './deneme.js';

export const DEVICE_DIR = DATA_DIR ? join(DATA_DIR, 'yazarkasa') : resolve('yazarkasa');
const DRIVERS = {
  token: (h) => tokenDriver({ ...h, dir: DEVICE_DIR, workDir: DATA_DIR ? join(DATA_DIR, 'gunluk', 'yazarkasa') : DEVICE_DIR }),
  deneme: trialDriver,
};
const DEVICE_METHODS = ['cash', 'card', 'meal'];
const RESEND = ['cash', 'online', 'account', 'points']; // kart ve yemek kartı yeniden gönderilirse müşteriden ikinci kez çekilir

export function createFiscal(db, { drivers = DRIVERS } = {}) {
  let kind = ''; let driver = null; let chain = Promise.resolve();
  const serial = (fn) => { const r = chain.then(fn); chain = r.catch((e) => console.error('Yazarkasa işlemi:', e.message)); return r; };
  const status = () => (driver ? { enabled: true, ...driver.status() } : { enabled: false });
  const fail = (id, error, from = ['queued', 'sent']) => db.query(`update fiscal_jobs set status = 'failed', error = $2, done_at = now() where id = $1 and status = any($3)`, [id, error, from]);

  async function onResult(r) {
    if (typeof r?.basketID !== 'string' || !/^[0-9a-f-]{36}$/i.test(r.basketID)) return;
    if (r.status !== 0) {
      await fail(r.basketID, r.status === 99 ? 'Fiş yazarkasada iptal edildi' : `Yazarkasa işlemi tamamlamadı${r.message ? `: ${String(r.message).slice(0, 200)}` : ''}`);
      return;
    }
    try { await durable(() => apply(r)); } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      // Fiş basıldı ama adisyona işlenemiyor (ör. bu arada başka yoldan kapatıldı). Kaybolmasın, kasada görünsün.
      await db.query(`update fiscal_jobs set status = 'conflict', error = $2, receipt_no = $3, z_no = $4, result = $5, done_at = now() where id = $1 and status <> 'done'`,
        [r.basketID, e.message, String(r.receiptNo ?? ''), String(r.zNo ?? ''), r]);
    }
  }
  // Basılmış fişin sonucu kaybolmasın: veritabanı o an yanıt vermiyorsa bir dakika boyunca yeniden denenir.
  async function durable(fn) {
    for (let i = 0; ; i++) {
      try { return await fn(); } catch (e) { if (e instanceof HttpError || i >= 30) throw e; await sleep(2000); }
    }
  }
  const apply = (r) => withTx(db, async (c) => {
    const seen = (await c.query('select order_id from fiscal_jobs where id = $1', [r.basketID])).rows[0];
    if (!seen) return; // cihazdan elle yapılmış satış
    const order = (await c.query('select *, order_no::int from orders where id = $1 for update', [seen.order_id])).rows[0];
    const job = (await c.query('select * from fiscal_jobs where id = $1 for update', [r.basketID])).rows[0];
    if (['done', 'refunded', 'conflict', 'resolved'].includes(job.status)) return; // aynı sonuç ikinci kez geldi
    const user = (await c.query('select id, name from users where id = $1', [job.user_id])).rows[0];
    let ids = job.payment_ids;
    if (job.kind === 'sale') {
      if (order.status !== 'open') throw new HttpError(409, 'Adisyon bu arada kapanmış');
      const { total, paid } = await totals(c, order.id);
      if (job.amount > total - paid) throw new HttpError(409, 'Tutar kalan borçtan fazla');
      const shift = await currentShift(c);
      ids = [];
      for (const p of paidWith(r, job)) { const id = randomUUID(); ids.push(id); await insertPayment(c, { ...p, id, order_id: order.id, shift_id: shift, user }); if (p.method === 'cash' && job.from_till) await openDrawer(c); }
    }
    await c.query(`update fiscal_jobs set status = 'done', error = null, payment_ids = $2, receipt_no = $3, z_no = $4, result = $5, done_at = now() where id = $1`,
      [job.id, ids, String(r.receiptNo ?? ''), String(r.zNo ?? ''), r]);
    if (job.kind === 'sale') await settle(c, order, user);
    await refreshFiscal(c, order.id);
  }).then(() => nextReceipt(r.basketID));

  // Kapanmış adisyonda fişi eksik birden çok ödeme varsa sıradakini kendiliğinden gönderir.
  async function nextReceipt(jobId) {
    const j = (await db.query(`select order_id, user_id from fiscal_jobs where id = $1 and kind = 'receipt' and status = 'done'`, [jobId])).rows[0];
    if (j) await createReceipt(j.order_id, { id: j.user_id }).catch((e) => { if (!(e instanceof HttpError)) throw e; });
  }

  // Sıradaki işi cihaza gönderir. Aynı anda cihazda tek sepet bulunur.
  const pump = () => serial(async () => {
    if (!driver) return;
    if ((await db.query(`select 1 from fiscal_jobs where status = 'sent' limit 1`)).rowCount) return;
    const job = (await db.query(`update fiscal_jobs set status = 'sent', sent_at = now() where id =
      (select id from fiscal_jobs where status = 'queued' order by created_at limit 1 for update skip locked) returning id, basket`)).rows[0];
    if (!job) return;
    // "sent" önce yazılır: gönderirken elektrik kesilirse sonuç belirsiz sayılır, yeniden gönderilmez.
    const taken = await driver.send(job.basket).catch(async (e) => { await db.query('update fiscal_jobs set error = $2 where id = $1', [job.id, e.message]); return null; });
    if (taken === false) { await fail(job.id, 'Yazarkasa satışı almadı. Cihazın açık, bağlı ve satış ekranında olduğunu kontrol edin.'); setImmediate(pump); }
  }).catch((e) => console.error('Yazarkasaya gönderilemedi:', e.message));
  const onBusy = () => serial(async () => {
    await db.query(`update fiscal_jobs set status = 'failed', done_at = now(), error = 'Yazarkasa satış ekranında değil. Cihazda TokenX Connect (Kablolu) ekranını açıp tekrar deneyin.' where status = 'sent'`);
    setImmediate(pump);
  });

  async function insertJob(c, order, { id, kind: jobKind, method, detail, amount, payments = [], user }) {
    const st = status();
    if (!st.enabled) throw new HttpError(409, 'Yazarkasa bağlantısı kapalı');
    if (!st.connected) throw new HttpError(409, st.error || 'Yazarkasa bağlı değil');
    const t = order.status === 'open' ? await totals(c, order.id) : { subtotal: order.subtotal, discount: order.discount_amount, total: order.total };
    const items = (await c.query(`select product_name, options, qty, unit_price, vat_rate, status from order_items where order_id = $1 and status <> 'void' order by created_at, id`, [order.id])).rows;
    const receipted = Object.fromEntries((await c.query(`select v.key, sum(v.value::int)::int n from fiscal_jobs j, jsonb_each_text(j.vat) v where j.order_id = $1 and j.status = 'done' group by 1`, [order.id])).rows.map((x) => [x.key, x.n]));
    const { vat, basket } = buildBasket({ id, order, items, ...t, amount, method, receipted, sections: st.sections, map: (await getSettings(c)).fiscal_sections });
    await c.query(`insert into fiscal_jobs(id, order_id, kind, method, detail, amount, vat, basket, payment_ids, user_id, from_till) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [id, order.id, jobKind, method, detail ?? null, amount, vat, basket, payments, user.id, !['mobile', 'kitchen'].includes(user.device_kind)]);
    return id;
  }
  const createSale = (orderId, { id, method, detail, amount, user }) => withTx(db, async (c) => {
    if (!(await c.query('select 1 from orders where id = $1 for update', [orderId])).rowCount) throw new HttpError(404, 'Adisyon bulunamadı');
    const old = (await c.query('select * from fiscal_jobs where id = $1', [id])).rows[0];
    if (old) { if (old.order_id === orderId && old.amount === amount && old.method === method) return id; throw new HttpError(409, 'Bu ödeme farklı bilgilerle zaten gönderilmiş'); }
    const order = await lockOpenOrder(c, orderId);
    const { total, paid } = await totals(c, orderId);
    if (amount > total - paid) throw new HttpError(409, 'Tutar kalan borçtan fazla');
    await currentShift(c);
    return insertJob(c, order, { id, kind: 'sale', method, detail, amount, user });
  });
  const createReceipt = (orderId, user) => withTx(db, async (c) => {
    const order = (await c.query('select *, order_no::int from orders where id = $1 for update', [orderId])).rows[0];
    if (!order) throw new HttpError(404, 'Adisyon bulunamadı');
    if (!['open', 'paid'].includes(order.status)) throw new HttpError(409, 'Bu adisyonun fişi gönderilemez');
    if (order.fiscal_no) throw new HttpError(409, 'Bu adisyonun fişi kesilmiş');
    if ((await c.query(`select 1 from invoices where order_id = $1 and status <> 'cancelled'`, [orderId])).rowCount) throw new HttpError(409, 'Bu adisyona fatura kesiliyor; ayrıca fiş kesilmez');
    if ((await c.query(`select 1 from fiscal_jobs where order_id = $1 and status in ('queued', 'sent')`, [orderId])).rowCount) throw new HttpError(409, 'Bu adisyon yazarkasada işlem bekliyor');
    const left = (await c.query(`select p.id, p.method, p.detail, p.amount from payments p where p.order_id = $1 and p.amount > 0
        and not exists (select 1 from payments r where r.refund_of = p.id)
        and not exists (select 1 from fiscal_jobs j where p.id = any(j.payment_ids) and j.status = 'done') order by p.created_at`, [orderId])).rows;
    const p = left.find((x) => RESEND.includes(x.method));
    if (!p) throw new HttpError(409, left.length ? 'Kart ödemesi cihaza bağlanmadan alınmış. Müşteriden ikinci kez çekilmemesi için fişi cihazdan kesip numarasını yazın.' : 'Fişi eksik ödeme yok');
    return insertJob(c, order, { id: randomUUID(), kind: 'receipt', method: p.method, detail: p.detail, amount: p.amount, payments: [p.id], user });
  });
  const jobView = async (id) => {
    const j = (await db.query('select id, order_id, kind, method, detail, amount, status, error, receipt_no, z_no, created_at from fiscal_jobs where id = $1', [id])).rows[0];
    if (!j) throw new HttpError(404, 'Yazarkasa işlemi bulunamadı');
    return j;
  };

  // Ayar değiştiyse sürücüyü değiştirir; bekleyen işi iter.
  const refresh = () => serial(async () => {
    const want = (await getSettings(db)).fiscal_device;
    if (want !== kind) {
      driver?.close();
      kind = want;
      driver = drivers[want]?.({ onResult: (r) => { serial(() => onResult(r)).catch((e) => console.error('Yazarkasa sonucu işlenemedi:', e.message, JSON.stringify(r))); pump(); }, onBusy }) ?? null;
    }
    // Uzun süre sırada kalan satış beklenmedik anda cihazda açılmasın.
    await db.query(`update fiscal_jobs set status = 'failed', error = 'Yazarkasa sırası gelmedi, tekrar deneyin', done_at = now() where status = 'queued' and created_at < now() - interval '5 minutes'`);
  }).then(() => { pump(); });

  return {
    status, refresh, pump,
    start() { const t = setInterval(() => refresh().catch(() => {}), 3000); t.unref(); refresh().catch(() => {}); return () => { clearInterval(t); driver?.close(); }; },
    mount(app) {
      app.get('/api/fiscal', need('payment'), async (req, res) => {
        const { rows } = await db.query(`select j.id, j.order_id, j.amount, j.method, j.detail, j.status, j.error, j.receipt_no, j.z_no, j.created_at, o.table_name, o.order_no::int
          from fiscal_jobs j join orders o on o.id = j.order_id where j.status in ('queued', 'sent', 'conflict') order by j.created_at`);
        res.json({ ...status(), dir: DEVICE_DIR, jobs: rows });
      });
      app.post('/api/fiscal/reload', ownerOnly, async (req, res) => { await refresh(); res.json(status()); });
      app.post('/api/orders/:id/fiscal-payments', need('payment'), async (req, res) => {
        const { method } = req.body ?? {};
        if (!DEVICE_METHODS.includes(method)) throw new HttpError(400, 'Bu ödeme türü yazarkasaya gönderilmez');
        const id = await createSale(uuid(req.params.id), { id: uuid(req.body.id), method, detail: (method === 'cash' ? await foreignDetail(db, req.body.foreign, req.body.amount) : text(req.body.detail, 40, 'kart türü', false)) || null, amount: int(req.body.amount, 1, MAX_KURUS, 'tutar'), user: req.user });
        pump();
        res.status(201).json(await jobView(id));
      });
      app.post('/api/orders/:id/fiscal-receipt', need('payment'), async (req, res) => {
        const id = await createReceipt(uuid(req.params.id), req.user);
        pump();
        res.status(201).json(await jobView(id));
      });
      app.get('/api/fiscal-jobs/:id', need('payment'), async (req, res) => {
        const j = await jobView(uuid(req.params.id));
        res.json({ ...j, order: ['queued', 'sent'].includes(j.status) ? null : await orderView(db, j.order_id) });
      });
      // Cihazda fiş çıkmadığını kasiyer söyler. Sonradan "basıldı" yanıtı gelirse yine işlenir.
      app.post('/api/fiscal-jobs/:id/cancel', need('payment'), async (req, res) => {
        const id = uuid(req.params.id);
        const j = await jobView(id);
        // Ekran "sırada" derken iş cihaza gitmiş olabilir; o zaman kasiyere önce fişin çıkıp çıkmadığı sorulur.
        const sent = req.body?.no_receipt === true;
        if (sent && j.status === 'sent') await driver?.cancel();
        const r = await db.query(`update fiscal_jobs set status = 'cancelled', error = 'Kasiyer vazgeçti', done_at = now() where id = $1 and (status = 'queued' or $2 and status = 'sent') returning sent_at`, [id, sent]);
        if (r.rows[0]?.sent_at) await audit(db, req, 'fiscal_cancel', j.order_id, { amount: j.amount });
        pump();
        res.json(await jobView(id));
      });
      // Adisyona işlenemeyen fişi yetkili inceleyip kapatır.
      app.post('/api/fiscal-jobs/:id/resolve', need('refund'), async (req, res) => {
        const id = uuid(req.params.id);
        const reason = text(req.body?.reason, 200, 'açıklama');
        const r = (await db.query(`update fiscal_jobs set status = 'resolved' where id = $1 and status = 'conflict' returning order_id, amount, z_no, receipt_no`, [id])).rows[0];
        if (!r) throw new HttpError(409, 'Bu kayıt zaten kapatılmış');
        await audit(db, req, 'fiscal_resolve', r.order_id, { amount: r.amount, reason: `Z ${r.z_no} fiş ${r.receipt_no}: ${reason}` });
        res.json({ ok: true });
      });
    },
  };
}
