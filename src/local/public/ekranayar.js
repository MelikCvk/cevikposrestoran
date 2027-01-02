// Kiosk önerileri ve videosu ile menü ekranı takvimi pencereleri (Ayarlar > QR ve Online, Servis).
import { h, toast, guard, dialog, formDialog, field, select, check, api } from './core.js';

const DAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const picks = (categories, chosen) => { const list = categories.map((c) => [c.id, check(c.name, chosen.includes(c.id))]); return { el: h('div', { class: 'row wrap' }, list.map(([, c]) => c.el)), get value() { return list.filter(([, c]) => c.value).map(([id]) => id); } }; };

export const editSuggest = (s, put) => guard(async () => {
  const [{ categories }, { video }] = await Promise.all([api('/menu'), api('/kiosk-info')]); const cats = picks(categories, s.suggest_category_ids); const file = h('input', { type: 'file', accept: 'video/mp4,video/webm' }); const remove = check('Yüklü videoyu kaldır', false);
  formDialog('Kiosk ve öneri', [h('h3', {}, 'Yanına ister misiniz?'), h('p', { class: 'muted' }, 'Müşteri sepeti açınca bu kategorilerden almadıkları önerilir. İçecek ve tatlı seçmek en çok işe yarar. Kiosk, web ve QR siparişte geçerlidir; hiçbiri seçili değilse öneri çıkmaz.'), cats.el,
    h('h3', {}, 'Kiosk bekleme ekranı'), h('p', { class: 'muted' }, 'Kiosk boştayken bu video döner. Video yoksa ürün fotoğraflarınız sırayla gösterilir.'), field(video ? 'Videoyu değiştir (en çok 40 MB)' : 'Video (MP4 veya WebM, en çok 40 MB)', file), video ? remove.el : null], async () => {
    const f = file.files[0]; if (f && f.size > 40 * 1048576) throw new Error('Video 40 MB’tan büyük');
    if (f) { const r = await fetch('/api/kiosk-video', { method: 'PUT', headers: { 'content-type': f.type || 'video/mp4' }, body: f }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'Video yüklenemedi'); } else if (remove.value) await api('/kiosk-video', undefined, 'DELETE');
    await put({ suggest_category_ids: cats.value }); });
});

export const editScreens = (s, put) => guard(async () => {
  const { categories } = await api('/menu'); const name = (id) => categories.find((c) => c.id === id)?.name; const save = async (list) => { await put({ display_menus: list }); toast('Kaydedildi'); };
  const edit = (m) => { const title = h('input', { value: m?.name ?? '', required: true, maxlength: 40, placeholder: 'Kahvaltı' }); const screen = select([1, 2, 3, 4, 5, 6].map((n) => [String(n), `Ekran ${n}`]), String(m?.screen ?? 1)); const days = DAYS.map((d, i) => check(d, m ? m.days.includes(i + 1) : true)); const a = h('input', { type: 'time', required: true, value: m?.start ?? '08:00' }); const b = h('input', { type: 'time', required: true, value: m?.end ?? '12:00' }); const cats = picks(categories, m?.category_ids ?? []);
    formDialog(m ? 'Takvimi düzenle' : 'Takvime ekle', [field('Ad', title), field('Hangi ekran', screen), h('div', { class: 'row wrap' }, days.map((d) => d.el)), h('div', { class: 'actions' }, field('Başlangıç', a), field('Bitiş', b)), h('h3', {}, 'Görünecek kategoriler'), cats.el], async () => {
      const row = { name: title.value, screen: Number(screen.value), days: days.flatMap((d, i) => (d.value ? [i + 1] : [])), start: a.value, end: b.value, category_ids: cats.value }; if (!row.days.length) throw new Error('En az bir gün seçin'); if (!row.category_ids.length) throw new Error('En az bir kategori seçin');
      await save(m ? s.display_menus.map((x) => (x === m ? row : x)) : [...s.display_menus, row]); }); };
  dialog('Menü ekranı takvimi', (close) => { const go = (fn) => () => { close(); fn(); }; return h('div', { class: 'stack' }, h('h2', {}, 'Menü ekranı takvimi'), h('p', { class: 'muted' }, 'Salondaki menü ekranı, saati gelince yalnız seçtiğiniz kategorileri gösterir. Takvim dışındaki saatlerde bütün menü görünür.'),
    s.display_menus.map((m) => h('div', { class: 'spread' }, h('div', {}, h('b', {}, m.name), h('div', { class: 'muted' }, `Ekran ${m.screen}, ${m.days.length === 7 ? 'her gün' : m.days.map((d) => DAYS[d - 1]).join(', ')} ${m.start}-${m.end}: ${m.category_ids.map(name).filter(Boolean).join(', ')}`)), h('div', { class: 'row' }, h('button', { 'aria-label': `${m.name} düzenle`, onclick: go(() => edit(m)) }, 'Düzenle'), h('button', { class: 'danger', 'aria-label': `${m.name} sil`, onclick: guard(async () => { close(); await save(s.display_menus.filter((x) => x !== m)); }) }, 'Sil')))),
    h('button', { class: 'primary', onclick: go(() => edit()) }, 'Takvime ekle'), h('button', { class: 'quiet', onclick: close }, 'Kapat')); });
});
