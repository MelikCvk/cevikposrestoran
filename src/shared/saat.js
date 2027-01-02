// İleri saatli web siparişinde seçilebilecek saatler: bugün ve yarın, yarım saat arayla, şubenin sipariş saatleri içinde.
const IST = 3 * 3600_000; const STEP = 30 * 60_000; // Türkiye saati yıl boyu UTC+3
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const inHours = (at, from, to) => { if (!from || !to) return true; const d = new Date(at.getTime() + IST); const m = d.getUTCHours() * 60 + d.getUTCMinutes(); const [a, b] = [minutes(from), minutes(to)]; return a < b ? m >= a && m < b : m >= a || m < b; };
export function slots(from, to, lead = 45, now = new Date()) {
  const out = []; const end = (Math.floor((now.getTime() + IST) / 864e5) + 2) * 864e5 - IST;
  for (let t = Math.ceil((now.getTime() + lead * 60_000) / STEP) * STEP; t < end; t += STEP) if (inHours(new Date(t), from, to)) out.push(new Date(t).toISOString());
  return out;
}
// Seçilen saat hâlâ uygun mu? Müşteri formu doldururken geçen dakikalar için pay bırakılır.
export const slotOk = (v, from, to, now = new Date()) => { const at = new Date(v); return !Number.isNaN(at.getTime()) && at.getTime() % STEP === 0 && at - now >= 20 * 60_000 && at.getTime() < (Math.floor((now.getTime() + IST) / 864e5) + 2) * 864e5 - IST && inHours(at, from, to); };
