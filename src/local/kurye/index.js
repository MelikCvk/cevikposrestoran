// Kurye firması (Vigo): paket için kurye çağırır, durumunu izler. Şubenin dışarıdan erişilen adresi olmadığı için durum sorularak alınır.
import { randomUUID } from 'node:crypto';
import { HttpError, withTx } from '../../shared/util.js';
import { http, PlatformError } from '../../shared/http.js';
import { normalizePhone } from '../../shared/incoming.js';
import { uuid, text, audit } from '../lib.js';
import { need, ownerOnly } from '../auth.js';
import { totals } from '../orders.js';
import { loadConfig, saveConfig, secretField, outside } from '../integrations.js';

const BASE = { canli: 'https://app.vigo.ist/api/v2', test: 'https://app-dev.vigo.ist/api/v2' };
export const STATES = { inQueue: 'Kurye aranıyor', waiting: 'Kurye onayı bekleniyor', onTheWayForPickUp: 'Kurye restorana geliyor', onPickUpAddress: 'Kurye restoranda', onDelivery: 'Kurye yolda', onDeliveryAddress: 'Kurye adreste', delivered: 'Teslim edildi',
  waitingForReturn: 'İade edilecek', onTheWayForReturn: 'Kurye geri dönüyor', onReturnAddress: 'Kurye iade için restoranda', returned: 'İade edildi', waitingForTransfer: 'Kurye değişiyor', onTheWayForTransfer: 'Kurye değişiyor', onTransferAddress: 'Kurye değişiyor', canceled: 'İptal edildi' };
const ON_WAY = ['onDelivery', 'onDeliveryAddress', 'waitingForTransfer', 'onTheWayForTransfer', 'onTransferAddress'];

export function vigo(c, { base = BASE, tokens }) {
  const root = base[c.env]; const id = `${c.env}|${c.client_id}|${c.client_secret}`;
  async function token(fresh) {
    const old = tokens.get(id); if (!fresh && old?.until > Date.now()) return old.value;
    const r = await http(`${root}/auth/token`, { method: 'POST', body: { clientId: c.client_id, clientSecret: c.client_secret }, name: 'Vigo' });
    if (!r.token) throw new PlatformError('Vigo giriş anahtarı vermedi');
    const at = Number(r.expiresAt); const until = at > 1e12 ? at : at * 1000; // saniye veya milisaniye
    tokens.set(id, { value: r.token, until: until > Date.now() ? until - 60_000 : Date.now() + 5 * 60_000 }); return r.token;
  }
  async function call(path, method = 'GET', body) {
    const go = async (fresh) => http(root + path, { method, body, headers: { 'x-auth-token': await token(fresh) }, name: 'Vigo' });
    try { return await go(false); } catch (e) { if (e.status !== 401) throw e; return go(true); }
  }
  const read = (r) => { const o = r.order ?? {}; return { id: o.id ?? null, state: o.state ?? r.orderState?.state ?? null, courier: o.assignedCourier?.fullname ?? null, tracking: o.tracking?.shortURL || o.tracking?.url || null }; };
  return {
    points: async () => ((await call('/pickupPoint')).pickupPoints ?? []).map((p) => ({ id: p.id, name: p.name, approved: p.onboardingStatus === 'approved' })),
    create: async (o) => read(await call('/order', 'POST', o)),
    find: async (number) => { try { return read(await call(`/order?orderNumber=${encodeURIComponent(number)}`)); } catch (e) { if (e.status === 404 || e.status === 400) return null; throw e; } },
    cancel: (number, why) => call(`/order/cancel?orderNumber=${encodeURIComponent(number)}&cancelText=${encodeURIComponent(why)}`, 'PUT'),
    prepared: (number) => call(`/order/prepared?orderNumber=${encodeURIComponent(number)}`, 'PUT'),
  };
}

