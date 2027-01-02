// Menü şablonu: firmanın ana menüsü (fiyat, seçenek, alerjen, reçete) burada tutulur, bağlı şubelere tek tuşla gider.
import express from 'express';
import { HttpError, withTx } from '../shared/util.js';
import { cleanAllergens } from '../shared/marka/alerjen.js';
import { parseMenu, menuCsv } from '../shared/menu-tablo.js';
import { ownBranches } from './firma.js';

const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const id = (v) => { if (typeof v !== 'string' || !UUID.test(v)) throw new HttpError(400, 'Geçersiz kayıt'); return v; };
const str = (v, max, label, required = true) => { const s = typeof v === 'string' ? v.trim() : ''; if ((required && !s) || s.length > max) throw new HttpError(400, `Eksik veya hatalı: ${label}`); return s; };
const int = (v, min, max, label) => { if (!Number.isInteger(v) || v < min || v > max) throw new HttpError(400, `Geçersiz ${label}`); return v; };
const low = (s) => s.toLocaleLowerCase('tr'); const MAX = 10_000_000;
const list = (v, max, label) => { if (!Array.isArray(v) || v.length > max) throw new HttpError(400, `Geçersiz ${label}`); return v; };

function recipe(v, name) {
  if (v == null) return null; // null: şubedeki reçeteye dokunulmaz
  const items = list(v, 50, 'reçete').map((i) => {
    if (!['g', 'ml', 'adet'].includes(i?.unit)) throw new HttpError(400, `${name}: reçetede birim g, ml veya adet olmalı`);
    if (typeof i.qty !== 'number' || !(i.qty >= 0.001 && i.qty <= 1e6)) throw new HttpError(400, `${name}: reçetede miktar hatalı`);
    return { name: str(i.name, 60, 'malzeme adı'), unit: i.unit, qty: Math.round(i.qty * 1000) / 1000 };
  });
  if (new Set(items.map((i) => low(i.name))).size !== items.length) throw new HttpError(400, `${name}: reçetede aynı malzeme iki kez yazılmış`);
  return items;
}
const options = (v) => list(v ?? [], 10, 'seçenekler').map((g) => ({ name: str(g?.name, 40, 'seçenek grubu'), required: g.required === true, multi: g.multi === true, ...(g.multi && g.count ? { count: int(g.count, 1, 30, 'seçim adedi') } : {}),
  choices: list(g.choices, 30, 'seçenekler').map((c) => ({ name: str(c?.name, 80, 'seçenek'), price: int(c.price ?? 0, 0, MAX, 'seçenek fiyatı'), ...(c.part && { part: str(c.part, 80, 'menü parçası') }), ...(typeof c.factor === 'number' && c.factor > 0 && c.factor <= 20 && c.factor !== 1 && { factor: c.factor }) })) }));
