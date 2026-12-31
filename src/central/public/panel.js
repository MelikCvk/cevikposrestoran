import { management } from './yonetim.js';
import { founder } from './kurucu.js';
import { reportView } from '/ortak/rapor.js';
import { icon, logo } from '/marka/simge.js';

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
// Seçili firma bütün listeleri süzer. Adresinde company= yazan istek süzgeci kendisi belirler (company= boşsa hepsi).
const FOUNDER = document.body.dataset.alan === 'kurucu';
// Kurucu, müşteriye destek için onun panelini /?firma=... adresiyle açar.
const visiting = FOUNDER ? null : new URLSearchParams(location.search).get('firma');
let company = visiting ?? '';
async function api(path, body, method = body ? 'POST' : 'GET') {
  if (method === 'GET' && company && !path.includes('company=')) path += `${path.includes('?') ? '&' : '?'}company=${company}`;
  const res = await fetch(`/api/panel${path}`, { method, headers: { 'content-type': 'application/json', 'x-panel': '1' }, body: body && JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { loginPage(); return new Promise(() => {}); }
  if (!res.ok) throw new Error(data.error ?? 'İşlem yapılamadı');
  return data;
}
// Oturum bitince de bu ekran açılır; açık pencereler kapanır.
function loginPage() {
  if (document.querySelector('.giris')) return; document.querySelectorAll('dialog').forEach((d) => d.remove());
  const user = h('input', { autocomplete: 'username', autocapitalize: 'none', required: true, maxlength: 40 }); const pass = h('input', { type: 'password', autocomplete: 'current-password', required: true, maxlength: 200 }); const error = h('p', { class: 'stale', role: 'alert' });
  const go = async (e) => { e.preventDefault(); error.textContent = ''; const res = await fetch('/api/panel-giris', { method: 'POST', headers: { 'content-type': 'application/json', 'x-panel': '1' }, body: JSON.stringify({ username: user.value, password: pass.value }) }).catch(() => null); const d = await res?.json().catch(() => ({})); if (!res?.ok) { error.textContent = d?.error ?? 'Bağlantı kurulamadı'; return; } location.replace(d.go === location.pathname ? location.href : d.go); };
  document.body.replaceChildren(h('div', { class: 'giris' }, h('div', { class: 'tanitim' }, logo(FOUNDER ? 'KURUCU' : 'FİRMA PANELİ'), h('p', {}, FOUNDER ? 'Bütün firmalar, lisanslar ve abonelikler' : 'Şubelerinizin satışı, menüsü ve kampanyaları tek yerde'), h('small', {}, FOUNDER ? 'Yalnız ÇevikPOS ekibi içindir.' : 'Kullanıcı adı ve şifrenizi ÇevikPOS verir.')),
    h('form', { onsubmit: go }, h('h1', {}, FOUNDER ? 'Kurucu girişi' : 'Firma girişi'), h('label', { class: 'f' }, 'Kullanıcı adı', user), h('label', { class: 'f' }, 'Şifre', pass), error, h('button', { class: 'primary' }, 'Giriş yap')))); user.focus();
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

// Kod adresiyle birlikte verilir; kasada Ayarlar > Lisans ekranına yazılır.
const showCode = (name, r) => form(`${name}: aktivasyon kodu`, [h('p', {}, 'Kasada Ayarlar > Lisans ekranına yazılır. Tek kullanımlıktır, 14 gün geçerlidir ve bir daha gösterilmez.'), h('code', {}, `${location.host}/${r.code}`), h('button', { type: 'button', onclick: (e) => navigator.clipboard?.writeText(`${location.host}/${r.code}`).then(() => { e.target.textContent = 'Kopyalandı'; }) }, 'Kopyala')], async () => {}, 'Tamam');
const many = (list) => new Set(list.map((x) => x.company)).size > 1; // birden çok firma varsa adı da yazılır
const branchLabel = (b, list) => (many(list) ? `${b.company}: ${b.name}` : b.name);
const picker = (options, value) => h('select', {}, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
let me = {};
const reportState = {};
const views = {
  summary: ['Özet', async (el, day = '') => {
    const d = await api(`/summary${day && `?day=${day}`}`);
    el.replaceChildren(h('div', { class: 'top' }, h('h1', {}, 'Özet'), h('input', { type: 'date', 'aria-label': 'Gün', value: d.day, onchange: guard((e) => e.target.value && views.summary[1](el, e.target.value)) })),
      h('section', {}, h('p', { class: 'muted' }, 'Toplam tahsilat'), h('div', { class: 'sum' }, tl(d.restaurants.reduce((a, r) => a + r.total, 0)))),
      d.restaurants.some((r) => r.alerts.length) ? h('section', {}, h('h2', {}, 'Dikkat edilecekler'), d.restaurants.flatMap((r) => r.alerts.map((a) => h('p', {}, h('b', {}, `${branchLabel(r, d.restaurants)}: `), a)))) : '',
      h('section', {}, h('h2', {}, 'Şubeler'), table([['Şube'], ['Tahsilat', 1], ['Nakit', 1], ['Kart', 1], ['Adisyon', 1], ['İptal', 1], ['İkram', 1], ['İndirim', 1], ['Kasa farkı', 1], ['Kritik stok', 1], ['Son bağlantı']],
        d.restaurants.map((r) => [branchLabel(r, d.restaurants), tl(r.total), tl(r.cash), tl(r.card), r.orders, tl(r.voids), tl(r.comps), tl(r.discounts), h('span', { class: r.cash_diff ? 'stale' : '' }, r.cash_diff == null ? '–' : tl(r.cash_diff)), r.low_stock || '–',
          h('span', { class: r.stale ? 'stale' : '' }, when(r.last_seen_at) + (r.stale && r.last_seen_at ? ' (bağlantı yok)' : ''))]), 'Henüz şube yok.')),
      h('section', {}, h('h2', {}, 'En çok kazandıran ürünler'), table([['Ürün'], ['Adet', 1], ['Tutar', 1]], d.products.map((p) => [p.name, p.qty, tl(p.total)]), 'Bu gün satış yok.')));
  }],
  reports: ['Raporlar', async (el) => {
    if (reportState.company !== company) Object.assign(reportState, { company, branch: '' });
    const path = (q) => `/reports?${q}`;
    await reportView(el, reportState, { load: (q) => api(path(q)), href: (q) => `/api/panel${path(q)}${company && `&company=${company}`}` });
  }],
  companies: ['Firmalar', async (el) => {
    const list = await api('/companies?company=');
    const F = [['name', 'Firma adı', { required: true, maxlength: 80 }], ['contact', 'Yetkili', { maxlength: 80 }], ['phone', 'Telefon', { maxlength: 30, inputmode: 'tel' }], ['legal_name', 'Fatura unvanı', { maxlength: 200 }], ['tax_office', 'Vergi dairesi', { maxlength: 80 }], ['tax_no', 'Vergi veya TC kimlik no', { maxlength: 11, inputmode: 'numeric' }], ['address', 'Adres', { maxlength: 300 }]];
    const inputs = (c) => F.map(([k, t, p]) => [k, h('input', { ...p, value: c?.[k] ?? '' }), t]); const values = (i) => Object.fromEntries(i.map(([k, e]) => [k, e.value])); const fields = (i, open = false) => [...i.slice(0, 3).map(([, e, t]) => field(t, e)), h('details', { open }, h('summary', {}, 'Fatura bilgileri'), i.slice(3).map(([, e, t]) => field(t, e)))];
    const add = async () => { const lic = await ours.licenseFields(); const i = inputs(); const b = h('input', { required: true, maxlength: 80, placeholder: 'Merkez' }); const trial = h('input', { type: 'number', min: 1, max: 365, placeholder: 'Boş = süre konmaz' });
      const [name, who, phone, bill] = fields(i); form('Yeni firma', [name, who, phone, field('İlk şubenin adı', b), ...lic.el, field('Ücretsiz süre (gün)', trial), bill], async () => {
        const c = await api('/companies', values(i)); const x = await api('/branches', { name: b.value, company_id: c.id }); const r = await api(`/branches/${x.id}/activation`, { ...lic.value, trial_days: trial.value ? Number(trial.value) : null });
        await show('companies'); setTimeout(() => showCode(`${values(i).name}, ${b.value}`, r)); }, 'Ekle'); };
    const edit = (c) => { const i = inputs(c); const on = check('Müşterimiz', c.active);
      form(c.name, [...fields(i, !!(c.legal_name || c.tax_no)), on.el, h('p', { class: 'muted' }, 'İşareti kaldırırsanız firmanın bütün şubelerinin merkez bağlantısı kapanır. Kasalar satışa devam eder. Yeniden açarsanız şubeleri Şubeler ekranından tek tek açın.')], async () => { await api(`/companies/${c.id}`, { ...values(i), active: on.value }, 'PUT'); show('companies'); }); };
    const open = (c) => { company = c.id; show('branches'); }; const visit = (c) => window.open(`/?firma=${c.id}`, '_blank');
    const state = (c) => (c.days_left == null ? 'Takip edilmiyor' : c.days_left < 0 ? `${-c.days_left} gün gecikti` : `${c.days_left} gün kaldı`);
    el.replaceChildren(h('div', { class: 'top' }, h('h1', {}, 'Firmalar'), h('button', { class: 'primary', onclick: guard(add) }, 'Firma ekle')), h('section', {}, table([['Firma'], ['Yetkili'], ['Şube', 1], ['Bağlantısız', 1], ['Aylık toplam', 1], ['En yakın ödeme'], ['']], list.map((c) => [c.name + (c.active ? '' : ' (kapalı)'), [c.contact, c.phone].filter(Boolean).join(', ') || '–', c.branches, h('span', { class: c.offline ? 'stale' : '' }, c.offline || '–'), tl(c.monthly),
      h('span', { class: c.days_left != null && c.days_left <= 7 ? 'stale' : '' }, state(c)), h('span', { class: 'row' }, h('button', { 'aria-label': `${c.name} şubeleri`, onclick: () => open(c) }, 'Şubeleri'), c.active && h('button', { 'aria-label': `${c.name} panelini aç`, onclick: () => visit(c) }, 'Panelini aç'), h('button', { 'aria-label': `${c.name} düzenle`, onclick: () => edit(c) }, 'Düzenle'))]), 'İlk müşterinizi ekleyin.')));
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
    const add = guard(async () => {
      const [cats, branches] = await Promise.all([api('/categories'), api('/branches')]);
      const name = h('input', { required: true, maxlength: 80 }); const cat = h('input', { required: true, maxlength: 60, list: 'kategoriler' }); const price = h('input', { inputmode: 'decimal', required: true }); const desc = h('input', { maxlength: 300 });
      const vat = h('select', {}, [10, 1, 20, 0].map((v) => h('option', { value: v }, `%${v}`))); const open = branches.filter((b) => b.active); const boxes = open.map((b) => ({ id: b.id, c: check(branchLabel(b, open), !many(open)) }));
      form('Yeni ürün', [field('Ürün adı', name), field('Kategori (yoksa açılır)', cat), h('datalist', { id: 'kategoriler' }, cats.map((c) => h('option', { value: c }))), field('Fiyat (KDV dahil, TL)', price), field('KDV', vat), field('Açıklama ve alerjenler', desc), h('p', { class: 'muted' }, 'Eklenecek şubeler'), boxes.map((b) => b.c.el)], async () => {
        const v = Math.round(Number(price.value.replace(/\.(?=\d{3})/g, '').replace(',', '.')) * 100); if (!Number.isInteger(v)) throw new Error('Fiyatı 120,50 gibi yazın');
        await api('/products', { name: name.value, category: cat.value, price: v, vat_rate: Number(vat.value), description: desc.value, restaurant_ids: boxes.filter((b) => b.c.value).map((b) => b.id) }); show('menu');
      }, 'Şubelere gönder');
    });
    el.replaceChildren(h('div', { class: 'top' }, h('h1', {}, 'Menü ve fiyat'), h('button', { class: 'primary', onclick: add }, 'Yeni ürün'), waiting ? h('span', { class: 'muted' }, `${waiting} değişiklik şubeye ulaşmayı bekliyor`) : null),
      h('section', {}, table([['Ürün'], ...(many(products) ? [['Firma']] : []), ['Şube', 1], ['Fiyat', 1], ['', 1]], products.map((p) => { const prices = [...new Set(p.branches.map((b) => b.price))].sort((a, b) => a - b); return [p.name, ...(many(products) ? [p.company] : []), p.branches.length, prices.length > 1 ? `${tl(prices[0])} - ${tl(prices.at(-1))}` : tl(prices[0]), h('button', { 'aria-label': `${p.name} fiyatını değiştir`, onclick: () => edit(p) }, 'Değiştir')]; }), 'Şubelerden menü geldiğinde burada görünür.')));
  }],
  branches: ['Şubeler', async (el) => {
    const [list, firms] = await Promise.all([api('/branches'), api('/companies?company=')]); const firmPick = (v) => picker(firms.filter((f) => f.active || f.id === v).map((f) => [f.id, f.name]), v);
    const makeCode = (id, trial, lic) => api(`/branches/${id}/activation`, { ...lic.value, trial_days: trial.value ? Number(trial.value) : null });
    const trialInput = () => h('input', { type: 'number', min: 1, max: 365, placeholder: 'Boş = süre konmaz' });
    const add = async () => { const lic = await ours.licenseFields(); const name = h('input', { required: true, maxlength: 80 }); const trial = trialInput(); const firm = firmPick(company); form('Yeni şube', [field('Firma', firm), field('Şube adı', name), ...lic.el, field('Ücretsiz süre (gün)', trial)], async () => { const b = await api('/branches', { name: name.value, company_id: firm.value }); const r = await makeCode(b.id, trial, lic); await show('branches'); setTimeout(() => showCode(name.value, r)); }, 'Ekle'); };
    el.replaceChildren(h('div', { class: 'top' }, h('h1', {}, 'Şubeler'), firms.some((f) => f.active) ? h('button', { class: 'primary', onclick: guard(add) }, 'Şube ekle') : h('button', { class: 'primary', onclick: () => show('companies') }, 'Önce firma ekle')), h('section', {}, table([['Firma'], ['Şube'], ['Sürüm'], ['Durum'], ['QR menü'], ['']], list.map((b) => [b.company, b.name + (b.pilot ? ' (pilot)' : '') + (b.active ? '' : ' (kapalı)'), b.app_version ?? '–',
      h('span', { class: b.update_error ? 'stale' : '' }, b.update_error ?? when(b.last_seen_at)), h('a', { href: `/m/${b.slug}`, target: '_blank' }, 'Menüyü aç'),
      h('button', { class: 'primary', 'aria-label': `${b.name} kartını aç`, onclick: guard(() => ours.card(b.id)) }, 'Aç')]), 'İlk şubeyi ekleyin.')));
  }],
  platforms: ['Yemek platformları', async (el) => {
    const [d, branches] = await Promise.all([api('/platforms'), api('/branches')]);
    const nameOf = (id) => d.platforms.find((p) => p.id === id)?.name ?? id;
    const pick = (options, value) => h('select', {}, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t)));
    const edit = (l, branch, platform) => {
      const p = d.platforms.find((x) => x.id === platform);
      const inputs = p.fields.map(([f, label, kind]) => [f, field(label, Array.isArray(kind) ? pick([...(l ? [['', 'Değiştirme']] : []), ...kind.map((k) => [k, { canli: 'Canlı', test: 'Test' }[k] ?? k])], '') : h('input', { type: kind === 'gizli' ? 'password' : 'text', autocomplete: 'off', required: !l, maxlength: 500, placeholder: l ? 'Değişmeyecekse boş bırakın' : null }))]);
      const prep = h('input', { type: 'number', min: 5, max: 120, required: true, value: String(l?.prep_minutes ?? 30) });
      const auto = check('Mutfak ekranı yoksa süre dolunca "hazır" bildir', l?.auto_ready ?? false); const active = check('Etkin', l?.active ?? true);
      form(`${nameOf(platform)}: ${l?.restaurant ?? branches.find((b) => b.id === branch).name}`, [p.hint ? h('p', { class: 'muted' }, p.hint) : null, p.setup.map(([label, v]) => [h('p', {}, label), h('code', {}, v.replace('{origin}', location.origin).replace('{branch}', branch))]), inputs.map(([, e]) => e), field('Hazırlama süresi (dakika)', prep), auto.el, active.el].flat(2).filter(Boolean), async () => {
        await api(`/platforms/${branch}/${platform}`, { credentials: Object.fromEntries(inputs.map(([f, e]) => [f, e.querySelector('input,select').value])), prep_minutes: Number(prep.value), auto_ready: auto.value, active: active.value }, 'PUT'); show('platforms');
      }, 'Bağlantıyı dene ve kaydet');
    };
    const add = () => { const b = pick(branches.filter((x) => x.active).map((x) => [x.id, branchLabel(x, branches)])); const p = pick(d.platforms.map((x) => [x.id, x.name]));
      form('Platform bağla', [field('Şube', b), field('Platform', p)], async () => { const [x, y] = [b.value, p.value]; if (d.links.some((l) => l.restaurant_id === x && l.platform === y)) throw new Error('Bu şube zaten bağlı. Listeden düzenleyin.'); setTimeout(() => edit(null, x, y)); }, 'Devam'); };
    const remove = (l) => form(`${nameOf(l.platform)} bağlantısını kaldır`, [h('p', {}, `${l.restaurant} bu platformdan sipariş almayı bırakır, ürün eşleştirmeleri silinir.`)], async () => { await api(`/platforms/${l.restaurant_id}/${l.platform}`, null, 'DELETE'); show('platforms'); }, 'Kaldır');
    const match = async (l) => {
      const r = await api(`/platforms/${l.restaurant_id}/${l.platform}/products`);
      const rows = r.items.map((i) => ({ i, s: pick([['', 'Eşleşmedi'], ...r.products.map((p) => [p.id, `${p.name} (${tl(p.price)})`])], i.product_id ?? '') }));
      form(`${l.restaurant}: ${nameOf(l.platform)} ürünleri`, [h('p', { class: 'muted' }, 'Eşleşmeyen ürün yine sipariş olarak gelir, ama stoktan düşmez ve tükenince platformda kapanmaz.'), rows.map(({ i, s }) => field(`${i.name}${i.price == null ? '' : ` (${tl(i.price)})`}`, s))], async () => {
        const items = rows.filter(({ i, s }) => s.value !== (i.product_id ?? '')).map(({ i, s }) => ({ external_id: i.external_id, product_id: s.value || null }));
        if (items.length) await api(`/platforms/${l.restaurant_id}/${l.platform}/products`, { items }, 'PUT'); show('platforms'); });
    };
    el.replaceChildren(h('div', { class: 'top' }, h('h1', {}, 'Yemek platformları'), d.ready && branches.some((b) => b.active) ? h('button', { class: 'primary', onclick: add }, 'Platform bağla') : null),
      d.ready ? '' : h('p', { class: 'stale' }, 'Sunucu ayarında PLATFORM_KEY yok. Eklenmeden platform bağlanamaz.'),
      h('section', {}, table([['Şube'], ['Platform'], ['Durum'], ['Son 24 saat', 1], ['Ürün', 1], ['']], d.links.map((l) => [l.restaurant, nameOf(l.platform) + (l.active ? '' : ' (kapalı)'),
        h('span', { class: l.last_error || l.order_error ? 'stale' : '' }, l.last_error ?? (l.order_error ? `Sipariş bildirimi: ${l.order_error}` : l.last_ok_at ? `Çalışıyor, ${when(l.last_ok_at)}` : 'İlk bağlantı bekleniyor')), `${l.orders} sipariş`, l.unmatched ? h('span', { class: 'stale' }, `${l.unmatched} eşleşmedi`) : l.products,
        h('span', { class: 'row' }, h('button', { 'aria-label': `${l.restaurant} ${nameOf(l.platform)} ürünleri`, onclick: guard(() => match(l)) }, 'Ürünler'), h('button', { 'aria-label': `${l.restaurant} ${nameOf(l.platform)} düzenle`, onclick: () => edit(l, l.restaurant_id, l.platform) }, 'Düzenle'), h('button', { 'aria-label': `${l.restaurant} ${nameOf(l.platform)} kaldır`, onclick: () => remove(l) }, 'Kaldır'))]), 'Bağlı platform yok.')));
  }],
  owners: ['Patronlar', async (el) => {
    const [list, all] = await Promise.all([api('/owners'), api('/branches?company=')]); const firms = [...new Map(all.map((b) => [b.company_id, b.company]))];
    const showPass = (username, password) => form('Giriş bilgileri', [h('p', {}, 'Şifre bir daha gösterilmez. Restoran sahibine iletin:'), h('code', {}, `${location.origin}/patron/`), h('code', {}, `Kullanıcı adı: ${username}`), h('code', {}, `Şifre: ${password}`)], async () => {}, 'Kopyaladım');
    const edit = (o) => {
      const username = h('input', { required: true, maxlength: 40, autocapitalize: 'none' }); const name = h('input', { value: o?.name ?? '', required: true, maxlength: 60 }); const active = check('Girebilir', o?.active ?? true);
      const boxes = all.filter((b) => b.active || o?.restaurant_ids.includes(b.id)).map((b) => ({ id: b.id, c: check(branchLabel(b, all), o?.restaurant_ids.includes(b.id)) }));
      const whole = firms.map(([id, name]) => ({ id, c: check(name, o ? o.company_ids.includes(id) : id === company) }));
      form(o ? `Patron: ${o.username}` : 'Patron hesabı', [o ? null : field('Kullanıcı adı', username), field('Ad', name), h('p', { class: 'muted' }, 'Bütün şubelerini göreceği firma (yeni açılanlar dahil)'), whole.map((b) => b.c.el), h('details', { open: !!o?.restaurant_ids.length }, h('summary', {}, 'Yalnız belirli şubeler'), boxes.map((b) => b.c.el)), o ? active.el : null].filter(Boolean), async () => {
        const body = { username: username.value, name: name.value, active: active.value, company_ids: whole.filter((b) => b.c.value).map((b) => b.id), restaurant_ids: boxes.filter((b) => b.c.value).map((b) => b.id) };
        const r = await api(o ? `/owners/${o.id}` : '/owners', body, o ? 'PUT' : 'POST'); await show('owners'); if (!o) setTimeout(() => showPass(username.value.trim().toLowerCase(), r.password)); });
    };
    const reset = (o) => form('Yeni şifre', [h('p', {}, `${o.name} için yeni şifre oluşturulur, açık oturumları kapanır.`)], async () => { const r = await api(`/owners/${o.id}/password`, {}); setTimeout(() => showPass(o.username, r.password)); }, 'Şifre oluştur');
    el.replaceChildren(h('div', { class: 'top' }, h('h1', {}, 'Patronlar'), h('button', { class: 'primary', onclick: () => edit() }, 'Patron ekle')), h('p', { class: 'muted' }, 'Restoran sahibi cirosunu telefondan /patron/ adresinde görür. Hiçbir şeyi değiştiremez.'),
      h('section', {}, table([['Ad'], ['Kullanıcı adı'], ['Şubeler'], ['']], list.map((o) => [o.name + (o.active ? '' : ' (kapalı)'), o.username, h('span', { style: 'white-space:normal' }, [...firms.filter(([id]) => o.company_ids.includes(id)).map(([, n]) => `${n} (bütün şubeler)`), ...all.filter((b) => o.restaurant_ids.includes(b.id)).map((b) => branchLabel(b, all))].join(', ')), h('span', { class: 'row' }, h('button', { onclick: () => edit(o) }, 'Düzenle'), h('button', { onclick: () => reset(o) }, 'Yeni şifre'))]), 'Henüz patron hesabı yok.')));
  }],
  subscriptions: ['Abonelikler', async (el) => {
    const { list, payments } = await api('/subscriptions');
    const kurus = (v) => { const n = Math.round(Number(v.trim().replace(/\.(?=\d{3})/g, '').replace(',', '.')) * 100); if (!v.trim() || !Number.isInteger(n) || n < 0) throw new Error('Tutarı 1.500,00 gibi yazın'); return n; };
    const plain = (k) => (k / 100).toFixed(2).replace('.', ','); const date = (d) => (d ? new Date(`${d}T12:00`).toLocaleDateString('tr-TR') : '–');
    const edit = (r) => { const contact = h('input', { value: r.contact, maxlength: 200, placeholder: 'Ad, telefon' }); const fee = h('input', { value: plain(r.monthly_fee), inputmode: 'decimal' }); const until = h('input', { type: 'date', value: r.paid_until ?? '' });
      form(`${r.name}: abonelik`, [field('Yetkili ve telefon', contact), field('Aylık ücret (TL)', fee), field('Ödenen son gün (boş = takip edilmez)', until)], async () => { await api(`/subscriptions/${r.id}`, { contact: contact.value, monthly_fee: kurus(fee.value), paid_until: until.value || null }, 'PUT'); show('subscriptions'); }); };
    const pay = (r) => { const months = h('input', { type: 'number', min: 1, max: 36, value: '1', required: true }); const amount = h('input', { value: plain(r.monthly_fee), inputmode: 'decimal', required: true }); const note = h('input', { maxlength: 200, placeholder: 'Havale, fatura no' });
      months.addEventListener('input', () => { amount.value = plain(r.monthly_fee * (Number(months.value) || 1)); });
      form(`${r.name}: ödeme`, [field('Kaç ay', months), field('Alınan tutar (TL)', amount), field('Not', note)], async () => { await api(`/subscriptions/${r.id}/payments`, { months: Number(months.value), amount: kurus(amount.value), note: note.value }); show('subscriptions'); }, 'Ödemeyi işle'); };
    const firms = [...Map.groupBy(list.filter((r) => r.active), (r) => r.company_id)].filter(([, l]) => l.length > 1).map(([id, l]) => ({ id, name: l[0].company, n: l.length, fee: l.reduce((a, r) => a + r.monthly_fee, 0) }));
    const payAll = (f) => { const months = h('input', { type: 'number', min: 1, max: 36, value: '1', required: true }); const amount = h('input', { value: plain(f.fee), inputmode: 'decimal', required: true }); const note = h('input', { maxlength: 200, placeholder: 'Havale, fatura no' }); months.addEventListener('input', () => { amount.value = plain(f.fee * (Number(months.value) || 1)); });
      form(`${f.name}: ${f.n} şube için ödeme`, [field('Kaç ay', months), field('Alınan toplam (TL)', amount), field('Not', note), h('p', { class: 'muted' }, 'Bütün açık şubelerin süresi uzar. Tutar şubelere aylık ücretleri oranında yazılır.')], async () => { await api(`/subscriptions/company/${f.id}/payments`, { months: Number(months.value), amount: kurus(amount.value), note: note.value }); show('subscriptions'); }, 'Ödemeyi işle'); };
    const state = (r) => (r.days_left == null ? 'Takip edilmiyor' : r.days_left < 0 ? `${-r.days_left} gün gecikti` : `${r.days_left} gün kaldı`);
    el.replaceChildren(h('h1', {}, 'Abonelikler'), h('p', { class: 'muted' }, 'Son 7 gün kala kasada restoran sahibine uyarı çıkar. Süre dolunca satış durmaz; 15 gün sonra menü ve masa düzenleme kapanır.'),
      firms.length ? h('section', {}, h('h2', {}, 'Çok şubeli firmalar'), table([['Firma'], ['Şube', 1], ['Aylık toplam', 1], ['']], firms.map((f) => [f.name, f.n, tl(f.fee), h('button', { 'aria-label': `${f.name} firma ödemesi al`, onclick: () => payAll(f) }, 'Firma ödemesi al')]))) : '',
      h('section', {}, table([['Firma'], ['Şube'], ['Yetkili'], ['Aylık', 1], ['Ödenen son gün'], ['Durum'], ['']], list.map((r) => [r.company, r.name + (r.active ? '' : ' (kapalı)'), r.contact || '–', tl(r.monthly_fee), date(r.paid_until), h('span', { class: r.days_left != null && r.days_left <= 7 ? 'stale' : '' }, state(r)),
        h('span', { class: 'row' }, h('button', { 'aria-label': `${r.name} ödeme al`, onclick: () => pay(r) }, 'Ödeme al'), h('button', { 'aria-label': `${r.name} aboneliğini düzenle`, onclick: () => edit(r) }, 'Düzenle'))]), 'Henüz şube yok.')),
      h('section', {}, h('h2', {}, 'Son ödemeler'), table([['Tarih'], ['Şube'], ['Ay', 1], ['Tutar', 1], ['Geçerlilik'], ['Not']], payments.map((p) => [when(p.created_at), p.name, p.months, tl(p.amount), date(p.paid_until), p.note]), 'Henüz ödeme yok.')));
  }],
  releases: ['Güncellemeler', async (el) => {
    const list = await api('/releases');
    const STAGE = { pilot: 'Yalnızca pilot şubeler', all: 'Tüm şubeler', stopped: 'Durduruldu' };
    const edit = (r) => { const stage = h('select', {}, Object.entries(STAGE).map(([v, t]) => h('option', { value: v, selected: v === r.stage }, t))); const urgent = check('Öncelikli (kasada uyarı gösterir)', r.urgent);
      form(`Sürüm ${r.version}`, [field('Kime gitsin', stage), urgent.el], async () => { await api(`/releases/${r.version}`, { stage: stage.value, urgent: urgent.value }, 'PUT'); show('releases'); }); };
    el.replaceChildren(h('h1', {}, 'Güncellemeler'), h('section', {}, table([['Sürüm'], ['Kime gidiyor'], ['Not'], ['Boyut', 1], ['Tarih'], ['']], list.map((r) => [r.version + (r.urgent ? ' (öncelikli)' : ''), STAGE[r.stage], r.notes, `${(r.size / 1048576).toFixed(1)} MB`, when(r.created_at), h('button', { 'aria-label': `${r.version} yönet`, onclick: () => edit(r) }, 'Yönet')]), 'Henüz sürüm yok. Bilgisayarınızda "npm run yayinla" çalıştırın.')));
  }],
};
const GROUPS = FOUNDER ? [['Takip', ['home', 'feedback', 'send']], ['Müşteriler', ['companies', 'branches', 'licenses', 'owners']], ['Gelir', ['subscriptions']], ['Satışlar', ['summary', 'reports']], ['Sistem', ['platforms', 'releases', 'users']]]
  : [['Günlük', ['summary', 'reports', 'feedback']], ['Şubeler', ['menu', 'send', 'audits']], ['Gelir', ['royalty']]];
let current;
// Firma süzgeci: tek firma varsa gizlidir. Firma kullanıcısı yalnız kendi firmasını görür.
async function drawFilter() {
  if (visiting) return;
  const all = me.company ? [] : await api('/branches?company='); const firms = [...new Map(all.map((b) => [b.company_id, b.company]))].sort((a, b) => a[1].localeCompare(b[1], 'tr'));
  if (!firms.some(([id]) => id === company)) company = '';
  const el = $('firma'); el.hidden = firms.length < 2 && !me.company;
  el.replaceChildren(me.company ? h('b', {}, me.company) : field('Firma', h('select', { onchange: (e) => { company = e.target.value; show(current); } }, [['', 'Bütün firmalar'], ...firms].map(([v, t]) => h('option', { value: v, selected: v === company }, t)))));
}
const show = guard(async (name) => {
  current = name;
  await drawFilter();
  $('nav').replaceChildren(...GROUPS.flatMap(([title, keys]) => { const list = keys.filter((k) => views[k]); return list.length ? [h('span', { class: 'alan' }, title), ...list.map((k) => h('button', { 'aria-current': k === name && 'page', onclick: () => show(k) }, icon(k), views[k][0]))] : []; }));
  await views[name][1]($('view'));
});
const { releases, ...rest } = views; for (const k of Object.keys(views)) delete views[k];
const ours = founder({ h, tl, when, api, guard, table, form, field, check, show, showCode, showKey, picker });
Object.assign(views, rest, management({ h, tl, when, api, guard, table, form, field, check, show, many, branchLabel, me: () => me }), FOUNDER ? ours.views : {}, { releases });
const allowed = GROUPS.flatMap(([, k]) => k); for (const k of Object.keys(views)) if (!allowed.includes(k)) delete views[k];
$('brand').replaceWith(logo(FOUNDER ? 'KURUCU' : 'FİRMA PANELİ'));
$('cikis').addEventListener('click', async () => { await fetch('/api/panel-cikis', { method: 'POST' }).catch(() => {}); location.replace(FOUNDER ? '/kurucu/' : '/'); });
me = await api('/me');
if (FOUNDER && me.company) location.replace('/'); // firma kullanıcısı kurucu paneline giremez, verisi de zaten kapalıdır
if (!FOUNDER && !me.company) {
  const firm = visiting && (await api('/companies?company=')).find((c) => c.id === visiting); if (!firm) location.replace('/kurucu/');
  else document.body.prepend(h('div', { class: 'bant' }, h('b', {}, `${firm.name} panelini görüyorsunuz.`), 'Yaptığınız değişiklik müşterinin şubelerine gider.', h('a', { href: '/kurucu/' }, 'Kurucu paneline dön')));
}
if (me.sections) for (const k of Object.keys(views)) if (!me.sections.includes(['companies', 'home', 'licenses'].includes(k) ? 'branches' : k)) delete views[k];
const first = GROUPS.flatMap(([, k]) => k).find((k) => views[k]); if (first) show(first);
setInterval(() => { if (current === 'summary' && !document.hidden && !document.activeElement?.matches('input')) guard(() => views.summary[1]($('view'), document.querySelector('input[type=date]')?.value))(); }, 30000);
