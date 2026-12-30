import { HttpError } from './util.js';

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const str = (v, max, label, required) => {
  const s = v == null ? '' : typeof v === 'string' ? v.trim() : null;
  if (s === null || s.length > max || (required && !s)) throw new HttpError(400, `${label} eksik veya hatalı`);
  return s;
};
export const normalizePhone = (v) => {
  let d = String(v ?? '').replace(/\D/g, '');
  if (d.startsWith('0090')) d = d.slice(4); else if (d.startsWith('90') && d.length === 12) d = d.slice(2);
  return d.startsWith('0') ? d.slice(1) : d;
};

// QR, kiosk ve web'den gelen siparişi doğrular. Fiyat bilgisi buradan ALINMAZ.
export function parseIncoming(b = {}) {
  if (!['table', 'takeaway', 'delivery'].includes(b.type)) throw new HttpError(400, 'Sipariş türü hatalı');
  if (!Array.isArray(b.items) || !b.items.length || b.items.length > 50) throw new HttpError(400, 'Sepet boş');
  const items = b.items.map((i) => {
    if (!UUID.test(i?.product_id ?? '') || !Number.isInteger(i.qty) || i.qty < 1 || i.qty > 50) throw new HttpError(400, 'Sepet hatalı');
    const options = i.options ?? [];
    if (!Array.isArray(options) || options.length > 30 || options.some((o) => !Array.isArray(o) || o.length !== 2 || !o.every(Number.isInteger))) throw new HttpError(400, 'Seçenek hatalı');
    return { product_id: i.product_id, qty: i.qty, options, note: str(i.note, 200, 'Not') };
  });
  if (b.type === 'table' && !UUID.test(b.table_id ?? '')) throw new HttpError(400, 'Masa bilgisi eksik');
  const phone = normalizePhone(str(b.phone, 20, 'Telefon'));
  if (b.type === 'delivery' && !/^\d{10}$/.test(phone)) throw new HttpError(400, 'Telefon 5xx xxx xx xx biçiminde olmalı');
  return {
    type: b.type, table_id: b.type === 'table' ? b.table_id : null, items, phone,
    name: str(b.name, 60, 'Ad', b.type !== 'table'), address: str(b.address, 300, 'Adres', b.type === 'delivery'), note: str(b.note, 300, 'Not'),
  };
}
// Ekranda gösterilecek yaklaşık toplam; kesin tutar kasada onaylanırken hesaplanır.
export function estimateTotal(products, items) {
  const byId = new Map(products.map((p) => [p.id, p]));
  return items.reduce((sum, i) => {
    const p = byId.get(i.product_id);
    if (!p || p.sold_out) throw new HttpError(409, `${p?.name ?? 'Bir ürün'} şu an satışta değil`);
    p.options.forEach((g, n) => {
      const k = i.options.filter(([x]) => x === n).length;
      if ((g.required && !k) || (!g.multi && k > 1) || (g.count && (g.required ? k !== g.count : k > g.count))) throw new HttpError(409, `${p.name}: ${g.name} seçimini kontrol edin`);
    });
    const extra = i.options.reduce((a, [g, c]) => {
      const choice = p.options?.[g]?.choices[c];
      if (choice?.out) throw new HttpError(409, `${choice.name} tükendi`);
      if (!choice) throw new HttpError(409, 'Menü değişmiş, sayfayı yenileyin');
      return a + choice.price;
    }, 0);
    return sum + (p.price + extra) * i.qty;
  }, 0);
}
export function rateLimit(max, windowMs, onlyFailures = false) {
  const hits = new Map();
  const limited = (key) => {
    const now = Date.now();
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.until < now) hits.delete(k);
    const h = hits.get(key);
    return h && h.until > now ? h : { n: 0, until: now + windowMs };
  };
  const hit = (key) => { const h = limited(key); h.n++; hits.set(key, h); };
  const check = (key) => { if (limited(key).n >= max) throw new HttpError(429, 'Çok fazla deneme. Biraz bekleyin.'); };
  const mw = (req, res, next) => { check(req.ip); if (!onlyFailures) hit(req.ip); next(); };
  return Object.assign(mw, { hit, check });
}
