// Kampanya tanımı: yüzde indirim, "3 al 2 öde" ve "alana hediye". Kasa ve merkez aynı kuralla doğrular.
import { HttpError } from './util.js';

const num = (v, min, max, what) => { if (!Number.isInteger(v) || v < min || v > max) throw new HttpError(400, `Geçersiz ${what}`); return v; };
export function campaignRule(b = {}) {
  const none = { percent: null, buy_qty: null, pay_qty: null, gift_qty: null }; const kind = b.kind ?? 'percent';
  if (kind === 'percent') return { ...none, kind, percent: num(b.percent, 1, 100, 'indirim') };
  if (kind === 'deal') { const buy = num(b.buy_qty, 2, 50, 'alınacak adet'); const pay = num(b.pay_qty, 1, 49, 'ödenecek adet'); if (pay >= buy) throw new HttpError(400, 'Ödenen adet, alınan adetten az olmalı'); return { ...none, kind, buy_qty: buy, pay_qty: pay }; }
  if (kind === 'gift') return { ...none, kind, buy_qty: num(b.buy_qty, 1, 50, 'alınacak adet'), gift_qty: num(b.gift_qty ?? 1, 1, 20, 'hediye adedi') };
  throw new HttpError(400, 'Geçersiz kampanya türü');
}
