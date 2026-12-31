// Deneme kasasına giriş bileti: merkez imzalar, deneme kasası doğrular. İçinde yalnız son kullanma zamanı vardır.
import { createHmac, timingSafeEqual } from 'node:crypto';

const sign = (secret, text) => createHmac('sha256', secret).update(text).digest('base64url');
export const makeTicket = (secret, kind, ms) => { const until = Date.now() + ms; return `${until}.${sign(secret, `${kind}:${until}`)}`; };
export function validTicket(secret, kind, ticket) {
  const [until, given] = String(ticket ?? '').split('.'); if (!/^\d{13}$/.test(until) || Number(until) < Date.now() || !given) return false;
  const [a, b] = [given, sign(secret, `${kind}:${until}`)].map(Buffer.from); return a.length === b.length && timingSafeEqual(a, b);
}
// Deneme kasasının merkeze veri gönderdiği anahtar; ayrıca yazılması gerekmez.
export const demoApiKey = (secret) => `rp_${sign(secret, 'sube')}`;
