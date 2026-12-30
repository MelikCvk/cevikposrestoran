// GetirYemek. Yeni sipariş ve iptali Getir gönderir (x-api-key ile); onay ve durum onların servisine bildirilir.
// Getir onay bekleyenlerin sürekli sorgulanmasını istemez; iki dakikada bir yalnız kaçan sipariş için bakılır.
import { kurus, line, join, http, splitLine } from './ortak.js';

const BASE = { canli: 'https://food-external-api-gateway.getirapi.com', test: 'https://food-external-api-gateway.development.getirapi.com' };
const BACKUP_MS = 120_000;
const ONLINE = [1, 2, 15, 16, 19]; // MasterPass, BKM, MobilExpress, GetirPara, Sodexo Online
const REASON = [['Ürün tükendi', /ürün|stok|tüken|kalma/i], ['Restoran yoğun', /yoğun/i], ['Teslimat bölgesi dışında', /bölge|adres|uzak|mesafe/i], ['Restoran yanıt vermedi', /kapalı|yoğun|kapan/i]];
const text = (v) => (typeof v === 'string' ? v : v?.tr || v?.en || '');
const flat = (v) => (Array.isArray(v) ? v.flatMap(flat) : v && typeof v === 'object' ? flat(v.name ?? v.title ?? v.tr ?? Object.values(v)) : v ? [String(v)] : []);

export function parseOrder(o) {
  const own = o.deliveryType === 2; const a = o.client?.deliveryAddress ?? {};
  // Getir kuryesinde tahsilat Getir'indir. Listede olmayan ödeme türü kapıda sayılır ki para istenmeden bırakılmasın.
  const prepaid = !own || ONLINE.includes(o.paymentMethod);
  const items = (o.products ?? []).flatMap((p) => {
    const qty = Math.max(1, Math.round(Number(p.count)) || 1);
    const total = p.totalPriceWithOption != null ? kurus(p.totalPriceWithOption) : kurus(p.priceWithOption ?? p.price) * qty;
    return splitLine(total, qty).map((x) => ({ ...x, external_id: String(p.product ?? p.id), name: text(p.name) || 'Ürün', extras: flat(p.displayInfo?.options?.tr ?? p.displayInfo?.options?.en), note: (p.note ?? '').slice(0, 200) }));
  });
  const sum = items.reduce((s, i) => s + i.unit_price * i.qty, 0);
  const paid = o.totalDiscountedPrice ?? o.totalPrice; const discount = paid == null || o.totalPrice == null ? 0 : kurus(o.totalPrice) - kurus(paid);
  const when = o.scheduledDate && new Date(o.scheduledDate).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  return {
    ref: o.id, type: own ? 'delivery' : 'takeaway', name: join([`Getir ${o.confirmationId ?? ''}`, o.client?.name], ' · ').slice(0, 60),
    address: own ? join([a.address, a.aptNo && `Apt ${a.aptNo}`, a.floor && `Kat ${a.floor}`, a.doorNo && `Daire ${a.doorNo}`, a.district, a.city, a.description], ', ').slice(0, 300) : '',
    note: join([o.isScheduled && `İLERİ TARİHLİ SİPARİŞ${when ? `: ${when}` : ''}`, o.clientNote, prepaid ? '' : `Kapıda ödeme: ${text(o.paymentMethodText)}, alınacak ${(kurus(paid) / 100).toFixed(2).replace('.', ',')} TL`,
      !own && 'Getir kuryesi alacak', o.doNotKnock && 'Zili çalma', o.dropOffAtDoor && 'Kapıya bırak', o.isEcoFriendly && 'Çatal bıçak istemiyor', own && (o.client?.clientPhoneNumber || o.client?.contactPhoneNumber) && `Telefon: ${o.client.clientPhoneNumber || o.client.contactPhoneNumber}`]).slice(0, 600),
    prepaid, items, discount: Math.min(Math.max(0, discount), sum), data: { own, handover: !own, scheduled: o.status === 325 },
  };
}

