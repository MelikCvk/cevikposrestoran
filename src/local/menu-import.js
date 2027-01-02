import { HttpError, withTx } from '../shared/util.js';
import { audit } from './lib.js';
import { need } from './auth.js';

const lower = (s) => s.toLocaleLowerCase('tr');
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
function parseMenu(text) {
  const rows = parseTable(text.replace(/^\ufeff/, ''));
  if (rows[0] && lower(rows[0][0]).startsWith('kategori')) rows.shift();
  if (!rows.length) throw new HttpError(400, 'Tabloda ürün yok');
  if (rows.length > 1000) throw new HttpError(400, 'Bir seferde en fazla 1000 ürün yüklenebilir');
  const errors = []; const seen = new Set();
  const items = rows.map((r, n) => {
    const [category = '', name = '', p = '', vat = '', description = '', pvat = ''] = r.map((c) => c.replace(/^'(?=[=+\-@])/, ''));
    const kurus = price(p); const pct = (v) => (v === '' ? null : Number(v.replace('%', ''))); const rate = pct(vat); const takeaway = pct(pvat); const wrong = (v) => v !== null && !(Number.isInteger(v) && v >= 0 && v <= 100);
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

export function mountMenuImport(app, db) {
  // Önce preview ile ne olacağı gösterilir. Tabloda olmayan ürünlere dokunulmaz.
  app.post('/api/menu/import', need('menu'), async (req, res) => {
    const items = parseMenu(typeof req.body?.text === 'string' ? req.body.text : '');
    const preview = req.body.preview !== false;
    res.json(await withTx(db, async (c) => {
      await c.query('lock table categories, products in share row exclusive mode');
      const cats = new Map((await c.query('select id, name from categories')).rows.map((x) => [lower(x.name), x.id]));
      const products = new Map((await c.query('select id, name, price, vat_rate, takeaway_vat_rate, category_id, description from products order by active')).rows.map((x) => [lower(x.name), x]));
      const out = { added: 0, changed: 0, same: 0, categories: 0, prices: [] };
      for (const i of items) {
        let cat = cats.get(lower(i.category));
        if (!cat) {
          out.categories++;
          cat = preview ? 'yeni' : (await c.query('insert into categories(name, sort) values ($1, (select coalesce(max(sort), 0) + 1 from categories)) returning id', [i.category])).rows[0].id;
          cats.set(lower(i.category), cat);
        }
        const old = products.get(lower(i.name));
        if (!old) {
          out.added++;
          if (!preview) await c.query('insert into products(category_id, name, price, vat_rate, description, takeaway_vat_rate) values ($1, $2, $3, $4, $5, $6)', [cat, i.name, i.price, i.rate ?? 10, i.description, i.takeaway]);
          continue;
        }
        const vat = i.rate ?? old.vat_rate; const description = i.description || old.description; const paket = i.takeaway ?? old.takeaway_vat_rate;
        if (old.price === i.price && old.vat_rate === vat && old.takeaway_vat_rate === paket && old.category_id === cat && (old.description ?? '') === (description ?? '')) { out.same++; continue; }
        out.changed++;
        if (old.price !== i.price) out.prices.push({ name: old.name, from: old.price, to: i.price });
        if (preview) continue;
        await c.query('update products set category_id = $2, price = $3::int, half_price = round(half_price::numeric * $3::int / nullif(price, 0))::int, vat_rate = $4, description = $5, takeaway_vat_rate = $6 where id = $1', [old.id, cat, i.price, vat, description, paket]);
        if (old.price !== i.price) await audit(c, req, 'price_change', null, { product: old.name, from: old.price, to: i.price });
      }
      return out;
    }));
  });
  app.get('/api/menu/export', need('menu'), async (req, res) => {
    const { rows } = await db.query('select c.name cat, p.name, p.price, p.vat_rate, p.description, p.takeaway_vat_rate from products p join categories c on c.id = p.category_id where p.active order by c.sort, c.name, p.name');
    const cell = (v) => `"${String(v ?? '').replace(/^[=+\-@]/, "'$&").replaceAll('"', '""')}"`;
    const lines = [['Kategori', 'Ürün', 'Fiyat', 'KDV', 'Açıklama', 'Paket KDV'], ...rows.map((r) => [r.cat, r.name, (r.price / 100).toFixed(2).replace('.', ','), r.vat_rate, r.description, r.takeaway_vat_rate])];
    res.set('content-type', 'text/csv; charset=utf-8').attachment('menu.csv').send(`\ufeff${lines.map((l) => l.map(cell).join(';')).join('\r\n')}`);
  });
}
