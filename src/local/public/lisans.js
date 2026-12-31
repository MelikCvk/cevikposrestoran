import { h, field, guard, toast, api } from './core.js';

const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
function status(l) {
  if (!l.linked) return l.locked ? ['Deneme süresi doldu', 'Satış sürer. Menü ve masa düzenlemek için aktivasyon kodu girin.', 'bad'] : l.days == null ? ['Aktive edilmedi', 'Program çalışır. Otomatik güncelleme, patron ekranı ve QR sipariş için aktive edin.'] : [l.days < 0 ? 'Deneme süresi doldu' : `Deneme sürümü, ${l.days} gün kaldı`, l.days < 0 ? `${l.lock_in} gün sonra menü ve masa düzenleme kapanır. Satış sürer.` : 'Süre dolmadan aktivasyon kodunuzu girin.'];
  if (l.locked) return ['Abonelik süresi doldu', 'Satış, kasa, rapor ve yedek çalışır. Menü, fiyat, kampanya ve masa düzenleme kapalıdır; yenileyince kendiliğinden açılır.', 'bad'];
  if (l.days != null && l.days < 0) return ['Abonelik süresi doldu', `${l.lock_in} gün sonra menü ve masa düzenleme kapanır. Satış sürer.`, 'bad'];
  return ['Aktif', l.paid_until ? `${day(l.paid_until)} tarihine kadar geçerli.` : 'Süre sınırı yok.'];
}
export const license = {
  load: () => api('/license'),
  render(l, ui) {
    const [title, text, cls] = status(l);
    const code = h('input', { required: true, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 200, placeholder: l.needs_address ? 'merkez.ornek.com/ABCD-EFGH-JKMN' : 'ABCD-EFGH-JKMN' });
    const button = h('button', { class: 'primary' }, 'Aktive et');
    const send = guard(async () => { button.disabled = true; try { const r = await api('/license/activate', { code: code.value }); toast(`${r.restaurant} aktive edildi`); ui.reload(); } finally { button.disabled = false; } });
    const entry = h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); send(); } }, field('Aktivasyon kodu', code), h('p', { class: 'muted' }, 'Kodu satıcınız verir. Tek kullanımlıktır ve 14 gün geçerlidir. Aktivasyon için internet gerekir.'), h('div', {}, button));
    return [h('h1', { class: 'head' }, 'Lisans'),
      h('section', { class: 'panel' }, h('h2', { class: cls }, title), h('p', {}, text), l.linked ? h('p', { class: 'muted' }, [l.company !== l.restaurant && l.company, l.restaurant, l.address?.replace('https://', '')].filter(Boolean).join(', ')) : null),
      !l.can_activate ? h('section', { class: 'panel' }, h('p', {}, 'Bu kasada kod girmek için son kurulum dosyasını programın üstüne kurun. Verileriniz kalır.'))
        : l.linked ? h('details', { class: 'panel' }, h('summary', {}, 'Yeni kod gir'), entry) : h('section', { class: 'panel' }, h('h2', {}, 'Aktivasyon'), entry)];
  },
};