function product(p) {
  const name = str(p?.name, 80, 'ürün adı'); if (![0, 1, 10, 20].includes(p.vat_rate)) throw new HttpError(400, `${name}: KDV oranı hatalı`);
  if (p.takeaway_vat_rate != null && ![0, 1, 10, 20].includes(p.takeaway_vat_rate)) throw new HttpError(400, `${name}: paket KDV oranı hatalı`);
  return { name, was: [...new Set(list(p.was ?? [], 20, 'eski adlar').map((x) => str(x, 80, 'eski ad')))].filter((x) => low(x) !== low(name)), price: int(p.price, 0, MAX, 'fiyat'), half_price: p.half_price == null ? null : int(p.half_price, 1, MAX, 'yarım porsiyon fiyatı'), vat_rate: p.vat_rate, ...(p.takeaway_vat_rate !== undefined && { takeaway_vat_rate: p.takeaway_vat_rate }), active: p.active !== false,
    name_en: str(p.name_en, 80, 'İngilizce ad', false), description: str(p.description, 300, 'açıklama', false), description_en: str(p.description_en, 300, 'İngilizce açıklama', false), contents: str(p.contents, 1000, 'içindekiler', false),
    allergens: cleanAllergens(p.allergens), kcal: p.kcal == null ? null : int(p.kcal, 0, 20_000, 'kalori'), options: options(p.options), recipe: recipe(p.recipe, name) };
}
export function cleanTemplate(v) {
  const out = list(v, 100, 'kategoriler').map((k) => ({ name: str(k?.name, 60, 'kategori adı'), name_en: str(k.name_en, 60, 'İngilizce kategori adı', false), products: list(k.products, 1000, 'ürünler').map(product) }));
  const cats = out.map((k) => low(k.name)); if (new Set(cats).size !== cats.length) throw new HttpError(409, 'Aynı adda iki kategori var');
  const names = new Set(); const units = new Map();
  for (const p of out.flatMap((k) => k.products)) {
    if (names.has(low(p.name))) throw new HttpError(409, `Şablonda bu ürün zaten var: ${p.name}`); names.add(low(p.name));
    for (const i of p.recipe ?? []) { const u = units.get(low(i.name)); if (u && u !== i.unit) throw new HttpError(409, `${i.name}: bir reçetede ${u}, diğerinde ${i.unit} yazılmış`); units.set(low(i.name), i.unit); }
  }
  // Bir ad yeniden kullanılırsa eski adlar listesinden çıkar; yoksa iki ürün şubede tek kayda yazılır.
  for (const p of out.flatMap((k) => k.products)) p.was = p.was.filter((x) => !names.has(low(x)));
  return out;
}
// Şubedeki menüyü şablon biçimine çevirir; kombo parçaları ada bağlanır.
export async function branchMenu(db, branch) {
  const [cats, products, r] = await Promise.all([db.query('select id, name, name_en from categories where restaurant_id = $1 order by sort, name', [branch]),
    db.query('select id, category_id, name, price, vat_rate, options, name_en, description, description_en, contents, allergens, kcal, half_price, takeaway_vat_rate from products where restaurant_id = $1 and active order by name', [branch]), db.query('select recipes from restaurants where id = $1', [branch])]);
  const names = new Map(products.rows.map((p) => [p.id, p.name])); const recipes = new Map((r.rows[0]?.recipes ?? []).map((x) => [low(x.product), x.items]));
  return cats.rows.map((k) => ({ name: k.name, name_en: k.name_en ?? '', products: products.rows.filter((p) => p.category_id === k.id).map(({ id: _, category_id: __, ...p }) => ({ ...p, recipe: recipes.get(low(p.name)) ?? null,
    options: (p.options ?? []).map((g) => ({ ...g, choices: g.choices.map((x) => (x.product_id ? { ...x, part: names.get(x.product_id) } : x)) })) })) })).filter((k) => k.products.length);
}

export function mountTemplateSync(sync, db) {
  sync.post('/recipes', async (req, res) => {
    const items = list(req.body?.recipes, 5000, 'reçeteler').map((r) => ({ product: str(r?.product, 80, 'ürün'), items: recipe(r.items, r.product) }));
    await db.query('update restaurants set recipes = $2 where id = $1', [req.restaurant.id, JSON.stringify(items)]); res.json({ ok: true });
  });
}

