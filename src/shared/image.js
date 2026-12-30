import { createHash } from 'node:crypto';
import { HttpError } from './util.js';

// Tarayıcı fotoğrafı küçültüp JPEG gönderir. Başka biçim kabul edilmez.
export function parseImage(base64) {
  const data = Buffer.from(typeof base64 === 'string' ? base64 : '', 'base64');
  if (data.length < 100 || data.length > 72_000 || data.readUIntBE(0, 3) !== 0xffd8ff) throw new HttpError(400, 'Fotoğraf okunamadı');
  return { data, hash: createHash('sha256').update(data).digest('hex').slice(0, 16) };
}
export function sendImage(res, row, cache = 'public') {
  if (!row) throw new HttpError(404, 'Fotoğraf yok');
  // Adreste içeriğin özeti bulunur; fotoğraf değişince adres de değişir.
  res.set({ 'content-type': 'image/jpeg', 'cache-control': `${cache}, max-age=31536000, immutable`, 'x-content-type-options': 'nosniff' }).send(row.data);
}
