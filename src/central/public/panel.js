const $ = (id) => document.getElementById(id);
const tl = (k) => (k / 100).toLocaleString('tr-TR', { style: 'currency', currency: 'TRY' });
const when = (d) => (d ? new Date(d).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }) : 'Hiç bağlanmadı');
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'class') el.className = v; else if (k === 'value') el.value = v; else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(3).filter((c) => c != null && c !== false));
  return el;
}
async function api(path, body, method = body ? 'POST' : 'GET') {
  const res = await fetch(`/api/panel${path}`, { method, headers: { 'content-type': 'application/json', 'x-panel': '1' }, body: body && JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? 'İşlem yapılamadı');
  return data;
}
const guard = (fn) => async (...a) => { try { $('error').textContent = ''; await fn(...a); } catch (e) { $('error').textContent = e.message; } };
const table = (head, rows, empty) => (rows.length ? h('table', {}, h('tr', {}, head.map(([t, n]) => h('th', { class: n && 'n' }, t))), rows.map((r) => h('tr', {}, r.map((v, i) => h('td', { class: head[i][1] && 'n' }, v))))) : h('p', { class: 'muted' }, empty));
function form(title, fields, save, label = 'Kaydet') {
  const error = h('p', { class: 'stale', role: 'alert' });
  const d = h('dialog', { onclose: () => d.remove() }, h('form', { onsubmit: async (e) => { e.preventDefault(); try { await save(); d.close(); } catch (x) { error.textContent = x.message; } } },
    h('h2', {}, title), fields, error, h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => d.close() }, 'Vazgeç'), save && h('button', { class: 'primary' }, label))));
  document.body.append(d); d.showModal();
}
const field = (label, el) => h('label', { class: 'f' }, label, el);
const check = (label, checked) => { const i = h('input', { type: 'checkbox', checked, style: 'min-height:20px;width:20px' }); return { el: h('label', { class: 'row' }, i, label), get value() { return i.checked; } }; };
const showKey = (title, key) => form(title, [h('p', {}, 'Bu anahtar bir daha gösterilmez. Şimdi kopyalayın:'), h('code', {}, key)], async () => {}, 'Kopyaladım');

