// Nilvera e-Fatura / e-Arşiv. Alıcı e-Fatura mükellefiyse e-Fatura, değilse e-Arşiv kesilir.
import { http, PlatformError } from '../../shared/http.js';

export const BASE = { canli: 'https://api.nilvera.com', test: 'https://apitest.nilvera.com' };
const tl = (k) => k / 100;
// Belge saati Türkiye saatidir.
const localTime = (d) => new Date(new Date(d).getTime() + 3 * 3600_000).toISOString().slice(0, 19);

export function buildModel(inv, { series, alias }) {
  const c = inv.customer;
  const info = { UUID: inv.id, InvoiceType: 'SATIS', InvoiceSerieOrNumber: series, IssueDate: localTime(inv.issued_at), CurrencyCode: 'TRY',
    ...(alias ? { InvoiceProfile: 'TEMELFATURA' } : { SalesPlatform: 'NORMAL', SendType: c.email ? 'ELEKTRONIK' : 'KAGIT' }) };
  const model = {
    InvoiceInfo: info, CompanyInfo: null,
    CustomerInfo: { TaxNumber: c.tax_no, Name: c.name, TaxOffice: c.tax_office, Address: c.address, District: c.district, City: c.city, Country: 'Türkiye', Mail: c.email },
    InvoiceLines: inv.lines.map((l, i) => ({ Index: String(i + 1), Name: l.name, Quantity: l.qty, UnitType: 'C62', Price: Number((tl(l.net + l.allowance) / l.qty).toFixed(6)), AllowanceTotal: tl(l.allowance), KDVPercent: l.rate, KDVTotal: tl(l.vat) })),
    Notes: [`Adisyon ${inv.order_no}`],
  };
  return alias ? { EInvoice: model, CustomerAlias: alias } : { ArchiveInvoice: model };
}

// e-Adisyon: masadaki siparişin belgesi. Mali belge (fiş veya fatura) ayrıca kesilir.
export function buildBill(b, series) {
  return { Bill: { BillInfo: { UUID: b.id, BillSerieOrNumber: series, IssueDate: localTime(b.created_at), CurrencyCode: 'TRY' }, CompanyInfo: null, CustomerInfo: { TaxNumber: '11111111111', Name: 'Nihai Tüketici', Country: 'Türkiye' },
    SellerInfo: { User: b.waiter, TableNo: b.table_name },
    BillLines: b.lines.map((l) => ({ Name: l.name, Quantity: l.qty, UnitType: 'C62', Price: Number((tl(l.net) / l.qty).toFixed(6)), KDVPercent: l.rate, KDVTotal: tl(l.vat) })), Notes: [`Adisyon ${b.order_no}`] } };
}

export function nilvera(c, { base = BASE } = {}) {
  const root = base[c.env]; const headers = { authorization: `Bearer ${c.api_key}` };
  const call = (path, method = 'GET', body) => http(root + path, { method, body, headers, name: 'Nilvera' });
  const api = (kind) => (kind === 'efatura' ? '/einvoice' : '/earchive'); const docs = (kind) => (kind === 'efatura' ? '/einvoice/Sale' : '/earchive/Invoices');
  return {
    async company() { const r = await call('/general/Company'); return { name: r.Name, tax_no: r.TaxNumber }; },
    // Mükellef değilse null döner.
    async taxpayer(no) {
      let r; try { r = await call(`/general/GlobalCompany/GetGlobalCustomerInfo/${no}?globalUserType=Invoice`); } catch (e) { if (e.status === 404) return null; throw e; }
      const alias = (r.Aliases ?? []).filter((a) => a?.Name && !a.DeletionTime).map((a) => a.Name)[0];
      if (!alias) return null;
      return { alias, name: r.Title ?? '', tax_office: r.TaxDepartment ?? '', address: r.Address ?? '', district: r.District ?? '', city: r.City ?? '', email: r.Email ?? '' };
    },
    async send(inv) {
      const alias = (await this.taxpayer(inv.customer.tax_no))?.alias; const kind = alias ? 'efatura' : 'earsiv';
      let r;
      try { r = await call(`${api(kind)}/Send/Model`, 'POST', buildModel(inv, { alias, series: alias ? c.series_efatura : c.series_earsiv })); } catch (e) {
        // Önceki denemede kesilmiş ama yanıtı bize ulaşmamış olabilir: ETTN kayıtlıysa numarası sorulur.
        if (e.status !== 409) throw e;
        const d = await call(`${docs(kind)}/${inv.id}/Details`).catch((x) => { if (x.status === 404) { e.permanent = true; throw e; } throw x; });
        r = d;
      }
      if (!r.InvoiceNumber) throw new PlatformError('Nilvera fatura numarası vermedi');
      return { kind, number: r.InvoiceNumber };
    },
    async sendBill(b) {
      let r;
      try { r = await call('/ebill/Send/Model', 'POST', buildBill(b, c.series_eadisyon)); } catch (e) {
        if (e.status !== 409) throw e;
        r = await call(`/ebill/Bills/${b.id}/Details`).catch((x) => { if (x.status === 404) { e.permanent = true; throw e; } throw x; });
      }
      if (!r.BillNumber) throw new PlatformError('Nilvera adisyon numarası vermedi');
      return r.BillNumber;
    },
    cancel: (inv) => call(`/earchive/Invoices/${inv.id}/Cancel`, 'PUT'),
    async pdf(inv) {
      const res = await fetch(`${root}${docs(inv.kind)}/${inv.id}/pdf`, { headers, signal: AbortSignal.timeout(20_000), redirect: 'error' }).catch(() => { throw new PlatformError('Nilvera servisine ulaşılamıyor'); });
      if (!res.ok) throw new PlatformError(`Nilvera ${res.status} döndü`, res.status);
      const raw = Buffer.from(await res.arrayBuffer());
      if (raw.subarray(0, 4).toString() === '%PDF') return raw;
      // Yanıt JSON içinde base64 de gelebilir.
      const b = Buffer.from(raw.toString().replace(/^"|"$/g, ''), 'base64');
      if (b.subarray(0, 4).toString() !== '%PDF') throw new PlatformError('Nilvera PDF yerine başka bir yanıt verdi');
      return b;
    },
  };
}
