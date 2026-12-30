// Yemeksepeti (Delivery Hero POS Middleware). Siparişi Yemeksepeti bizim adresimize gönderir; onay ve durum onların servisine bildirilir.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { kurus, line, join, http, PlatformError, splitLine } from './ortak.js';

const TEST = 'https://integration-middleware.stg.restaurant-partners.com';
const REASON = { 'Restoran yoğun': 'TOO_BUSY', 'Ürün tükendi': 'ITEM_UNAVAILABLE', 'Geçersiz sipariş': 'MENU_ACCOUNT_SETTINGS', 'Restoran yanıt vermedi': 'NO_RESPONSE' };
const money = (v) => (v == null || v === '' ? 0 : kurus(v));

// Her istek HS512 ile imzalı, service: middleware bilgisini taşıyan bir JWT ile gelir.
export function verifyToken(header, secret) {
  const [head, body, sign] = /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(header ?? '')?.slice(1) ?? [];
  if (!sign || !secret) return false;
  try {
    const given = Buffer.from(sign, 'base64url'); const real = createHmac('sha512', secret).update(`${head}.${body}`).digest();
    if (given.length !== real.length || !timingSafeEqual(given, real)) return false;
    const claims = JSON.parse(Buffer.from(body, 'base64url'));
    return JSON.parse(Buffer.from(head, 'base64url')).alg === 'HS512' && claims.service === 'middleware' && (claims.exp === undefined || claims.exp > Date.now() / 1000);
  } catch { return false; }
}

// Ürün bulunmadığında ne yapılabileceğini müşteri seçer; kodu olmayan ürün değiştirilemez.
const removable = (p) => (p.remoteCode && { REMOVE: 'all', REDUCE_QUANTITY: 'reduce' }[p.itemUnavailabilityHandling]) || null;
const toppings = (list) => (list ?? []).flatMap((t) => [Number(t.quantity) > 1 ? `${t.quantity} × ${t.name}` : t.name, ...toppings(t.children)]).filter(Boolean);
export function parseOrder(o) {
  const rider = o.expeditionType === 'delivery' && !!o.delivery?.riderPickupTime; // Yemeksepeti kuryesi
  const own = o.expeditionType === 'delivery' && !rider;
  const lines = (o.products ?? []).map((p) => ({ p, qty: Math.max(1, Math.round(Number(p.quantity)) || 1), paid: money(p.paidPrice) }));
  const discounts = (o.discounts ?? []).reduce((a, d) => a + money(d.amount), 0);
  const fees = (o.price?.deliveryFees ?? []).reduce((a, f) => a + money(f.value), 0);
  const grand = money(o.price?.grandTotal);
  // paidPrice satırın toplamıdır; genel toplam ancak adetle çarpılınca tutuyorsa birim fiyattır.
  const fits = (sum) => sum - discounts + fees === grand;
  const sum = lines.reduce((a, l) => a + l.paid, 0); const multiplied = lines.reduce((a, l) => a + l.paid * l.qty, 0);
  const unit = !fits(sum) && fits(multiplied);
  const items = lines.flatMap(({ p, qty, paid }, n) => splitLine(unit ? paid * qty : paid, qty).map((x) => ({ ...x, line: n, removable: removable(p), external_id: String(p.remoteCode || `ys:${p.id}`), name: p.name, extras: toppings(p.selectedToppings), note: (p.comment ?? '').slice(0, 200) })));
  const a = o.delivery?.address ?? {}; const paid = o.payment?.status === 'paid'; const tl = (v) => `${(money(v) / 100).toFixed(2).replace('.', ',')} TL`;
  const vendor = (o.discounts ?? []).flatMap((d) => d.sponsorships ?? []).filter((x) => x.sponsor === 'VENDOR').reduce((s, x) => s + money(x.amount), 0);
  const collect = o.price?.collectFromCustomer || o.price?.grandTotal;
  return {
    ref: o.token, type: own ? 'delivery' : 'takeaway',
    name: join([`Yemeksepeti ${o.shortCode || o.code}`, join([o.customer?.firstName, o.customer?.lastName], ' ')], ' · ').slice(0, 60),
    address: own ? join([a.street, a.number && `No ${a.number}`, a.building, a.entrance && `Giriş ${a.entrance}`, a.floor && `Kat ${a.floor}`, a.flatNumber && `Daire ${a.flatNumber}`, a.deliveryArea, a.deliveryMainArea, a.city, a.company, a.deliveryInstructions], ', ').slice(0, 300) : '',
    note: join([
      o.test && 'TEST SİPARİŞİ', o.preOrder && 'İLERİ TARİHLİ SİPARİŞ', o.comments?.customerComment,
      paid ? '' : rider ? `Kurye restorana ${tl(o.price?.payRestaurant)} verecek` : `Kapıda ödeme: ${o.payment?.type ?? ''}, alınacak ${tl(collect)}`,
      rider ? 'Yemeksepeti kuryesi alacak' : !own && 'Müşteri gelip alacak', own && o.customer?.mobilePhone && `Telefon: ${o.customer.mobilePhone}`,
      o.corporateTaxId && `Vergi no: ${o.corporateTaxId}`, `Sipariş no ${o.code}`]).slice(0, 600),
    prepaid: paid, items, discount: Math.min(vendor, items.reduce((s, i) => s + i.unit_price * i.qty, 0)),
    data: { own, rider, lines: lines.map(({ p, qty }) => ({ id: String(p.id), code: p.remoteCode ?? null, qty })), due: o.delivery?.expectedDeliveryTime ?? o.pickup?.pickupTime ?? null, urls: { ready: o.callbackUrls?.orderPreparedUrl ?? null, picked: o.callbackUrls?.orderPickedUpUrl ?? null } },
  };
}

