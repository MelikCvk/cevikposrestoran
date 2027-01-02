// Firma panelindeki Menü şablonu ekranı: ana menü burada düzenlenir, bağlı şubelere tek tuşla gider.
import { ALLERGENS, allergenNames } from '/marka/alerjen.js';
import { optionsToText, textToOptions } from '/marka/secenek.js';
import { icon } from '/marka/simge.js';

const low = (s) => s.toLocaleLowerCase('tr');
const plain = (k) => (k == null ? '' : (k / 100).toFixed(2).replace('.', ',').replace(',00', ''));
export const kurus = (v, label) => { const t = v.trim(); const n = Math.round(Number(t.replace(/\.(?=\d{3})/g, '').replace(',', '.')) * 100); if (!t || !Number.isInteger(n) || n < 0) throw new Error(`${label}: 120 veya 120,50 gibi yazın`); return n; };

export const templates = ({ h, tl, when, api, guard, form, field, check, scope }) => {
  const view = () => document.getElementById('view'); const input = (v, props) => h('input', { value: v ?? '', ...props });
  const state = { id: null, cat: 0, q: '' };
  const home = () => { state.id = null; return guard(() => views.templates[1](view()))(); };

  // Yalnız menüsü merkeze gelmiş şubeler başlangıç olabilir.
  const create = guard(async () => { const filled = new Map((await api('/menu')).products.flatMap((p) => p.branches.map((b) => [b.restaurant_id, b.restaurant]))); const name = input('', { required: true, maxlength: 60, placeholder: 'Ana menü' }); const from = h('select', {}, h('option', { value: '' }, 'Boş başla'), [...filled].map(([v, n]) => h('option', { value: v }, `${n} menüsünden başla`))); if (from.options.length > 1) from.selectedIndex = 1;
    form('Yeni menü şablonu', [field('Ad', name), field('Başlangıç', from), h('p', { class: 'muted' }, 'Bir şubenin menüsünden başlarsanız ürün, fiyat, seçenek, alerjen ve reçeteler hazır gelir.')], async () => { const r = await api(`/templates${scope()}`, { name: name.value, from: from.value || null }); guard(open)(r.id); }, 'Oluştur'); });

  async function open(id) {
    if (state.id !== id) Object.assign(state, { id, cat: 0, q: '' });
    const t = await api(`/templates/${id}`); const all = () => t.categories.flatMap((k) => k.products);
    const save = async () => { t.updated_at = (await api(`/templates/${id}${scope()}`, { categories: t.categories, updated_at: t.updated_at }, 'PUT')).updated_at; };
    // Kayıt reddedilirse liste eski haline döner; açık pencere aynı ürünü göstermeyi sürdürür.
    const change = async (fn) => { const cats = [...t.categories]; const old = cats.map((k) => ({ name: k.name, name_en: k.name_en, products: [...k.products] })); try { fn(); await save(); } catch (e) { t.categories = cats; cats.forEach((k, i) => Object.assign(k, old[i])); draw(); throw e; } draw(); };
    const linked = t.branches.filter((b) => b.linked);

    const category = (k) => { const name = input(k?.name, { required: true, maxlength: 60 }); const en = input(k?.name_en, { maxlength: 60 });
      form(k ? 'Kategori' : 'Yeni kategori', [field('Ad', name), field('İngilizce ad', en), k && h('div', { class: 'row' }, [[-1, '‹ Öne al'], [1, 'Arkaya al ›']].map(([d, l]) => h('button', { type: 'button', onclick: guard(async () => { const i = t.categories.indexOf(k); const j = i + d; if (j < 0 || j >= t.categories.length) return; await change(() => { t.categories.splice(i, 1); t.categories.splice(j, 0, k); state.cat = j; }); }) }, l)),
        h('button', { type: 'button', class: 'tehlike', onclick: (e) => { if (k.products.length) { e.target.closest('form').querySelector('[role=alert]').textContent = 'Önce içindeki ürünleri başka kategoriye taşıyın.'; return; } const d = e.target.closest('dialog'); guard(async () => { await change(() => { t.categories.splice(t.categories.indexOf(k), 1); state.cat = 0; }); d.close(); })(); } }, 'Kategoriyi sil'))].filter(Boolean),
      () => change(() => { if (k) Object.assign(k, { name: name.value.trim(), name_en: en.value.trim() }); else { t.categories.push({ name: name.value.trim(), name_en: en.value.trim(), products: [] }); state.cat = t.categories.length - 1; } })); };

    const product = (p, k) => {
      const name = input(p?.name, { required: true, maxlength: 80 }); const cat = h('select', {}, t.categories.map((x, i) => h('option', { value: i, selected: x === k }, x.name))); const price = input(plain(p?.price), { required: true, inputmode: 'decimal' }); const half = input(plain(p?.half_price), { inputmode: 'decimal', placeholder: 'Boş = satılmaz' });
      const vat = h('select', {}, [10, 1, 20, 0].map((v) => h('option', { value: v, selected: v === p?.vat_rate }, `%${v}`))); const outVat = h('select', {}, h('option', { value: '' }, 'Aynı oran'), [1, 10, 20, 0].map((v) => h('option', { value: v, selected: v === p?.takeaway_vat_rate }, `%${v}`))); const on = check('Satışta', p?.active ?? true); const desc = input(p?.description, { maxlength: 300 });
      const opt = h('textarea', { rows: 3, placeholder: 'Porsiyon*: Tam, Bir buçuk +150 x1.5\nEkstra+: Acı sos, Kaşar +30' }); opt.value = optionsToText(p?.options);
      const contents = h('textarea', { rows: 2, maxlength: 1000, placeholder: 'Un, süt, tereyağı' }); contents.value = p?.contents ?? ''; const kcal = input(p?.kcal, { type: 'number', min: 0, max: 20000 }); const known = check('Alerjen bilgisi girildi', p?.allergens != null);
      const marks = ALLERGENS.map(([key, label]) => { const c = check(label, p?.allergens?.includes(key) ?? false); c.el.addEventListener('change', () => { if (c.value) known.el.querySelector('input').checked = true; }); return [key, c]; });
      const nameEn = input(p?.name_en, { maxlength: 80 }); const descEn = input(p?.description_en, { maxlength: 300 });
      // Reçete satırları. Daha önce yazılan malzeme önerilir ve birimi kendiliğinden gelir.
      const units = new Map(all().flatMap((x) => x.recipe ?? []).map((i) => [low(i.name), i])); const rows = []; const box = h('div', { class: 'satirlar' }); const own = check('Reçeteyi merkez belirlesin', p?.recipe != null);
      const line = (i) => { const n = input(i?.name, { maxlength: 60, list: 'malzemeler', placeholder: 'Malzeme', 'aria-label': 'Malzeme' }); const q = input(i ? String(i.qty).replace('.', ',') : '', { inputmode: 'decimal', placeholder: 'Miktar', 'aria-label': 'Miktar' }); const u = h('select', { 'aria-label': 'Birim' }, [['g', 'gram'], ['ml', 'ml'], ['adet', 'adet']].map(([v, l]) => h('option', { value: v, selected: v === i?.unit }, l)));
        n.addEventListener('change', () => { const f = units.get(low(n.value.trim())); if (f) u.value = f.unit; own.el.querySelector('input').checked = true; }); const r = { n, q, u }; rows.push(r); const el = h('div', {}, n, q, u, h('button', { type: 'button', 'aria-label': 'Malzemeyi çıkar', onclick: () => { rows.splice(rows.indexOf(r), 1); el.remove(); } }, 'Çıkar')); box.append(el); };
      (p?.recipe ?? []).forEach(line); if (!rows.length) line();
      form(p ? p.name : 'Yeni ürün', [field('Ürün adı', name), field('Kategori', cat), h('div', { class: 'ikili' }, field('Fiyat (KDV dahil, TL)', price), field('Yarım porsiyon (TL)', half)), h('div', { class: 'ikili' }, field('KDV', vat), field('Paket ve al götürde KDV', outVat)), on.el, field('Açıklama', desc), field('Seçenekler (* zorunlu, + birden çok)', opt),
        h('details', {}, h('summary', {}, `Reçete${p?.recipe ? `: ${p.recipe.length} malzeme` : ''}`), own.el, h('p', { class: 'muted' }, 'İşaretli değilse şubede yazılı reçeteye dokunulmaz.'), h('datalist', { id: 'malzemeler' }, [...units.values()].map((i) => h('option', { value: i.name }))), box, h('button', { type: 'button', onclick: () => line() }, 'Malzeme ekle')),
        h('details', {}, h('summary', {}, `İçindekiler ve alerjen${p?.allergens == null ? '' : `: ${allergenNames(p.allergens) || 'alerjen yok'}`}`), field('İçindekiler', contents), h('p', { class: 'muted', style: 'margin-top:10px' }, 'İçindeki alerjenler'), h('div', { class: 'ikili' }, marks.map(([, c]) => c.el)), known.el, field('Kalori (porsiyon başına kcal)', kcal)),
        h('details', {}, h('summary', {}, 'İngilizce'), field('İngilizce ad', nameEn), field('İngilizce açıklama', descEn)),
        p && h('button', { type: 'button', class: 'tehlike', onclick: (e) => { const d = e.target.closest('dialog'); guard(async () => { await change(() => { k.products.splice(k.products.indexOf(p), 1); }); d.close(); })(); } }, 'Şablondan çıkar'), p && h('p', { class: 'muted' }, 'Şablondan çıkan ürüne şubede dokunulmaz. Şubelerde de kapatmak için “Satışta” işaretini kaldırıp gönderin.')].filter(Boolean), async () => {
        const recipe = own.value ? rows.filter((r) => r.n.value.trim()).map((r) => { const qty = Number(r.q.value.trim().replace(',', '.')); if (!(qty > 0)) throw new Error(`${r.n.value}: miktarı yazın`); return { name: r.n.value.trim(), unit: r.u.value, qty }; }) : null;
        const was = p && low(p.name) !== low(name.value.trim()) ? [...(p.was ?? []), p.name] : p?.was ?? [];
        const next = { name: name.value.trim(), was, price: kurus(price.value, 'Fiyat'), half_price: half.value.trim() ? kurus(half.value, 'Yarım porsiyon') : null, vat_rate: Number(vat.value), takeaway_vat_rate: outVat.value === '' ? null : Number(outVat.value), active: on.value, description: desc.value, contents: contents.value, kcal: kcal.value ? Number(kcal.value) : null, allergens: known.value ? marks.filter(([, c]) => c.value).map(([x]) => x) : null, name_en: nameEn.value, description_en: descEn.value, recipe,
          options: textToOptions(opt.value, (n) => { const x = all().find((y) => low(y.name) === low(n)); return x && { name: x.name, part: x.name }; }) };
        const to = t.categories[Number(cat.value)];
        await change(() => { if (p && to === k) k.products.splice(k.products.indexOf(p), 1, next); else { if (p) k.products.splice(k.products.indexOf(p), 1); to.products.push(next); to.products.sort((a, b) => a.name.localeCompare(b.name, 'tr')); } });
      });
    };
    const raise = () => { const pct = input('', { required: true, inputmode: 'decimal', placeholder: '10 veya -5' }); const step = h('select', {}, [[100, '1 TL'], [500, '5 TL'], [1000, '10 TL'], [50, '50 kuruş']].map(([v, l]) => h('option', { value: v }, l))); const where = h('select', {}, h('option', { value: '' }, 'Bütün menü'), t.categories.map((k, i) => h('option', { value: i }, k.name)));
      form('Toplu fiyat değişikliği', [field('Yüzde (indirim için eksi yazın)', pct), field('Nereye', where), field('Yuvarlama', step), h('p', { class: 'muted' }, 'Yalnız şablon değişir. Şubelere gitmesi için sonra “Şubelere gönder” deyin.')], async () => { const v = Number(pct.value.trim().replace(',', '.')); if (!v || v < -90 || v > 500) throw new Error('Yüzde -90 ile 500 arasında olmalı'); const s = Number(step.value); const n = (x) => (x == null ? null : Math.max(0, Math.round((x * (100 + v)) / 100 / s) * s));
        await change(() => { for (const k of where.value ? [t.categories[Number(where.value)]] : t.categories) k.products = k.products.map((p) => ({ ...p, price: n(p.price), half_price: n(p.half_price) || null })); }); }, 'Uygula'); };
    const branches = (after) => { const boxes = t.branches.map((b) => ({ b, c: check(b.name + (b.other ? ` (şimdi: ${b.other})` : ''), b.linked) }));
      form('Bu şablonu kullanan şubeler', [boxes.map((x) => x.c.el), h('p', { class: 'muted' }, 'Bir şube tek şablona bağlıdır. Farklı fiyatlı şubeler (AVM, havalimanı) için ayrı şablon açın.')].flat(), async () => { await api(`/templates/${id}${scope()}`, { restaurant_ids: boxes.filter((x) => x.c.value).map((x) => x.b.id) }, 'PUT'); await open(id); after?.(); }); };
    const publish = () => { if (!linked.length) { branches(); return; } const prices = check('Fiyatlar da gitsin', true); const closed = all().filter((p) => !p.active).length;
      form('Şubelere gönder', [h('p', {}, `${all().length - closed} ürün şu şubelere gidecek: ${linked.map((b) => b.name).join(', ')}.`), closed ? h('p', {}, `${closed} ürün bu şubelerde satıştan kalkacak.`) : null, prices.el, h('p', { class: 'muted' }, 'Aynı adlı ürün güncellenir, olmayan eklenir. Şubenin kendi eklediği ürünlere ve fotoğraflara dokunulmaz.')].filter(Boolean), async () => { await api(`/templates/${id}/publish${scope()}`, { prices: prices.value }); await open(id); }, 'Gönder'); };
    const manage = () => { const name = input(t.name, { required: true, maxlength: 60 }); form('Şablon', [field('Ad', name), h('button', { type: 'button', class: 'tehlike', onclick: (e) => { if (e.target.dataset.sure) { const d = e.target.closest('dialog'); guard(async () => { await api(`/templates/${id}${scope()}`, undefined, 'DELETE'); d.close(); await home(); })(); } else { e.target.dataset.sure = 1; e.target.textContent = 'Emin misiniz? Silmek için bir daha dokunun'; } } }, 'Şablonu sil'), h('p', { class: 'muted' }, 'Silinirse şubelerin menüsü olduğu gibi kalır.')], async () => { await api(`/templates/${id}${scope()}`, { name: name.value }, 'PUT'); await open(id); }); };

    // Fiyat listede yazılır; kutudan çıkınca kaydolur.
    const priceBox = (p) => { const i = input(plain(p.price), { inputmode: 'decimal', class: 'fiyat', 'aria-label': `${p.name} fiyatı`, onkeydown: (e) => { if (e.key === 'Enter') { const boxes = [...document.querySelectorAll('.fiyat')]; (boxes[boxes.indexOf(i) + 1] ?? i).focus(); i.blur(); } }, onfocus: () => i.select(), onchange: guard(async () => { let v; try { v = kurus(i.value, p.name); } catch (e) { i.value = plain(p.price); throw e; } const old = p.price; p.price = v; try { await save(); i.value = plain(v); pending(); } catch (e) { p.price = old; i.value = plain(old); throw e; } }) }); return i; };
    const status = h('p', { class: 'muted' }); const pending = (now = true) => { status.textContent = !t.published_at ? 'Henüz şubelere gönderilmedi.' : now || new Date(t.updated_at) > new Date(t.published_at) ? `Gönderilmemiş değişiklik var. Son gönderim: ${when(t.published_at)}` : `Şubelerle aynı. Son gönderim: ${when(t.published_at)}`; status.className = !t.published_at || now || new Date(t.updated_at) > new Date(t.published_at) ? 'bekliyor' : 'muted'; };
    const tabs = h('div', { class: 'sekmeler' }); const body = h('div', { class: 'urunler' });
    const draw = () => {
      pending(false); const q = low(state.q.trim()); const k = t.categories[state.cat] ?? t.categories[0];
      tabs.replaceChildren(...t.categories.map((x, i) => h('button', { 'aria-pressed': String(!q && x === k), onclick: () => { state.cat = i; state.q = ''; search.value = ''; draw(); } }, x.name, h('small', {}, String(x.products.length)))), h('button', { class: 'ek', onclick: () => category() }, '+ Kategori'));
      const list = q ? t.categories.flatMap((x) => x.products.filter((p) => low(p.name).includes(q)).map((p) => [p, x])) : (k?.products ?? []).map((p) => [p, k]);
      body.replaceChildren(h('div', { class: 'baslik' }, h('h2', {}, q ? `“${state.q}” için ${list.length} ürün` : k?.name ?? 'Önce bir kategori açın'), !q && k && h('button', { onclick: () => category(k) }, 'Kategoriyi düzenle'), k && h('button', { class: 'ek', onclick: () => product(null, k) }, '+ Ürün')),
        ...list.map(([p, x]) => h('div', { class: `urun${p.active ? '' : ' kapali'}` }, h('button', { onclick: () => product(p, x), 'aria-label': `${p.name} düzenle` }, h('b', {}, p.name), h('small', {}, [!p.active && 'Satışta değil', p.half_price != null && `Yarım ${tl(p.half_price)}`, p.options.length && `${p.options.length} seçenek grubu`, p.recipe && (p.recipe.length ? `${p.recipe.length} malzemeli reçete` : 'Reçetesiz'), p.allergens == null ? 'Alerjen girilmedi' : allergenNames(p.allergens) || 'Alerjen yok'].filter(Boolean).join(' · '))), priceBox(p), h('span', {}, 'TL'))), ...(list.length ? [] : [h('p', { class: 'muted' }, q ? 'Bu adda ürün yok.' : k ? 'Bu kategoride ürün yok.' : '')]));
    };
    const search = h('input', { type: 'search', placeholder: 'Ürün ara', 'aria-label': 'Ürün ara', value: state.q, oninput: () => { state.q = search.value; draw(); } });
    view().replaceChildren(h('div', { class: 'top' }, h('div', {}, h('button', { onclick: home }, '‹ Şablonlar'), h('h1', { style: 'margin-top:8px' }, t.name), status), h('div', { class: 'row' }, h('button', { onclick: manage }, 'Şablon ayarı'), h('button', { onclick: raise }, 'Toplu fiyat'), h('button', { onclick: () => branches() }, linked.length ? `${linked.length} şube bağlı` : 'Şube bağla'), h('button', { class: 'gonderTus', onclick: publish }, icon('send'), 'Şubelere gönder'))),
      h('section', { class: 'sablon' }, h('div', {}, search, tabs), body));
    draw();
  }
  const views = { templates: ['Menü şablonu', async (el) => {
    if (state.id) { const id = state.id; state.id = null; try { await open(id); return; } catch { /* şablon silinmiş veya firma değişmiş: liste açılır */ } }
    const list = await api('/templates');
    el.replaceChildren(h('div', { class: 'top' }, h('h1', {}, 'Menü şablonu'), h('button', { class: 'primary', onclick: create }, 'Yeni şablon')),
      list.length ? h('div', { class: 'sablonlar' }, list.map((t) => h('button', { onclick: () => guard(open)(t.id) }, h('b', {}, t.name), h('span', {}, `${t.products} ürün`), h('span', {}, t.branches.length ? t.branches.join(', ') : 'Bağlı şube yok'), h('small', { class: !t.published_at || new Date(t.updated_at) > new Date(t.published_at) ? 'bekliyor' : 'muted' }, !t.published_at ? 'Henüz gönderilmedi' : new Date(t.updated_at) > new Date(t.published_at) ? 'Gönderilmemiş değişiklik var' : `Şubelerle aynı, ${when(t.published_at)}`))))
        : h('section', {}, h('h2', {}, 'Menünüzü tek yerden yönetin'), h('p', {}, 'Fiyat, seçenek, alerjen ve reçeteyi burada bir kez yazın; seçtiğiniz bütün şubelere gitsin.'), h('p', { class: 'muted', style: 'margin:8px 0 14px' }, 'En kolayı, menüsü hazır bir şubeden başlamaktır.'), h('button', { class: 'primary', onclick: create }, 'İlk şablonu oluştur')));
  }] };
  return views;
};
