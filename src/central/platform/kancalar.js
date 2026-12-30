// Siparişi kendisi gönderen platformların çağırdığı adresler.
import express from 'express';
import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import { HttpError } from '../../shared/util.js';
import { verifyToken, parseOrder as parseYemeksepeti } from './yemeksepeti.js';
import { parseOrder as parseGetir } from './getir.js';

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const sha = (v) => createHash('sha256').update(String(v ?? '')).digest();
// Getir'e verilen anahtar PLATFORM_KEY'den türetilir; ayrıca saklanmaz.
export const getirKey = (key) => createHmac('sha256', key).update('getir-kanca').digest('hex').slice(0, 40);

function read(parse, body) {
  try {
    const o = parse(body);
    if (typeof o.ref !== 'string' || !o.ref || o.ref.length > 200 || !o.items.length || o.items.some((i) => !i.name || i.unit_price < 0)) throw new Error('alan eksik');
    return o;
  } catch (e) { console.error('Platform siparişi okunamadı:', e.message); return null; }
}

export function mountHooks(app, { db, key, ready, receive, cancel, notice, unsealOr }) {
  const json = express.json({ limit: '500kb' });
  const linkBy = async (column, platform, value) => (await db.query(`select l.* from platform_links l join restaurants r on r.id = l.restaurant_id where l.${column} = $1 and l.platform = $2 and l.active and r.active`, [value, platform])).rows[0];

  // Yemeksepeti: Remote ID şubenin kimliğidir; istek o şubenin gizli anahtarıyla imzalıdır.
  const ys = express.Router();
  const signed = async (req, res, next) => {
    const l = ready && UUID.test(req.params.remote) && await linkBy('restaurant_id', 'yemeksepeti', req.params.remote);
    if (!l || !verifyToken(req.get('authorization'), unsealOr(l).secret)) throw new HttpError(401, 'Geçersiz imza');
    req.link = l; next();
  };
  ys.post('/order/:remote', signed, json, async (req, res) => {
    const o = read(parseYemeksepeti, req.body);
    if (!o) return res.status(400).json({ reason: 'MENU_ACCOUNT_SETTINGS', message: 'Order payload could not be read' });
    res.json({ remoteResponse: { remoteOrderId: await receive(req.link, o) } });
  });
  ys.put('/remoteId/:remote/remoteOrder/:order/posOrderStatus', signed, json, async (req, res) => {
    const o = UUID.test(req.params.order) && (await db.query(`select w.id, w.external_ref, (select x.total from orders x where x.restaurant_id = w.restaurant_id and x.order_no = w.order_no) total from web_orders w where w.id = $1 and w.restaurant_id = $2 and source = 'yemeksepeti'`, [req.params.order, req.link.restaurant_id])).rows[0];
    if (!o) throw new HttpError(404, 'Sipariş bulunamadı');
    if (req.body?.status === 'ORDER_CANCELLED') await cancel(req.link, o.external_ref);
    if (req.body?.status === 'PRODUCT_ORDER_MODIFICATION_FAILED') await notice(req.link, o.id, `Yemeksepeti eksik ürün değişikliğini kabul etmedi (${String(req.body.message ?? '').slice(0, 100)}). Yemeksepeti ekranından bildirin.`);
    if (req.body?.status === 'PRODUCT_ORDER_MODIFICATION_SUCCESSFUL') {
      const now = read(parseYemeksepeti, req.body.updatedOrder); const total = now && now.items.reduce((a, i) => a + i.qty * i.unit_price, 0) - now.discount;
      if (now && total !== o.total) await notice(req.link, o.id, `Yemeksepeti eksik ürünü çıkardı, yeni tutar ${(total / 100).toFixed(2).replace('.', ',')} TL. Adisyondaki tutarla karşılaştırın.`);
    }
    res.json({ ok: true });
  });
  ys.put('/remoteId/:remote/availability', signed, json, (req, res) => res.json({ ok: true }));
  app.use('/api/platform/yemeksepeti', ys);

  // Getir: bütün restoranlar aynı adrese gelir, restoran gövdedeki kimlikle bulunur.
  const gt = express.Router();
  gt.use((req, res, next) => { if (!ready || !timingSafeEqual(sha(req.get('x-api-key')), sha(getirKey(key)))) throw new HttpError(401, 'Geçersiz anahtar'); next(); }, json);
  const restaurant = async (req) => {
    const id = req.body?.restaurant?.id; const l = typeof id === 'string' && await linkBy('external_id', 'getir', id);
    if (!l) throw new HttpError(404, 'Restoran tanımlı değil');
    return l;
  };
  gt.post('/yeni', async (req, res) => {
    const l = await restaurant(req); const o = read(parseGetir, req.body);
    if (!o) throw new HttpError(400, 'Sipariş okunamadı');
    await receive(l, o); res.json({ ok: true });
  });
  gt.post('/iptal', async (req, res) => {
    const l = await restaurant(req); if (typeof req.body.id !== 'string') throw new HttpError(400, 'Sipariş okunamadı');
    await cancel(l, req.body.id); res.json({ ok: true });
  });
  app.use('/api/platform/getir', gt);
}
