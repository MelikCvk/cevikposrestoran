import { h, field, guard, toast, api, formDialog } from './core.js';
import { table } from './ofis.js';

const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
function status(l) {
  if (!l.linked) return l.locked ? ['Deneme süresi doldu', 'Satış sürer. Menü ve masa düzenlemek için aktivasyon kodu girin.', 'bad'] : l.days == null ? ['Aktive edilmedi', 'Program çalışır. Otomatik güncelleme, patron ekranı ve QR sipariş için aktive edin.'] : [l.days < 0 ? 'Deneme süresi doldu' : `Deneme sürümü, ${l.days} gün kaldı`, l.days < 0 ? `${l.lock_in} gün sonra menü ve masa düzenleme kapanır. Satış sürer.` : 'Süre dolmadan aktivasyon kodunuzu girin.'];
  if (l.locked) return ['Abonelik süresi doldu', 'Satış, kasa, rapor ve yedek çalışır. Menü, fiyat, kampanya ve masa düzenleme kapalıdır; yenileyince kendiliğinden açılır.', 'bad'];
  if (l.days != null && l.days < 0) return ['Abonelik süresi doldu', `${l.lock_in} gün sonra menü ve masa düzenleme kapanır. Satış sürer.`, 'bad'];
  return ['Aktif', l.paid_until ? `${day(l.paid_until)} tarihine kadar geçerli.` : 'Süre sınırı yok.'];
}
const money = (k) => `${(k / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2 })} TL`;
const MODULES = { crm: 'Müşteri (CRM) ve sadakat', delivery: 'Paket servis', reservations: 'Rezervasyon', finance: 'Alış ve gider', staff: 'Personel, vardiya ve bordro', qr: 'QR menü ve masadan sipariş', online: 'Web sipariş ve online rezervasyon', stock: 'Stok, reçete ve alış', kiosk: 'Self servis kiosk', platform: 'Yemek platformları', invoice: 'e-Fatura ve e-Arşiv', support: 'Bakım ve destek' };
function devicePanel(d, ui) {
  const when = (t) => new Date(t).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }); const label = (k) => d.kinds[k] ?? 'Ana kasa'; const count = (k) => d.list.filter((x) => x.kind === k).length;
  const rename = (x) => { const name = h('input', { value: x.name, required: true, maxlength: 40 }); formDialog('Cihaz adı', [field('Ad', name)], async () => { await api(`/license/devices/${x.id}`, { name: name.value }, 'PUT'); ui.reload(); }); };
  const remove = (x) => formDialog(`${x.name} kaldırılsın mı?`, [h('p', {}, `O cihazdaki oturum hemen kapanır ve bir ${label(x.kind)} lisansı boşalır.`)], async () => { await api(`/license/devices/${x.id}`, null, 'DELETE'); toast('Cihaz kaldırıldı'); ui.reload(); }, 'Kaldır');
  return [d.due ? h('section', { class: 'panel' }, h('h2', { class: d.due.days_left < 0 ? 'bad' : '' }, `Ödenmemiş fatura: ${money(d.due.total)}`), h('p', {}, `Son ödeme günü ${day(d.due.due_date)}. Aylık modül faturası 15 günden fazla gecikirse yalnız o modüller kapanır; satış sürer.`)) : null,
    d.modules ? h('section', { class: 'panel' }, h('h2', {}, 'Açık modüller'), h('p', {}, d.modules.length ? d.modules.map((k) => MODULES[k] ?? k).join(', ') : 'Yok'), h('p', { class: 'muted' }, 'Modül eklemek için satıcınızı arayın.')) : null,
    h('section', { class: 'panel scroll' }, h('h2', {}, `Cihazlar: ${d.list.length}`), d.rights ? h('p', {}, Object.keys(d.kinds).map((k) => `${label(k)} ${count(k)} / ${d.rights[k] ?? 0}`).join(', ')) : null, h('p', { class: 'muted' }, 'PIN ile giriş yapılan bilgisayar, tablet ve telefonlar sayılır. QR menü ve müşteri ekranı sayılmaz. 30 gün girmeyen cihaz listeden düşer.'),
      table([['Cihaz'], ['Türü'], ['Son giriş'], ['']], d.list.map((x) => [x.name, label(x.kind), when(x.last_seen_at), x.main ? 'Bu kasa' : h('span', { class: 'actions' }, h('button', { 'aria-label': `${x.name} adını değiştir`, onclick: () => rename(x) }, 'Adını değiştir'), h('button', { class: 'danger', 'aria-label': `${x.name} kaldır`, onclick: () => remove(x) }, 'Kaldır'))]), 'Henüz giriş yapılmadı.'))].filter(Boolean);
}
export const license = {
  load: async () => { const [l, devices] = await Promise.all([api('/license'), api('/license/devices')]); return { ...l, devices }; },
  render(l, ui) {
    const [title, text, cls] = status(l);
    const code = h('input', { required: true, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 200, placeholder: l.needs_address ? 'merkez.ornek.com/ABCD-EFGH-JKMN' : 'ABCD-EFGH-JKMN' });
    const button = h('button', { class: 'primary' }, 'Aktive et');
    const send = guard(async () => { button.disabled = true; try { const r = await api('/license/activate', { code: code.value }); toast(`${r.restaurant} aktive edildi`); ui.reload(); } finally { button.disabled = false; } });
    const entry = h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); send(); } }, field('Aktivasyon kodu', code), h('p', { class: 'muted' }, 'Kodu satıcınız verir. Tek kullanımlıktır ve 14 gün geçerlidir. Aktivasyon için internet gerekir.'), h('div', {}, button));
    return [h('h1', { class: 'head' }, 'Lisans'),
      h('section', { class: 'panel' }, h('h2', { class: cls }, title), h('p', {}, text), l.linked ? h('p', { class: 'muted' }, [l.company !== l.restaurant && l.company, l.restaurant, l.address?.replace('https://', '')].filter(Boolean).join(', ')) : null),
      !l.can_activate ? h('section', { class: 'panel' }, h('p', {}, 'Bu kasada kod girmek için son kurulum dosyasını programın üstüne kurun. Verileriniz kalır.'))
        : l.linked ? h('details', { class: 'panel' }, h('summary', {}, 'Yeni kod gir'), entry) : h('section', { class: 'panel' }, h('h2', {}, 'Aktivasyon'), entry), ...devicePanel(l.devices, ui)];
  },
};
