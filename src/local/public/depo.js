import { h, tl, toast, guard, formDialog, field, select, check, api } from './core.js';
import { table, head, qty, readQty } from './ofis.js';

const input = (value = '', props = {}) => h('input', { value, autocomplete: 'off', ...props });
const MAIN = ['', 'Ana depo'];
const when = (d) => new Date(d).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const depotSelect = (depots, value = '') => select([MAIN, ...depots.filter((d) => d.active !== false).map((d) => [d.id, d.name])], value);

// El terminali veya barkod okuyucu: her okutma, koli miktarı kadar ekler.
export function scanDialog(ingredients, { depots }, done) {
  const op = select([['count', 'Sayım'], ['move', 'Depodan depoya taşı'], ['waste', 'Fire']]); const from = depotSelect(depots); const to = depotSelect(depots, depots.find((d) => d.active)?.id);
  const note = input('', { maxlength: 200 }); const scan = input('', { placeholder: 'Barkod okutun veya malzeme adı yazıp Enter', 'aria-label': 'Barkod' }); const rows = h('div', { class: 'stack' }); const list = new Map();
  const toField = field('Nereye', to); const noteField = field('Fire sebebi', note); const sync = () => { toField.hidden = op.value !== 'move'; noteField.hidden = op.value !== 'waste'; note.required = op.value === 'waste'; }; op.addEventListener('change', sync); sync();
  const add = (i) => {
    let r = list.get(i.id);
    if (!r) { const el = input('0', { inputmode: 'decimal', 'aria-label': `${i.name} miktarı` }); r = { i, el, row: h('div', { class: 'spread' }, h('span', {}, `${i.name} (${i.unit})`), h('div', { class: 'row' }, el, h('button', { type: 'button', 'aria-label': `${i.name} çıkar`, onclick: () => { list.delete(i.id); r.row.remove(); } }, '×'))) }; list.set(i.id, r); rows.prepend(r.row); }
    r.el.value = String(Math.round((readQty(r.el, i.unit) + i.pack_qty) * 1000) / 1000).replace('.', ',');
  };
  scan.addEventListener('keydown', guard(async (e) => {
    if (e.key !== 'Enter') return; e.preventDefault(); const v = scan.value.trim(); scan.value = ''; if (!v) return;
    const low = v.toLocaleLowerCase('tr'); const i = ingredients.find((x) => x.barcode === v) ?? ingredients.find((x) => x.name.toLocaleLowerCase('tr') === low) ?? (low.length > 2 ? ingredients.find((x) => x.name.toLocaleLowerCase('tr').startsWith(low)) : null);
    if (!i) throw new Error(`Bulunamadı: ${v}. Barkodu malzemenin Düzenle ekranından yazın.`);
    add(i);
  }));
  formDialog('Barkodlu işlem', [field('İşlem', op), field('Depo', from), toField, noteField, scan, rows, h('p', { class: 'muted' }, 'Aynı ürünü yeniden okutunca miktar artar. Miktarı elle de yazabilirsiniz.')], async () => {
    if (!list.size) throw new Error('En az bir malzeme okutun');
    const r = await api('/stock/batch', { op: op.value, depot_id: from.value || null, to_depot_id: to.value || null, note: note.value, items: [...list.values()].map((x) => ({ ingredient_id: x.i.id, qty: readQty(x.el, x.i.unit, x.i.name) })) });
    toast(op.value === 'move' ? `${r.count} malzeme taşındı` : `Kaydedildi, tutar farkı ${tl(r.diff)}`); done();
  });
}
export function depotPanel(ingredients, { depots, depot_stock: stock, depot_moves: moves, categories }, done) {
  const edit = (d) => { const name = input(d?.name, { required: true, maxlength: 40, placeholder: 'Bar' }); const on = check('Kullanımda', d?.active ?? true); const cats = categories.map((c) => ({ id: c.id, el: check(c.name + (c.depot_id && c.depot_id !== d?.id ? ` (şimdi: ${depots.find((x) => x.id === c.depot_id)?.name})` : ''), !!d && c.depot_id === d.id) }));
    formDialog(d ? 'Depoyu düzenle' : 'Yeni depo', [field('Ad', name), h('p', { class: 'muted' }, 'Satışı bu depodan düşecek kategoriler. İşaretlemedikleriniz ana depodan düşer.'), ...cats.map((c) => c.el.el), d ? on.el : null], async () => { await api(d ? `/depots/${d.id}` : '/depots', { name: name.value, active: on.value, category_ids: cats.filter((c) => c.el.value).map((c) => c.id) }, d ? 'PUT' : 'POST'); done(); }); };
  const active = depots.filter((d) => d.active); const of = (i, d) => stock.find((s) => s.ingredient_id === i.id && s.depot_id === d.id)?.qty ?? 0;
  return h('section', { class: 'panel scroll' }, head('Depolar', ...depots.map((d) => h('button', { 'aria-label': `${d.name} deposunu düzenle`, onclick: () => edit(d) }, d.name + (d.active ? '' : ' (kapalı)'))), h('button', { onclick: () => edit() }, 'Depo ekle')),
    active.length ? table([['Malzeme'], ['Ana depo', 1], ...active.map((d) => [d.name, 1]), ['Toplam', 1]], ingredients.map((i) => [i.name, qty(i.main_stock, i.unit), ...active.map((d) => h('span', { class: of(i, d) < 0 ? 'bad' : '' }, qty(of(i, d), i.unit))), qty(i.stock, i.unit)])) : h('p', { class: 'muted' }, 'Tek depo kullanıyorsunuz. Bar veya soğuk hava deposu gibi ayrı yerleri takip etmek isterseniz ekleyin.'),
    moves.length ? [h('h2', { style: 'margin-top:16px' }, 'Son taşımalar'), table([['Tarih'], ['Nereden'], ['Nereye'], ['Malzeme'], ['Personel']], moves.map((m) => [when(m.created_at), m.from_name, m.to_name, m.items.map((i) => `${i.name} ${qty(i.qty, i.unit)}`).join(', '), m.user_name ?? '–']))] : null);
}