export function mountTemplates(app, db) {
  const json = express.json({ limit: '2mb' });
  const find = async (c, req, lock = '') => { const t = (await c.query(`select * from menu_templates where id = $1 and ($2::uuid is null or company_id = $2) ${lock}`, [id(req.params.id), req.company])).rows[0]; if (!t) throw new HttpError(404, 'Şablon bulunamadı'); return t; };
  const taken = (e) => { throw e.code === '23505' ? new HttpError(409, 'Bu adda bir şablon var') : e; };
  app.get('/api/panel/templates', async (req, res) => res.json((await db.query(`select t.id, t.name, t.company_id, c.name company, t.updated_at, t.published_at, (select count(*)::int from jsonb_array_elements(t.categories) k, jsonb_array_elements(k->'products')) products,
      (select coalesce(json_agg(r.name order by r.name), '[]') from restaurants r where r.template_id = t.id and r.active) branches from menu_templates t join companies c on c.id = t.company_id where $1::uuid is null or t.company_id = $1 order by c.name, t.name`, [req.company])).rows));
  app.get('/api/panel/templates/:id', async (req, res) => {
    const t = await find(db, req);
    res.json({ ...t, branches: (await db.query(`select r.id, r.name, r.template_id = $1 as linked, o.name other from restaurants r left join menu_templates o on o.id = r.template_id and o.id <> $1 where r.company_id = $2 and r.active order by r.name`, [t.id, t.company_id])).rows.map((r) => ({ ...r, linked: !!r.linked })) });
  });
  // from: boş şablon yerine bir şubenin bugünkü menüsüyle başlar.
  app.post('/api/panel/templates', json, async (req, res) => {
    const name = str(req.body?.name, 60, 'şablon adı'); const from = req.body.from ? (await ownBranches(db, req, [req.body.from]))[0] : null;
    const company = from ? (await db.query('select company_id from restaurants where id = $1', [from])).rows[0]?.company_id : req.company; if (!company) throw new HttpError(400, 'Önce firma seçin');
    const categories = from ? cleanTemplate(await branchMenu(db, from)) : []; if (from && !categories.length) throw new HttpError(409, 'Bu şubenin menüsü henüz merkeze gelmemiş');
    res.status(201).json((await db.query('insert into menu_templates(company_id, name, categories) values ($1, $2, $3) returning id', [company, name, JSON.stringify(categories)]).catch(taken)).rows[0]);
  });
  // updated_at: iki kişi aynı anda düzenlerse sonraki, öncekinin yaptığını ezmesin.
  app.put('/api/panel/templates/:id', json, async (req, res) => {
    const b = req.body ?? {}; const name = b.name === undefined ? null : str(b.name, 60, 'şablon adı'); const cats = b.categories === undefined ? null : JSON.stringify(cleanTemplate(b.categories));
    res.json(await withTx(db, async (c) => {
      const t = await find(c, req, 'for update');
      if (cats && new Date(b.updated_at).getTime() !== t.updated_at.getTime()) throw new HttpError(409, 'Bu şablonu başka biri değiştirdi. Sayfayı yenileyip tekrar deneyin.');
      if (Array.isArray(b.restaurant_ids)) {
        const ids = b.restaurant_ids.length ? await ownBranches(c, req, b.restaurant_ids) : [];
        if (ids.length && (await c.query('select 1 from restaurants where id = any($1::uuid[]) and company_id <> $2', [ids, t.company_id])).rowCount) throw new HttpError(403, 'Bu şube firmanıza ait değil');
        await c.query('update restaurants set template_id = null where template_id = $1 and not (id = any($2::uuid[]))', [t.id, ids]); await c.query('update restaurants set template_id = $1 where id = any($2::uuid[])', [t.id, ids]);
      }
      return (await c.query(`update menu_templates set name = coalesce($2, name), categories = coalesce($3::jsonb, categories), updated_at = case when $3::jsonb is null then updated_at else date_trunc('milliseconds', clock_timestamp()) end where id = $1 returning updated_at`, [t.id, name, cats])).rows[0];
    }).catch(taken));
  });
  app.get('/api/panel/templates/:id/export', async (req, res) => { const t = await find(db, req); res.set('content-type', 'text/csv; charset=utf-8').attachment('menu-sablonu.csv').send(menuCsv(t.categories.flatMap((k) => k.products.filter((p) => p.active).map((p) => ({ ...p, cat: k.name }))))); });
  // Önce preview ile ne olacağı gösterilir. Tabloda olmayan ürüne, seçeneğe ve reçeteye dokunulmaz.
  app.post('/api/panel/templates/:id/import', json, async (req, res) => {
    const items = parseMenu(typeof req.body?.text === 'string' ? req.body.text : ''); const preview = req.body.preview !== false;
    res.json(await withTx(db, async (c) => {
      const t = await find(c, req, 'for update'); if (!preview && new Date(req.body.updated_at).getTime() !== t.updated_at.getTime()) throw new HttpError(409, 'Bu şablonu başka biri değiştirdi. Sayfayı yenileyip tekrar deneyin.');
      const cats = t.categories; const out = { added: 0, changed: 0, same: 0, categories: 0, prices: [] };
      for (const i of items) {
        let k = cats.find((x) => low(x.name) === low(i.category)); if (!k) { k = { name: i.category, name_en: '', products: [] }; cats.push(k); out.categories++; }
        const from = cats.find((x) => x.products.some((p) => low(p.name) === low(i.name))); const old = from?.products.find((p) => low(p.name) === low(i.name));
        if (!old) { k.products.push({ name: i.name, price: i.price, vat_rate: i.rate ?? 10, takeaway_vat_rate: i.takeaway, description: i.description }); out.added++; continue; }
        const next = { ...old, price: i.price, vat_rate: i.rate ?? old.vat_rate, description: i.description || old.description, ...(i.takeaway !== null && { takeaway_vat_rate: i.takeaway }) };
        if (from === k && ['price', 'vat_rate', 'description', 'takeaway_vat_rate'].every((x) => (next[x] ?? '') === (old[x] ?? ''))) { out.same++; continue; }
        if (old.price !== i.price) { out.prices.push({ name: old.name, from: old.price, to: i.price }); if (old.half_price != null && old.price) next.half_price = Math.max(1, Math.round((old.half_price * i.price) / old.price)); }
        out.changed++; from.products.splice(from.products.indexOf(old), 1); k.products.push(next);
      }
      for (const k of cats) k.products.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
      const clean = JSON.stringify(cleanTemplate(cats)); if (preview) return out;
      return { ...out, ...(await c.query(`update menu_templates set categories = $2, updated_at = date_trunc('milliseconds', clock_timestamp()) where id = $1 returning updated_at`, [t.id, clean])).rows[0] };
    }));
  });
  app.delete('/api/panel/templates/:id', async (req, res) => { const t = await find(db, req); await db.query('delete from menu_templates where id = $1', [t.id]); res.json({ ok: true }); });
  app.post('/api/panel/templates/:id/publish', json, async (req, res) => {
    const prices = req.body?.prices !== false;
    res.json(await withTx(db, async (c) => {
      const t = await find(c, req, 'for update'); const all = t.categories.flatMap((k) => k.products); if (!all.length) throw new HttpError(409, 'Şablonda ürün yok');
      const categories = t.categories.map((k) => ({ ...k, products: k.products.filter((p) => p.active) })).filter((k) => k.products.length);
      const payload = { title: `${t.name}: ${all.length} ürün`, prices, categories, closed: all.filter((p) => !p.active).flatMap((p) => [p.name, ...p.was]) };
      // Şubenin henüz almadığı eski gönderim silinir; en son hali gider.
      await c.query(`delete from commands where type = 'menu_copy' and done_at is null and payload->>'template_id' = $1`, [t.id]);
      const r = await c.query(`insert into commands(restaurant_id, type, payload) select id, 'menu_copy', $2 from restaurants where template_id = $1 and active`, [t.id, JSON.stringify({ ...payload, template_id: t.id })]);
      if (!r.rowCount) throw new HttpError(409, 'Bu şablona bağlı şube yok. Önce şube seçin.');
      await c.query(`update menu_templates set published_at = clock_timestamp() where id = $1`, [t.id]); return { sent: r.rowCount };
    }));
  });
}
