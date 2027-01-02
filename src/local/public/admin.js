import { ALLERGENS, allergenNames } from '/marka/alerjen.js';
import { optionsToText, textToOptions } from '/marka/secenek.js';
import { readTable } from '/marka/tablo.js';
import { moduleOpen } from './moduller.js';
import { h, tl, plain, parseTl, needTl, toast, guard, formDialog, field, select, check, api, can, state, shrink } from './core.js';
import { editFiscal } from './fiscal.js';
import { editInvoicing, editCourier, editCaller, editQrMenu } from './invoices.js';
import { keyboardMode, setKeyboardMode } from './klavye.js';
import { editSuggest, editScreens } from './ekranayar.js';
import { campaignPanel, voucherPanel, printQrCodes, backupPanel } from './modules.js';

const text = (value = '', props = {}) => h('input', { value, autocomplete: 'off', required: true, ...props });
const edit = (label, onclick) => h('button', { 'aria-label': `${label} düzenle`, onclick }, 'Düzenle');
const head = (title, ...buttons) => h('div', { class: 'spread head' }, h('h2', {}, title), h('div', { class: 'row wrap' }, buttons));

const readOptions = (t, products) => textToOptions(t, (name) => { const p = products.find((x) => x.active && x.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr')); return p && { name: p.name, product_id: p.id }; });

function importMenu(ui) {
  const area = h('textarea', { rows: 8, placeholder: 'Kategori\tÜrün\tFiyat\tKDV\tAçıklama\nİçecekler\tAyran\t40\t10' });
  const file = h('input', { type: 'file', accept: '.xlsx,.csv,.txt,text/csv', onchange: guard(async () => { if (file.files[0]) area.value = await readTable(file.files[0]); }) });
  formDialog('Excel\'den menü yükle', [h('p', {}, 'Sütun sırası: Kategori, Ürün, Fiyat, KDV, Açıklama, Paket KDV. Excel\'de tabloyu seçip kopyalayın ve buraya yapıştırın. KDV boşsa %10 yazılır; paket KDV’si farklı değilse son sütunu boş bırakın.'), field('Tablo', area), field('ya da Excel (.xlsx) veya CSV dosyası', file),
    h('p', { class: 'muted' }, 'Aynı adlı ürünün fiyatı güncellenir. Tabloda olmayan ürünlere dokunulmaz.')], async () => {
    const r = await api('/menu/import', { text: area.value });
    formDialog('Yükleme özeti', [h('p', {}, `${r.added} yeni ürün, ${r.categories} yeni kategori, ${r.changed} değişen ürün, ${r.same} aynı kalan.`),
      r.prices.length ? h('div', { class: 'scroll', style: 'max-height:40vh;overflow:auto' }, h('table', {}, r.prices.map((p) => h('tr', {}, h('td', {}, p.name), h('td', { class: 'num' }, `${tl(p.from)} → ${tl(p.to)}`))))) : null],
    async () => { await api('/menu/import', { text: area.value, preview: false }); toast('Menü yüklendi'); ui.reload(); }, 'Yükle');
  }, 'Kontrol et');
}

// Toplu zam/indirim: önce liste gösterilir, sonra hemen ya da seçilen tarihte uygulanır.
function bulkPrices(categories, ui) {
  const kind = select([['percent', 'Yüzde (%)'], ['amount', 'Tutar (TL)']]); const way = select([['1', 'Zam'], ['-1', 'İndirim']]); const value = text('10', { inputmode: 'decimal' });
  const step = select([['100', '1 TL'], ['500', '5 TL'], ['1000', '10 TL'], ['50', '50 kuruş']], '500'); const boxes = categories.map((c) => [c.id, check(c.name, true)]);
  const all = h('button', { type: 'button', onclick: () => { const on = boxes.some(([, b]) => !b.value); boxes.forEach(([, b]) => { b.el.querySelector('input').checked = on; }); } }, 'Hepsini seç / kaldır');
  formDialog('Toplu fiyat değişikliği', [h('div', { class: 'columns two' }, field('Yön', way), field('Tür', kind), field('Miktar', value), field('Şuna yuvarla', step)), h('div', { class: 'spread' }, h('b', {}, 'Kategoriler'), all), h('div', { class: 'columns two' }, boxes.map(([, b]) => b.el))], async () => {
    const n = needTl(value, 'Miktar'); const body = { kind: kind.value, value: Number(way.value) * (kind.value === 'percent' ? n / 100 : n), step: Number(step.value), category_ids: boxes.filter(([, b]) => b.value).map(([id]) => id) };
    const { items } = await api('/price-plans/preview', body);
    const when = h('input', { type: 'datetime-local' });
    formDialog(`${items.length} ürünün fiyatı değişecek`, [h('div', { class: 'scroll', style: 'max-height:42vh;overflow:auto' }, h('table', {}, items.map((i) => h('tr', {}, h('td', {}, i.name), h('td', { class: 'num' }, i.from === i.to ? '' : `${tl(i.from)} → ${tl(i.to)}`, i.tfrom != null && i.tfrom !== i.tto ? h('div', { class: 'muted' }, `paket ${tl(i.tfrom)} → ${tl(i.tto)}`) : null))))),
      field('Ne zaman (boş = hemen)', when), h('p', { class: 'muted' }, 'Porsiyon ve ekstra farkları değişmez. Açık adisyondaki ürünler eski fiyatla kalır.')], async () => {
      const r = await api('/price-plans', { ...body, run_at: when.value ? new Date(when.value).toISOString() : null });
      toast(when.value ? `${r.count} ürün için plan kaydedildi` : `${r.count} fiyat değişti`, when.value ? null : ['Geri al', guard(async () => { await api(`/price-plans/${r.id}/undo`, {}); toast('Eski fiyatlara dönüldü'); ui.reload(); })]); ui.reload();
    }, 'Uygula');
  }, 'Listeyi gör');
}
function planPanel(plans, ui) {
  if (!plans.length) return null;
  const at = (d) => new Date(d).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }); const STATUS = { waiting: 'bekliyor', done: 'uygulandı', cancelled: 'iptal edildi', undone: 'geri alındı' };
  const act = (p, a, msg) => guard(async () => { const r = await api(`/price-plans/${p.id}/${a}`, {}); toast(r.skipped.length ? `${msg}. Sonradan değişen ${r.skipped.length} ürüne dokunulmadı.` : msg); ui.reload(); });
  return h('section', { class: 'panel scroll' }, head('Fiyat değişiklikleri'), h('table', {}, plans.map((p) => h('tr', {}, h('td', {}, `${p.title}, ${p.items.length} ürün`, h('div', { class: 'muted' }, `${at(p.run_at)}, ${STATUS[p.status]} (${p.user_name})`, p.skipped.length && p.status === 'done' ? `. Elle değiştiği için atlanan: ${p.skipped.join(', ')}` : '')),
    h('td', { class: 'num' }, p.status === 'waiting' ? h('button', { 'aria-label': `${p.title} planını iptal et`, onclick: act(p, 'cancel', 'Plan iptal edildi') }, 'İptal et') : p.status === 'done' ? h('button', { 'aria-label': `${p.title} geri al`, onclick: act(p, 'undo', 'Eski fiyatlara dönüldü') }, 'Geri al') : null)))));
}

export async function loadMenu() {
  const [menu, admin, campaigns, vouchers, plans] = await Promise.all([api('/menu'), state.user.is_owner ? api('/admin') : null, api('/campaigns'), api('/vouchers'), api('/price-plans')]);
  return { ...menu, campaigns, vouchers, plans, printers: admin?.printers ?? null };
}
export function renderMenu({ categories, products, printers, campaigns, vouchers, plans }, ui) {
  const editProduct = (p, inCategory) => {
    const name = text(p?.name, { maxlength: 80 });
    const price = text(p ? plain(p.price) : '', { inputmode: 'decimal' });
    const cat = select(categories.map((c) => [c.id, c.name]), p?.category_id ?? inCategory);
    const vat = select([...new Set([1, 10, 20, p?.vat_rate ?? 10])].map((v) => [String(v), `%${v}`]), String(p?.vat_rate ?? 10));
    const options = h('textarea', { rows: 3, placeholder: 'Porsiyon*: Tam, Bir buçuk +150 x1.5\nEkstra+: Acı sos, Kaşar +30' }, p ? optionsToText(p.options) : '');
    const nameEn = text(p?.name_en, { maxlength: 80, required: false }); const desc = text(p?.description, { maxlength: 300, required: false }); const descEn = text(p?.description_en, { maxlength: 300, required: false });
    const active = check('Satışta', p?.active ?? true); const barcode = text(p?.barcode ?? '', { maxlength: 30, required: false }); const unit = select([['adet', 'Adet / porsiyon'], ['kg', 'Tartılı (fiyat 1 kg için)']], p?.unit ?? 'adet');
    const channel = select([['all', 'Her yerde'], ['table', 'Yalnızca masada'], ['takeaway', 'Yalnızca paket ve al götür']], p?.channel ?? 'all'); const outside = text(p?.takeaway_price == null ? '' : plain(p.takeaway_price), { inputmode: 'decimal', required: false, placeholder: 'Boş = aynı fiyat' });
    const outsideVat = select([['', 'Aynı oran'], ...[...new Set([1, 10, 20, p?.takeaway_vat_rate ?? 10])].map((v) => [String(v), `%${v}`])], String(p?.takeaway_vat_rate ?? ''));
    const half = text(p?.half_price == null ? '' : plain(p.half_price), { inputmode: 'decimal', required: false, placeholder: 'Boş = yarım satılmaz' });
    const contents = h('textarea', { rows: 2, maxlength: 1000, placeholder: 'Örn. dana kıyma, soğan, maydanoz, pul biber' }, p?.contents ?? ''); const kcal = text(p?.kcal == null ? '' : String(p.kcal), { type: 'number', min: 0, max: 20000, required: false });
    const known = check('Alerjen bilgisi girildi', p?.allergens != null); const marks = ALLERGENS.map(([k, name]) => { const input = h('input', { type: 'checkbox', checked: !!p?.allergens?.includes(k), onchange: () => { if (input.checked) known.el.querySelector('input').checked = true; } }); return [k, input, h('label', { class: 'check' }, input, name)]; });
    const photo = h('input', { type: 'file', accept: 'image/*' }); const noPhoto = check('Fotoğrafı kaldır', false);
    formDialog(p ? 'Ürünü düzenle' : 'Yeni ürün', [field('Ad', name), field('Fiyat (KDV dahil, TL)', price), field('Kategori', cat), field('KDV', vat),
      h('details', {}, h('summary', {}, 'Barkod, tartı, satış kanalı'), h('div', { class: 'stack' }, field('Satış birimi', unit), field('Barkod (tartılı üründe terazideki ürün kodu)', barcode), field('Nerede satılır', channel), field('Paket ve al götür fiyatı (TL)', outside), field('Paket ve al götürde KDV (mali müşavirinize sorun)', outsideVat), field('Yarım porsiyon fiyatı (TL): satışta ½ ve 1½ tuşları çıkar', half))),
      h('details', { open: false }, h('summary', {}, `İçindekiler, alerjen, kalori${p?.allergens == null ? '' : `: ${allergenNames(p.allergens) || 'alerjen yok'}`}`), h('div', { class: 'stack' }, field('İçindekiler', contents), h('fieldset', {}, h('legend', {}, 'İçindeki alerjenler'), h('div', { class: 'alerjenler' }, marks.map(([, , el]) => el)), known.el), h('p', { class: 'muted' }, '“Girildi” işaretli ve hiçbiri seçili değilse menüde “bildirilen alerjen yok” yazar. İşaretli değilse müşteriye personele sorması söylenir.'), field('Kalori (porsiyon başına kcal)', kcal))),
      field('Porsiyon ve ekstralar', options), h('p', { class: 'muted' }, 'Her satır bir grup. Addan sonra * zorunlu, + birden çok seçim demek. Fiyat farkını +150, stoktan düşme katsayısını x1.5 gibi yazın. Menü yaparken adet belirtin ve ürünü @ ile seçin: “İçecek*: @Ayran, @Kola” ya da iki seçim için “Meze*+2: @Haydari, @Acılı ezme”.'),
      field('Açıklama (QR menüde görünür)', desc), field('İngilizce ad', nameEn), field('İngilizce açıklama', descEn),
      p?.image ? h('img', { src: `/api/public/images/${p.id}?v=${p.image}`, alt: '', style: 'width:120px;border-radius:8px' }) : null, field(p?.image ? 'Fotoğrafı değiştir' : 'Fotoğraf (QR menü ve kioskta görünür)', photo), p?.image ? noPhoto.el : null, active.el], async () => {
      const data = photo.files[0] ? await shrink(photo.files[0]) : p?.image && noPhoto.value ? null : undefined;
      const saved = await api(p ? `/products/${p.id}` : '/products', { name: name.value, price: needTl(price, 'Fiyat'), category_id: cat.value, vat_rate: Number(vat.value), active: active.value, options: readOptions(options.value, products), barcode: barcode.value, unit: unit.value, channel: channel.value, takeaway_price: outside.value.trim() ? needTl(outside, 'Paket fiyatı') : null, takeaway_vat_rate: outsideVat.value ? Number(outsideVat.value) : null, half_price: half.value.trim() ? needTl(half, 'Yarım porsiyon fiyatı') : null, contents: contents.value, kcal: kcal.value ? Number(kcal.value) : null, allergens: known.value ? marks.filter(([, el]) => el.checked).map(([k]) => k) : null, name_en: nameEn.value, description: desc.value, description_en: descEn.value }, p ? 'PUT' : 'POST');
      if (data !== undefined) await api(`/products/${saved.id}/image`, { data }, 'PUT');
      ui.reload();
    });
  };
  const editCategory = (c) => {
    const name = text(c?.name, { maxlength: 60 });
    const nameEn = text(c?.name_en, { maxlength: 60, required: false });
    const printer = printers && select([['', 'Genel mutfak yazıcısı'], ...printers.map((p) => [p.id, p.name])], c?.printer_id ?? '');
    const course = select([1, 2, 3, 4, 5].map((n) => [String(n), n === 1 ? '1 (hemen)' : String(n)]), String(c?.course ?? 1));
    formDialog(c ? 'Kategoriyi düzenle' : 'Yeni kategori', [field('Ad', name), field('İngilizce ad (QR menü)', nameEn), printer ? field('Sipariş fişi', printer) : null, field('Servis sırası (sonraki servisler “Marş ver” ile hazırlanır)', course)], async () => {
      await api(c ? `/categories/${c.id}` : '/categories', { name: name.value, name_en: nameEn.value, printer_id: printer ? printer.value : c?.printer_id, course: Number(course.value) }, c ? 'PUT' : 'POST');
      ui.reload();
    });
  };
  return [
    h('div', { class: 'spread head' }, h('h1', {}, 'Menü'), h('div', { class: 'row wrap' }, h('a', { class: 'button', href: '/api/menu/export', download: true }, 'Excel\'e aktar'), h('button', { onclick: () => importMenu(ui) }, 'Excel\'den yükle'), h('button', { disabled: !products.length, onclick: () => bulkPrices(categories, ui) }, 'Toplu fiyat'), h('button', { onclick: () => editCategory() }, 'Kategori ekle'),
      h('button', { class: 'primary', disabled: !categories.length, onclick: () => editProduct() }, 'Ürün ekle'))),
    ...[planPanel(plans, ui)].filter(Boolean),
    categories.length > 3 ? h('div', { class: 'cats menu-git' }, categories.map((c, n) => h('button', { class: `renk-${(n % 7) + 1}`, onclick: () => document.getElementById(`kat-${c.id}`).scrollIntoView({ behavior: 'smooth' }) }, c.name))) : '',
    // Ürünler satış ekranındaki renk ve sırayla durur; dokununca düzenlenir.
    ...categories.map((c, n) => h('section', { class: `panel menu-kat renk-${(n % 7) + 1}`, id: `kat-${c.id}` }, head(c.name, edit(c.name, () => editCategory(c))), h('div', { class: 'urunler' },
      products.filter((p) => p.category_id === c.id).map((p) => h('button', { class: p.active && !p.sold_out ? '' : 'pasif', 'aria-label': `${p.name} düzenle`, onclick: () => editProduct(p) }, h('b', {}, p.name),
        h('small', {}, [!p.active && 'Satışta değil', p.sold_out && 'Tükendi', p.options.map((g) => g.name).join(', '), p.takeaway_price != null && `paket ${tl(p.takeaway_price)}`].filter(Boolean).join(' · ')), h('span', { class: 'num' }, `${tl(p.price)}${p.unit === 'kg' ? ' / kg' : ''}`))),
      h('button', { class: 'yeni-urun', 'aria-label': `${c.name}: ürün ekle`, onclick: () => editProduct(null, c.id) }, '+ Ürün')))),
    campaignPanel(campaigns, categories, ui, products), voucherPanel(vouchers, ui),
  ];
}

export async function loadSettings() {
  const [tables, admin, system, devices] = await Promise.all([can('tables') ? api('/tables') : null, state.user.is_owner ? api('/admin') : null, state.user.is_owner ? api('/system') : null, state.user.is_owner ? api('/devices') : null]);
  // Masadaki tutarlar bu ekranı ilgilendirmez; her satışta yeniden çizilmesin.
  return { tables: tables?.tables.map(({ id, area, name }) => ({ id, area, name })), admin, system, devices };
}
// Ayarlar sekmeleri; her panel başlığına göre bir sekmeye düşer.
// Restoranın kendi müşterisine gösterdiği metin; veri sorumlusu restorandır.
const privacySample = (name) => `Veri sorumlusu: [ticari unvan] (${name}), [adres], [e-posta veya telefon]

İşlenen veriler: Ad, telefon, teslimat adresi, sipariş ve notu, rezervasyon bilgisi. Puan, kart veya veresiye kullanırsanız hesap hareketleriniz.

Amaç ve hukuki sebep: Siparişi hazırlamak, ulaştırmak ve rezervasyonu tutmak (KVKK 5/2-c); fiş, fatura ve hesap kaydı (5/2-ç); şikâyet ve alacak takibi (5/2-e ve f).

Toplama yöntemi: Web menüsü, telefon, yemek platformu veya restoranda sözlü olarak.

Aktarım: Siparişi taşıyan kurye, siparişi verdiğiniz yemek platformu, yazılım ve sunucu hizmeti sağlayıcısı; istendiğinde yetkili kurumlar. Reklam amacıyla paylaşılmaz.

Saklama: Müşteri kaydı siz silinmesini isteyene veya [süre, örneğin 2 yıl] işlem yapılmayana kadar; fatura kayıtları kanundaki süre boyunca.

Haklarınız: KVKK 11. madde kapsamında bilgi alma, düzeltme, silme, aktarılanları öğrenme, itiraz ve zararın giderilmesini isteme hakkınız vardır. Yukarıdaki adrese başvurabilirsiniz; en geç 30 gün içinde yanıt verilir.`;
const TAB_OF = { 'Personel': 'people', 'Roller ve yetkiler': 'people', 'Masalar': 'layout', 'Garson tableti ve telefonu': 'layout', 'Fiş yazıcıları': 'printers', 'Yazarkasa': 'cashset', 'e-Fatura ve e-Arşiv': 'cashset', 'Sadakat': 'loyalty', 'Kurye firması': 'delset', 'Arayan numara': 'delset', 'QR, web ve kiosk': 'online', 'Kiosk ve öneri': 'online', 'QR Menü sitesi': 'online' };
export function renderSettings({ tables, admin, system, devices }, ui, tab, title) {
  const save = async (path, body, method) => { await api(path, body, method); ui.reload(); };
  const out = [];

  if (admin) {
    const { users, roles, printers, settings: s, permissions } = admin;
    const editUser = (u) => {
      const name = text(u?.name, { maxlength: 60 });
      const role = select(roles.map((r) => [r.id, r.name]), u?.role_id ?? roles.find((r) => !r.is_owner)?.id);
      const pin = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'new-password', maxlength: 8, required: !u, placeholder: u ? 'Değişmeyecekse boş bırakın' : '' });
      const active = check('Çalışıyor', u?.active ?? true);
      const courier = check('Kurye olarak paket taşır', u?.is_courier ?? false);
      formDialog(u ? 'Personeli düzenle' : 'Yeni personel', [field('Ad', name), field('Rol', role), field('PIN (4-8 rakam)', pin), courier.el, active.el],
        () => save(u ? `/users/${u.id}` : '/users', { name: name.value, role_id: role.value, pin: pin.value || undefined, active: active.value, is_courier: courier.value }, u ? 'PUT' : 'POST'));
    };
    const editRole = (r) => {
      const name = text(r?.name, { maxlength: 40 });
      const limit = text(String(r?.discount_limit ?? 0), { type: 'number', min: 0, max: 100 });
      const levels = Object.entries(permissions).map(([key, p]) => [key, p, select([['allow', 'Yapabilir'], ...(p.approvable ? [['approve', 'Onayla yapar']] : []), ['deny', 'Yapamaz']], r?.permissions[key] ?? 'deny')]);
      formDialog(r ? 'Rolü düzenle' : 'Yeni rol', [field('Rol adı', name),
        h('div', { class: 'perms' }, levels.map(([, p, el]) => h('label', {}, h('span', {}, p.label), el))), field('Onaysız yapabileceği en yüksek indirim (%)', limit)],
      () => save(r ? `/roles/${r.id}` : '/roles', { name: name.value, discount_limit: Number(limit.value), permissions: Object.fromEntries(levels.map(([k, , el]) => [k, el.value])) }, r ? 'PUT' : 'POST'));
    };
    const editPrinter = (p) => {
      const name = text(p?.name, { maxlength: 40, placeholder: 'Mutfak' });
      const host = text(p?.host, { placeholder: '192.168.1.50' });
      const port = text(String(p?.port ?? 9100), { type: 'number', min: 1, max: 65535 });
      const width = select([['42', '80 mm (42 karakter)'], ['48', '80 mm (48 karakter)'], ['32', '58 mm (32 karakter)']], String(p?.width ?? 42));
      const active = check('Kullanımda', p?.active ?? true); const each = check('Her ürünü ayrı bas (etiket yazıcısı)', p?.per_item ?? false);
      formDialog(p ? 'Yazıcıyı düzenle' : 'Yeni yazıcı', [field('Ad', name), field('IP adresi', host), field('Port', port), field('Kağıt', width), each.el, active.el],
        () => save(p ? `/printers/${p.id}` : '/printers', { name: name.value, host: host.value, port: Number(port.value), width: Number(width.value), active: active.value, per_item: each.value }, p ? 'PUT' : 'POST'));
    };
    const editGeneral = () => {
      const name = text(s.restaurant_name, { maxlength: 80 });
      const footer = h('input', { value: s.receipt_footer, maxlength: 120 });
      const lock = text(String(s.auto_lock_minutes), { type: 'number', min: 0, max: 240 });
      const reasons = h('textarea', { rows: 4 }, s.void_reasons.join('\n'));
      const none = ['', 'Yok'];
      const kitchen = select([none, ...printers.map((p) => [p.id, p.name])], s.kitchen_printer_id ?? '');
      const receipt = select([['', 'Bilgisayarın kendi yazıcısı'], ...printers.map((p) => [p.id, p.name])], s.receipt_printer_id ?? '');
      const drawer = select([['', 'Çekmece yok'], ...printers.map((p) => [p.id, p.name])], s.drawer_printer_id ?? '');
      const meals = h('textarea', { rows: 3 }, s.meal_cards.join('\n'));
      const fiscal = check('Yazarkasa fişi kesilmeyen adisyonları göster', s.fiscal_tracking); const privacy = h('textarea', { rows: 6, maxlength: 5000 }, s.privacy_text); const sample = h('button', { type: 'button', onclick: () => { if (!privacy.value.trim() || confirm('Yazdığınız metnin yerine hazır metin konsun mu?')) privacy.value = privacySample(name.value); } }, 'Hazır metni koy');
      const dir2 = text(s.backup_dir2, { maxlength: 200, required: false, placeholder: 'D:\\Yedek' });
      const shift = check('Kasa açılmadan ödeme alınmasın', s.require_shift); const office = check('Arka ofise girerken yetkili PIN’i sorulsun', s.office_lock); const remote = check('Merkez; personel, yetki, yazıcı, veresiye sınırı ve ayar gönderebilsin', s.central_manage); const crm = check('Müşteri kartları merkezle ve diğer şubelerle ortak olsun', s.crm_central);
      formDialog('Genel ayarlar', [field('Restoran adı', name), field('Fiş alt yazısı', footer), field('Otomatik kilit (dakika, 0 = kapalı)', lock),
        field('İptal sebepleri (her satıra bir tane)', reasons), field('Genel mutfak yazıcısı', kitchen), field('Hesap fişi yazıcısı', receipt), field('Para çekmecesi hangi yazıcıya bağlı', drawer), field('Yemek kartları (her satıra bir tane)', meals), field('İkinci yedek klasörü (USB disk veya başka bilgisayar)', dir2), office.el, shift.el, fiscal.el, remote.el, crm.el, field('KVKK aydınlatma metni (web siparişinde gösterilir)', privacy), h('div', {}, sample), h('p', { class: 'muted' }, 'Hazır metinde köşeli parantezli yerleri doldurun. Yayınlamadan önce avukata okutun.')], async () => {
        const blank = /\[[^\]]+\]/.exec(privacy.value); if (blank) throw new Error(`KVKK metninde doldurulmamış yer var: ${blank[0]}`);
        state.settings = await api('/settings', { restaurant_name: name.value, receipt_footer: footer.value, auto_lock_minutes: Number(lock.value), require_shift: shift.value, office_lock: office.value,
          void_reasons: reasons.value.split('\n').map((x) => x.trim()).filter(Boolean), kitchen_printer_id: kitchen.value || null, receipt_printer_id: receipt.value || null, drawer_printer_id: drawer.value || null,
          backup_dir2: dir2.value, fiscal_tracking: fiscal.value, privacy_text: privacy.value, meal_cards: meals.value.split('\n').map((x) => x.trim()).filter(Boolean), central_manage: remote.value, crm_central: crm.value }, 'PUT');
        ui.reload();
      });
    };
    const put = async (body) => { state.settings = await api('/settings', body, 'PUT'); ui.reload(); };
    const editOnline = () => {
      const qr = check('Masadaki QR koddan sipariş alınsın', s.qr_ordering); const web = check('Web menüden al götür ve paket siparişi alınsın', s.web_ordering); const later = check('Web siparişinde müşteri ileri saat seçebilsin (bugün ve yarın)', s.web_schedule); const lead = text(String(s.schedule_lead_minutes), { type: 'number', min: 5, max: 240 }); const kiosk = check('Kiosk ekranı açık (/kiosk/)', s.kiosk_enabled); const rez = moduleOpen(s, 'reservations') && check('Web menüden rezervasyon talebi alınsın', s.online_reservations);
      formDialog('QR, web ve kiosk ayarları', [qr.el, web.el, later.el, field('İleri saatli sipariş kaç dakika önce mutfağa düşsün', lead), kiosk.el, rez && rez.el], () => put({ qr_ordering: qr.value, web_ordering: web.value, web_schedule: later.value, schedule_lead_minutes: Number(lead.value), kiosk_enabled: kiosk.value, ...(rez && { online_reservations: rez.value }) }));
    };
    const onlineText = [[s.qr_ordering, 'masadan QR sipariş'], [s.web_ordering, 'web sipariş'], [s.kiosk_enabled, 'kiosk'], [s.online_reservations, 'web rezervasyon']].filter(([on]) => on).map(([, t]) => t).join(', ');
    const editService = () => {
      const guests = check('Masa açılırken kişi sayısı sor', s.ask_guests); const counter = check('Tezgâh satışı: giriş yapınca ve Al Götür’e dokununca boş adisyon açılsın', s.counter_start); const quick = check('Tek dokunuşla ödeme (Nakit ve Kart adisyonda durur, hesap hemen kapanır)', s.quick_pay); const serve = check('Hazır ürünü garsona bildir', s.serve_tracking); const display = check('Salon ekranları açık (/ekran/)', s.display_enabled); const survey = check('Hesap fişine değerlendirme karekodu bas', s.receipt_survey);
      const notes = h('textarea', { rows: 4 }, (s.quick_notes ?? []).join('\n')); const cancel = select([['', 'Basılmasın'], ...printers.map((p) => [p.id, p.name])], s.cancel_printer_id ?? ''); const auto = text(String(s.auto_delivered_minutes), { type: 'number', min: 0, max: 600 }); const scale = text(s.scale_prefix, { maxlength: 2, pattern: '2[0-9]' });
      const exempt = check('KDV istisnalı (diplomatik) satış yapılsın', s.exempt_sales);
      const meal = text(plain(s.staff_meal), { inputmode: 'decimal' });
      const money = h('textarea', { rows: 3, placeholder: 'EUR 50\nUSD 43,20' }, s.currencies.map((c) => `${c.code} ${plain(c.rate)}`).join('\n'));
      formDialog('Servis ayarları', [quick.el, counter.el, guests.el, serve.el, display.el, survey.el, exempt.el, h('p', { class: 'muted' }, 'İstisnanın hangi belge ve tutarla geçerli olduğunu mali müşavirinize sorun.'), field('Hazır ürün notları (her satıra bir tane)', notes), field('İptal fişi ayrıca buraya basılsın', cancel), field('Yoldaki paket kaç dakika sonra teslim edilmiş sayılsın (0 = kapalı)', auto), field('Terazi barkodunun ilk iki hanesi', scale), field('Personelin günlük yemek hakkı (TL, 0 = kapalı)', meal), field('Döviz kurları (her satıra: kod ve TL karşılığı)', money)], async () => {
        await put({ counter_start: counter.value, ask_guests: guests.value, quick_pay: quick.value, quick_notes: notes.value.split('\n').map((x) => x.trim()).filter(Boolean), serve_tracking: serve.value, display_enabled: display.value, receipt_survey: survey.value, cancel_printer_id: cancel.value || null, auto_delivered_minutes: Number(auto.value), scale_prefix: scale.value, exempt_sales: exempt.value, staff_meal: needTl(meal, 'Yemek hakkı'),
          currencies: money.value.split('\n').map((x) => x.trim()).filter(Boolean).map((x) => { const [code, rate] = x.split(/\s+/); const k = parseTl(rate ?? ''); if (!k) throw new Error(`Kur anlaşılamadı: ${x}`); return { code: code.toUpperCase(), rate: k }; }) });
      });
    };
    const editLoyalty = guard(async () => {
      const { categories } = await api('/menu'); const pct = text(String(s.loyalty_percent), { type: 'number', min: 0, max: 50 });
      const tiers = h('textarea', { rows: 3, placeholder: 'Gümüş 10000 3\nAltın 50000 5' }, s.loyalty_tiers.map((t) => `${t.name} ${plain(t.min).replace(',00', '')} ${t.percent}`).join('\n'));
      const every = text(String(s.stamp_every), { type: 'number', min: 0, max: 100 }); const cat = select([['', 'Seçin'], ...categories.map((c) => [c.id, c.name])], s.stamp_category_id ?? '');
      formDialog('Sadakat', [field('Kazandırılan puan (%, 0 = kapalı)', pct), field('Seviyeler (her satıra: ad, yıllık harcama TL, puan %)', tiers), field('Damga kartı: kaç üründe bir ikram (0 = kapalı)', every), field('Damga hangi kategoride', cat)], async () => {
        if (Number(every.value) && !cat.value) throw new Error('Damga için kategori seçin');
        await put({ loyalty_percent: Number(pct.value), stamp_every: Number(every.value), stamp_category_id: cat.value || null, loyalty_tiers: tiers.value.split('\n').map((x) => x.trim()).filter(Boolean).map((x) => { const m = /^(.+?)\s+([\d.,]+)\s+(\d+)$/.exec(x); const min = m && parseTl(m[2]); if (!m || min === null) throw new Error(`Seviye anlaşılamadı: ${x}`); return { name: m[1], min, percent: Number(m[3]) }; }) });
      });
    });
    const support = guard(async () => { const list = await api('/support'); const body = h('textarea', { rows: 5, required: true, maxlength: 2000 });
      formDialog('Destek', [field('Sorununuzu yazın', body), list.length ? h('div', { class: 'stack' }, h('b', {}, 'Önceki talepler'), list.slice(0, 5).map((x) => h('p', { class: 'muted' }, `${x.body.slice(0, 120)}${x.sent ? '' : ' (internet gelince gönderilecek)'}`))) : null], async () => { await api('/support', { body: body.value }); toast('Talebiniz kaydedildi. Yanıt Mesajlar düğmesine gelir.'); }, 'Gönder'); });
    const printerName = (id, empty) => printers.find((p) => p.id === id)?.name ?? empty;
    const count = (r, level) => Object.values(r.permissions).filter((v) => v === level).length;
    out.push(
      h('section', { class: 'panel' }, head('Genel', edit('Genel ayarlar', editGeneral)), h('p', {}, s.restaurant_name),
        h('p', { class: 'muted' }, `Otomatik kilit: ${s.auto_lock_minutes ? `${s.auto_lock_minutes} dakika` : 'kapalı'}. Mutfak yazıcısı: ${printerName(s.kitchen_printer_id, 'yok')}. Hesap fişi: ${printerName(s.receipt_printer_id, 'bilgisayarın kendi yazıcısı')}.`)),
      h('section', { class: 'panel' }, head('Servis', h('a', { class: 'button', href: '/ekran/', target: '_blank' }, 'Salon ekranları'), edit('Servis ayarları', editService)), h('p', { class: 'muted' }, 'Kişi sayısı, garson bildirimi, salon ekranları, döviz, terazi barkodu, iptal fişi, personel yemeği.')),
      h('section', { class: 'panel' }, head('Menü ekranı takvimi', edit('Menü ekranı takvimi', editScreens(s, put))), h('p', { class: 'muted' }, s.display_menus.length ? `${s.display_menus.length} kayıt: ${s.display_menus.map((m) => `${m.name} ${m.start}-${m.end}`).join(', ')}.` : 'Salondaki ekran her saat bütün menüyü gösterir.')),
      h('section', { class: 'panel' }, head('Sadakat', edit('Sadakat ayarları', editLoyalty)), h('p', { class: 'muted' }, 'Puan, müşteri seviyeleri ve damga kartı.')),
      h('section', { class: 'panel' }, head('Destek', h('button', { onclick: support }, 'Destek iste')), h('p', { class: 'muted' }, 'Mesajınız satıcınıza gider.')),
      h('section', { class: 'panel' }, head('Yazarkasa', edit('Yazarkasa ayarları', guard(() => editFiscal(ui)))), h('p', { class: 'muted' }, { token: 'Beko X30TR / 300TR: nakit, kart ve yemek kartı ödemeleri cihaza gider.', deneme: 'Deneme cihazı açık: gerçek fiş basılmaz.' }[s.fiscal_device] ?? 'Bağlı cihaz yok. Fiş numarası Kasa ekranından elle yazılır.')),
      h('section', { class: 'panel' }, head('e-Fatura ve e-Arşiv', edit('e-Fatura ayarları', guard(() => editInvoicing(ui)))), h('p', { class: 'muted' }, 'Nilvera üzerinden, Kasa ekranındaki “Fatura kes” düğmesiyle kesilir.')),
      h('section', { class: 'panel' }, head('Kurye firması', edit('Kurye firması ayarları', guard(() => editCourier(ui)))), h('p', { class: 'muted' }, 'Kendi kuryeniz yoksa Paket ekranından Vigo kuryesi çağırılır.')),
      h('section', { class: 'panel' }, head('QR, web ve kiosk', edit('QR, web ve kiosk ayarları', editOnline)), h('p', { class: 'muted' }, onlineText ? `Açık: ${onlineText}.` : 'Hepsi kapalı.')),
      h('section', { class: 'panel' }, head('Kiosk ve öneri', edit('Kiosk ve öneri', editSuggest(s, put))), h('p', { class: 'muted' }, `“Yanına ister misiniz?” ${s.suggest_category_ids.length ? `${s.suggest_category_ids.length} kategoriden önerir` : 'kapalı'}. Kiosk bekleme videosu da buradan yüklenir.`)),
      h('section', { class: 'panel' }, head('QR Menü sitesi', edit('QR Menü sitesi ayarları', guard(() => editQrMenu(ui)))), h('p', { class: 'muted' }, 'qrmenu.cevikpos.com: menü oraya gider, masadan verilen siparişler ve garson çağrıları kasaya gelir.')),
      h('section', { class: 'panel' }, head('Arayan numara', edit('Arayan numara ayarları', guard(() => editCaller(ui)))), h('p', { class: 'muted' }, s.caller_device ? 'CIDShow cihazı: telefon çalınca arayan müşteri ekrana gelir.' : 'Bağlı cihaz yok.')),
      h('section', { class: 'panel scroll' }, head('Personel', h('button', { class: 'primary', onclick: () => editUser() }, 'Personel ekle')), h('table', {}, users.map((u) => h('tr', {},
        h('td', {}, u.name, u.active ? null : h('span', { class: 'muted' }, ' (ayrıldı)')), h('td', {}, roles.find((r) => r.id === u.role_id)?.name), h('td', { class: 'num' }, edit(u.name, () => editUser(u))))))),
      h('section', { class: 'panel scroll' }, head('Roller ve yetkiler', h('button', { onclick: () => editRole() }, 'Rol ekle')), h('table', {}, roles.map((r) => h('tr', {},
        h('td', {}, r.name), h('td', { class: 'muted' }, r.is_owner ? 'Her şeyi yapabilir' : `${count(r, 'allow')} işlem serbest, ${count(r, 'approve')} işlem onaylı`),
        h('td', { class: 'num' }, r.is_owner ? null : edit(r.name, () => editRole(r))))))),
      h('section', { class: 'panel scroll' }, head('Fiş yazıcıları', h('button', { onclick: () => editPrinter() }, 'Yazıcı ekle')), printers.length ? h('table', {}, printers.map((p) => h('tr', {},
        h('td', {}, p.name, p.active ? null : h('span', { class: 'muted' }, ' (kapalı)')), h('td', { class: 'muted' }, `${p.host}:${p.port}`),
        h('td', { class: 'num' }, h('button', { onclick: guard(async () => { await api(`/printers/${p.id}/test`, {}); toast('Deneme fişi gönderildi'); }) }, 'Dene'), ' ', edit(p.name, () => editPrinter(p))))))
        : h('p', { class: 'muted' }, 'Ağa bağlı (ethernet veya wifi) fiş yazıcılarını buradan ekleyin.')));
  }

  {
    const mode = select([['auto', 'Otomatik: dokununca açılır'], ['on', 'Her zaman açık'], ['off', 'Kapalı']], keyboardMode());
    mode.addEventListener('change', () => { setKeyboardMode(mode.value); toast('Bu cihaz için kaydedildi'); });
    if (admin) out.push(h('section', { class: 'panel' }, head('Ekran klavyesi'), field('Bu cihazda', mode), h('p', { class: 'muted' }, 'Klavyesi olmayan dokunmatik kasada yazı ve rakam girmek için.')));
  }
  if (tables) {
    const addTables = () => {
      const area = text(tables[0]?.area ?? 'Salon', { maxlength: 40 });
      const count = text('5', { type: 'number', min: 1, max: 100 });
      formDialog('Masa ekle', [field('Bölüm (Salon, Bahçe, Teras...)', area), field('Kaç masa', count)], () => save('/dining-tables', { area: area.value, count: Number(count.value) }), 'Ekle');
    };
    const editTable = (t) => {
      const area = text(t.area, { maxlength: 40 }); const name = text(t.name, { maxlength: 20 }); const active = check('Kullanımda', true);
      formDialog('Masayı düzenle', [field('Bölüm', area), field('Masa adı', name), active.el], () => save(`/dining-tables/${t.id}`, { area: area.value, name: name.value, active: active.value }, 'PUT'));
    };
    const areas = tables.reduce((m, t) => m.set(t.area, [...(m.get(t.area) ?? []), t]), new Map());
    out.push(h('section', { class: 'panel' }, head('Masalar', admin ? h('button', { onclick: printQrCodes }, 'QR kodları yazdır') : null, h('button', { onclick: addTables }, 'Masa ekle')), [...areas].map(([a, list]) => [h('p', { class: 'muted' }, a),
      h('div', { class: 'row wrap' }, list.map((t) => h('button', { 'aria-label': `${a} ${t.name} düzenle`, onclick: () => editTable(t) }, t.name)))])));
  }
  if (devices) {
    const showQr = (d) => { const box = h('div', { style: 'width:240px;margin:auto' }); box.innerHTML = d.svg; formDialog('Tableti bağla', [h('p', {}, 'Tablet veya telefon aynı wifi ağında olmalı. Kamerayla okutun.'), box, h('p', {}, d.url)], async () => {}, 'Tamam'); };
    out.push(h('section', { class: 'panel' }, head('Garson tableti ve telefonu'), devices.lan ? [h('p', { class: 'muted' }, 'Aynı wifi ağındaki cihazda bu adresi açın. Birden çok adres varsa çalışanı kullanın.'),
      h('div', { class: 'row wrap' }, devices.addresses.map((d) => h('button', { onclick: () => showQr(d) }, d.url)))] : h('p', { class: 'muted' }, 'Bu kurulum yalnızca kasa bilgisayarında açılıyor. Tablet kullanmak için kurulumu yeniden çalıştırıp ağ seçeneğini işaretleyin.')));
  }
  const list = tab === 'backup' ? [system ? backupPanel(system, ui) : null] : out.filter((el) => (TAB_OF[el.querySelector('h2').textContent] ?? 'general') === tab);
  return [h('h1', { class: 'head' }, title), ...list.flat().filter(Boolean)];
}
