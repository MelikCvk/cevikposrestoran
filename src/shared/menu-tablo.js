// Menü tablosunu okur ve yazar: kasadaki Excel yüklemesi ile merkezdeki menü şablonu aynı kuralı kullanır.
import { HttpError } from './util.js';

export const lower = (s) => s.toLocaleLowerCase('tr');
// Excel'den kopyalanan (sekme) veya CSV olarak kaydedilen (; ya da ,) tabloyu okur.
export function parseTable(text) {
  const first = text.split(/\r?\n/, 1)[0];
  const sep = first.includes('\t') ? '\t' : first.includes(';') ? ';' : ',';
  const rows = []; let row = []; let cell = ''; let quoted = false;
  const endRow = () => { row.push(cell); if (row.some((c) => c.trim())) rows.push(row.map((c) => c.trim())); row = []; cell = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  endRow();
  return rows;
}
const price = (v) => {
  let s = v.replace(/₺|TL|\s/gi, '');
  if (s.includes(',') || /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replaceAll('.', '').replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : null;
};
// Excel'de yüzde biçimli hücre 0,1 diye gelir; %10 demektir.
const pct = (v) => { if (v === '') return null; const n = Number(v.replace('%', '').replace(',', '.')); return n > 0 && n < 1 ? Math.round(n * 100) : n; };
export function parseMenu(text) {
  const rows = parseTable(text.replace(/^\ufeff/, ''));
  if (rows[0] && lower(rows[0][0]).startsWith('kategori')) rows.shift();
  if (!rows.length) throw new HttpError(400, 'Tabloda ürün yok');
  if (rows.length > 1000) throw new HttpError(400, 'Bir seferde en fazla 1000 ürün yüklenebilir');
  const errors = []; const seen = new Set();
  const items = rows.map((r, n) => {
    const [category = '', name = '', p = '', vat = '', description = '', pvat = ''] = r.map((c) => c.replace(/^'(?=[=+\-@])/, ''));
    const kurus = price(p);  const rate = pct(vat); const takeaway = pct(pvat); const wrong = (v) => v !== null && !(Number.isInteger(v) && v >= 0 && v <= 100);
    const bad = !category || category.length > 60 ? 'kategori eksik veya uzun' : !name || name.length > 80 ? 'ürün adı eksik veya uzun'
      : kurus === null || kurus > 10_000_000 ? `fiyat anlaşılamadı (${p})` : wrong(rate) ? `KDV anlaşılamadı (${vat})` : wrong(takeaway) ? `paket KDV’si anlaşılamadı (${pvat})`
        : description.length > 300 ? 'açıklama uzun' : seen.has(lower(name)) ? 'aynı ürün iki kez yazılmış' : null;
    if (bad) errors.push(`${n + 1}. ürün${name ? ` (${name.slice(0, 40)})` : ''}: ${bad}`);
    seen.add(lower(name));
    return { category, name, price: kurus, rate, description, takeaway };
  });
  if (errors.length) throw new HttpError(400, errors.slice(0, 5).join('\n') + (errors.length > 5 ? `\nve ${errors.length - 5} satır daha` : ''));
  return items;
}
// Dışarı aktarılan tablo aynı sütunlarla geri yüklenebilir. Hücre, Excel'de formül olarak çalışmasın diye kaçışlıdır.
const cell = (v) => `"${String(v ?? '').replace(/^[=+\-@]/, "'$&").replaceAll('"', '""')}"`;
export const menuCsv = (rows) => `\ufeff${[['Kategori', 'Ürün', 'Fiyat', 'KDV', 'Açıklama', 'Paket KDV'], ...rows.map((r) => [r.cat, r.name, (r.price / 100).toFixed(2).replace('.', ','), r.vat_rate, r.description, r.takeaway_vat_rate])].map((l) => l.map(cell).join(';')).join('\r\n')}`;