export function yemeksepeti({ base = TEST } = {}) {
  const tokens = new Map();
  const root = (c) => {
    if (c.api_url === 'test') return base;
    let u; try { u = new URL(c.api_url); } catch { /* aşağıda reddedilir */ }
    if (u?.protocol !== 'https:' || !u.hostname.endsWith('.restaurant-partners.com')) throw new PlatformError('Yemeksepeti adresi https://….restaurant-partners.com biçiminde olmalı', 400);
    return u.origin;
  };
  async function token(c, fresh) {
    const id = `${root(c)}|${c.username}|${c.password}`; const old = tokens.get(id);
    if (!fresh && old?.until > Date.now()) return old.value;
    const r = await http(`${root(c)}/v2/login`, { method: 'POST', form: { username: c.username, password: c.password, grant_type: 'client_credentials' } });
    tokens.set(id, { value: r.access_token, until: Date.now() + Math.max(60, (r.expires_in ?? 1800) - 120) * 1000 });
    return r.access_token;
  }
  async function call(c, path, method, body) {
    const go = async (fresh) => http(root(c) + path, { method, body, headers: { authorization: `Bearer ${await token(c, fresh)}` } });
    try { return await go(false); } catch (e) { if (e.status !== 401) throw e; return go(true); }
  }
  async function status(c, o, body) {
    try { return await call(c, `/v2/order/status/${line(o.ref)}`, 'POST', body); } catch (e) {
      if (e.status === 409 && !['ASSIGNED_TO_TRANSPORT', 'WAITING_FOR_ACKNOWLEDGEMENT', undefined].includes(e.data?.currentState)) e.permanent = true;
      throw e;
    }
  }
  return {
    name: 'Yemeksepeti',
    fields: [['username', 'Kullanıcı adı (Yemeksepeti gönderir)'], ['password', 'Şifre', 'gizli'], ['secret', 'Gizli anahtar (secret)', 'gizli'], ['chain_code', 'Zincir kodu (chain code)'], ['entity', 'Platform kodu (globalEntityId)'], ['api_url', 'Canlı servis adresi (deneme ortamı için: test)']],
    hint: 'Yemeksepeti sizden Base URL ve Remote ID ister. İkisi de aşağıda; bu bilgileri verince size kullanıcı adı, şifre ve gizli anahtar gönderirler.',
    setup: () => [['Base URL', '{origin}/api/platform/yemeksepeti'], ['Remote ID', '{branch}']],
    async check(c) { await token(c, true); },
    accept: (c, o) => status(c, o, { status: 'order_accepted', remoteOrderId: o.id,
      // Belgeye göre kabul saati gönderim anından en az 2 dakika sonra olmalı.
      acceptanceTime: new Date(Math.max(Date.parse(o.data.due ?? '') || Date.now() + o.prep_minutes * 60_000, Date.now() + 180_000)).toISOString(),
      ...(o.missing?.length && { modifications: { products: o.missing.map((m) => {
        const p = o.data.lines[m.line]; const left = p.qty - m.qty; const item = { id: p.id, remoteCode: p.code };
        return left ? { ...item, quantity: String(left), modification: { type: 'CHANGE', properties: ['quantity'] } } : { ...item, modification: { type: 'REMOVAL' } };
      }) } }) }),
    async ready(c, o) {
      if (!o.data.rider || !o.data.urls.ready) return;
      await call(c, `/v2/orders/${line(o.ref)}/preparation-completed`, 'POST').catch((e) => { if (e.status === 409) e.permanent = true; throw e; });
    },
    on_way: (c, o) => (o.data.own && o.data.urls.picked ? status(c, o, { status: 'order_picked_up' }) : undefined),
    reject: (c, o) => status(c, o, { status: 'order_rejected', message: o.reason ?? 'Restoran iptal etti',
      reason: o.reason === 'Teslimat bölgesi dışında' && o.data.own ? 'OUTSIDE_DELIVERY_AREA' : REASON[o.reason] ?? 'TOO_BUSY' }),
    async setProduct(c, id, on, branch) {
      if (id.startsWith('ys:')) return; // Yemeksepeti menüsünde bizim kodumuz yok
      await call(c, `/v2/chains/${line(c.chain_code)}/vendors/${line(branch)}/catalog/items/availability`, 'PUT', { globalEntityId: c.entity, type: 'ITEM', items: [id], isAvailable: on });
    },
  };
}