export function getir({ base = BASE, backupMs = BACKUP_MS } = {}) {
  const tokens = new Map(); const polled = new Map();
  async function login(c) {
    const r = await http(`${base[c.env]}/auth/login`, { method: 'POST', body: { appSecretKey: c.app_key, restaurantSecretKey: c.restaurant_key } });
    tokens.set(`${c.env}|${c.app_key}|${c.restaurant_key}`, { value: r.token, until: Date.now() + 50 * 60_000 });
    return r;
  }
  async function call(c, path, method = 'POST', body) {
    const old = tokens.get(`${c.env}|${c.app_key}|${c.restaurant_key}`); const cached = old?.until > Date.now();
    const go = (token) => http(base[c.env] + path, { method, body, headers: { token } });
    try { return await go(cached ? old.value : (await login(c)).token); } catch (e) { if (!cached || ![401, 403].includes(e.status)) throw e; return go((await login(c)).token); }
  }
  const order = (c, o, action, body) => call(c, `/food-orders/${line(o.ref)}/${action}`, 'POST', body);
  // İleri tarihli sipariş saatine bir saat kala "hazırlanıyor" olur, kurye gelmeden de teslim edilemez: bu redler geçicidir.
  const later = async (f, codes) => { try { return await f(); } catch (e) { if (codes.includes(Number(e.data?.code))) e.permanent = false; throw e; } };
  return {
    name: 'GetirYemek', gap: 65, // Getir iki durum bildirimi arasında en az bir dakika ister.
    fields: [['app_key', 'Uygulama anahtarı (appSecretKey)', 'gizli'], ['restaurant_key', 'Restoran anahtarı (restaurantSecretKey)', 'gizli'], ['env', 'Ortam', ['canli', 'test']]],
    hint: 'Aşağıdaki adresleri ve x-api-key değerini Getir’e bir kez verin; bütün restoranlarınız için aynıdır.',
    setup: (key) => [['Yeni sipariş adresi (newOrder)', '{origin}/api/platform/getir/yeni'], ['İptal adresi (cancelOrder)', '{origin}/api/platform/getir/iptal'], ['x-api-key', key]],
    async check(c) { return { external_id: String((await login(c)).restaurantId) }; },
    async poll(c) {
      const id = `${c.env}|${c.restaurant_key}`;
      if (polled.get(id) > Date.now() - backupMs) return { orders: [], cancelled: [] };
      polled.set(id, Date.now());
      const [open, cancelled] = [await call(c, '/food-orders/periodic/unapproved'), await call(c, '/food-orders/periodic/cancelled')];
      return { orders: (Array.isArray(open) ? open : []).map(parseOrder), cancelled: (Array.isArray(cancelled) ? cancelled : []).map((o) => o.id) };
    },
    async menu(c) {
      const r = await call(c, '/restaurants/menu', 'GET');
      const all = (r.productCategories ?? []).flatMap((k) => k.products ?? []).map((p) => ({ id: String(p.id), name: text(p.name), price: kurus(p.price ?? 0) }));
      return [...new Map(all.filter((p) => p.name).map((p) => [p.id, p])).values()];
    },
    setProduct: (c, id, on) => call(c, `/products/${line(id)}/status`, 'PUT', { status: on ? 100 : 200 }),
    async accept(c, o) {
      if (!o.data.scheduled) return order(c, o, 'verify');
      try { return await order(c, o, 'verify-scheduled'); } catch (e) { if (Number(e.data?.code) !== 3) throw e; return order(c, o, 'verify'); }
    },
    ready: (c, o) => later(() => order(c, o, 'prepare'), o.data.scheduled ? [3] : []),
    on_way: (c, o) => (o.data.handover ? later(() => order(c, o, 'handover'), [14, 15]) : false),
    delivered: (c, o) => (o.data.own ? order(c, o, 'deliver') : false),
    async reject(c, o) {
      const list = await call(c, `/food-orders/${line(o.ref)}/cancel-options`, 'GET'); const options = Array.isArray(list) ? list : [];
      const want = REASON.find(([r]) => r === o.reason)?.[1]; const pick = (want && options.find((x) => want.test(text(x.message)))) ?? options[0];
      return order(c, o, 'cancel', { cancelNote: o.reason || 'Restoran iptal etti', ...(pick && { cancelReasonId: pick.id }) });
    },
  };
}
