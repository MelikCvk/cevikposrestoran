// Excel (.xlsx) veya CSV dosyasını tarayıcıda okuyup tablo yazısına çevirir. Kasa ve merkez aynı dosyayı kullanır; ek paket gerekmez.
const LIMIT = 5 * 1024 * 1024; const OPEN = 30 * 1024 * 1024; const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? m));
const texts = (xml) => plain([...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));
const attr = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const bad = () => new Error('Bu Excel dosyası okunamadı. Tabloyu seçip kopyalayın ve kutuya yapıştırın.');

async function inflate(bytes) {
  const out = []; let size = 0; const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  for (;;) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > OPEN) { await reader.cancel(); throw new Error('Dosya çok büyük'); } out.push(value); }
  return new Blob(out).text();
}
// .xlsx bir zip dosyasıdır: önce sondaki dizin okunur, sonra istenen parça açılır.
function unzip(buf) {
  const v = new DataView(buf); let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw bad();
  const files = new Map(); let at = v.getUint32(e + 16, true);
  for (let n = v.getUint16(e + 10, true); n > 0; n--) {
    if (v.getUint32(at, true) !== 0x02014b50) throw bad(); const name = new TextDecoder().decode(new Uint8Array(buf, at + 46, v.getUint16(at + 28, true)));
    files.set(name, { method: v.getUint16(at + 10, true), size: v.getUint32(at + 20, true), at: v.getUint32(at + 42, true) }); at += 46 + v.getUint16(at + 28, true) + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return async (name) => { const f = files.get(name); if (!f) return null; const start = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true); const bytes = new Uint8Array(buf, start, f.size); return f.method ? inflate(bytes) : new TextDecoder().decode(bytes); };
}
async function readXlsx(buf) {
  const open = unzip(buf); const book = await open('xl/workbook.xml'); const rels = await open('xl/_rels/workbook.xml.rels'); if (!book || !rels) throw bad();
  const id = attr(/<sheet\s[^>]*>/.exec(book)?.[0] ?? '', 'r:id'); const target = [...rels.matchAll(/<Relationship\s[^>]*>/g)].map((m) => m[0]).find((t) => attr(t, 'Id') === id); if (!target) throw bad();
  const path = attr(target, 'Target'); const sheet = await open(path.startsWith('/') ? path.slice(1) : `xl/${path}`); if (!sheet) throw bad();
  const shared = [...((await open('xl/sharedStrings.xml')) ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
  const rows = [];
  for (const [, row] of sheet.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const cells = [];
    for (const [, head, body] of row.matchAll(/<c((?:\s[^>]*?)?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /^[A-Z]+/.exec(attr(head, 'r') ?? '')?.[0]; const col = ref ? [...ref].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1 : cells.length; if (col > 50) continue; const type = attr(head, 't'); const raw = /<v[^>]*>([\s\S]*?)<\/v>/.exec(body ?? '')?.[1] ?? '';
      // Sayılar Türkçe yazımla, virgüllü verilir: 40.5 -> 40,5
      cells[col] = type === 's' ? shared[Number(raw)] ?? '' : type === 'inlineStr' ? texts(body ?? '') : type === 'str' || raw === '' || Number.isNaN(Number(raw)) ? plain(raw) : String(Number(Number(raw).toFixed(4))).replace('.', ',');
    }
    if (cells.some((c) => c?.trim())) rows.push(Array.from(cells, (c) => { const v = (c ?? '').replace(/\s+/g, ' ').trim(); return v.includes('"') ? `"${v.replaceAll('"', '""')}"` : v; }).join('\t'));
  }
  return rows.join('\n');
}
export async function readTable(file) {
  if (file.size > LIMIT) throw new Error('Dosya en çok 5 MB olabilir'); const buf = await file.arrayBuffer(); const b = new Uint8Array(buf);
  if (b[0] === 0x50 && b[1] === 0x4b) { try { return await readXlsx(buf); } catch (e) { throw /büyük/.test(e.message) ? e : bad(); } }
  if (b[0] === 0xd0 && b[1] === 0xcf) throw new Error('Eski Excel biçimi (.xls). Excel’de “Farklı Kaydet” ile .xlsx olarak kaydedin.');
  // Türkçe Excel CSV'yi çoğu zaman windows-1254 olarak kaydeder.
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1254').decode(buf); }
}
