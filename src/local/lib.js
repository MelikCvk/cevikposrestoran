import { AsyncLocalStorage } from 'node:async_hooks';
import { HttpError, BUSINESS_DAY_SQL } from '../shared/util.js';

export const MAX_KURUS = 100_000_000;
const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function uuid(v) {
  if (typeof v !== 'string' || !UUID.test(v)) throw new HttpError(400, 'Geçersiz kayıt numarası');
  return v.toLowerCase();
}
export const optUuid = (v) => (v == null || v === '' ? null : uuid(v));
export function int(v, min, max, label) {
  if (!Number.isInteger(v) || v < min || v > max) throw new HttpError(400, `Geçersiz ${label}`);
  return v;
}
export function text(v, max, label, required = true) {
  const s = v == null ? '' : typeof v === 'string' ? v.replaceAll('\0', '').trim() : null; // bazı barkod okuyucular boş karakter yollar
  if (s === null || s.length > max || (required && !s)) throw new HttpError(400, `Geçersiz ${label}`);
  return s;
}
export async function dayParam(db, v) {
  if (!v) return (await db.query(`select ${BUSINESS_DAY_SQL}::text d`)).rows[0].d;
  const d = new Date(`${v}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new HttpError(400, 'Geçersiz tarih');
  return v;
}

export const DEFAULT_SETTINGS = {
  restaurant_name: 'Restoran',
  receipt_footer: 'Teşekkür ederiz',
  auto_lock_minutes: 5,
  staff_meal: 0, // personelin günlük yemek hakkı (kuruş), 0 kapalı
  exempt_sales: false, // KDV istisnalı (diplomatik) satış adisyonda görünür
  office_lock: true, // arka ofise (menü, stok, rapor, ayar...) girerken yetkili PIN'i sorulur
  require_shift: true,
  void_reasons: ['Müşteri vazgeçti', 'Yanlış girildi', 'Ürün sorunlu'],
  kitchen_printer_id: null,
  receipt_printer_id: null,
  drawer_printer_id: null, // para çekmecesinin takılı olduğu yazıcı; boşsa çekmece açılmaz
  loyalty_percent: 0,
  meal_cards: ['Multinet', 'Pluxee', 'Edenred', 'Setcard', 'Metropol'],
  backup_dir2: '',
  fiscal_tracking: true,
  caller_device: '', // '' kapalı, 'cidshow' CIDShow arayan numara cihazı
  fiscal_device: '', // '' kapalı, 'token' Beko X30TR/300TR, 'deneme' fiş basmayan deneme cihazı
  fiscal_sections: {}, // KDV oranı -> yazarkasa kısım no; boşsa orana uyan ilk kısım
  invoice_limit: 1200000, // bu tutarı aşan satışa fiş değil fatura kesilir (2026 sınırı 12.000 TL)
  account_codes: { cash: '100.01', card: '108.01', meal: '108.02', online: '120.02', account: '120.01', points: '611.01', balance: '340.01', sale_1: '600.01', sale_10: '600.10', sale_20: '600.20', vat_1: '391.01', vat_10: '391.10', vat_20: '391.20' }, // yevmiye fişindeki hesaplar
  privacy_text: '',
  central_manage: false, // merkez personel, yetki, yazıcı ve ayar gönderebilir
  crm_central: true, // müşteri kartları firmanın bütün şubeleriyle ve merkezle ortaktır
  modules_off: [], // işletme sahibinin kapattığı modüller (public/moduller.js)
  kiosk_enabled: false,
  qr_ordering: false,
  web_ordering: false,
  web_schedule: false, schedule_lead_minutes: 30, // ileri saatli web siparişi; saatinden kaç dakika önce mutfağa düşsün
  counter_start: false, // satış al götür ekranından boş adisyonla başlar (tezgâh satışı)
  suggest_category_ids: [], // kiosk, web ve QR sepetinde “Yanına ister misiniz?” kategorileri
  display_menus: [], // [{ name, screen, days: [1..7], start, end, category_ids }] menü ekranında saate göre görünen kategoriler
  quick_pay: false, // adisyonda Nakit/Kart tek dokunuşla kapatır
  quick_notes: ['Az pişmiş', 'Çok pişmiş', 'Acısız', 'Acılı', 'Soğansız', 'Tuzsuz'], // ürün notunda dokunarak seçilir
  ask_guests: false, // masa açılırken kişi sayısı sorulur
  serve_tracking: false, // mutfak "hazır" dedikten sonra garson "teslim edildi" der
  display_enabled: false, // giriş istemeyen salon ekranları (/ekran/)
  online_reservations: false,
  receipt_survey: false, // hesap fişine değerlendirme karekodu basılır
  cancel_printer_id: null, // iptal fişi buraya da basılır
  auto_delivered_minutes: 0, // yoldaki paket bu süre sonunda teslim edildi sayılır
  scale_prefix: '27', // terazi barkodu: ön ek + 5 hane ürün + 5 hane gram + kontrol
  currencies: [], // [{ code: 'EUR', rate: 4500 }] 1 birimin kuruş karşılığı
  loyalty_tiers: [], // [{ name: 'Altın', min: 1000000, percent: 5 }] son 12 ay harcaması
  stamp_every: 0, stamp_category_id: null, // damga kartı: her N üründen sonra 1 ikram
};
export async function getSettings(c) {
  const { rows } = await c.query('select key, value from settings');
  return { ...DEFAULT_SETTINGS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
}

// who: authorize() sonucu; işlemi yapan ve varsa onaylayan kişi.
export const auditScope = new AsyncLocalStorage(); // denetim kaydı yazılan istek işlem günlüğüne ikinci kez yazılmaz (gunluk.js)
const counted = (v) => { const s = auditScope.getStore(); if (s) s.audits++; return v; };
export const audit = (c, who, action, orderId = null, detail = {}) => counted(c).query(
  `insert into audit_log(business_day, user_id, user_name, approver_id, approver_name, action, order_id, detail)
   values (${BUSINESS_DAY_SQL}, $1, $2, $3, $4, $5, $6, $7)`,
  [who.user.id, who.user.name, who.approver?.id, who.approver?.name, action, orderId, JSON.stringify(detail)]);
