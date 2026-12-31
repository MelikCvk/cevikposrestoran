// Aktivasyon kodu: karışan harf ve rakam (0/O, 1/I/L) yoktur.
import { createHash, randomInt } from 'node:crypto';

const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const newCode = () => Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('')).join('-');
// Elle yazılan kod: küçük harf, boşluk ve eksik çizgi sorun olmaz. Geçersizse null.
export function readCode(v) {
  const s = String(v ?? '').toUpperCase().replace(/[\s-]/g, '');
  return s.length === 12 && [...s].every((x) => LETTERS.includes(x)) ? s.match(/.{4}/g).join('-') : null;
}
export const hashOf = (s) => createHash('sha256').update(s).digest('hex');
