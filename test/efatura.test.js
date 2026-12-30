import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startSystem } from './helpers.js';
import { createInvoices, invoiceLines, validTaxNo } from '../src/local/efatura/index.js';
import { syncOnce } from '../src/local/sync.js';

let s; let server; let invoices; const sent = new Map(); const bills = new Map(); let mode = ''; const calls = []; let n = 0;
const person = { tax_no: '10000000146', name: 'Ayşe Yılmaz', address: 'Lale Sk. 5', district: 'Kadıköy', city: 'İstanbul' };
const firm = { tax_no: '1234567890', name: 'Deneme Ltd', tax_office: 'Kadıköy', address: 'Gül Cd. 1', district: 'Kadıköy', city: 'İstanbul', email: 'a@b.co' };
const paid = async (t, p = 'Lahmacun') => { const o = (await s.add(t, p)).data; return (await s.pay(o, o.total)).data; };
before(async () => {
  server = http.createServer((req, res) => { let raw = ''; req.on('data', (d) => { raw += d; }).on('end', () => {
    const reply = (c, b) => res.writeHead(c, { 'content-type': 'application/json' }).end(JSON.stringify(b)); const fail = (c, d) => reply(c, { Message: 'HATALI ISTEK', Errors: [{ Code: 2000, Description: d, Detail: 'x' }] });
    if (req.headers.authorization !== 'Bearer anahtar') return reply(401, {});
    const body = raw ? JSON.parse(raw) : null; calls.push({ path: `${req.method} ${req.url}`, body });
    if (req.url === '/general/Company') return reply(200, { Name: 'Çiğ Köfteci A.Ş.', TaxNumber: '9999999999' });
    if (req.url.includes('GetGlobalCustomerInfo')) return req.url.includes(firm.tax_no) ? reply(200, { TaxNumber: firm.tax_no, Title: 'Deneme Ltd', TaxDepartment: 'Kadıköy', City: 'İstanbul', Aliases: [{ Name: 'urn:mail:eski@x', DeletionTime: '2020-01-01' }, { Name: 'urn:mail:defaultpk@x' }] }) : fail(404, 'Bulunamadı');
    if (req.url === '/ebill/Send/Model') { const { UUID: id } = body.Bill.BillInfo; if (bills.has(id)) return fail(409, 'kayıtlı'); bills.set(id, `ADS20260000000${bills.size}`); if (mode === 'kopuk') { mode = ''; return req.socket.destroy(); } return reply(200, { UUID: id, BillNumber: bills.get(id) }); }
    if (req.url.startsWith('/ebill/Bills/')) return reply(200, { BillNumber: bills.get(req.url.split('/')[3]) });
    if (req.url.endsWith('/Send/Model')) {
      if (mode === 'red') return fail(422, 'Yeterli Kontörünüz Bulunmamaktadır.');
      const id = (body.ArchiveInvoice ?? body.EInvoice).InvoiceInfo.UUID; if (sent.has(id)) return fail(409, 'ETTN Numarası Sistemde Kayıtlıdır.');
      sent.set(id, `EAR202600000000${++n}`); if (mode === 'kopuk') { mode = ''; return req.socket.destroy(); }
      return reply(200, { UUID: id, InvoiceNumber: sent.get(id) });
    }
    if (req.url.endsWith('/Details')) return reply(200, { InvoiceNumber: sent.get(req.url.split('/').at(-2)) });
    if (req.url.endsWith('/pdf')) return res.writeHead(200).end('%PDF-1.4 x');
    if (req.url.endsWith('/Cancel')) return reply(200, ['ok']);
    fail(404, 'yok');
  }); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${server.address().port}`;
  s = await startSystem({ local: (db) => ({ invoices: (invoices = createInvoices(db, { base: { test: base, canli: base } })) }) });
});
after(async () => { await s?.stop(); server.close(); });
const due = () => s.local.query('update invoices set next_try_at = now()');

test('vergi numarası denetimi ve matrah hesabı', () => {
  for (const ok of ['10000000146', '1234567890', '11111111111']) assert.ok(validTaxNo(ok), ok);
  for (const bad of ['10000000145', '1234567891', '01234567890', '123', '']) assert.equal(validTaxNo(bad), false, bad);
  const items = [{ product_name: 'A', qty: 3, unit_price: 3333, vat_rate: 10, status: 'active', options: [{ name: 'büyük' }] }, { product_name: 'B', qty: 1, unit_price: 777, vat_rate: 20, status: 'active' }, { product_name: 'İkram', qty: 1, unit_price: 500, vat_rate: 10, status: 'comp' }];
  for (const total of [10776, 9999, 1]) assert.equal(invoiceLines(items, total).reduce((a, l) => a + l.net + l.vat, 0), total);
  const [l] = invoiceLines(items, 10776); assert.deepEqual([l.name, l.net, l.vat, l.allowance], ['A büyük', 9090, 909, 0]);
  assert.throws(() => invoiceLines([{ ...items[0], vat_rate: 0 }], 9999), /KDV'siz/);
});

test('ayar: yanlış anahtar kaydedilmez, anahtar ekrana dönmez', async () => {
  const b = { env: 'test', series_efatura: 'eft', series_earsiv: 'EAR' };
  const o = await paid('1'); assert.equal((await s.api(`/orders/${o.id}/invoice`, person)).status, 409, 'bağlantı yokken');
  assert.equal((await s.api('/efatura', { ...b, api_key: 'yanlis' }, 'PUT')).status, 422);
  assert.equal((await s.as('kasiyer', '/efatura', { ...b, api_key: 'anahtar' }, 'PUT')).status, 403);
  assert.equal((await s.api('/efatura', { ...b, api_key: 'anahtar' }, 'PUT')).data.company.name, 'Çiğ Köfteci A.Ş.');
  assert.equal((await s.api('/efatura', { ...b, api_key: '' }, 'PUT')).status, 200, 'boş bırakılınca eski anahtar kalır');
  for (const p of ['/efatura', '/settings', '/admin']) assert.ok(!JSON.stringify((await s.api(p)).data).includes('anahtar"'), p);
});

test('e-Arşiv ve e-Fatura ayrımı, numara adisyona yazılır, PDF açılır', async () => {
  const a = await paid('2'); const r = await s.api(`/orders/${a.id}/invoice`, person);
  assert.deepEqual([r.status, r.data.status, r.data.kind], [201, 'sent', 'earsiv']);
  const doc = calls.findLast((c) => c.path.endsWith('Send/Model')); assert.equal(doc.path, 'POST /earchive/Send/Model');
  const m = doc.body.ArchiveInvoice; assert.equal(m.InvoiceInfo.SendType, 'KAGIT');
  assert.equal(m.InvoiceLines.reduce((x, l) => x + Math.round((l.Quantity * l.Price - l.AllowanceTotal + l.KDVTotal) * 100), 0), a.total);
  assert.equal((await s.api('/orders/closed')).data.find((o) => o.id === a.id).fiscal_no, r.data.number);
  assert.equal((await s.api(`/orders/${a.id}/invoice`, person)).status, 409, 'ikinci fatura kesilmez');
  const b = await paid('3'); const e = (await s.as('kasiyer', `/orders/${b.id}/invoice`, firm)).data; assert.equal(e.kind, 'efatura');
  assert.equal(calls.findLast((c) => c.path.endsWith('Send/Model')).body.CustomerAlias, 'urn:mail:defaultpk@x');
  assert.match((await s.api(`/invoices/${e.id}/pdf`)).data, /^%PDF/);
  assert.equal((await s.api(`/invoices/${e.id}/cancel`, { reason: 'x' })).status, 409, 'e-Fatura tek taraflı iptal edilmez');
  assert.equal((await s.api(`/invoices/${r.data.id}/cancel`, { reason: 'yanlış kişi' })).data.status, 'cancelled');
  assert.equal((await s.api('/orders/closed')).data.find((o) => o.id === a.id).fiscal_no, null);
  assert.equal((await s.api('/tax/1234567890')).data.address, firm.address, 'önceki faturadaki bilgi gelir');
});

test('yanıt kaybolsa da fatura bir kez kesilir; ret düzeltilip yeniden gönderilir', async () => {
  const a = await paid('4'); mode = 'kopuk'; const r = (await s.api(`/orders/${a.id}/invoice`, person)).data;
  assert.equal(r.status, 'queued'); assert.equal((await s.api(`/invoices/${r.id}/cancel`, { reason: 'x' })).status, 409, 'sonucu belirsizken iptal edilmez');
  assert.equal((await s.api(`/orders/${a.id}/fiscal`, { fiscal_no: '12' })).status, 409);
  const before = sent.size; await due(); await invoices.tick();
  const list = (await s.api('/invoices')).data; assert.equal(list.rows.find((i) => i.id === r.id).number, sent.get(r.id)); assert.equal(sent.size, before);
  mode = 'red'; const b = await paid('5'); const f = (await s.api(`/orders/${b.id}/invoice`, person)).data; assert.equal(f.status, 'failed'); assert.match(f.error, /Kontör/);
  mode = ''; assert.equal((await s.api(`/invoices/${f.id}/retry`, { ...person, name: 'Ayşe Kaya' })).data.status, 'sent');
  for (const bad of [{ ...person, tax_no: '10000000145' }, { ...firm, tax_office: '' }, { ...person, city: '' }]) assert.equal((await s.api(`/orders/${b.id}/invoice`, bad)).status, 400);
});

test('müşteri kimliği ve anahtar merkeze gitmez', async () => {
  await syncOnce({ db: s.local, url: s.hubUrl, apiKey: s.apiKey });
  const box = JSON.stringify((await s.local.query('select * from outbox')).rows); assert.ok(!box.includes('10000000146') && !box.includes('anahtar'));
});

test('e-Adisyon: seri yazılınca kapanan masa adisyonu bir kez gönderilir', async () => {
  const b = { env: 'test', series_efatura: 'eft', series_earsiv: 'EAR', api_key: '' };
  await paid('6'); await invoices.tick(); assert.equal(bills.size, 0, 'seri yokken gönderilmez');
  await s.api('/efatura', { ...b, series_eadisyon: 'ads' }, 'PUT'); assert.equal((await s.api('/efatura')).data.series_eadisyon, 'ADS');
  mode = 'kopuk'; const o = await paid('7'); await invoices.tick(); await s.local.query('update ebills set next_try_at = now()'); await invoices.tick(); await invoices.tick();
  const rows = (await s.local.query('select order_id, status, number from ebills')).rows; assert.equal(rows.length, 1, 'eski adisyonlar gönderilmez');
  assert.deepEqual([rows[0].order_id, rows[0].status, rows[0].number, bills.size], [o.id, 'sent', bills.values().next().value, 1]);
  const doc = calls.find((c) => c.path === 'POST /ebill/Send/Model').body.Bill; assert.equal(Math.round(doc.BillLines.reduce((a, l) => a + l.Quantity * l.Price + l.KDVTotal, 0) * 100), o.total);
});
