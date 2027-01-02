import net from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import QRCode from 'qrcode';

export const tl = (k) => `${(k / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
const time = (d) => new Date(d).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' });
const optionText = (i) => i.options.map((o) => o.name).join(', ');
const nameOf = (i) => (i.weight ? `${i.product_name} ${(i.weight / 1000).toFixed(3).replace('.', ',')} kg` : i.product_name);

// Satır: { t: metin, r: sağa yaslı metin, big, bold, center } veya { hr: true }
export function kitchenTicket({ title, order, items, user }) {
  return [
    { t: title, bold: true, center: true },
    { t: order.table_name, big: true, center: true }, ...(order.customer_label ? [{ t: order.customer_label, center: true }] : []),
    { t: `Adisyon ${order.order_no}`, r: time(new Date()) }, { t: user }, { hr: true },
    ...[...items].sort((a, b) => (a.course ?? 1) - (b.course ?? 1)).flatMap((i, n, list) => [
      ...((i.course ?? 1) > 1 && i.course !== list[n - 1]?.course ? [{ t: `${i.course}. SERVİS${i.fired === false ? ' - MARŞ BEKLE' : ''}`, bold: true }] : []),
      { t: `${i.qty} x ${nameOf(i)}`, big: true },
      ...(i.options.length ? [{ t: `  ${optionText(i)}` }] : []),
      ...(i.note ? [{ t: `  NOT: ${i.note}`, bold: true }] : []),
    ]),
  ];
}
export async function receipt({ settings, order }) {
  return [
    { t: settings.restaurant_name, big: true, center: true },
    { t: order.table_name, center: true },
    { t: `Adisyon ${order.order_no}`, r: time(new Date()) },
    ...[order.customer_label, order.phone, order.address, order.delivery_note].filter(Boolean).map((t) => ({ t })), { hr: true },
    ...order.items.filter((i) => i.status !== 'void').flatMap((i) => [
      { t: `${i.qty} x ${nameOf(i)}`, r: i.status === 'comp' ? 'İKRAM' : i.deal_price != null ? 'KAMPANYA' : tl(i.unit_price * i.qty) },
      ...(i.options.length ? [{ t: `  ${optionText(i)}` }] : []),
    ]),
    { hr: true },
    ...(order.discount ? [{ t: 'Ara toplam', r: tl(order.subtotal) }, { t: 'İndirim', r: `-${tl(order.discount)}` }] : []),
    ...(order.exempt ? [{ t: 'KDV istisnalı satış' }] : []),
    { t: 'TOPLAM', r: tl(order.total), bold: true },
    ...(order.paid ? [{ t: 'Ödenen', r: tl(order.paid) }, { t: 'Kalan', r: tl(order.total - order.paid) }] : []),
    { t: '' }, { t: settings.receipt_footer, center: true },
    { t: 'Bilgi fişidir, mali değeri yoktur', center: true },
    ...(settings.receipt_survey && settings.public_url ? [{ t: '' }, { t: 'Bizi değerlendirin', center: true }, { qr: `${settings.public_url}?anket=1`, svg: await QRCode.toString(`${settings.public_url}?anket=1`, { type: 'svg', margin: 1 }) }] : []),
  ];
}

// Türkçe karakterler termal yazıcılarda CP857 kod sayfasıyla basılır.
const CP857 = { Ç: 0x80, ü: 0x81, é: 0x82, â: 0x83, ç: 0x87, î: 0x8c, ı: 0x8d, ö: 0x94, û: 0x96, İ: 0x98, Ö: 0x99, Ü: 0x9a, Ş: 0x9e, ş: 0x9f, Ğ: 0xa6, ğ: 0xa7 };
const encode = (s) => Buffer.from([...s].map((ch) => CP857[ch] ?? (ch >= ' ' && ch <= '~' ? ch.charCodeAt(0) : 0x3f)));

// Para çekmecesi fiş yazıcısına takılır ve yazıcıya gönderilen kısa bir elektrik komutuyla açılır. İki uç da denenir.
const DRAWER = Buffer.from([0x1b, 0x70, 0, 25, 250, 0x1b, 0x70, 1, 25, 250]);
export function toEscPos(lines, width) {
  if (lines[0]?.drawer) return DRAWER;
  const out = [Buffer.from([0x1b, 0x40, 0x1b, 0x74, 13])]; // sıfırla, CP857
  for (const l of lines) {
    if (l.qr) {
      const data = Buffer.from(l.qr); const n = data.length + 3; const gs = (...b) => Buffer.from([0x1d, 0x28, 0x6b, ...b]);
      out.push(Buffer.from([0x1b, 0x61, 1]), gs(4, 0, 0x31, 0x41, 0x32, 0), gs(3, 0, 0x31, 0x43, 6), gs(3, 0, 0x31, 0x45, 0x31), gs(n & 255, n >> 8, 0x31, 0x50, 0x30), data, gs(3, 0, 0x31, 0x51, 0x30));
      continue;
    }
    const t = l.hr ? '-'.repeat(width) : String(l.t ?? '');
    const cols = l.big ? Math.floor(width / 2) : width;
    const right = l.r ?? '';
    const parts = [];
    let rest = t;
    const room = right ? cols - right.length - 1 : cols;
    do { parts.push(rest.slice(0, room)); rest = rest.slice(room); } while (rest);
    if (right) parts[0] = parts[0].padEnd(cols - right.length) + right;
    out.push(Buffer.from([0x1b, 0x61, l.center ? 1 : 0, 0x1b, 0x45, l.bold ? 1 : 0, 0x1d, 0x21, l.big ? 0x11 : 0]));
    for (const p of parts) out.push(encode(p), Buffer.from([0x0a]));
  }
  out.push(Buffer.from([0x1d, 0x21, 0, 0x1b, 0x64, 4, 0x1d, 0x56, 1])); // kağıt ilerlet, kes
  return Buffer.concat(out);
}

export const queuePrint = (c, printerId, title, lines) =>
  c.query('insert into print_jobs(printer_id, title, lines) values ($1, $2, $3)', [printerId, title, JSON.stringify(lines)]);

// Nakit alınınca veya verilince çekmeceyi açar. Garson telefonundan alınan ödemede kasa başında kimse olmayabilir, açılmaz.
export async function openDrawer(c, user = null) {
  if (['mobile', 'kitchen'].includes(user?.device_kind)) return false;
  return !!(await c.query(`insert into print_jobs(printer_id, title, lines) select p.id, 'Para çekmecesi', '[{"drawer":true}]' from printers p join settings s on s.key = 'drawer_printer_id' and s.value #>> '{}' = p.id::text
    where p.active and not exists (select 1 from print_jobs where printer_id = p.id and status = 'pending' and lines->0 ? 'drawer')`)).rowCount;
}

// Ürünleri kategorilerinin yazıcısına (yoksa genel mutfak yazıcısına) ayırıp fişe döker.
export async function queueKitchen(c, { title, order, items, user, settings }) {
  if (!items.length) return;
  const parts = items.flatMap((i) => (i.options ?? []).map((o) => o.product_id).filter(Boolean));
  const { rows } = await c.query(
    `select p.id product_id, pr.id printer_id, pr.per_item from products p join categories k on k.id = p.category_id
     join printers pr on pr.active and pr.id = coalesce(
       (select id from printers where id = k.printer_id and active), $2::uuid)
     where p.id = any($1::uuid[])`, [[...items.map((i) => i.product_id), ...parts], settings.kitchen_printer_id]);
  const printerOf = new Map(rows.map((r) => [r.product_id, r]));
  const groups = new Map();
  const put = (p, i) => { if (p) groups.set(p.printer_id, { p, list: [...(groups.get(p.printer_id)?.list ?? []), i] }); };
  for (const i of items) {
    const main = printerOf.get(i.product_id);
    put(main, i);
    // Kombonun başka yazıcıda hazırlanan parçası (içecek gibi) o yazıcıdan da çıkar.
    for (const o of i.options ?? []) {
      const p = o.product_id && printerOf.get(o.product_id);
      if (p && p.printer_id !== main?.printer_id) put(p, { ...i, product_name: o.name, weight: null, options: [], note: `${i.product_name}${i.note ? `, ${i.note}` : ''}` });
    }
  }
  for (const [printer, { p, list }] of groups) {
    const jobs = p.per_item ? list.flatMap((i) => Array.from({ length: Math.min(i.qty, 100) }, () => [{ ...i, qty: 1 }])) : [list];
    for (const job of jobs) await queuePrint(c, printer, `${title} ${order.table_name}`, kitchenTicket({ title, order, items: job, user }));
  }
}

function send({ host, port }, data) {
  return new Promise((resolve, reject) => {
    const s = net.connect({ host, port });
    s.setTimeout(5000, () => s.destroy(new Error('yanıt vermiyor')));
    s.on('error', reject);
    s.on('connect', () => s.end(data));
    s.on('close', (hadError) => { if (!hadError) resolve(); });
    s.resume();
  });
}

// Her yazıcının sıradaki işini gönderir; bozuk yazıcı diğerlerini bekletmez.
export async function printOnce(db) {
  await db.query(`update print_jobs set status = 'failed' where status = 'pending' and created_at < now() - interval '30 minutes'`);
  // Geç kalan çekmece komutu uygulanmaz: yazıcı sonradan açılınca çekmece kendi kendine açılmasın.
  await db.query(`update print_jobs set status = 'done', last_error = 'Zamanında gönderilemedi' where status = 'pending' and lines->0 ? 'drawer' and created_at < now() - interval '20 seconds'`);
  const { rows } = await db.query(
    `select distinct on (j.printer_id) j.id, j.lines, j.next_try_at <= now() due, p.host, p.port, p.width
     from print_jobs j join printers p on p.id = j.printer_id where j.status = 'pending' order by j.printer_id, (j.lines->0 ? 'drawer') desc, j.id`);
  const due = rows.filter((r) => r.due);
  await Promise.all(due.map(async (j) => {
    try {
      await send(j, toEscPos(j.lines, j.width));
      await db.query(`update print_jobs set status = 'done', last_error = null where id = $1`, [j.id]);
    } catch (err) {
      await db.query(`update print_jobs set last_error = $2, next_try_at = now() + interval '10 seconds' where id = $1`, [j.id, err.code ?? err.message]);
    }
  }));
  return due.length;
}
export async function printLoop(db) {
  for (;;) {
    const n = await printOnce(db).catch((err) => { console.error('Yazıcı kuyruğu:', err.message); return 0; });
    await sleep(n ? 100 : 1000);
  }
}
