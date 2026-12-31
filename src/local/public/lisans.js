import { h, field, guard, toast, api, formDialog } from './core.js';
import { table } from './ofis.js';

const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
function status(l) {
  if (!l.linked) return l.locked ? ['Deneme süresi doldu', 'Satış sürer. Menü ve masa düzenlemek için aktivasyon kodu girin.', 'bad'] : l.days == null ? ['Aktive edilmedi', 'Program çalışır. Otomatik güncelleme, patron ekranı ve QR sipariş için aktive edin.'] : [l.days < 0 ? 'Deneme süresi doldu' : `Deneme sürümü, ${l.days} gün kaldı`, l.days < 0 ? `${l.lock_in} gün sonra menü ve masa düzenleme kapanır. Satış sürer.` : 'Süre dolmadan aktivasyon kodunuzu girin.'];
  if (l.locked) return ['Abonelik süresi doldu', 'Satış, kasa, rapor ve yedek çalışır. Menü, fiyat, kampanya ve masa düzenleme kapalıdır; yenileyince kendiliğinden açılır.', 'bad'];
  if (l.days != null && l.days < 0) return ['Abonelik süresi doldu', `${l.lock_in} gün sonra menü ve masa düzenleme kapanır. Satış sürer.`, 'bad'];
  return ['Aktif', l.paid_until ? `${day(l.paid_until)} tarihine kadar geçerli.` : 'Süre sınırı yok.'];
}
function devicePanel(d, ui) {
  const n = d.list.length; const when = (t) => new Date(t).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' });
  const rename = (x) => { const name = h('input', { value: x.name, required: true, maxlength: 40 }); formDialog('Cihaz adı', [field('Ad', name)], async () => { await api(`/devices/${x.id}`, { name: name.value }, 'PUT'); ui.reload(); }); };
  const remove = (x) => formDialog(`${x.name} kaldırılsın mı?`, [h('p', {}, 'O cihazdaki oturum hemen kapanır ve bir cihaz hakkı boşalır.')], async () => { await api(`/devices/${x.id}`, null, 'DELETE'); toast('Cihaz kaldırıldı'); ui.reload(); }, 'Kaldır');
  return h('section', { class: 'panel scroll' }, h('h2', { class: d.limit && n > d.limit ? 'bad' : '' }, d.limit ? `Cihazlar: ${n} / ${d.limit}` : `Cihazlar: ${n}`), h('p', { class: 'muted' }, `${d.plan ? `${d.plan} lisans. ` : ''}PIN ile giriş yapılan bilgisayar, tablet ve telefonlar sayılır. QR menü ve müşteri ekranı sayılmaz. 30 gün girmeyen cihaz listeden düşer.`),
    table([['Cihaz'], ['Son giriş'], ['']], d.list.map((x) => [x.name, when(x.last_seen_at), x.main ? 'Bu kasa' : h('span', { class: 'actions' }, h('button', { 'aria-label': `${x.name} adını değiştir`, onclick: () => rename(x) }, 'Adını değiştir'), h('button', { class: 'danger', 'aria-label': `${x.name} kaldır`, onclick: () => remove(x) }, 'Kaldır'))]), 'Henüz giriş yapılmadı.'));
}
export const license = {
  load: async () => { const [l, devices] = await Promise.all([api('/license'), api('/devices')]); return { ...l, devices }; },
  render(l, ui) {
    const [title, text, cls] = status(l);
    const code = h('input', { required: true, autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 200, placeholder: l.needs_address ? 'merkez.ornek.com/ABCD-EFGH-JKMN' : 'ABCD-EFGH-JKMN' });
    const button = h('button', { class: 'primary' }, 'Aktive et');
    const send = guard(async () => { button.disabled = true; try { const r = await api('/license/activate', { code: code.value }); toast(`${r.restaurant} aktive edildi`); ui.reload(); } finally { button.disabled = false; } });
    const entry = h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); send(); } }, field('Aktivasyon kodu', code), h('p', { class: 'muted' }, 'Kodu satıcınız verir. Tek kullanımlıktır ve 14 gün geçerlidir. Aktivasyon için internet gerekir.'), h('div', {}, button));
    return [h('h1', { class: 'head' }, 'Lisans'),
      h('section', { class: 'panel' }, h('h2', { class: cls }, title), h('p', {}, text), l.linked ? h('p', { class: 'muted' }, [l.company !== l.restaurant && l.company, l.restaurant, l.address?.replace('https://', '')].filter(Boolean).join(', ')) : null),
      !l.can_activate ? h('section', { class: 'panel' }, h('p', {}, 'Bu kasada kod girmek için son kurulum dosyasını programın üstüne kurun. Verileriniz kalır.'))
        : l.linked ? h('details', { class: 'panel' }, h('summary', {}, 'Yeni kod gir'), entry) : h('section', { class: 'panel' }, h('h2', {}, 'Aktivasyon'), entry), devicePanel(l.devices, ui)];
  },
};
