import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

export const kurus = (tl) => { const n = Math.round(Number(tl) * 100); if (!Number.isSafeInteger(n)) throw new Error(`Tutar anlaşılamadı: ${tl}`); return n; };
export const line = (v) => encodeURIComponent(String(v));
export const join = (list, by = '. ') => list.map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean).join(by);

// Satır toplamını adede böler; kuruş artarsa farkı tek adede yazar ki toplam tutsun.
export function splitLine(total, qty) {
  const each = Math.floor(total / qty); const rest = total - each * qty;
  return rest ? [...(qty > 1 ? [{ qty: qty - 1, unit_price: each }] : []), { qty: 1, unit_price: each + rest }] : [{ qty, unit_price: each }];
}

// Geçici hatada (ağ, 401, 408, 409, 429, 5xx) iş yeniden denenir; diğerlerinde platform isteği kesin reddetmiştir.
export class PlatformError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data; this.permanent = status >= 400 && status < 500 && ![401, 403, 408, 409, 429].includes(status); }
}
export async function http(url, { method = 'GET', headers = {}, body, form } = {}) {
  let res; let raw;
  try {
    res = await fetch(url, { method, redirect: 'error', signal: AbortSignal.timeout(15_000), headers: { accept: 'application/json', ...headers, ...(body && { 'content-type': 'application/json' }) }, body: form ? new URLSearchParams(form) : body && JSON.stringify(body) });
    raw = await res.text();
  } catch (e) { throw new PlatformError(e.name === 'TimeoutError' ? 'Platform yanıt vermedi' : 'Platforma ulaşılamıyor'); }
  let data = null; try { data = JSON.parse(raw); } catch { /* hata gövdesi düz metin olabilir */ }
  if (!res.ok) {
    const why = data?.errors?.[0]?.message ?? data?.message ?? data?.error ?? '';
    throw new PlatformError(res.status === 401 || res.status === 403 ? `Platform anahtarları kabul etmedi (${res.status})` : `Platform ${res.status} döndü${why ? `: ${String(why).slice(0, 200)}` : ''}`, res.status, data);
  }
  if (raw && data === null) throw new PlatformError('Platformun yanıtı anlaşılamadı');
  return data ?? {};
}

// Platform anahtarları veritabanında ve yedekte açık durmaz.
const keyOf = (secret) => createHash('sha256').update(`cevikpos-platform:${secret}`).digest();
export function seal(secret, value) {
  const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', keyOf(secret), iv);
  const data = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64');
}
export function unseal(secret, sealed) {
  const b = Buffer.from(sealed, 'base64'); const d = createDecipheriv('aes-256-gcm', keyOf(secret), b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  try { return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')); } catch { throw new Error('Kayıtlı anahtarlar açılamadı. PLATFORM_KEY değişmiş; anahtarları yeniden girin.'); }
}
