// Şube içindeki depolar: tanım, depolar arası taşıma ve el terminaliyle barkodlu toplu işlem.
import { HttpError, withTx } from '../shared/util.js';
import { uuid, optUuid, text, audit } from './lib.js';
import { need } from './auth.js';
import { moveStock, depotQty, num } from './stock.js';

export function mountDepots(app, db) {
  app.get('/api/depots', need('stock'), async (req, res) => {
    const [depots, stock, moves, categories] = await Promise.all([db.query('select id, name, active from depots order by active desc, name'), db.query('select depot_id, ingredient_id, qty::float from depot_stock where qty <> 0'),
      db.query(`select m.created_at, m.items, coalesce(f.name, 'Ana depo') from_name, coalesce(t.name, 'Ana depo') to_name, u.name user_name from depot_moves m left join depots f on f.id = m.from_depot left join depots t on t.id = m.to_depot left join users u on u.id = m.user_id order by m.created_at desc limit 20`),
      db.query('select id, name, depot_id from categories order by sort, name')]);
    res.json({ depots: depots.rows, depot_stock: stock.rows, depot_moves: moves.rows, categories: categories.rows });
  });
  const save = async (req, id) => withTx(db, async (c) => {
    const name = text(req.body?.name, 40, 'depo adı'); const active = req.body.active !== false; const cats = Array.isArray(req.body.category_ids) && active ? req.body.category_ids.map(uuid) : [];
    if (/^ana depo$/i.test(name)) throw new HttpError(409, 'Ana depo zaten var');
    if (id && !active && (await c.query('select 1 from depot_stock where depot_id = $1 and qty <> 0', [id])).rowCount) throw new HttpError(409, 'Depoda malzeme var; önce başka depoya taşıyın');
    const r = id ? await c.query('update depots set name = $2, active = $3 where id = $1 returning id', [id, name, active]) : await c.query('insert into depots(name, active) values ($1, $2) returning id', [name, active]);
    if (!r.rows[0]) throw new HttpError(404, 'Depo bulunamadı');
    await c.query('update categories set depot_id = null where depot_id = $1 and not (id = any($2::uuid[]))', [r.rows[0].id, cats]);
    await c.query('update categories set depot_id = $1 where id = any($2::uuid[]) and depot_id is distinct from $1', [r.rows[0].id, cats]);
    return r.rows[0];
  }).catch((e) => { throw e.code === '23505' ? new HttpError(409, 'Bu adla depo var') : e; });
  app.post('/api/depots', need('stock'), async (req, res) => res.status(201).json(await save(req)));
  app.put('/api/depots/:id', need('stock'), async (req, res) => res.json(await save(req, uuid(req.params.id))));

  // op: count (depoda sayılan), waste (fire), move (depodan depoya).
  app.post('/api/stock/batch', need('stock'), async (req, res) => {
    const b = req.body ?? {}; if (!['count', 'waste', 'move'].includes(b.op)) throw new HttpError(400, 'Geçersiz işlem');
    const depot = optUuid(b.depot_id); const to = optUuid(b.to_depot_id); const note = text(b.note, 200, 'açıklama', b.op === 'waste');
    if (b.op === 'move' && depot === to) throw new HttpError(400, 'Farklı iki depo seçin');
    if (!Array.isArray(b.items) || !b.items.length || b.items.length > 1000) throw new HttpError(400, 'En az bir malzeme okutun');
    const items = b.items.map((i) => ({ id: uuid(i?.ingredient_id), qty: num(i.qty, b.op === 'count' ? 0 : 0.001, 'miktar') })).sort((x, y) => (x.id < y.id ? -1 : 1));
    if (new Set(items.map((i) => i.id)).size !== items.length) throw new HttpError(400, 'Aynı malzeme iki kez yazılmış');
    res.status(201).json(await withTx(db, async (c) => {
      for (const d of [depot, to]) if (d && !(await c.query('select 1 from depots where id = $1 and active for share', [d])).rowCount) throw new HttpError(404, 'Depo bulunamadı');
      let amount = 0; const names = [];
      for (const i of items) {
        const g = (await c.query('select name, unit from ingredients where id = $1 for update', [i.id])).rows[0]; if (!g) throw new HttpError(404, 'Malzeme bulunamadı');
        const have = await depotQty(c, i.id, depot); names.push({ name: g.name, unit: g.unit, qty: i.qty });
        if (b.op === 'move') {
          if (have < i.qty - 0.0005) throw new HttpError(409, `${g.name}: depoda ${have.toLocaleString('tr-TR')} ${g.unit} var`);
          for (const [d, q] of [[depot, -i.qty], [to, i.qty]]) if (d) await c.query('insert into depot_stock values ($1, $2, $3) on conflict (depot_id, ingredient_id) do update set qty = depot_stock.qty + excluded.qty', [d, i.id, q]);
        } else {
          const delta = b.op === 'waste' ? -i.qty : i.qty - have; if (Math.abs(delta) < 0.0005) continue;
          amount += delta * (await moveStock(c, i.id, { kind: b.op, qty: delta, note: note || 'Barkodlu sayım', user: req.user.id, depot })).cost;
        }
      }
      if (b.op === 'move') await c.query('insert into depot_moves(from_depot, to_depot, items, user_id) values ($1, $2, $3, $4)', [depot, to, JSON.stringify(names), req.user.id]);
      await audit(c, req, b.op === 'move' ? 'depot_move' : `stock_${b.op}`, null, { name: names.map((n) => n.name).join(', ').slice(0, 200), amount: Math.round(amount), reason: note });
      return { count: items.length, diff: Math.round(amount) };
    }));
  });
}
