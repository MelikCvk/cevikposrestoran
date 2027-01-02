import { withTx } from '../shared/util.js';
import { parseMenu, parseTable, menuCsv, lower } from '../shared/menu-tablo.js';
import { audit } from './lib.js';
import { need } from './auth.js';

export { parseTable };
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
    res.set('content-type', 'text/csv; charset=utf-8').attachment('menu.csv').send(menuCsv(rows));
  });
}
