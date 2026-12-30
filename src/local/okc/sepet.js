// Adisyonu Token "TokenX Connect (Kablolu)" sepetine çevirir. Tutar kuruş, adet x1000, KDV x100.
import { HttpError } from '../../shared/util.js';

export const PAYMENT_TYPES = { cash: 1, card: 3, meal: 7, points: 11, online: 12, account: 17 };
const BACK = { 1: 'cash', 3: 'card', 7: 'meal', 11: 'points', 12: 'online', 17: 'account' };
const OTHER = { 2: 'Çek', 8: 'Ödemesiz', 13: 'Mobil ödeme', 14: 'E-para', 18: 'Havale', 20: 'Hediye kartı' };
const name = (s) => String(s).replace(/\s+/g, ' ').trim().slice(0, 40) || 'Ürün';

// amount'u ağırlıklara göre kuruş kaybı olmadan böler.
export function share(amount, weights) {
  const total = weights.reduce((a, w) => a + w, 0);
  if (total <= 0) throw new HttpError(409, 'Fişe yazılacak ürün yok');
  const exact = weights.map((w) => (amount * w) / total);
  const out = exact.map(Math.floor);
  let left = amount - out.reduce((a, x) => a + x, 0);
  for (const i of exact.map((x, n) => n).sort((a, b) => (exact[b] - out[b]) - (exact[a] - out[a]))) { if (left-- <= 0) break; out[i]++; }
  return out;
}

export function sectionFor(rate, sections, map = {}) {
  const chosen = map[rate] != null && sections.find((s) => s.sectionNo === Number(map[rate]) && s.taxPercent === rate * 100);
  const s = chosen || sections.find((x) => x.taxPercent === rate * 100);
  if (!s) throw new HttpError(409, `Yazarkasada %${rate} KDV'li kısım tanımlı değil. Yazarkasa servisinden eklenmesini isteyin.`);
  return s;
}

// items: { product_name, options, qty, unit_price, vat_rate, status }; receipted: { oran: daha önce fişi kesilen tutar }
export function buildBasket({ id, order, items, subtotal, discount, total, amount, method, receipted, sections, map }) {
  const active = items.filter((i) => i.status === 'active' && i.unit_price > 0);
  const rates = [...new Set(active.map((i) => i.vat_rate))].sort((a, b) => a - b);
  // Adisyon indirimi KDV oranlarına satış payına göre dağılır (gün sonu raporuyla aynı kural).
  const net = share(total, rates.map((r) => active.filter((i) => i.vat_rate === r).reduce((a, i) => a + i.unit_price * i.qty, 0)));
  const section = (rate) => { const s = sectionFor(rate, sections, map); return { sectionNo: s.sectionNo, taxPercent: s.taxPercent }; };
  const none = !Object.values(receipted).some((x) => x > 0);
  let lines; let vat; let adjust;
  if (none && amount === total) {
    vat = Object.fromEntries(rates.map((r, i) => [r, net[i]]));
    lines = active.map((i) => ({ name: name([i.product_name, ...i.options.map((o) => o.name)].join(' ')), price: i.unit_price, quantity: i.qty * 1000, unit: 'Adet', ...section(i.vat_rate) }));
    // İkram: ürün gerçek fiyatıyla yazılır, tamamı kadar indirim uygulanır.
    lines.push(...items.filter((i) => i.status === 'comp' && i.unit_price > 0).map((i) => ({ name: name(i.product_name), price: i.unit_price, quantity: i.qty * 1000, unit: 'Adet', ...section(i.vat_rate),
      adjust: { description: 'İkram', discountOrSurcharge: 0, type: 0, totalValue: i.unit_price * i.qty } })));
    if (discount) adjust = { description: 'İndirim', discountOrSurcharge: 0, type: 0, value: discount };
  } else {
    // Bölünen hesapta her tahsilatın fişi, KDV oranı başına tek satırla kesilir.
    const left = net.map((x, i) => Math.max(0, x - (receipted[rates[i]] ?? 0)));
    const parts = share(amount, left.reduce((a, x) => a + x, 0) >= amount ? left : net);
    vat = Object.fromEntries(rates.map((r, i) => [r, parts[i]]).filter(([, x]) => x > 0));
    lines = rates.flatMap((r, i) => (parts[i] > 0 ? [{ name: `Yiyecek içecek %${r}`, price: parts[i], quantity: 1000, unit: 'Adet', ...section(r) }] : []));
  }
  return { vat, basket: { basketID: id, documentType: 0, isVoid: false, items: lines, ...(adjust && { adjust }), paymentItems: [{ amount, type: PAYMENT_TYPES[method] }], note: `Adisyon ${order.order_no}` } };
}

// Kasiyer ödeme türünü cihazda değiştirmiş olabilir: kayda cihazın bildirdiği geçer.
export function paidWith(result, job) {
  const items = (Array.isArray(result.paymentItems) ? result.paymentItems : []).filter((p) => Number.isInteger(p?.amount) && p.amount > 0);
  if (items.reduce((a, p) => a + p.amount, 0) !== job.amount) return [{ method: job.method, detail: job.detail, amount: job.amount }];
  return items.map((p) => {
    const method = BACK[p.type];
    if (method === job.method) return { method, detail: job.detail, amount: p.amount };
    if (['cash', 'card', 'meal', 'online'].includes(method)) return { method, detail: method === 'meal' ? 'Yemek kartı' : null, amount: p.amount };
    return { method: 'online', detail: OTHER[p.type] ?? 'Diğer', amount: p.amount };
  });
}
