// QR menü, web siparişi (/m/<şube>) ve kasadaki kiosk ekranı (/kiosk/) aynı sayfayı kullanır.
import { allergenNames } from '/marka/alerjen.js';
const slug = /^\/m\/([\w-]+)/.exec(location.pathname)?.[1];
const base = slug ? `/api/public/${slug}` : '/api/public';
const tableId = new URLSearchParams(location.search).get('t');
let en = localStorage.getItem('dil') === 'en';
const EN = {
  "Bağlantı kurulamadı": "No connection",
  "İşlem yapılamadı": "Something went wrong",
  "Şu an çevrimiçi sipariş alınamıyor.": "Online ordering is currently unavailable.",
  "Şu an kapalıyız. Sipariş saatlerimiz": "We are closed now. Ordering hours", "Başka şube seç": "Choose another branch", "Paket siparişinde en az tutar": "Minimum delivery order",
  "Ne zaman": "When", "Hemen hazırlansın": "As soon as possible", "Bugün": "Today", "Yarın": "Tomorrow", "Siparişiniz onaylandı": "Order confirmed", "Şu an kapalıyız, ileri saat için sipariş verebilirsiniz. Saatlerimiz": "We are closed now, but you can order for later. Hours",
  "Yanına ister misiniz?": "Would you like to add?", "Hayır, devam et": "No, continue", "Devam et": "Continue", "eklendi": "added", "Sipariş vermek için dokunun": "Tap to order",
  "Ürüne dokunarak sepete ekleyin.": "Tap an item to add it to your order.",
  " · Tükendi": " · Sold out",
  "Örn. soğansız": "e.g. no onions",
  "Not": "Note",
  "Sepete ekle": "Add to order",
  "Vazgeç": "Cancel",
  "Toplam": "Total",
  "Adrese gelsin": "Delivery",
  "Gelip alacağım": "Pick up",
  "Siparişi gönder": "Place order",
  "Siparişiniz": "Your order",
  "Adınız": "Your name",
  "Telefon": "Phone",
  "Adres": "Address",
  "Sipariş notu": "Order note",
  "Sipariş, personel onaylayınca mutfağa gider.": "Your order goes to the kitchen once staff confirm it.",
  "Ödeme teslimatta veya kasada yapılır. Bilgileriniz yalnızca siparişi hazırlamak için kullanılır.": "Pay on delivery or at the counter. Your details are used only to prepare this order.",
  "Menüye dön": "Back to menu",
  "Sipariş gönderildi, onay bekleniyor.": "Order sent, waiting for confirmation.",
  "Siparişiniz onaylandı, hazırlanıyor.": "Order confirmed, being prepared.",
  "Sipariş durumu": "Order status",
  "Tamam": "OK",
  "Kişisel verilerin korunması": "Privacy notice (Turkish)", "Gizlilik ve çerezler": "Privacy and cookies (Turkish)",
  "Sepet": "Order",
  "Sipariş alınamadı": "Order declined",
  "Bakiyeniz": "Your balance", "Borcunuz": "Amount due", "Kullanılabilir bakiye": "Available credit", "Puan": "Points", "Yenile": "Refresh",
  "Rezervasyon": "Book a table",
  "Bizi değerlendirin": "Rate us",
  "Tarih ve saat": "Date and time",
  "Kişi sayısı": "Guests",
  "Talep gönder": "Send request",
  "Talebiniz iletildi. Restoran onaylamak için sizi arayacak.": "Request sent. The restaurant will call you to confirm.",
  "Puanınız": "Your rating",
  "Yorumunuz": "Your comment",
  "İletişim (isteğe bağlı)": "Contact (optional)",
  "Gönder": "Send",
  "Teşekkür ederiz.": "Thank you.",
  "Çok iyi": "Excellent", "İyi": "Good", "Orta": "Average", "Kötü": "Poor", "Çok kötü": "Very poor",
  "Alerjen": "Allergens", "İçindekiler": "Ingredients", "Bildirilen alerjen yok": "No declared allergens", "Alerjen bilgisi için personele sorun.": "Please ask our staff about allergens.",
  "azalt": "less",
  "artır": "more"
};
// Alerjen ve kalori: bilgi girilmemişse müşteri yanılmasın diye açıkça söylenir.
const facts = (p) => [p.kcal != null && `${p.kcal} kcal`, p.allergens == null ? null : p.allergens.length ? `${t('Alerjen')}: ${allergenNames(p.allergens, en)}` : t('Bildirilen alerjen yok')].filter(Boolean).join(' · ');
const factBox = (p) => h('div', { class: 'muted besin' }, p.contents ? h('p', {}, `${t('İçindekiler')}: ${p.contents}`) : null, h('p', {}, facts(p)), p.allergens == null ? h('p', {}, t('Alerjen bilgisi için personele sorun.')) : null);
const t = (s) => (en && EN[s]) || s;
const nameOf = (x) => (en && x.name_en) || x.name;
const $ = (id) => document.getElementById(id);
const tl = (k) => (k / 100).toLocaleString('tr-TR', { style: 'currency', currency: 'TRY' });
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'class') el.className = v; else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(2).filter((c) => c != null && c !== false));
  return el;
}
async function api(path, body) {
  const res = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }).catch(() => { throw new Error(t('Bağlantı kurulamadı')); });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? t('İşlem yapılamadı'));
  return data;
}
let menu;
let cart = [];
let idle = Date.now();
const total = () => cart.reduce((a, i) => a + i.price * i.qty, 0);
function dialog(build) {
  const d = h('dialog', { onclose: () => d.remove() });
  d.append(build(() => d.close()));
  document.body.append(d);
  d.showModal();
}

