import { readFileSync } from 'node:fs';
import { withTx, BUSINESS_DAY_SQL } from '../shared/util.js';

export const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const RECONCILE_DAYS = 7;
const KEEP_SENT_DAYS = 30;

// POS işlemleriyle aynı kilit sırası; kilitlenme (deadlock) olmaması için sıra önemlidir.
const SYNCED_TABLES = [
  'roles', 'users', 'dining_tables', 'orders', 'order_items', 'cash_shifts', 'cash_movements', 'payments', 'ingredients', 'products', 'categories', 'audit_log',
];

export function checkCentralUrl(url) {
  const u = new URL(url);
  const isLocal = ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !isLocal) throw new Error('CENTRAL_URL https:// ile başlamalı');
  return url.replace(/\/+$/, '');
}

export function centralClient(url, apiKey, headers = {}) {
  const base = checkCentralUrl(url);
  return async (path, body) => {
    const res = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${apiKey}`, 'x-app-version': version, ...headers, ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const { error } = await res.json().catch(() => ({}));
      throw new Error(`Merkez ${res.status} döndü: ${error ?? 'bilinmeyen hata'}`);
    }
    return res.json();
  };
}

// Yerel veritabanı yedekten dönmüşse sıra numaraları geriye gider ve merkez yeni kayıtları
// "eski" sanıp yok sayar. Merkezin gördüğü son kayıt burada yoksa her şeyi yeniden sıraya koyar.
async function recoverIfRestored(db, last) {
  // Merkez hiç kayıt görmemiş ama buradan gönderilmişse başka bir şube kaydına bağlanılmıştır; geçmiş yeniden gider.
  if (last.seq === 0 && !(await db.query('select 1 from outbox where sent_at is not null limit 1')).rowCount) return false;
  const known = await db.query('select 1 from outbox where seq = $1 and entity_id = $2', [last.seq, last.entity_id]);
  if (known.rowCount) return false;
  await withTx(db, async (c) => {
    await c.query(`lock table ${SYNCED_TABLES.join(', ')}, outbox in exclusive mode`);
    await c.query('delete from outbox where sent_at is null');
    await c.query(`select setval(pg_get_serial_sequence('outbox', 'seq'), greatest(nextval(pg_get_serial_sequence('outbox', 'seq')), $1::bigint))`, [last.seq]);
    for (const t of SYNCED_TABLES) await c.query(`update ${t} set id = id`); // tetikleyici kuyruğa ekler
  });
  return true;
}

async function drain(db, call, batchSize) {
  let sent = 0;
  for (;;) {
    const { rows } = await db.query(
      'select seq::int, entity, entity_id, payload from outbox where sent_at is null order by seq limit $1', [batchSize]);
    if (!rows.length) return sent;
    await call('/api/sync/events', { events: rows });
    // Yalnızca gönderilenler işaretlenir. Yanıt kaybolursa tekrar gider, merkez çift kayıt oluşturmaz.
    await db.query('update outbox set sent_at = now() where seq = any($1::bigint[])', [rows.map((r) => r.seq)]);
    sent += rows.length;
  }
}

// Geçmiş günlerin cirosunu merkezle karşılaştırır, tutmayan günleri yeniden sıraya koyar.
async function reconcile(db, call) {
  const { days } = await call(`/api/sync/daily?days=${RECONCILE_DAYS}`);
  const { rows } = await db.query(
    `select business_day::text as day, count(*)::float8 n, sum(amount)::float8 total from payments
     where business_day < ${BUSINESS_DAY_SQL} and business_day >= ${BUSINESS_DAY_SQL} - $1::int group by 1`, [RECONCILE_DAYS]);
  const remote = new Map(days.map((d) => [d.day, d]));
  const mismatched = rows.filter((l) => remote.get(l.day)?.n !== l.n || remote.get(l.day)?.total !== l.total).map((l) => l.day);
  if (mismatched.length) {
    await withTx(db, async (c) => {
      const ids = `select order_id from payments where business_day = any($1::date[])`;
      await c.query(`update orders set id = id where id in (${ids})`, [mismatched]);
      await c.query(`update order_items set id = id where order_id in (${ids})`, [mismatched]);
      await c.query(`update payments set id = id where business_day = any($1::date[])`, [mismatched]);
    });
  }
  return mismatched;
}

export async function syncOnce({ db, url, apiKey, batchSize = 200, headers }) {
  try {
    const call = centralClient(url, apiKey, headers);
    const hello = await call('/api/sync/hello');
    const recovered = await recoverIfRestored(db, hello.last);
    let sent = await drain(db, call, batchSize);

    let mismatched = [];
    const due = await db.query(
      `select 1 from sync_state where last_reconciled_day is distinct from ${BUSINESS_DAY_SQL}`);
    if (due.rowCount) {
      mismatched = await reconcile(db, call);
      if (mismatched.length) sent += await drain(db, call, batchSize);
      await db.query(`update sync_state set last_reconciled_day = ${BUSINESS_DAY_SQL}`);
      // En son gönderilen kayıt kalmalı: yedekten dönüş tespiti ona bakar.
      await db.query(
        `delete from outbox where sent_at < now() - make_interval(days => $1)
           and seq < (select max(seq) from outbox where sent_at is not null)`, [KEEP_SENT_DAYS]);
    }
    await db.query('update sync_state set last_success_at = now(), last_error = null');
    return { sent, recovered, mismatched };
  } catch (err) {
    // fetch ağ hatasında TypeError, süre aşımında TimeoutError fırlatır.
    const offline = err.message === 'fetch failed' || err.name === 'TimeoutError';
    const message = offline ? `Merkeze ulaşılamıyor (${err.cause?.code ?? err.cause?.message ?? 'süre aşımı'})` : err.message;
    await db.query('update sync_state set last_error = $1', [message]).catch(() => {});
    throw new Error(message, { cause: err });
  }
}