const views = {
  summary: ['Özet', async (el, day = '') => {
    const d = await api(`/summary${day && `?day=${day}`}`);
    el.replaceChildren(h('div', { class: 'top' }, h('h1', {}, 'Özet'), h('input', { type: 'date', 'aria-label': 'Gün', value: d.day, onchange: guard((e) => e.target.value && views.summary[1](el, e.target.value)) })),
      h('section', {}, h('p', { class: 'muted' }, 'Toplam tahsilat'), h('div', { class: 'sum' }, tl(d.restaurants.reduce((a, r) => a + r.total, 0)))),
      h('section', {}, h('h2', {}, 'Şubeler'), table([['Şube'], ['Tahsilat', 1], ['Nakit', 1], ['Kart', 1], ['Adisyon', 1], ['İptal', 1], ['İkram', 1], ['İndirim', 1], ['Kasa farkı', 1], ['Kritik stok', 1], ['Son bağlantı']],
        d.restaurants.map((r) => [r.name, tl(r.total), tl(r.cash), tl(r.card), r.orders, tl(r.voids), tl(r.comps), tl(r.discounts), h('span', { class: r.cash_diff ? 'stale' : '' }, r.cash_diff == null ? '–' : tl(r.cash_diff)), r.low_stock || '–',
          h('span', { class: r.stale ? 'stale' : '' }, when(r.last_seen_at) + (r.stale && r.last_seen_at ? ' (bağlantı yok)' : ''))]), 'Henüz şube yok.')),
      h('section', {}, h('h2', {}, 'En çok kazandıran ürünler'), table([['Ürün'], ['Adet', 1], ['Tutar', 1]], d.products.map((p) => [p.name, p.qty, tl(p.total)]), 'Bu gün satış yok.')));
  }],
  menu: ['Menü ve fiyat', async (el) => {
    const { products, waiting } = await api('/menu');
    const edit = (p) => {
      const price = h('input', { inputmode: 'decimal', required: true, value: (p.branches[0].price / 100).toFixed(2).replace('.', ',') });
      const active = check('Satışta', p.branches.some((b) => b.active));
      const boxes = p.branches.map((b) => ({ id: b.restaurant_id, c: check(`${b.restaurant} (${tl(b.price)})`, true) }));
      form(p.name, [field('Yeni fiyat (TL)', price), active.el, h('p', { class: 'muted' }, 'Uygulanacak şubeler'), boxes.map((b) => b.c.el)], async () => {
        const v = Math.round(Number(price.value.replace(/\.(?=\d{3})/g, '').replace(',', '.')) * 100);
        if (!Number.isInteger(v)) throw new Error('Fiyatı 120,50 gibi yazın');
        await api('/menu', { name: p.name, price: v, active: active.value, restaurant_ids: boxes.filter((b) => b.c.value).map((b) => b.id) }); show('menu');
      }, 'Şubelere gönder');
    };
    el.replaceChildren(h('div', { class: 'top' }, h('h1', {}, 'Menü ve fiyat'), waiting ? h('span', { class: 'muted' }, `${waiting} değişiklik şubeye ulaşmayı bekliyor`) : null),
      h('section', {}, table([['Ürün'], ['Şube', 1], ['Fiyat', 1], ['', 1]], products.map((p) => { const prices = [...new Set(p.branches.map((b) => b.price))].sort((a, b) => a - b); return [p.name, p.branches.length, prices.length > 1 ? `${tl(prices[0])} - ${tl(prices.at(-1))}` : tl(prices[0]), h('button', { 'aria-label': `${p.name} fiyatını değiştir`, onclick: () => edit(p) }, 'Değiştir')]; }), 'Şubelerden menü geldiğinde burada görünür.')));
  }],
  branches: ['Şubeler', async (el) => {
    const list = await api('/branches');
    const edit = (b) => { const name = h('input', { value: b.name, required: true, maxlength: 80 }); const pilot = check('Pilot şube (yeni sürümü önce alır)', b.pilot); const active = check('Etkin', b.active);
      form('Şubeyi düzenle', [field('Ad', name), pilot.el, active.el], async () => { await api(`/branches/${b.id}`, { name: name.value, pilot: pilot.value, active: active.value }, 'PUT'); show('branches'); }); };
    const add = () => { const name = h('input', { required: true, maxlength: 80 }); form('Yeni şube', [field('Restoran adı', name)], async () => { const r = await api('/branches', { name: name.value }); await show('branches'); setTimeout(() => showKey(`${name.value}: şube anahtarı`, r.apiKey)); }, 'Ekle'); };
    const key = (b, kind, text) => form(text, [h('p', {}, b.has_integration || kind === 'sync' ? 'Eski anahtar hemen geçersiz olur.' : 'Yemek platformu köprüsü bu anahtarla sipariş gönderir.')], async () => { const r = await api(`/branches/${b.id}/keys/${kind}`, {}); await show('branches'); setTimeout(() => showKey(`${b.name}: ${text}`, r.key)); }, 'Anahtar oluştur');
    el.replaceChildren(h('div', { class: 'top' }, h('h1', {}, 'Şubeler'), h('button', { class: 'primary', onclick: add }, 'Şube ekle')), h('section', {}, table([['Şube'], ['Sürüm'], ['Durum'], ['QR menü'], ['']], list.map((b) => [b.name + (b.pilot ? ' (pilot)' : '') + (b.active ? '' : ' (kapalı)'), b.app_version ?? '–',
      h('span', { class: b.update_error ? 'stale' : '' }, b.update_error ?? when(b.last_seen_at)), h('a', { href: `/m/${b.slug}`, target: '_blank' }, 'Menüyü aç'),
      h('span', { class: 'row' }, h('button', { onclick: () => edit(b) }, 'Düzenle'), h('button', { onclick: () => key(b, 'sync', 'Şube anahtarını yenile') }, 'Şube anahtarı'), h('button', { onclick: () => key(b, 'integration', 'Entegrasyon anahtarı') }, 'Entegrasyon'))]), 'İlk şubeyi ekleyin.')));
  }],
  releases: ['Güncellemeler', async (el) => {
    const list = await api('/releases');
    const STAGE = { pilot: 'Yalnızca pilot şubeler', all: 'Tüm şubeler', stopped: 'Durduruldu' };
    const edit = (r) => { const stage = h('select', {}, Object.entries(STAGE).map(([v, t]) => h('option', { value: v, selected: v === r.stage }, t))); const urgent = check('Öncelikli (kasada uyarı gösterir)', r.urgent);
      form(`Sürüm ${r.version}`, [field('Kime gitsin', stage), urgent.el], async () => { await api(`/releases/${r.version}`, { stage: stage.value, urgent: urgent.value }, 'PUT'); show('releases'); }); };
    el.replaceChildren(h('h1', {}, 'Güncellemeler'), h('section', {}, table([['Sürüm'], ['Kime gidiyor'], ['Not'], ['Boyut', 1], ['Tarih'], ['']], list.map((r) => [r.version + (r.urgent ? ' (öncelikli)' : ''), STAGE[r.stage], r.notes, `${(r.size / 1048576).toFixed(1)} MB`, when(r.created_at), h('button', { 'aria-label': `${r.version} yönet`, onclick: () => edit(r) }, 'Yönet')]), 'Henüz sürüm yok. Bilgisayarınızda "npm run yayinla" çalıştırın.')));
  }],
};
let current;
const show = guard(async (name) => {
  current = name;
  $('nav').replaceChildren(...Object.entries(views).map(([k, [label]]) => h('button', { 'aria-current': k === name && 'page', onclick: () => show(k) }, label)));
  await views[name][1]($('view'));
});
show('summary');
setInterval(() => { if (current === 'summary' && !document.hidden && !document.activeElement?.matches('input')) guard(() => views.summary[1]($('view'), document.querySelector('input[type=date]')?.value))(); }, 30000);
