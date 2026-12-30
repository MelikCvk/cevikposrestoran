import { h, tl, plain, parseTl, needTl, toast, guard, formDialog, field, select, check, api, can, state } from './core.js';
import { editFiscal } from './fiscal.js';
import { editInvoicing, editCourier, editCaller } from './invoices.js';
import { campaignPanel, printQrCodes, backupPanel } from './modules.js';

const text = (value = '', props = {}) => h('input', { value, autocomplete: 'off', required: true, ...props });
const edit = (label, onclick) => h('button', { 'aria-label': `${label} düzenle`, onclick }, 'Düzenle');
const head = (title, ...buttons) => h('div', { class: 'spread head' }, h('h2', {}, title), h('div', { class: 'row wrap' }, buttons));

// Seçenekler satır satır yazılır: "Porsiyon*: Tam, Bir buçuk +150" (* zorunlu, + birden çok seçim)
const optionsToText = (groups) => groups.map((g) => `${g.name}${g.required ? '*' : ''}${g.multi ? '+' : ''}: ${g.choices.map((c) => c.name + (c.price ? ` +${plain(c.price).replace(',00', '').replace(',', '.')}` : '') + (c.factor ? ` x${c.factor}` : '')).join(', ')}`).join('\n');
function textToOptions(t) {
  return t.split('\n').map((l) => l.trim()).filter(Boolean).map((line) => {
    const m = /^([^:*+]+?)\s*([*+]*)\s*:\s*(.+)$/.exec(line);
    if (!m) throw new Error(`Seçenek satırı anlaşılamadı: ${line}`);
    return { name: m[1], required: m[2].includes('*'), multi: m[2].includes('+'), choices: m[3].split(',').map((c) => {
      const [, name, price, factor] = /^(.*?)(?:\s*\+\s*([\d.]+))?(?:\s+x([\d.]+))?$/.exec(c.trim());
      const kurus = price ? parseTl(price) : 0;
      if (!name || kurus === null) throw new Error(`Seçenek anlaşılamadı: ${c}`);
      return { name, price: kurus, ...(factor && { factor: Number(factor) }) };
    }) };
  });
}

