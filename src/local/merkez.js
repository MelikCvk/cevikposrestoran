// Merkezle konuşan ekranlar: mesajlar, destek talebi, şubeler arası istek ve sevkiyat.
import { HttpError, withTx } from '../shared/util.js';
import { uuid, text, audit, getSettings } from './lib.js';
import { need, ownerHere } from './auth.js';
import { moveStock, num } from './stock.js';

export function mountCentralLink(app, db) {
  app.get('/api/messages', async (req, res) => res.json((await db.query('select id, title, body, seen_at, created_at from messages order by created_at desc limit 50')).rows));
  app.post('/api/messages/seen', async (req, res) => { await db.query('update messages set seen_at = now() where seen_at is null'); res.json({ ok: true }); });
  app.get('/api/support', ownerHere, async (req, res) => res.json((await db.query('select body, user_name, sent, created_at from support_requests order by created_at desc limit 20')).rows));
  app.post('/api/support', ownerHere, async (req, res) => {
    await db.query('insert into support_requests(body, user_name) values ($1, $2)', [text(req.body?.body, 2000, 'mesaj'), req.user.name]);
    res.status(201).json({ ok: true });
  });

  app.get('/api/transfers', need('stock'), async (req, res) => {
    const [{ peers = [] }, transfers] = await Promise.all([getSettings(db), db.query('select id, direction, kind, peer_id, peer_name, items, note, status, received, reported, user_name, created_at, done_at from transfers order by created_at desc limit 100')]);
    res.json({ peers, transfers: transfers.rows });
  });
  const lines = (v) => {
    if (!Array.isArray(v) || !v.length || v.length > 200) throw new HttpError(400, 'En az bir malzeme yazın');
    const list = v.map((i) => ({ id: uuid(i?.ingredient_id), qty: num(i.qty, 0.001, 'miktar') })).sort((a, b) => (a.id < b.id ? -1 : 1));
    if (new Set(list.map((i) => i.id)).size !== list.length) throw new HttpError(400, 'Aynı malzeme iki kez yazılmış');
    return list;
  };
  // request: diğer şubeden malzeme istenir. shipment: malzeme gönderilir, stoktan hemen düşer.
  app.post('/api/transfers', need('stock'), async (req, res) => {
    const b = req.body ?? {}; const kind = b.kind === 'request' ? 'request' : 'shipment';
    const peer = ((await getSettings(db)).peers ?? []).find((p) => p.id === b.peer_id);
    if (!peer) throw new HttpError(400, 'Şube bulunamadı');
    const list = lines(b.items); const note = text(b.note, 300, 'not', false); const answers = b.request_id ? uuid(b.request_id) : null;
    res.status(201).json(await withTx(db, async (c) => {
      if (answers && !(await c.query(`update transfers set status = 'done', done_at = now(), reported = false where id = $1 and kind = 'request' and direction = 'in' and status = 'pending'`, [answers])).rowCount) throw new HttpError(409, 'Bu istek zaten yanıtlanmış');
      const items = [];
      for (const i of list) {
        if (kind === 'shipment') { const m = await moveStock(c, i.id, { kind: 'transfer', qty: -i.qty, note: `Sevkiyat: ${peer.name}`, user: req.user.id }); items.push({ name: m.name, unit: m.unit, qty: i.qty, cost: m.cost }); } else {
          const g = (await c.query('select name, unit from ingredients where id = $1', [i.id])).rows[0]; if (!g) throw new HttpError(404, 'Malzeme bulunamadı'); items.push({ ...g, qty: i.qty });
        }
      }
      const t = (await c.query(`insert into transfers(direction, kind, peer_id, peer_name, items, note, reported, user_name) values ('out', $1, $2, $3, $4, $5, false, $6) returning id`, [kind, peer.id, peer.name, JSON.stringify(items), note, req.user.name])).rows[0];
      await audit(c, req, `transfer_${kind}`, null, { name: peer.name, reason: items.map((i) => `${i.name} ${i.qty} ${i.unit}`).join(', ').slice(0, 300) });
      return t;
    }));
  });
  // Mal kabul: sayılan miktar stoğa girer. Bu şubede olmayan malzeme kendiliğinden açılır.
  app.post('/api/transfers/:id/receive', need('stock'), async (req, res) => {
    const id = uuid(req.params.id);
    await withTx(db, async (c) => {
      const t = (await c.query(`select * from transfers where id = $1 and direction = 'in' and kind = 'shipment' and status = 'pending' for update`, [id])).rows[0];
      if (!t) throw new HttpError(409, 'Bu sevkiyat zaten işlenmiş');
      if (!Array.isArray(req.body?.qtys) || req.body.qtys.length !== t.items.length) throw new HttpError(400, 'Gelen miktarları yazın');
      const got = t.items.map((i, n) => ({ name: i.name, unit: i.unit, sent: i.qty, qty: num(req.body.qtys[n], 0, 'miktar') }));
      for (const [n, g] of got.entries()) {
        if (!g.qty) continue;
        const own = (await c.query('select id, unit from ingredients where lower(name) = lower($1) and active order by id limit 1', [g.name])).rows[0]
          ?? (await c.query('insert into ingredients(name, unit) values ($1, $2) returning id, unit', [g.name, g.unit])).rows[0];
        if (own.unit !== g.unit) throw new HttpError(409, `${g.name}: birim farklı (${g.unit} / ${own.unit}). Malzemenin birimini düzeltin.`);
        await moveStock(c, own.id, { kind: 'transfer', qty: g.qty, total: g.qty * (t.items[n].cost ?? 0), note: `Sevkiyat: ${t.peer_name}`, user: req.user.id });
      }
      await c.query(`update transfers set status = 'done', done_at = now(), received = $2, reported = false where id = $1`, [id, JSON.stringify(got)]);
      await audit(c, req, 'transfer_receive', null, { name: t.peer_name, reason: got.filter((g) => g.qty !== g.sent).map((g) => `${g.name}: ${g.sent} gönderildi, ${g.qty} geldi`).join('; ').slice(0, 300) });
    });
    res.json({ ok: true });
  });
  app.post('/api/transfers/:id/reject', need('stock'), async (req, res) => {
    const r = await db.query(`update transfers set status = 'rejected', done_at = now(), reported = false where id = $1 and direction = 'in' and kind = 'request' and status = 'pending'`, [uuid(req.params.id)]);
    if (!r.rowCount) throw new HttpError(409, 'Bu istek zaten yanıtlanmış');
    res.json({ ok: true });
  });
}

// Bekleyen talep ve sevkiyatları merkeze iletir. Merkez id'ye göre tekrarları eler.
export async function pushOutgoing(db, call) {
  for (const s of (await db.query('select id, body, user_name from support_requests where not sent order by created_at limit 20')).rows) {
    await call('/api/sync/tickets', s); await db.query('update support_requests set sent = true where id = $1', [s.id]);
  }
  for (const t of (await db.query('select * from transfers where not reported order by created_at limit 20')).rows) {
    const payload = t.direction === 'out' ? { id: t.id, kind: t.kind, items: t.items, note: t.note, user_name: t.user_name } : { id: t.id, status: t.status, received: t.received };
    await call('/api/sync/relay', { to: t.peer_id, type: t.direction === 'out' ? 'transfer' : 'transfer_result', payload });
    await db.query('update transfers set reported = true where id = $1 and status = $2', [t.id, t.status]);
  }
}
