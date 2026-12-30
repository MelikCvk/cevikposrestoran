// Aylık ücret bordrosu hesabı. Tutarlar kuruştur. Yalnızca normal (4/a) çalışan içindir:
// emekli çalışan, engellilik indirimi, BES, icra ve yemek/yol istisnası hesaba katılmaz.
import { HttpError } from './util.js';

export const RATES = [0.15, 0.2, 0.27, 0.35, 0.4];
// 2026: Gelir Vergisi Genel Tebliği 332 (ücret tarifesi) ve asgari ücret 33.030 TL.
// 2027: tarife yayımlanınca kullanıcı girer; asgari ücret 42.966 TL.
export const KNOWN = {
  2026: { min_gross: 3303000, brackets: [19000000, 40000000, 150000000, 530000000], ceiling_times: 9, sgk_worker: 14, unemployment_worker: 1, sgk_employer: 21.75, unemployment_employer: 2, incentive: 2, stamp: 0.759 },
};
export const DRAFT = { 2027: { ...KNOWN[2026], min_gross: 4296600, brackets: [null, null, null, null] } };
const r = Math.round;

export function checkParams(b = {}) {
  const n = (v, min, max, label) => { if (typeof v !== 'number' || !(v >= min && v <= max)) throw new HttpError(400, `Geçersiz ${label}`); return v; };
  if (!Array.isArray(b.brackets) || b.brackets.length !== 4 || b.brackets.some((x, i, a) => !Number.isInteger(x) || x <= (a[i - 1] ?? 0) || x > 1e12)) throw new HttpError(400, 'Dört vergi dilimi sınırını küçükten büyüğe yazın');
  if (!Number.isInteger(b.min_gross)) throw new HttpError(400, 'Geçersiz asgari ücret');
  return { min_gross: n(b.min_gross, 1_000_000, 1e9, 'asgari ücret'), brackets: b.brackets, ceiling_times: n(b.ceiling_times, 1, 20, 'SGK tavan katı'), sgk_worker: n(b.sgk_worker, 0, 50, 'işçi SGK oranı'), unemployment_worker: n(b.unemployment_worker, 0, 10, 'işçi işsizlik oranı'),
    sgk_employer: n(b.sgk_employer, 0, 50, 'işveren SGK oranı'), unemployment_employer: n(b.unemployment_employer, 0, 10, 'işveren işsizlik oranı'), incentive: n(b.incentive, 0, 20, 'teşvik puanı'), stamp: n(b.stamp, 0, 5, 'damga vergisi oranı') };
}
export function incomeTax(base, brackets) {
  let tax = 0; let from = 0;
  for (const [i, rate] of RATES.entries()) { const to = brackets[i] ?? Infinity; if (base > from) tax += (Math.min(base, to) - from) * rate; from = to; }
  return tax;
}
// total: brüt kazanç, days: SGK günü (0-30), cumulative: yılın önceki aylarındaki vergi matrahı.
export function payslip({ total, days, cumulative, month }, p) {
  const share = (rate) => r((sgkBase * rate) / 100);
  const sgkBase = Math.min(total, r((p.min_gross * p.ceiling_times * days) / 30));
  const sgk = share(p.sgk_worker); const unemployment = share(p.unemployment_worker);
  const taxBase = total - sgk - unemployment;
  const tax = r(incomeTax(cumulative + taxBase, p.brackets) - incomeTax(cumulative, p.brackets));
  // Asgari ücret istisnası: o ayın asgari ücretine düşen vergi kadar.
  const minBase = p.min_gross - r((p.min_gross * p.sgk_worker) / 100) - r((p.min_gross * p.unemployment_worker) / 100);
  const taxExempt = Math.min(tax, r(incomeTax(minBase * month, p.brackets) - incomeTax(minBase * (month - 1), p.brackets)));
  const stamp = r((total * p.stamp) / 100); const stampExempt = Math.min(stamp, r((p.min_gross * p.stamp) / 100));
  const net = taxBase - (tax - taxExempt) - (stamp - stampExempt);
  const employerSgk = share(p.sgk_employer - p.incentive); const employerUnemployment = share(p.unemployment_employer);
  return { total, sgk_base: sgkBase, sgk, unemployment, tax_base: taxBase, cumulative: cumulative + taxBase, tax, tax_exempt: taxExempt, stamp, stamp_exempt: stampExempt, net, employer_sgk: employerSgk, employer_unemployment: employerUnemployment, cost: total + employerSgk + employerUnemployment };
}
// Ücret brüt veya net anlaşılmış olabilir. Fazla mesai saat ücreti: aylık / 225, yüzde 50 zamlı.
export function monthly({ wage_kind: kind, wage, days, overtime_hours: hours = 0, extra = 0, cumulative = 0, month }, p) {
  if (!days) { if (hours || extra) throw new HttpError(400, 'Çalışma günü olmadan ek kazanç hesaplanamaz'); return { ...payslip({ total: 0, days: 0, cumulative, month }, p), overtime: 0, extra: 0, base_pay: 0 }; }
  const base = r((wage * days) / 30); const overtime = r((wage / 225) * 1.5 * hours); const target = base + overtime + extra;
  const at = (total) => payslip({ total, days, cumulative, month }, p);
  let total = target;
  if (kind === 'net') { let lo = 0; let hi = target * 3 + 100; while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (at(mid).net >= target) hi = mid; else lo = mid + 1; } total = lo; }
  // Fazla mesai ve ek ödeme asgari ücrete sayılmaz. Net anlaşmada karşılaştırma net asgari ücretle yapılır.
  const minNet = p.min_gross - r((p.min_gross * (p.sgk_worker + p.unemployment_worker)) / 100);
  if (wage < (kind === 'net' ? minNet : p.min_gross)) throw new HttpError(409, `Ücret asgari ücretin altında (${((kind === 'net' ? minNet : p.min_gross) / 100).toLocaleString('tr-TR')} TL). Eksik çalışma varsa gün sayısını azaltın.`);
  return { ...at(total), overtime, extra, base_pay: base };
}