// Fotoğraf tarayıcıda küçültülür; menü telefonda hızlı açılır.
async function shrink(file) {
  const img = await createImageBitmap(file).catch(() => { throw new Error('Fotoğraf açılamadı. JPG veya PNG seçin.'); });
  for (const [side, quality] of [[640, 0.8], [520, 0.7], [400, 0.65], [320, 0.5]]) {
    const k = Math.min(1, side / Math.max(img.width, img.height));
    const c = h('canvas', { width: Math.max(1, Math.round(img.width * k)), height: Math.max(1, Math.round(img.height * k)) });
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    const data = c.toDataURL('image/jpeg', quality).split(',')[1];
    if (data.length < 90_000) return data;
  }
  throw new Error('Fotoğraf çok büyük');
}
// Türkçe Excel CSV'yi çoğu zaman windows-1254 olarak kaydeder.
const readText = async (file) => { const b = await file.arrayBuffer(); try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1254').decode(b); } };
function importMenu(ui) {
  const area = h('textarea', { rows: 8, placeholder: 'Kategori\tÜrün\tFiyat\tKDV\tAçıklama\nİçecekler\tAyran\t40\t10' });
  const file = h('input', { type: 'file', accept: '.csv,.txt,text/csv', onchange: guard(async () => { if (file.files[0]) area.value = await readText(file.files[0]); }) });
  formDialog('Excel\'den menü yükle', [h('p', {}, 'Sütun sırası: Kategori, Ürün, Fiyat, KDV, Açıklama. Excel\'de tabloyu seçip kopyalayın ve buraya yapıştırın. KDV boşsa %10 yazılır.'), field('Tablo', area), field('ya da CSV dosyası', file),
    h('p', { class: 'muted' }, 'Aynı adlı ürünün fiyatı güncellenir. Tabloda olmayan ürünlere dokunulmaz.')], async () => {
    const r = await api('/menu/import', { text: area.value });
    formDialog('Yükleme özeti', [h('p', {}, `${r.added} yeni ürün, ${r.categories} yeni kategori, ${r.changed} değişen ürün, ${r.same} aynı kalan.`),
      r.prices.length ? h('div', { class: 'scroll', style: 'max-height:40vh;overflow:auto' }, h('table', {}, r.prices.map((p) => h('tr', {}, h('td', {}, p.name), h('td', { class: 'num' }, `${tl(p.from)} → ${tl(p.to)}`))))) : null],
    async () => { await api('/menu/import', { text: area.value, preview: false }); toast('Menü yüklendi'); ui.reload(); }, 'Yükle');
  }, 'Kontrol et');
}

export async function loadMenu() {
  const [menu, admin, campaigns] = await Promise.all([api('/menu'), state.user.is_owner ? api('/admin') : null, api('/campaigns')]);
  return { ...menu, campaigns, printers: admin?.printers ?? null };
}
export function renderMenu({ categories, products, printers, campaigns }, ui) {
  const editProduct = (p) => {
    const name = text(p?.name, { maxlength: 80 });
    const price = text(p ? plain(p.price) : '', { inputmode: 'decimal' });
    const cat = select(categories.map((c) => [c.id, c.name]), p?.category_id);
    const vat = select([...new Set([1, 10, 20, p?.vat_rate ?? 10])].map((v) => [String(v), `%${v}`]), String(p?.vat_rate ?? 10));
    const options = h('textarea', { rows: 3, placeholder: 'Porsiyon*: Tam, Bir buçuk +150 x1.5\nEkstra+: Acı sos, Kaşar +30' }, p ? optionsToText(p.options) : '');
    const nameEn = text(p?.name_en, { maxlength: 80, required: false }); const desc = text(p?.description, { maxlength: 300, required: false }); const descEn = text(p?.description_en, { maxlength: 300, required: false });
    const active = check('Satışta', p?.active ?? true);
    const photo = h('input', { type: 'file', accept: 'image/*' }); const noPhoto = check('Fotoğrafı kaldır', false);
    formDialog(p ? 'Ürünü düzenle' : 'Yeni ürün', [field('Ad', name), field('Fiyat (KDV dahil, TL)', price), field('Kategori', cat), field('KDV', vat),
      field('Porsiyon ve ekstralar', options), h('p', { class: 'muted' }, 'Her satır bir grup. Addan sonra * zorunlu, + birden çok seçim demek. Fiyat farkını +150, stoktan düşme katsayısını x1.5 gibi yazın.'),
      field('Açıklama ve alerjenler (QR menüde görünür)', desc), field('İngilizce ad', nameEn), field('İngilizce açıklama', descEn),
      p?.image ? h('img', { src: `/api/public/images/${p.id}?v=${p.image}`, alt: '', style: 'width:120px;border-radius:8px' }) : null, field(p?.image ? 'Fotoğrafı değiştir' : 'Fotoğraf (QR menü ve kioskta görünür)', photo), p?.image ? noPhoto.el : null, active.el], async () => {
      const data = photo.files[0] ? await shrink(photo.files[0]) : p?.image && noPhoto.value ? null : undefined;
      const saved = await api(p ? `/products/${p.id}` : '/products', { name: name.value, price: needTl(price, 'Fiyat'), category_id: cat.value, vat_rate: Number(vat.value), active: active.value, options: textToOptions(options.value), name_en: nameEn.value, description: desc.value, description_en: descEn.value }, p ? 'PUT' : 'POST');
      if (data !== undefined) await api(`/products/${saved.id}/image`, { data }, 'PUT');
      ui.reload();
    });
  };
  const editCategory = (c) => {
    const name = text(c?.name, { maxlength: 60 });
    const nameEn = text(c?.name_en, { maxlength: 60, required: false });
    const printer = printers && select([['', 'Genel mutfak yazıcısı'], ...printers.map((p) => [p.id, p.name])], c?.printer_id ?? '');
    formDialog(c ? 'Kategoriyi düzenle' : 'Yeni kategori', [field('Ad', name), field('İngilizce ad (QR menü)', nameEn), printer ? field('Sipariş fişi', printer) : null], async () => {
      await api(c ? `/categories/${c.id}` : '/categories', { name: name.value, name_en: nameEn.value, printer_id: printer ? printer.value : c?.printer_id }, c ? 'PUT' : 'POST');
      ui.reload();
    });
  };
  return [
    h('div', { class: 'spread head' }, h('h1', {}, 'Menü'), h('div', { class: 'row wrap' }, h('a', { class: 'button', href: '/api/menu/export', download: true }, 'Excel\'e aktar'), h('button', { onclick: () => importMenu(ui) }, 'Excel\'den yükle'), h('button', { onclick: () => editCategory() }, 'Kategori ekle'),
      h('button', { class: 'primary', disabled: !categories.length, onclick: () => editProduct() }, 'Ürün ekle'))),
    ...categories.map((c) => h('section', { class: 'panel scroll' }, head(c.name, edit(c.name, () => editCategory(c))), h('table', {},
      products.filter((p) => p.category_id === c.id).map((p) => h('tr', {},
        h('td', {}, p.name, p.active ? null : h('span', { class: 'muted' }, ' (satışta değil)'), p.sold_out ? h('span', { class: 'bad' }, ' tükendi') : null, p.options.length ? h('div', { class: 'muted' }, p.options.map((g) => g.name).join(', ')) : null),
        h('td', { class: 'num' }, tl(p.price)), h('td', { class: 'num' }, edit(p.name, () => editProduct(p)))))))),
    campaignPanel(campaigns, categories, ui),
  ];
}

export async function loadSettings() {
  const [tables, admin, system, devices] = await Promise.all([can('tables') ? api('/tables') : null, state.user.is_owner ? api('/admin') : null, state.user.is_owner ? api('/system') : null, state.user.is_owner ? api('/devices') : null]);
  // Masadaki tutarlar bu ekranı ilgilendirmez; her satışta yeniden çizilmesin.
  return { tables: tables?.tables.map(({ id, area, name }) => ({ id, area, name })), admin, system, devices };
}
export function renderSettings({ tables, admin, system, devices }, ui) {
  const save = async (path, body, method) => { await api(path, body, method); ui.reload(); };
  const out = [h('h1', { class: 'head' }, 'Ayarlar')];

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
      const active = check('Kullanımda', p?.active ?? true);
      formDialog(p ? 'Yazıcıyı düzenle' : 'Yeni yazıcı', [field('Ad', name), field('IP adresi', host), field('Port', port), field('Kağıt', width), active.el],
        () => save(p ? `/printers/${p.id}` : '/printers', { name: name.value, host: host.value, port: Number(port.value), width: Number(width.value), active: active.value }, p ? 'PUT' : 'POST'));
    };
    const editGeneral = () => {
      const name = text(s.restaurant_name, { maxlength: 80 });
      const footer = h('input', { value: s.receipt_footer, maxlength: 120 });
      const lock = text(String(s.auto_lock_minutes), { type: 'number', min: 0, max: 240 });
      const reasons = h('textarea', { rows: 4 }, s.void_reasons.join('\n'));
      const none = ['', 'Yok'];
      const kitchen = select([none, ...printers.map((p) => [p.id, p.name])], s.kitchen_printer_id ?? '');
      const receipt = select([['', 'Bilgisayarın kendi yazıcısı'], ...printers.map((p) => [p.id, p.name])], s.receipt_printer_id ?? '');
      const loyalty = text(String(s.loyalty_percent), { type: 'number', min: 0, max: 50 });
      const meals = h('textarea', { rows: 3 }, s.meal_cards.join('\n'));
      const qr = check('Masadaki QR koddan sipariş alınsın', s.qr_ordering); const web = check('Web menüden gel-al ve paket siparişi alınsın', s.web_ordering); const kiosk = check('Kiosk ekranı açık (/kiosk/)', s.kiosk_enabled);
      const fiscal = check('Yazarkasa fişi kesilmeyen adisyonları göster', s.fiscal_tracking); const privacy = h('textarea', { rows: 4, maxlength: 5000 }, s.privacy_text);
      const dir2 = text(s.backup_dir2, { maxlength: 200, required: false, placeholder: 'D:\\Yedek' });
      const shift = check('Kasa açılmadan ödeme alınmasın', s.require_shift);
      formDialog('Genel ayarlar', [field('Restoran adı', name), field('Fiş alt yazısı', footer), field('Otomatik kilit (dakika, 0 = kapalı)', lock),
        field('İptal sebepleri (her satıra bir tane)', reasons), field('Genel mutfak yazıcısı', kitchen), field('Hesap fişi yazıcısı', receipt), field('Müşteriye kazandırılan puan (% , 0 = kapalı)', loyalty), field('Yemek kartları (her satıra bir tane)', meals), field('İkinci yedek klasörü (USB disk veya başka bilgisayar)', dir2), shift.el, fiscal.el, qr.el, web.el, kiosk.el, field('KVKK aydınlatma metni (web siparişinde gösterilir)', privacy)], async () => {
        state.settings = await api('/settings', { restaurant_name: name.value, receipt_footer: footer.value, auto_lock_minutes: Number(lock.value), require_shift: shift.value,
          void_reasons: reasons.value.split('\n').map((x) => x.trim()).filter(Boolean), kitchen_printer_id: kitchen.value || null, receipt_printer_id: receipt.value || null,
          loyalty_percent: Number(loyalty.value), backup_dir2: dir2.value, fiscal_tracking: fiscal.value, privacy_text: privacy.value, meal_cards: meals.value.split('\n').map((x) => x.trim()).filter(Boolean), qr_ordering: qr.value, web_ordering: web.value, kiosk_enabled: kiosk.value }, 'PUT');
        ui.reload();
      });
    };
    const printerName = (id, empty) => printers.find((p) => p.id === id)?.name ?? empty;
    const count = (r, level) => Object.values(r.permissions).filter((v) => v === level).length;
    out.push(
      h('section', { class: 'panel' }, head('Genel', edit('Genel ayarlar', editGeneral)), h('p', {}, s.restaurant_name),
        h('p', { class: 'muted' }, `Otomatik kilit: ${s.auto_lock_minutes ? `${s.auto_lock_minutes} dakika` : 'kapalı'}. Mutfak yazıcısı: ${printerName(s.kitchen_printer_id, 'yok')}. Hesap fişi: ${printerName(s.receipt_printer_id, 'bilgisayarın kendi yazıcısı')}.`)),
      h('section', { class: 'panel' }, head('Yazarkasa', edit('Yazarkasa ayarları', guard(() => editFiscal(ui)))), h('p', { class: 'muted' }, { token: 'Beko X30TR / 300TR: nakit, kart ve yemek kartı ödemeleri cihaza gider.', deneme: 'Deneme cihazı açık: gerçek fiş basılmaz.' }[s.fiscal_device] ?? 'Bağlı cihaz yok. Fiş numarası Kasa ekranından elle yazılır.')),
      h('section', { class: 'panel' }, head('e-Fatura ve e-Arşiv', edit('e-Fatura ayarları', guard(() => editInvoicing(ui)))), h('p', { class: 'muted' }, 'Nilvera üzerinden, Kasa ekranındaki “Fatura kes” düğmesiyle kesilir.')),
      h('section', { class: 'panel' }, head('Kurye firması', edit('Kurye firması ayarları', guard(() => editCourier(ui)))), h('p', { class: 'muted' }, 'Kendi kuryeniz yoksa Paket ekranından Vigo kuryesi çağırılır.')),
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
  if (system) out.push(backupPanel(system, ui));
  return out;
}
