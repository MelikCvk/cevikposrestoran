import { reportView, briefView } from '/ortak/rapor.js';
const main = document.getElementById('main'); const logout = document.getElementById('logout');
const tl = (k) => (k / 100).toLocaleString('tr-TR', { style: 'currency', currency: 'TRY' });
const dayName = (d, o = { day: 'numeric', month: 'long' }) => new Date(`${d}T12:00:00`).toLocaleDateString('tr-TR', o);
const time = (d) => new Date(d).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
const METHOD = { cash: 'Nakit', card: 'Kart', meal: 'Yemek kartı', online: 'Online ödeme', account: 'Veresiye', points: 'Puan' };
const ACTION = { item_void: 'İptal', item_comp: 'İkram', discount: 'İndirim', refund: 'İade', price_change: 'Fiyat değişti', item_price: 'Adisyonda fiyat değişti' };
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
  const res = await fetch(`/api/patron${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) }).catch(() => { throw new Error('İnternet bağlantısı yok'); });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? 'İşlem yapılamadı'), { status: res.status });
  return data;
}
const reportState = {}; let view = 'day';
let day = ''; let branch = ''; let signedIn = false; let request = 0;
function login() {
  signedIn = false; logout.hidden = true;
  const user = h('input', { autocomplete: 'username', autocapitalize: 'none', required: true }); const pass = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const error = h('p', { class: 'bad', role: 'alert' });
  main.replaceChildren(h('form', { onsubmit: async (e) => { e.preventDefault(); error.textContent = ''; try { await api('/login', { username: user.value, password: pass.value }); await load(); } catch (x) { error.textContent = x.message; } } },
    h('h1', {}, 'Giriş'), h('label', {}, 'Kullanıcı adı', user), h('label', {}, 'Şifre', pass), error, h('button', { class: 'primary' }, 'Giriş yap'), h('a', { class: 'muted', href: '/gizlilik' }, 'Gizlilik ve çerezler')));
}
const rows = (title, list, empty) => h('section', {}, h('h2', {}, title), list.length ? list.map(([a, b]) => h('div', { class: 'row' }, h('span', {}, a), h('span', { class: 'n' }, b))) : h('p', { class: 'muted' }, empty));
function chart(days) {
  const max = Math.max(1, ...days.map((d) => d.total));
  const info = h('p', { class: 'muted', role: 'status' });
  const show = (d) => { info.textContent = `${dayName(d.day, { weekday: 'long', day: 'numeric', month: 'long' })}: ${tl(d.total)}`; };
  show(days.at(-1));
  return h('section', {}, h('h2', {}, 'Son 30 gün'), info,
    h('div', { class: 'plot', style: 'margin-top:8px' }, days.map((d) => h('button', { 'aria-label': `${dayName(d.day)}: ${tl(d.total)}. Günü aç`, onmouseenter: () => show(d), onfocus: () => show(d), onclick: () => { day = d.day; load(); } }, h('i', { style: `height:${d.total > 0 ? Math.max(1, d.total / max * 100) : 0}%` })))),
    h('div', { class: 'axis muted' }, h('span', {}, dayName(days[0].day)), h('span', {}, dayName(days.at(-1).day))),
    h('details', {}, h('summary', { class: 'muted' }, 'Tablo olarak göster'), [...days].reverse().map((d) => h('div', { class: 'row' }, h('span', {}, dayName(d.day, { weekday: 'short', day: 'numeric', month: 'long' })), h('span', { class: 'n' }, tl(d.total))))));
}
const eventText = (e) => {
  const d = e.detail ?? {};
  const what = d.product ?? d.name ?? d.table ?? '';
  const amount = ['price_change', 'item_price'].includes(e.action) ? `${tl(d.from)} → ${tl(d.to)}` : Number.isFinite(d.amount) ? tl(Math.abs(d.amount)) : '';
  return [[h('span', {}, `${ACTION[e.action]}${what ? `: ${what}` : ''}`, h('br'), h('span', { class: 'muted' }, [time(e.at), e.user_name, e.approver_name && `onay: ${e.approver_name}`, d.reason, e.branch].filter(Boolean).join(' · ')))], amount];
};
const tabs = () => h('nav', { class: 'filters', 'aria-label': 'Görünüm' }, [['day', 'Günlük'], ['report', 'Rapor']].map(([k, t]) => h('button', { 'aria-current': view === k && 'page', onclick: () => { if (view === k) return; view = k; load().catch((e) => document.getElementById('error')?.replaceChildren(e.message)); } }, t)));
async function loadReport(mine) {
  const box = h('div'); const fetchReport = async (q) => { try { return await api(`/report?${q}`); } catch (e) { if (e.status === 401) { login(); return new Promise(() => {}); } throw e; } };
  await reportView(box, reportState, { load: fetchReport, href: (q) => `/api/patron/report?${q}`, title: 'Rapor' });
  if (mine === request && view === 'report') { signedIn = true; logout.hidden = false; main.classList.add('genis'); main.replaceChildren(tabs(), h('p', { id: 'error', class: 'bad', role: 'alert' }), box); }
}
async function load() {
  const mine = ++request;
  if (view === 'report') return loadReport(mine);
  main.classList.remove('genis');
  const d = await api(`/summary?${new URLSearchParams({ ...(day && { day }), ...(branch && { branch }) })}`).catch((e) => {
    if (e.status === 401) { login(); return null; }
    if (!signedIn) throw e;
    document.getElementById('error')?.replaceChildren(e.message); return null;
  });
  if (!d || mine !== request) return;
  signedIn = true; logout.hidden = false;
  const change = d.last_week ? Math.round((d.total / d.last_week - 1) * 100) : null;
  const pick = h('select', { 'aria-label': 'Şube', onchange: (e) => { branch = e.target.value; load(); } }, h('option', { value: '' }, 'Tüm şubeler'), d.branches.map((b) => h('option', { value: b.id, selected: b.id === branch }, b.name)));
  const date = h('input', { type: 'date', 'aria-label': 'Gün', max: d.today, value: d.day, onchange: (e) => { if (e.target.value) { day = e.target.value === d.today ? '' : e.target.value; load(); } } });
  const stale = d.branches.filter((b) => b.stale && (!branch || b.id === branch));
  const open = main.querySelector('details')?.open;
  main.replaceChildren(...[tabs(), h('div', { class: 'filters' }, d.branches.length > 1 ? pick : null, date, day ? h('button', { onclick: () => { day = ''; load(); } }, 'Bugün') : null), h('p', { id: 'error', class: 'bad', role: 'alert' }),
    briefView(d.brief), h('section', {}, h('p', { class: 'muted' }, d.day === d.today ? 'Bugünkü tahsilat' : `${dayName(d.day)} tahsilatı`), h('p', { class: 'hero' }, tl(d.total)),
      h('p', { class: 'muted' }, change === null ? 'Geçen hafta aynı gün satış yok' : `Geçen hafta aynı gün ${d.day === d.today ? 'toplam ' : ''}${tl(d.last_week)}${d.day === d.today ? '' : ` (${change > 0 ? '+' : ''}${change}%)`}`),
      h('div', { class: 'stats' }, h('span', { class: 'muted' }, h('b', {}, String(d.orders)), 'kapanan adisyon'), h('span', { class: 'muted' }, h('b', {}, d.orders ? tl(d.total / d.orders) : '–'), 'adisyon başına'),
        d.day === d.today ? h('span', { class: 'muted' }, h('b', {}, tl(d.open.total)), `${d.open.n} açık adisyonda`) : null),
      stale.map((b) => h('p', { class: 'bad', style: 'margin-top:10px' }, b.last_seen_at ? `${b.name}: ${new Date(b.last_seen_at).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' })} tarihinden beri bağlantı yok, rakamlar eksik olabilir.` : `${b.name}: henüz bağlanmadı.`))),
    chart(d.days),
    d.branches.length > 1 ? rows('Şubeler', d.branches.map((b) => [b.name, tl(b.total)]), '') : null,
    h('div', { class: 'two' }, rows('Ödeme türü', d.methods.map((m) => [METHOD[m.method] ?? m.method, tl(m.total)]), 'Ödeme yok.'), rows('Personel satışı', d.staff.map((s) => [s.name, tl(s.total)]), 'Satış yok.')),
    rows('En çok satanlar', d.products.map((p) => [`${p.name} (${p.qty})`, tl(p.total)]), 'Satış yok.'),
    rows('Müşteri değerlendirmeleri (30 gün)', d.feedback.map((f) => [[f.comment || 'Yorum yok', h('br'), h('span', { class: 'muted' }, `${dayName(f.created_at.slice(0, 10))} · ${f.branch}`)], `${f.score}/5`]), 'Henüz değerlendirme yok.'),
    rows('İptal, ikram, indirim ve iadeler', d.events.map(eventText), 'Bu gün kayıt yok.')].filter(Boolean));
  if (open) main.querySelector('details').open = true;
}
logout.addEventListener('click', async () => { await api('/logout', {}).catch(() => {}); day = branch = ''; view = 'day'; for (const k of Object.keys(reportState)) delete reportState[k]; login(); });
load().catch((e) => { login(); main.querySelector('[role=alert]').textContent = e.message; });
setInterval(() => { if (signedIn && view === 'day' && !document.hidden && !['SELECT', 'INPUT'].includes(document.activeElement?.tagName)) load(); }, 60_000);
