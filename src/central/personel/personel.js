// Personelin kendi telefonundaki sayfası: vardiya, mesai ve izin isteği. Anahtar QR koddan gelir, telefonda saklanır.
const main = document.getElementById('main'); const KIND = { work: 'Çalışıyor', off: 'İzinlisiniz', annual: 'Yıllık izin', sick: 'Raporlu' }; const STATUS = { pending: 'Yanıt bekliyor', approved: 'Onaylandı', rejected: 'Reddedildi' };
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (v == null || v === false) continue; if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'class') el.className = v; else el.setAttribute(k, v === true ? '' : v); }
  el.append(...children.flat(3).filter((c) => c != null && c !== false)); return el;
}
const store = { get: () => { try { return localStorage.getItem('personel'); } catch { return null; } }, set: (v) => { try { if (v) localStorage.setItem('personel', v); else localStorage.removeItem('personel'); } catch { /* gizli sekme */ } } };
// #k=... şubenin ekranındaki mesai karekodudur, öbürü kişiye özel anahtardır.
let code = /^#k=([\w.-]+)$/.exec(location.hash)?.[1] ?? null; let token = (!code && location.hash.slice(1)) || store.get(); if (location.hash) { if (!code) store.set(token); history.replaceState(null, '', location.pathname); }
addEventListener('hashchange', () => { const k = /^#k=([\w.-]+)$/.exec(location.hash)?.[1]; if (k) { code = k; history.replaceState(null, '', location.pathname); load(); } });
const day = (d, o = { weekday: 'long', day: 'numeric', month: 'long' }) => new Date(`${d}T12:00`).toLocaleDateString('tr-TR', o);
const clock = (d) => new Date(d).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
async function api(path, body) {
  const res = await fetch(`/api/personel${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }).catch(() => { throw new Error('İnternet bağlantısı yok'); });
  const data = await res.json().catch(() => ({})); if (!res.ok) throw Object.assign(new Error(data.error ?? 'İşlem yapılamadı'), { status: res.status }); return data;
}
const message = (t, again) => main.replaceChildren(h('section', {}, h('h2', {}, t), again && h('button', { onclick: load }, 'Yeniden dene')));
async function load() {
  if (!token) return message(code ? 'Önce kendi telefon sayfanızı açın: müdürünüz kasada Personel > Telefondan görsünler bölümünden kodunuzu göstersin.' : 'Bu sayfayı açmak için müdürünüzün kasada gösterdiği kodu telefonunuzla okutun.');
  let d; try { d = await api('/'); } catch (e) { if (e.status === 401) { store.set(null); return message(e.message); } return message(e.message, true); }
  const text = (p) => (p.kind === 'work' ? `${p.start_time} - ${p.end_time}` : KIND[p.kind]); const now = d.plans.find((p) => p.day === d.today); const month = d.today.slice(0, 7); const mine = d.hours.filter((x) => x.day.startsWith(month)); const total = mine.reduce((a, x) => a + x.hours, 0);
  const kind = h('select', {}, [['off', 'İzin'], ['annual', 'Yıllık izin'], ['sick', 'Rapor']].map(([v, t]) => h('option', { value: v }, t))); const from = h('input', { type: 'date', required: true, min: d.today }); const to = h('input', { type: 'date', required: true, min: d.today }); from.addEventListener('change', () => { to.min = from.value; if (!to.value || to.value < from.value) to.value = from.value; }); const note = h('input', { maxlength: 200 }); const error = h('p', { class: 'bad', role: 'alert' });
  const send = h('button', { class: 'primary' }, 'İsteği gönder');
  const ask = h('form', { onsubmit: async (e) => { e.preventDefault(); error.textContent = ''; send.disabled = true; try { await api('/izin', { kind: kind.value, from_day: from.value, to_day: to.value, note: note.value }); await load(); } catch (x) { error.textContent = x.message; send.disabled = false; } } }, h('label', {}, 'Tür', kind), h('div', { class: 'iki' }, h('label', {}, 'İlk gün', from), h('label', {}, 'Son gün', to)), h('label', {}, 'Not', note), error, send);
  const wait = d.clock && !d.clock.done; const clocked = code || wait || (d.clock?.error && Date.now() - new Date(d.clock.at) < 120_000);
  const punch = (action, label, cls) => h('button', { class: cls, onclick: async (e) => { e.target.disabled = true; try { await api('/mesai', { action, code }); code = null; } catch (x) { code = null; alert(x.message); } await load(); } }, label);
  const clockBox = clocked && h('section', { class: 'mesai', role: 'status' }, h('h2', {}, 'Mesai'), wait ? h('p', {}, `${d.clock.action === 'in' ? 'Giriş' : 'Çıkış'} kaydınız şubeye iletiliyor…`) : code ? [punch(d.working ? 'out' : 'in', d.working ? 'Mesaiyi bitir' : 'Mesaiye başla', 'primary'), h('button', { onclick: () => { code = null; load(); } }, 'Vazgeç')] : h('p', { class: 'bad' }, d.clock.error));
  if (wait) setTimeout(load, 3000);
  main.replaceChildren(h('div', {}, h('h1', {}, `Merhaba ${d.name}`), h('p', { class: 'muted' }, d.restaurant)), clockBox || '',
    h('section', { class: 'simdi' }, h('span', {}, 'Bugün'), h('b', {}, now ? text(now) : 'Plan yok'), h('p', { class: 'muted' }, d.working ? `Mesainiz ${clock(d.working)}’de başladı` : now?.note || '')),
    d.tasks?.length > 0 && h('section', {}, h('h2', {}, 'Görevler'), d.tasks.map((t) => h('div', { class: 'gorev' }, h('b', {}, t.title), t.note && h('p', { class: 'muted' }, t.note), t.due_day && t.status === 'open' && h('p', { class: t.late ? 'bad' : 'muted' }, `Son gün ${day(t.due_day)}${t.late ? ', gecikti' : ''}`),
      t.status === 'done' ? h('p', { class: 'muted' }, `Bitti: ${t.done_by}`) : h('button', { class: 'primary', onclick: async (e) => { e.target.disabled = true; try { await api(`/gorev/${t.id}`, {}); } catch (x) { alert(x.message); } await load(); } }, 'Bitti')))),
    h('section', {}, h('h2', {}, 'Önümüzdeki günler'), d.plans.filter((p) => p.day > d.today).slice(0, 21).map((p) => h('div', { class: `gun ${p.kind}` }, h('span', {}, day(p.day)), h('b', {}, text(p)), p.note && h('small', {}, p.note))), !d.plans.some((p) => p.day > d.today) && h('p', { class: 'muted' }, 'Henüz plan yazılmadı.')),
    h('section', {}, h('h2', {}, `${new Date(`${d.today}T12:00`).toLocaleDateString('tr-TR', { month: 'long' })} mesaisi`), h('p', {}, `${mine.length} gün, ${total.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} saat`), mine.length ? h('details', {}, h('summary', {}, 'Günlere göre'), mine.map((x) => h('div', { class: 'gun' }, h('span', {}, day(x.day, { weekday: 'short', day: 'numeric', month: 'short' })), h('b', {}, `${x.hours.toLocaleString('tr-TR')} saat`)))) : h('p', { class: 'muted' }, 'Mesai, kasadaki “Mesai başlat” düğmesiyle veya şubedeki karekodla yazılır.')),
    h('section', {}, h('h2', {}, 'İzin'), d.leaves.slice(0, 8).map((l) => h('div', { class: 'gun' }, h('span', {}, l.from_day === l.to_day ? day(l.from_day) : `${day(l.from_day, { day: 'numeric', month: 'short' })} - ${day(l.to_day, { day: 'numeric', month: 'short' })}`), h('b', { class: l.status === 'rejected' ? 'bad' : '' }, STATUS[l.status]))), h('details', {}, h('summary', {}, 'İzin iste'), ask)),
    h('p', { class: 'muted' }, h('a', { href: '/gizlilik' }, 'Gizlilik')));
}
load(); document.addEventListener('visibilitychange', () => { if (!document.hidden && !document.activeElement?.matches('input, select')) load(); });
