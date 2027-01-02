// Firma panelindeki Stok ve sevkiyat ekranı: şube siparişleri, bütün şubelerin stoğu, ortak malzeme listesi.
const STATUS = { waiting: 'Onay bekliyor', rejected: 'Reddedildi' };
const UNITS = { g: [['g', 1], ['gr', 1], ['kg', 1000]], ml: [['ml', 1], ['lt', 1000], ['l', 1000]], adet: [['adet', 1]] };
export const amount = (q, u) => (u !== 'adet' && Math.abs(q) >= 1000 ? `${(q / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 3 })} ${u === 'g' ? 'kg' : 'lt'}` : `${q.toLocaleString('tr-TR', { maximumFractionDigits: 3 })} ${u}`);
// "20 kg", "500" (temel birim), "1,5 lt" yazımlarını temel birime çevirir.
export function readAmount(v, unit, label) {
  const m = /^(\d[\d.]*(?:,\d+)?)\s*([a-zA-Z]*)$/.exec(v.trim()); const k = m && (m[2] ? UNITS[unit].find(([n]) => n === m[2].toLocaleLowerCase('tr'))?.[1] : 1); const n = m && Number(m[1].replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
  if (!k || !Number.isFinite(n)) throw new Error(`${label}: ${unit === 'adet' ? '12' : unit === 'g' ? '20 kg veya 500' : '5 lt veya 750'} gibi yazın`);
  return Math.round(n * k * 1000) / 1000;
}

export const stock = ({ h, tl, when, api, guard, table, form, field, check, picker, scope }) => {
  const view = () => document.getElementById('view'); const input = (v, props) => h('input', { value: v ?? '', ...props }); let tab = 'orders'; let q = '';
  const redraw = guard(() => views.stock[1](view())); const list = (items) => items.map((i) => `${i.name} ${amount(i.qty, i.unit)}`).join(', ');
  const unitPick = (v) => picker([['g', 'gram'], ['ml', 'ml'], ['adet', 'adet']], v);

  function orders(rows, data) {
    const decide = (s) => { const boxes = s.items.map((i) => ({ i, el: input(amount(i.qty, i.unit), { required: true }) })); const note = input('', { maxlength: 300 });
      form(`${s.from_name} istiyor`, [h('p', {}, `Gönderecek şube: ${s.to_name}. ${s.user_name ? `İsteyen: ${s.user_name}.` : ''} ${s.note}`), ...boxes.map((b) => { const have = data.rows.find((r) => r.name.toLocaleLowerCase('tr') === b.i.name.toLocaleLowerCase('tr') && r.unit === b.i.unit)?.branches ?? []; const at = (id) => have.find((x) => x.id === id)?.stock; const info = [[s.to_name, at(s.to_id)], [s.from_name, at(s.from_id)]].filter(([, v]) => v != null).map(([n, v]) => `${n}: ${amount(v, b.i.unit)}`).join(' · '); return field(h('span', {}, `${b.i.name} `, h('small', { class: 'muted' }, info)), b.el); }), field('Not', note), h('p', { class: 'muted' }, 'Göndermek istemediğiniz malzemeye 0 yazın.')],
        async () => { await api(`/supply/${s.id}/approve${scope()}`, { note: note.value, qtys: boxes.map((b) => readAmount(b.el.value, b.i.unit, b.i.name)) }); redraw(); }, 'Onayla'); };
    const reject = (s) => { const note = input('', { maxlength: 300 }); form('İsteği reddet', [h('p', {}, `${s.from_name}: ${list(s.items)}`), field('Sebep (şube görür)', note)], async () => { await api(`/supply/${s.id}/reject${scope()}`, { note: note.value }); redraw(); }, 'Reddet'); };
    const create = () => { const names = data.branches.map((b) => [b.id, b.name]); const from = picker(names); const to = picker(names, names[1]?.[0]); const note = input('', { maxlength: 300 }); const lines = []; const box = h('div', { class: 'satirlar uclu' }); const known = new Map(data.rows.map((r) => [r.name.toLocaleLowerCase('tr'), r]));
      const add = () => { const n = input('', { list: 'stokadlari', maxlength: 60, placeholder: 'Malzeme', 'aria-label': 'Malzeme' }); const v = input('', { placeholder: '20 kg', 'aria-label': 'Miktar' }); const l = { n, v }; lines.push(l); const el = h('div', {}, n, v, h('button', { type: 'button', 'aria-label': 'Satırı çıkar', onclick: () => { lines.splice(lines.indexOf(l), 1); el.remove(); } }, 'Çıkar')); box.append(el); }; add();
      form('Merkezden sipariş', [field('Malı gönderecek şube', from), field('Malı alacak şube', to), h('datalist', { id: 'stokadlari' }, data.rows.map((r) => h('option', { value: r.name }))), box, h('div', {}, h('button', { type: 'button', onclick: add }, 'Malzeme ekle')), field('Not', note)], async () => {
        const items = lines.filter((l) => l.n.value.trim()).map((l) => { const g = known.get(l.n.value.trim().toLocaleLowerCase('tr')); if (!g) throw new Error(`${l.n.value}: bu malzeme hiçbir şubede yok. Listeden seçin.`); return { name: g.name, unit: g.unit, qty: readAmount(l.v.value, g.unit, g.name) }; });
        await api(`/supply${scope()}`, { from: from.value, to: to.value, note: note.value, items }); redraw(); }, 'Sipariş ver'); };
    const diff = (s) => s.received?.filter((r) => r.qty !== r.sent) ?? [];
    const state = (s) => (STATUS[s.status] ?? (s.kind === 'request' ? (s.status === 'done' ? 'Gönderildi' : 'Hazırlanıyor') : s.status === 'done' ? (diff(s).length ? h('span', { class: 'stale' }, `Eksik/fazla geldi: ${diff(s).map((r) => `${r.name} ${amount(r.qty, r.unit)}`).join(', ')}`) : 'Teslim alındı') : 'Yolda'));
    const waiting = rows.filter((s) => s.status === 'waiting'); const rest = rows.filter((s) => s.status !== 'waiting'); const on = check('Şubelerin malzeme isteği önce merkezin onayına gelsin', data.approve);
    on.el.addEventListener('change', guard(async () => { await api(`/supply/settings${scope()}`, { approve: on.value }, 'PUT'); }));
    return [h('div', { class: 'top', style: 'margin-top:16px' }, data.approve == null ? h('span') : on.el, data.branches.length > 1 && h('button', { class: 'primary', onclick: create }, 'Merkezden sipariş')),
      waiting.length ? h('div', { class: 'onaylar' }, waiting.map((s) => h('section', {}, h('b', {}, `${s.from_name} istiyor`), h('span', {}, `${s.to_name} gönderecek`), h('small', { class: 'muted' }, `${when(s.created_at)}${s.user_name ? `, ${s.user_name}` : ''}`), h('p', {}, list(s.items)), s.note && h('p', { class: 'muted' }, s.note), h('div', { class: 'row' }, h('button', { onclick: () => reject(s) }, 'Reddet'), h('button', { class: 'gonderTus', onclick: () => decide(s) }, 'İncele ve onayla'))))) : null,
      h('section', {}, h('h2', {}, 'Siparişler ve sevkiyatlar'), table([['Tarih'], ['Nereden'], ['Nereye'], ['İşlem'], ['Malzeme'], ['Durum']], rest.map((s) => [when(s.created_at), ...(s.kind === 'request' ? [s.to_name, s.from_name] : [s.from_name, s.to_name]), s.kind === 'request' ? 'Sipariş' : 'Sevkiyat', h('span', { class: 'sar' }, list(s.approved ?? s.items)), state(s)]), 'Şubeler birbirinden malzeme istediğinde veya gönderdiğinde burada görünür.'))].filter(Boolean);
  }
  function levels(data) {
    const search = input(q, { type: 'search', placeholder: 'Malzeme ara', 'aria-label': 'Malzeme ara' }); const low = check('Yalnız azalanlar', false); const body = h('section', {});
    const total = (b) => data.rows.reduce((a, r) => { const x = r.branches.find((y) => y.id === b.id); return a + (x && x.stock > 0 ? x.stock * x.cost : 0); }, 0);
    const draw = () => { q = search.value; const k = q.trim().toLocaleLowerCase('tr'); const short = (x) => x.min > 0 && x.stock <= x.min; const rows = data.rows.filter((r) => r.name.toLocaleLowerCase('tr').includes(k) && (!low.value || r.branches.some(short)));
      body.replaceChildren(table([['Malzeme'], ...data.branches.map((b) => [b.name, 1]), ['Toplam', 1]], [...rows.map((r) => [r.name, ...data.branches.map((b) => { const x = r.branches.find((y) => y.id === b.id); return x ? h('span', { class: short(x) ? 'stale' : '' }, amount(x.stock, r.unit), short(x) ? ' az' : '') : '–'; }), amount(r.branches.reduce((a, x) => a + x.stock, 0), r.unit)]), ...(rows.length && !k && !low.value ? [[h('b', {}, 'Stok değeri'), ...data.branches.map((b) => h('b', {}, tl(total(b)))), h('b', {}, tl(data.branches.reduce((a, b) => a + total(b), 0)))]] : [])], data.rows.length ? 'Bu aramaya uyan malzeme yok.' : 'Şubelerde malzeme tanımlandığında burada görünür.')); };
    search.addEventListener('input', draw); low.el.addEventListener('change', draw); draw();
    return [h('div', { class: 'row', style: 'margin-top:16px' }, search, low.el), body];
  }
  function items(data) {
    if (data.approve == null) return [h('section', {}, 'Malzeme listesi firmaya özeldir. Sol üstten firma seçin.')];
    const put = async (l) => { await api(`/stock/items${scope()}`, { items: l }, 'PUT'); redraw(); }; const num = (v) => (v == null ? '' : v);
    const edit = (i) => { const name = input(i?.name, { required: true, maxlength: 60 }); const u = unitPick(i?.unit); const min = input(i?.min_stock == null ? '' : amount(i.min_stock, i.unit), { placeholder: 'Boş = şube kendi belirler' }); const target = input(i?.target_stock == null ? '' : amount(i.target_stock, i.unit), { placeholder: 'Boş = şube kendi belirler' }); const pack = input(num(i?.pack_qty === 1 ? null : i && amount(i.pack_qty, i.unit)), { placeholder: 'Koli veya çuval yoksa boş' });
      form(i ? i.name : 'Yeni malzeme', [field('Ad', name), field('Birim', u), field('Kritik seviye (altına inince uyarır)', min), field('Hedef stok (sipariş önerisi buna tamamlar)', target), field('Koli / çuval miktarı', pack), i && h('button', { type: 'button', class: 'tehlike', onclick: (e) => { const d = e.target.closest('dialog'); guard(async () => { await put(data.items.filter((x) => x !== i)); d.close(); })(); } }, 'Listeden çıkar')].filter(Boolean), async () => {
        const read = (el, l) => (el.value.trim() ? readAmount(el.value, u.value, l) : null); const next = { name: name.value, unit: u.value, min_stock: read(min, 'Kritik seviye'), target_stock: read(target, 'Hedef stok'), pack_qty: read(pack, 'Koli') || 1 }; await put(i ? data.items.map((x) => (x === i ? next : x)) : [...data.items, next]); }); };
    const send = () => { const boxes = data.branches.map((b) => ({ b, c: check(b.name, true) })); form('Malzeme listesini gönder', [...boxes.map((x) => x.c.el), h('p', { class: 'muted' }, 'Aynı adlı malzeme güncellenir, olmayan açılır. Stok miktarına ve şubenin fazladan malzemesine dokunulmaz.')], async () => { await api(`/stock/send${scope()}`, { restaurant_ids: boxes.filter((x) => x.c.value).map((x) => x.b.id) }); redraw(); }, 'Gönder'); };
    return [h('div', { class: 'top', style: 'margin-top:16px' }, h('p', { class: 'muted' }, 'Ad ve birim bütün şubelerde aynı olsun diye ortak liste. Reçete ve sevkiyat malzemeyi adından tanır.'), h('div', { class: 'row' }, h('button', { onclick: guard(async () => { await api(`/stock/items${scope()}`, { fill: true }, 'PUT'); redraw(); }) }, 'Şubelerdekileri ekle'), h('button', { class: 'ek', onclick: () => edit() }, '+ Malzeme'), h('button', { class: 'gonderTus', disabled: !data.items.length, onclick: send }, 'Şubelere gönder'))),
      h('section', {}, table([['Malzeme'], ['Birim'], ['Kritik', 1], ['Hedef', 1], ['Koli', 1], ['', 1]], data.items.map((i) => [i.name, i.unit, i.min_stock == null ? 'Şube' : amount(i.min_stock, i.unit), i.target_stock == null ? 'Şube' : amount(i.target_stock, i.unit), i.pack_qty === 1 ? '–' : amount(i.pack_qty, i.unit), h('button', { 'aria-label': `${i.name} düzenle`, onclick: () => edit(i) }, 'Düzenle')]), 'Liste boş. “Şubelerdekileri ekle” derseniz mevcut malzemeler gelir.'))];
  }
  const views = { stock: ['Stok ve sevkiyat', async (el) => {
    const [data, rows] = await Promise.all([api('/stock'), api('/supply')]); const n = rows.filter((s) => s.status === 'waiting').length;
    const TABS = { orders: [n ? `Siparişler (${n})` : 'Siparişler', () => orders(rows, data)], levels: ['Stok durumu', () => levels(data)], items: ['Malzeme listesi', () => items(data)] };
    el.replaceChildren(h('div', { class: 'top' }, h('h1', {}, 'Stok ve sevkiyat'), h('div', { class: 'secim', role: 'group', 'aria-label': 'Görünüm' }, Object.entries(TABS).map(([k, [t]]) => h('button', { 'aria-pressed': String(k === tab), onclick: () => { tab = k; redraw(); } }, t)))), ...TABS[tab][1]());
  }] };
  return views;
};
