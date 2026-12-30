// Uber Eats Trendyol Go - Yemek (developers.tgoapps.com). Sipariş yoklamayla alınır, istek sınırı uç başına 10 saniyede 50.
import { kurus, line, join, http } from './ortak.js';

const BASE = { canli: 'https://api.tgoapis.com', test: 'https://stageapi.tgoapis.com' };
const COMPANY = 'CevikPOS';
const LOOKBACK_MS = 2 * 3600_000;
const ON_DELIVERY = { CARD: 'kredi kartı', CASH: 'nakit', SODEXO: 'Pluxee', MULTINET: 'Multinet', EDENRED: 'Edenred', SETCARD: 'Setcard', METROPOL: 'Metropol', TOKENFLEX: 'Tokenflex', PAYEKART: 'Paye', IWALLET: 'iWallet' };
const payName = (t) => ON_DELIVERY[t] ?? ON_DELIVERY[String(t).split('_')[0]] ?? t;
const REASON = { 'Ürün tükendi': 621, 'Restoran yanıt vermedi': 622 };

const names = (list, sign = '') => (list ?? []).map((x) => sign + (typeof x === 'string' ? x : x.name)).filter(Boolean);
const extrasOf = (l) => [...(l.modifierProducts ?? []).flatMap((m) => [m.name, ...extrasOf(m)]), ...names(l.extraIngredients, '+ '), ...names(l.removedIngredients, 'Çıkar: ')];
// Yalnızca restoranın karşıladığı indirim satıştan düşer; platformunkini platform öder.
const sellerDiscount = (item) => [item.coupon, ...(item.promotions ?? []).filter((p) => p.discountType !== 'FREE_SHIPPING')]
  .reduce((a, d) => a + kurus(d?.amount?.seller ?? 0), 0);

export function parseOrder(p) {
  const own = p.deliveryType === 'STORE' && !p.storePickupSelected; // teslimatı restoranın kuryesi yapar
  const live = (p.lines ?? []).map((l) => ({ ...l, items: (l.items ?? []).filter((i) => !i.isCancelled) })).filter((l) => l.items.length);
  const items = live.map((l, n) => ({ external_id: String(l.productId), name: l.name, qty: l.items.length, unit_price: kurus(l.unitSellingPrice ?? l.price), extras: extrasOf(l), line: n, removable: 'any', unit_discounts: l.items.map(sellerDiscount) }));
  const a = p.address ?? {};
  const cash = p.payment?.paymentType === 'PAY_WITH_ON_DELIVERY';
  const call = a.phone || p.callCenterPhone;
  return {
    ref: p.id, type: own ? 'delivery' : 'takeaway',
    name: join([`Trendyol ${p.orderCode ?? p.orderNumber}`, join([p.customer?.firstName, p.customer?.lastName], ' ')], ' · ').slice(0, 60),
    address: own ? join([a.address1, a.address2, a.addressDescription, a.neighborhood, a.district], ', ').slice(0, 300) : '',
    note: join([
      p.testPackage && 'TEST SİPARİŞİ', p.customerNote,
      cash ? `Kapıda ödeme: ${payName(p.payment.onDelivery?.paymentType)}, müşterinin gördüğü tutar ${String(p.totalPrice).replace('.', ',')} TL` : p.payment?.mealCard && 'Yemek kartıyla ödendi',
      p.storePickupSelected ? 'Müşteri gelip alacak' : !own && 'Trendyol kuryesi alacak',
      own && call && `Müşteriyi arama: ${call}, kod ${a.pinCode ?? p.orderNumber}`, `Sipariş no ${p.orderNumber}`]).slice(0, 600),
    prepaid: !cash, items, discount: live.flatMap((l) => l.items).reduce((s, i) => s + sellerDiscount(i), 0),
    data: { own, items: live.flatMap((l) => l.items.map((i) => i.packageItemId)), lines: live.map((l) => l.items.map((i) => i.packageItemId)) },
  };
}

export function trendyol({ base = BASE } = {}) {
  const call = (c, path, { method = 'GET', body } = {}) => http(`${base[c.ortam === 'test' ? 'test' : 'canli']}/integrator/${path}`, { method, body, headers: {
    authorization: `Basic ${Buffer.from(`${c.api_key}:${c.api_secret}`).toString('base64')}`,
    'user-agent': `${c.supplier_id} - ${COMPANY}`, 'x-agentname': COMPANY, 'x-executor-user': c.email } });
  const orders = (c) => `order/meal/suppliers/${line(c.supplier_id)}/packages`;
  const menu = (c) => `product/meal/suppliers/${line(c.supplier_id)}/stores/${line(c.store_id)}/products`;
  const put = (c, path, body) => call(c, path, { method: 'PUT', body });
  return {
    name: 'Trendyol Go',
    fields: [['supplier_id', 'Satıcı ID (supplierId)'], ['store_id', 'Şube ID (storeId)'], ['api_key', 'API Key', 'gizli'], ['api_secret', 'API Secret Key', 'gizli'], ['email', 'Restoranın e-postası'], ['ortam', 'Ortam', ['canli', 'test']]],
    async poll(c) {
      const now = Date.now(); const found = [];
      for (let page = 0; page < 10; page++) {
        const q = new URLSearchParams({ storeId: c.store_id, packageStatuses: 'Created,Cancelled', packageModificationStartDate: now - LOOKBACK_MS, packageModificationEndDate: now + 60_000, page, size: 50 });
        const r = await call(c, `${orders(c)}?${q}`);
        found.push(...(r.content ?? []));
        if (page + 1 >= (r.totalPages ?? 1)) break;
      }
      // Süzgeç yanlış uygulanırsa başka şubenin siparişi buraya düşmesin.
      const mine = found.filter((p) => String(p.storeId) === String(c.store_id));
      return { orders: mine.filter((p) => p.packageStatus === 'Created').map(parseOrder), cancelled: mine.filter((p) => p.packageStatus === 'Cancelled').map((p) => p.id) };
    },
    async menu(c) {
      const r = await call(c, menu(c));
      return (r.products ?? []).map((p) => ({ id: String(p.id), name: p.name, price: kurus(p.sellingPrice ?? 0) }));
    },
    setProduct: (c, id, on) => put(c, `${menu(c)}/${line(id)}/status`, { status: on ? 'ACTIVE' : 'PASSIVE' }),
    accept: (c, o) => put(c, `${orders(c)}/picked`, { packageId: o.ref, preparationTime: o.prep_minutes }),
    // Kısmi iptal: çıkarılan adetlerin kimlikleri, satırın sonundan başlayarak. 621 = tedarik problemi.
    missing: (c, o) => put(c, `${orders(c)}/unsupplied`, { packageId: o.ref, itemIdList: o.missing.flatMap((m) => o.data.lines[m.line].slice(-m.qty)), reasonId: 621 }),
    ready: (c, o) => put(c, `${orders(c)}/invoiced`, { packageId: o.ref }),
    on_way: (c, o) => o.data.own && put(c, `${orders(c)}/${line(o.ref)}/manual-shipped`, {}),
    delivered: (c, o) => o.data.own && put(c, `${orders(c)}/${line(o.ref)}/manual-delivered`, {}),
    reject: (c, o) => put(c, `${orders(c)}/unsupplied`, { packageId: o.ref, itemIdList: o.data.items, reasonId: o.reason === 'Teslimat bölgesi dışında' && o.data.own ? 626 : REASON[o.reason] ?? 623 }),
  };
}