function render() {
  document.body.classList.toggle('kiosk', !!menu.kiosk);
  document.documentElement.lang = en ? 'en' : 'tr';
  $('lang').hidden = ![...menu.categories, ...menu.products].some((x) => x.name_en);
  $('lang').textContent = en ? 'Türkçe' : 'English';
  $('lang').lang = en ? 'tr' : 'en';
  $('gizlilik').hidden = !!menu.kiosk; $('gizlilik').textContent = t('Gizlilik ve çerezler'); // kiosk kasadan açılır, orada bu sayfa yoktur
  document.title = $('title').textContent = menu.name;
  $('info').textContent = [menu.table, menu.later ? `${t('Şu an kapalıyız, ileri saat için sipariş verebilirsiniz. Saatlerimiz')}: ${menu.closed}` : menu.closed ? `${t('Şu an kapalıyız. Sipariş saatlerimiz')}: ${menu.closed}` : menu.offline ? t('Şu an çevrimiçi sipariş alınamıyor.') : menu.modes.length ? t('Ürüne dokunarak sepete ekleyin.') : ''].filter(Boolean).join(' · ');
  const cats = menu.categories.filter((c) => menu.products.some((p) => p.category_id === c.id));
  $('cats').replaceChildren(...cats.map((c, n) => h('button', { class: `renk-${(n % 7) + 1}`, onclick: () => document.getElementById(c.id).scrollIntoView({ behavior: 'smooth' }) }, nameOf(c))));
  $('main').replaceChildren(...cats.map((c, n) => h('section', { id: c.id, class: `renk-${(n % 7) + 1}` }, h('h2', {}, nameOf(c)), h('div', { class: 'liste' }, menu.products.filter((p) => p.category_id === c.id).map((p) => {
    const inner = [p.image ? h('img', { src: `${base}/images/${p.id}?v=${p.image}`, alt: '', loading: 'lazy' }) : null, h('span', { class: 'what' }, nameOf(p), p.sold_out ? h('span', { class: 'muted' }, t(' · Tükendi')) : null, ((en && p.description_en) || p.description) ? h('span', { class: 'muted', style: 'display:block' }, (en && p.description_en) || p.description) : null, facts(p) ? h('span', { class: 'muted besin', style: 'display:block' }, facts(p)) : null), h('span', { class: 'num' }, tl(p.price)), menu.modes.length && !p.sold_out ? h('span', { class: 'ekle', 'aria-hidden': 'true' }, '+') : null];
    return menu.modes.length && !p.sold_out ? h('button', { class: `item${p.image ? ' resimli' : ''}`, onclick: () => choose(p) }, inner) : h('div', { class: `item${p.image ? ' resimli' : ''}${p.sold_out ? ' yok' : ''}` }, inner.filter(Boolean));
  })))));
  $('extra').replaceChildren(...(slug ? [menu.firm ? h('a', { class: 'tus', href: `/s/${menu.firm}` }, t('Başka şube seç')) : null, menu.reservations ? h('button', { onclick: reserve }, t('Rezervasyon')) : null, h('button', { onclick: rate }, t('Bizi değerlendirin'))].filter(Boolean) : []));
  const n = cart.reduce((a, i) => a + i.qty, 0); if (!n) offered = false;
  $('cart').hidden = !n;
  $('cart').replaceChildren(h('button', { class: 'primary', onclick: checkout }, h('span', {}, `${t('Sepet')} (${n})`), h('span', { class: 'num' }, tl(total()))));
}
// Sepet açılınca almadığı kategorilerden öneri; aynı sepette bir kez sorulur.
let offered = false;
function offers() {
  const has = new Set(cart.map((i) => menu.products.find((p) => p.id === i.product_id)?.category_id)); const lists = (menu.suggest ?? []).filter((id) => !has.has(id)).map((id) => menu.products.filter((p) => p.category_id === id && !p.sold_out).sort((a, b) => !!b.image - !!a.image));
  const out = []; for (let n = 0; out.length < 6 && lists.some((l) => l[n]); n++) for (const l of lists) if (l[n] && out.length < 6) out.push(l[n]); return out;
}
function suggest(list) {
  offered = true;
  dialog((close) => {
    const next = h('button', { class: 'primary' }, t('Hayır, devam et')); next.addEventListener('click', () => { close(); checkout(); });
    return h('div', { class: 'stack' }, h('h2', { style: 'margin:0' }, t('Yanına ister misiniz?')), h('div', { class: 'oneri' }, list.map((p) => { const mark = h('span', { class: 'num' }, `+${tl(p.price)}`);
      return h('button', { onclick: () => { if (p.options.length) { close(); choose(p); return; } const key = JSON.stringify([p.id, [], '']); const same = cart.find((i) => i.key === key); if (same) same.qty++; else cart.push({ key, product_id: p.id, name: nameOf(p), detail: '', options: [], note: '', qty: 1, price: p.price }); mark.textContent = `${cart.find((i) => i.key === key).qty} ${t('eklendi')}`; mark.parentElement.classList.add('eklendi'); next.textContent = t('Devam et'); render(); } },
        p.image ? h('img', { src: `${base}/images/${p.id}?v=${p.image}`, alt: '' }) : null, h('b', {}, nameOf(p)), mark); })), next);
  });
}
// Kiosk boştayken: video, yoksa ürün fotoğrafları. Dokununca menü açılır.
let attract = null; let clip = null;
async function rest() {
  if (attract || !menu?.kiosk) return;
  const photos = menu.products.filter((p) => p.image && !p.sold_out); const stage = h('div', { class: 'sahne' }); attract = h('div', { class: 'bekle', role: 'button', tabindex: 0, 'aria-label': t('Sipariş vermek için dokunun') }, stage, h('div', { class: 'bekle-yazi' }, h('b', {}, menu.name), h('span', {}, t('Sipariş vermek için dokunun'))));
  const mine = attract; let timer; const wake = (e) => { e.preventDefault(); e.stopPropagation(); clearInterval(timer); mine.remove(); attract = null; idle = Date.now(); }; mine.addEventListener('click', wake); mine.addEventListener('keydown', wake); document.body.append(mine);
  if (menu.video) { try { if (clip?.v !== menu.video) { if (clip) URL.revokeObjectURL(clip.url); const r = await fetch(`${base}/kiosk-video?v=${menu.video}`); if (!r.ok) throw new Error(); clip = { v: menu.video, url: URL.createObjectURL(await r.blob()) }; } const v = h('video', { src: clip.url, autoplay: true, loop: true, playsinline: true }); v.muted = true; stage.replaceChildren(v); await v.play(); return; } catch { if (!mine.isConnected) return; stage.replaceChildren(); } }
  let n = 0; const turn = () => { const p = photos[n++ % photos.length]; stage.replaceChildren(h('img', { src: `${base}/images/${p.id}?v=${p.image}`, alt: '' }), h('p', {}, h('b', {}, nameOf(p)), h('span', {}, tl(p.price)))); }; if (photos.length) { turn(); if (photos.length > 1) timer = setInterval(turn, 6000); }
}
function choose(p) {
  dialog((close) => {
    const inputs = p.options.flatMap((g, gi) => g.choices.map((c, ci) => ({ g: gi, at: [gi, ci], c, el: h('input', { type: g.multi ? 'checkbox' : 'radio', name: `g${gi}`, checked: g.required && !g.multi && !c.out && ci === g.choices.findIndex((x) => !x.out), disabled: c.out }) })));
    const note = h('input', { maxlength: 200, placeholder: t('Örn. soğansız') });
    const error = h('p', { class: 'error', role: 'alert' });
    return h('form', { onsubmit: (e) => {
      e.preventDefault();
      const picked = inputs.filter((x) => x.el.checked);
      const missing = p.options.find((g, gi) => g.required && !picked.some((x) => x.g === gi));
      if (missing) { error.textContent = en ? `Choose: ${missing.name}` : `${missing.name} seçin`; return; }
      const wrong = p.options.find((g, gi) => { const k = picked.filter((x) => x.g === gi).length; return g.count && (g.required ? k !== g.count : k > g.count); });
      if (wrong) { error.textContent = en ? `${wrong.name}: choose ${wrong.count}` : `${wrong.name}: ${wrong.count} seçim yapın`; return; }
      const options = picked.map((x) => x.at);
      const key = JSON.stringify([p.id, options, note.value.trim()]);
      const same = cart.find((i) => i.key === key);
      if (same) same.qty++; else cart.push({ key, product_id: p.id, name: nameOf(p), detail: picked.map((x) => x.c.name).join(', '), options, note: note.value.trim(), qty: 1, price: p.price + picked.reduce((a, x) => a + x.c.price, 0) });
      close(); render();
    } }, h('h2', { style: 'margin:0' }, nameOf(p)), factBox(p),
    p.options.map((g, gi) => h('fieldset', {}, h('legend', {}, g.name, g.count ? ` (${g.count})` : ''), inputs.filter((x) => x.g === gi).map((x) => h('label', { class: 'check' }, x.el, x.c.name, x.c.out ? t(' · Tükendi') : '', x.c.price ? h('span', { class: 'muted' }, `+${tl(x.c.price)}`) : null)))),
    h('label', {}, t('Not'), note), error, h('button', { class: 'primary', autofocus: true }, t('Sepete ekle')), h('button', { type: 'button', onclick: close }, t('Vazgeç')));
  });
}
function checkout() {
  const list = offered ? [] : offers(); if (list.length) { suggest(list); return; }
  dialog((close) => {
    const lines = h('div', { class: 'stack' });
    const draw = () => {
      if (!cart.length) { close(); return; }
      lines.replaceChildren(...cart.map((i) => h('div', { class: 'row' }, h('span', {}, i.name, h('br'), h('span', { class: 'muted' }, [i.detail, i.note].filter(Boolean).join(' · '))),
        h('span', { class: 'row' }, h('button', { type: 'button', 'aria-label': `${i.name}: ${t('azalt')}`, onclick: () => { if (!--i.qty) cart = cart.filter((x) => x !== i); render(); draw(); } }, '−'), String(i.qty),
          h('button', { type: 'button', 'aria-label': `${i.name}: ${t('artır')}`, onclick: () => { i.qty = Math.min(50, i.qty + 1); render(); draw(); } }, '+')))),
      h('div', { class: 'row' }, h('b', {}, t('Toplam')), h('b', { class: 'num' }, tl(total()))));
    };
    draw();
    const mode = menu.modes.includes('delivery') ? h('select', { style: 'min-height:46px' }, h('option', { value: 'delivery' }, t('Adrese gelsin')), h('option', { value: 'takeaway' }, t('Gelip alacağım'))) : null;
    const type = () => mode?.value ?? menu.modes[0];
    const hour = (x) => new Date(x).toLocaleTimeString('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' }); const dayOf = (x) => new Date(x).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' }); const today = dayOf(Date.now());
    const when = menu.slots?.length ? h('select', { style: 'min-height:46px' }, menu.later ? null : h('option', { value: '' }, t('Hemen hazırlansın')), [['Bugün', true], ['Yarın', false]].map(([label, now]) => { const list = menu.slots.filter((x) => (dayOf(x) === today) === now); return list.length ? h('optgroup', { label: t(label) }, list.map((x) => h('option', { value: x }, `${t(label)} ${hour(x)}`))) : null; })) : null;
    const name = h('input', { maxlength: 60, autocomplete: 'name', required: true });
    const phone = h('input', { type: 'tel', maxlength: 20, autocomplete: 'tel', placeholder: '5xx xxx xx xx' });
    const address = h('textarea', { rows: 3, maxlength: 300, autocomplete: 'street-address' });
    const note = h('input', { maxlength: 300 });
    const field = (label, el) => h('label', {}, label, el);
    const addressField = field(t('Adres'), address);
    const sync = () => { const d = type() === 'delivery'; addressField.hidden = !d; address.required = d; phone.required = d; low.hidden = !d || !(total() < (menu.min ?? 0)); };
    const low = h('p', { class: 'error' }, `${t('Paket siparişinde en az tutar')}: ${tl(menu.min ?? 0)}`); mode?.addEventListener('change', sync); sync(); lines.addEventListener('click', sync);
    const error = h('p', { class: 'error', role: 'alert' });
    const send = h('button', { class: 'primary' }, t('Siparişi gönder'));
    return h('form', { onsubmit: async (e) => {
      e.preventDefault(); send.disabled = true; error.textContent = '';
      try {
        const { id } = await api('/orders', { type: type(), table_id: tableId, name: name.value, phone: phone.value, address: address.value, note: note.value, at: when?.value || undefined, items: cart.map(({ product_id, qty, options, note: n }) => ({ product_id, qty, options, note: n })) });
        cart = []; close(); render(); track(id, when?.value && when.selectedOptions[0].textContent);
      } catch (err) { error.textContent = err.message; send.disabled = false; }
    } }, h('h2', { style: 'margin:0' }, t('Siparişiniz')), lines,
    mode, when ? field(t('Ne zaman'), when) : null, type() === 'table' ? null : [field(t('Adınız'), name), menu.kiosk ? null : field(t('Telefon'), phone), menu.kiosk ? null : addressField], field(t('Sipariş notu'), note),
    h('p', { class: 'muted' }, type() === 'table' ? t('Sipariş, personel onaylayınca mutfağa gider.') : t('Ödeme teslimatta veya kasada yapılır. Bilgileriniz yalnızca siparişi hazırlamak için kullanılır.')),
    menu.privacy_text && type() !== 'table' ? h('details', {}, h('summary', { class: 'muted' }, t('Kişisel verilerin korunması')), h('p', { class: 'muted', style: 'white-space:pre-line' }, menu.privacy_text)) : null,
    low, error, send, h('button', { type: 'button', onclick: close }, t('Menüye dön')));
  });
}
function track(id, at) {
  dialog((close) => {
    const text = h('p', { role: 'status' }, t('Sipariş gönderildi, onay bekleniyor.'));
    const no = h('p', { style: 'font-size:34px;font-weight:700' });
    const timer = setInterval(async () => {
      const s = await api(`/orders/${id}`).catch(() => null);
      if (!s || s.status === 'pending') return;
      clearInterval(timer);
      text.textContent = s.status === 'accepted' ? at ? `${t('Siparişiniz onaylandı')}: ${at}` : t('Siparişiniz onaylandı, hazırlanıyor.') : `${t('Sipariş alınamadı')}: ${s.reason ?? ''}`;
      if (s.order_no) no.textContent = `No: ${s.order_no}`;
    }, 3000);
    return h('div', { class: 'stack' }, h('h2', { style: 'margin:0' }, t('Sipariş durumu')), text, no, h('button', { class: 'primary', onclick: close }, t('Tamam')));
  });
}
// Gönderilen formdan sonra teşekkür yazısı gösterir.
function sendForm(title, fields, button, path, body, done) {
  dialog((close) => {
    const error = h('p', { class: 'error', role: 'alert' }); const send = h('button', { class: 'primary' }, t(button));
    const form = h('form', { onsubmit: async (e) => {
      e.preventDefault(); send.disabled = true; error.textContent = '';
      try { await api(path, body()); form.replaceChildren(h('p', { role: 'status' }, t(done)), h('button', { type: 'button', class: 'primary', onclick: close }, t('Tamam'))); } catch (x) { error.textContent = x.message; send.disabled = false; }
    } }, h('h2', { style: 'margin:0' }, t(title)), fields.map(([l, el]) => h('label', {}, t(l), el)), error, send, h('button', { type: 'button', onclick: close }, t('Vazgeç')));
    return form;
  });
}
function reserve() {
  const name = h('input', { maxlength: 60, autocomplete: 'name', required: true }); const phone = h('input', { type: 'tel', maxlength: 20, autocomplete: 'tel', required: true, placeholder: '5xx xxx xx xx' });
  const at = h('input', { type: 'datetime-local', required: true }); const party = h('input', { type: 'number', min: 1, max: 50, value: 2, required: true }); const note = h('input', { maxlength: 300 });
  sendForm('Rezervasyon', [['Adınız', name], ['Telefon', phone], ['Tarih ve saat', at], ['Kişi sayısı', party], ['Not', note]], 'Talep gönder', '/reservations',
    () => ({ name: name.value, phone: phone.value, at: new Date(at.value).toISOString(), party: Number(party.value), note: note.value }), 'Talebiniz iletildi. Restoran onaylamak için sizi arayacak.');
}
function rate() {
  const score = h('select', { style: 'min-height:46px' }, ['Çok iyi', 'İyi', 'Orta', 'Kötü', 'Çok kötü'].map((x, i) => h('option', { value: 5 - i }, t(x)))); const comment = h('textarea', { rows: 4, maxlength: 1000 }); const contact = h('input', { maxlength: 100 });
  sendForm('Bizi değerlendirin', [['Puanınız', score], ['Yorumunuz', comment], ['İletişim (isteğe bağlı)', contact]], 'Gönder', '/feedback', () => ({ score: Number(score.value), comment: comment.value, contact: contact.value }), 'Teşekkür ederiz.');
}
// Müşterinin bakiye bağlantısı: /m/<şube>#bakiye=<anahtar>
async function showBalance(token) {
  const b = await api('/balance', { token }).catch((e) => ({ error: e.message }));
  dialog((close) => h('div', { class: 'stack' }, h('h2', { style: 'margin:0' }, t('Bakiyeniz')), b.error ? h('p', { role: 'alert' }, b.error) : [h('p', { style: 'font-size:34px;font-weight:700;margin:0' }, tl(Math.abs(b.balance))), h('p', { style: 'margin:0' }, t(b.balance > 0 ? 'Borcunuz' : 'Kullanılabilir bakiye')), b.points ? h('p', { style: 'margin:0' }, `${t('Puan')}: ${tl(b.points)}`) : null, h('p', { class: 'muted' }, new Date(b.checked_at).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }))],
    h('button', { class: 'primary', onclick: () => { close(); showBalance(token); } }, t('Yenile')), h('button', { onclick: close }, t('Menüye dön'))));
}
async function load() {
  try { menu = await api(`/menu${slug && tableId ? `?t=${encodeURIComponent(tableId)}` : ''}`); render(); if (slug && new URLSearchParams(location.search).get('anket')) { history.replaceState(null, '', location.pathname); rate(); } if (slug && menu.reservations && new URLSearchParams(location.search).get('rezervasyon')) { history.replaceState(null, '', location.pathname); reserve(); } const card = slug && /^#bakiye=([\w-]+)$/.exec(location.hash)?.[1]; if (card) showBalance(card); } catch (e) { $('info').textContent = e.message; }
}
$('lang').addEventListener('click', () => { en = !en; localStorage.setItem('dil', en ? 'en' : 'tr'); render(); });
load();
addEventListener('pointerdown', () => { idle = Date.now(); }, true);
// Kiosk: terk edilen sepet 90 saniyede temizlenir, menü tazelenir.
setInterval(() => {
  if (!menu?.kiosk || attract || Date.now() - idle < (cart.length || document.querySelector('dialog') ? 90_000 : 45_000)) { if (attract && Date.now() - idle > 600_000) { idle = Date.now(); load(); } return; }
  idle = Date.now(); cart = []; document.querySelectorAll('dialog').forEach((d) => d.close()); load().then(rest);
}, 5000);