export function createCourier(db, { base } = {}) {
  const tokens = new Map(); const config = () => loadConfig(db, 'kurye'); const client = (c) => vigo(c, { base, tokens });
  const ready = async () => { const c = await config(); if (!c) throw new HttpError(409, 'Kurye firması tanımlı değil'); return c; };
  async function save(job, r) {
    const status = r.state === 'delivered' ? 'delivered' : r.state === 'canceled' ? 'cancelled' : r.state === 'returned' ? 'returned' : 'active';
    await withTx(db, async (t) => {
      const u = await t.query(`update courier_jobs set status = $2, external_id = coalesce($3, external_id), state = coalesce($4, state), courier_name = coalesce($5, courier_name), tracking_url = coalesce($6, tracking_url), error = null, checked_at = now() where id = $1 and status in ('new', 'active')`,
        [job.id, status, r.id, r.state, r.courier, /^https:\/\//.test(r.tracking ?? '') ? r.tracking : null]);
      if (!u.rowCount) return;
      const next = status === 'delivered' ? 'delivered' : ON_WAY.includes(r.state) ? 'on_way' : status === 'cancelled' || status === 'returned' ? 'preparing' : null;
      if (next) await t.query(`update orders set delivery_status = $2, delivered_at = case when $2 = 'delivered' then now() end where id = $1 and type = 'delivery' and delivery_status is distinct from $2 and status in ('open', 'paid')`, [job.order_id, next]);
    });
  }
  let running = null;
  const tick = () => (running ??= (async () => {
    const c = await config(); if (!c) return;
    const { rows } = await db.query(`select * from courier_jobs where status = 'active' and created_at > now() - interval '1 day' order by checked_at nulls first limit 40`);
    for (const j of rows) {
      try { const r = await client(c).find(j.order_number); if (r?.state) await save(j, r); else await db.query('update courier_jobs set checked_at = now() where id = $1', [j.id]); }
      catch (e) { await db.query('update courier_jobs set error = $2, checked_at = now() where id = $1', [j.id, e.message.slice(0, 300)]); if (!e.permanent) return; }
    }
  })().finally(() => { running = null; }));
  const kick = () => tick().catch((e) => console.error('Kurye:', e.message));
  const jobOf = async (orderId) => (await db.query(`select * from courier_jobs where order_id = $1 and status in ('new', 'active') `, [uuid(orderId)])).rows[0];

  return {
    tick,
    start(ms = 30_000) { const t = setInterval(kick, ms); t.unref(); kick(); },
    mount(app) {
      app.get('/api/courier', need('order'), async (req, res) => {
        const c = await config();
        const jobs = (await db.query(`select distinct on (j.order_id) j.order_id, j.status, j.state, j.courier_name, j.tracking_url, j.error from courier_jobs j join orders o on o.id = j.order_id where o.status in ('open', 'paid') and j.created_at > now() - interval '1 day' order by j.order_id, j.created_at desc`)).rows;
        res.json({ enabled: !!c?.pickup_id, test: c?.env === 'test', jobs: jobs.map((j) => ({ ...j, label: STATES[j.state] ?? (j.status === 'new' ? 'Vigo yanıtı bekleniyor' : j.state) })) });
      });
      app.get('/api/courier/settings', ownerOnly, async (req, res) => { const c = await config(); res.json(c ? { enabled: true, env: c.env, client_id: c.client_id, pickup_id: c.pickup_id ?? null, points: await outside(() => client(c).points()).catch(() => []) } : { enabled: false }); });
      app.put('/api/courier/settings', ownerOnly, async (req, res) => {
        const b = req.body ?? {}; if (b.enabled === false) { await saveConfig(db, req, 'kurye', null); return res.json({ enabled: false }); }
        const old = await config(); const c = { env: b.env === 'canli' ? 'canli' : 'test', client_id: text(b.client_id, 200, 'clientId'), pickup_id: null };
        c.client_secret = secretField(b.client_secret, old?.env === c.env && old.client_id === c.client_id ? old.client_secret : '', 'clientSecret');
        const points = await outside(() => client(c).points());
        const p = points.find((x) => x.id === b.pickup_id) ?? (points.filter((x) => x.approved).length === 1 ? points.find((x) => x.approved) : null);
        if (b.pickup_id && !p?.approved) throw new HttpError(409, 'Bu alım noktası Vigo tarafından henüz onaylanmamış');
        c.pickup_id = p?.approved ? p.id : null;
        await saveConfig(db, req, 'kurye', c); res.json({ enabled: true, pickup_id: c.pickup_id, points });
      });
      app.post('/api/orders/:id/courier', need('order'), async (req, res) => {
        const id = uuid(req.params.id); const c = await ready(); if (!c.pickup_id) throw new HttpError(409, 'Alım noktası seçilmemiş (Yönetim > Kurye firması)');
        const phone = normalizePhone(req.body?.phone); if (!/^\d{10}$/.test(phone)) throw new HttpError(400, 'Müşteri telefonu 10 haneli olmalı (5xx xxx xx xx)');
        const pay = req.body?.payment;
        const job = await withTx(db, async (t) => {
          const o = (await t.query('select *, order_no::int from orders where id = $1 for update', [id])).rows[0];
          if (!o || o.type !== 'delivery' || !['open', 'paid'].includes(o.status)) throw new HttpError(404, 'Paket siparişi bulunamadı');
          if (o.status === 'open' && !['cash', 'creditCard'].includes(pay)) throw new HttpError(400, 'Kapıda nasıl ödeneceğini seçin');
          const old = (await t.query(`select * from courier_jobs where order_id = $1 and status in ('new', 'active', 'delivered')`, [id])).rows[0];
          if (old && old.status !== 'new') throw new HttpError(409, 'Bu paket için kurye zaten çağrılmış');
          const items = (await t.query(`select product_name, options, qty, unit_price, status from order_items where order_id = $1 and status <> 'void' order by created_at, id`, [id])).rows;
          if (!items.length) throw new HttpError(409, 'Siparişte ürün yok');
          const number = old?.order_number ?? `${o.order_no}-${randomUUID().slice(0, 8)}`; const jobId = old?.id ?? randomUUID();
          if (!old) await t.query('insert into courier_jobs(id, order_id, order_number, user_id) values ($1, $2, $3, $4)', [jobId, id, number, req.user.id]);
          const { total, paid } = o.status === 'paid' ? { total: o.total, paid: 0 } : await totals(t, id);
          const money = (k) => (k / 100).toFixed(2);
          return { id: jobId, order_id: id, retry: !!old, number, body: { pickupPoint: { id: c.pickup_id }, courierType: 'motorCourier', orderType: 'delivery', orderNumber: number, platform: 'cevikpos',
            receiverName: o.customer_label || 'Müşteri', receiverAddress: o.address, receiverAddressDetail: '', receiverPhone: `0${phone}`, receiverLocation: { lat: 0, lon: 0 }, // konum bilinmiyorsa Vigo adresten bulur
            note: o.delivery_note ?? '', paymentType: o.status === 'paid' ? 'paid' : pay, paymentMethod: o.status === 'paid' ? 'online' : 'cod', price: money(total - paid),
            products: items.map((i) => ({ productName: i.product_name, ingredients: (i.options ?? []).map((x) => x.name).join(', '), amount: i.qty, price: money(i.status === 'comp' ? 0 : i.unit_price) })) } };
        });
        const v = client(c);
        try {
          // Önceki denemenin yanıtı kaybolmuş olabilir; ikinci kurye çağrılmasın.
          const found = job.retry ? await v.find(job.number) : null;
          await save(job, found?.state ? found : await v.create(job.body));
          await audit(db, req, 'courier_call', id, {});
        } catch (e) {
          if (!('permanent' in e)) throw e;
          await db.query(`update courier_jobs set error = $2, status = case when $3 then 'cancelled' else status end where id = $1`, [job.id, e.message.slice(0, 300), e.permanent]);
          throw new HttpError(e.permanent ? 422 : 503, e.permanent ? e.message : `${e.message}. Kurye çağrılmış olabilir; "Yeniden dene" önce bunu kontrol eder.`);
        }
        res.status(201).json({ ok: true });
      });
      app.post('/api/orders/:id/courier/ready', need('order'), async (req, res) => { const c = await ready(); const j = await jobOf(req.params.id); if (j?.status !== 'active') throw new HttpError(404, 'Çağrılmış kurye yok'); await outside(() => client(c).prepared(j.order_number)); res.json({ ok: true }); });
      app.post('/api/orders/:id/courier/cancel', need('order'), async (req, res) => {
        const c = await ready(); const j = await jobOf(req.params.id); if (!j) throw new HttpError(404, 'Çağrılmış kurye yok');
        const v = client(c); const why = text(req.body?.reason, 200, 'sebep');
        if (j.status === 'new' && !(await outside(() => v.find(j.order_number)))) { await db.query(`update courier_jobs set status = 'cancelled' where id = $1`, [j.id]); return res.json({ ok: true }); }
        await outside(() => v.cancel(j.order_number, why)); await save(j, { state: 'canceled' }); await audit(db, req, 'courier_cancel', j.order_id, { reason: why });
        res.json({ ok: true });
      });
    },
  };
}
