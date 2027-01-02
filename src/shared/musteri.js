// Müşteri kartının kasa ile merkez arasında gidip gelen alanları.
import { normalizePhone } from './incoming.js';
export const FIELDS = ['name', 'phone', 'note', 'card_no', 'birthday', 'active', 'addresses'];
export const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const cut = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const isDay = (v) => { const d = new Date(`${v}T00:00:00Z`); return /^\d{4}-\d{2}-\d{2}$/.test(v ?? '') && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v; };
const CLEAN = {
  name: (v) => cut(v, 60) || 'Müşteri', phone: (v) => { const p = normalizePhone(v); return /^\d{10}$/.test(p) ? p : null; }, note: (v) => cut(v, 300),
  card_no: (v) => cut(v, 40).toUpperCase() || null, birthday: (v) => (isDay(v) ? v : null), active: (v) => v !== false,
  addresses: (v) => (Array.isArray(v) ? v : []).map((a) => ({ label: cut(a?.label, 30) || 'Adres', address: cut(a?.address, 300) })).filter((a) => a.address)
    .sort((a, b) => (a.label + a.address < b.label + b.address ? -1 : 1)).slice(0, 30),
};
// Yalnız verilen alanları düzeltip döner; tanınmayan alan atılır.
export const clean = (o) => Object.fromEntries(FIELDS.filter((k) => o && k in o).map((k) => [k, CLEAN[k](o[k])]));
