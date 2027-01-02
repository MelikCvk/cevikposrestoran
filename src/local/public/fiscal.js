import { h, tl, toast, guard, dialog, formDialog, field, select, api, can, state, needTl, plain } from './core.js';

const METHOD = { cash: 'Nakit', card: 'Kart', meal: 'Yemek kartı', online: 'Online ödeme', account: 'Veresiye', points: 'Puan' };
const label = (j) => `${tl(j.amount)} ${j.detail ?? METHOD[j.method]}`;
export const fiscalOn = () => !!state.settings.fiscal_device;

// Cihazdaki işlemi izler. done(job): fiş basıldı. again(): aynı ödeme yeniden denenir. bypass(): cihazsız kaydedilir.
export function watchJob(job, { done, again, bypass }) {
  let timer; let open = true;
  dialog('Yazarkasa', (close) => {
    const body = h('div', { class: 'stack' });
    const waiting = (j) => [h('h2', {}, label(j)), h('p', { 'aria-live': 'polite' }, j.status === 'queued' ? 'Yazarkasa sırası bekleniyor.' : 'Yazarkasaya gönderildi. Ödemeyi cihazdan tamamlayın.'),
      j.error ? h('p', { class: 'bad' }, `${j.error}. Cihaz yeniden bağlanınca sonuç kendiliğinden gelir.`) : null,
      h('button', { type: 'button', onclick: guard(async () => {
        if (j.status === 'queued') { j = await api(`/fiscal-jobs/${j.id}/cancel`, {}); show(j); if (j.status !== 'sent') return; }
        dialog('Fiş çıktı mı?', (shut) => h('div', { class: 'stack' }, h('h2', {}, 'Fiş çıktı mı?'),
          h('p', {}, 'Önce işlemi yazarkasanın üstünden iptal edin. Fiş çıktıysa veya kart çekildiyse vazgeçmeyin, sonucu bekleyin.'),
          h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', onclick: shut }, 'Beklemeye devam et'),
            h('button', { type: 'button', class: 'danger', onclick: guard(async () => { const r = await api(`/fiscal-jobs/${j.id}/cancel`, { no_receipt: true }); shut(); show(r); }) }, 'Fiş çıkmadı, vazgeç'))));
      }) }, 'Vazgeç'), h('button', { type: 'button', class: 'quiet', onclick: close }, 'Bu pencereyi kapat, arkada beklesin')];
    const failed = (j) => [h('h2', {}, 'Fiş kesilmedi'), h('p', {}, j.error), h('p', { class: 'muted' }, 'Bu ödeme kaydedilmedi.'),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', onclick: () => { close(); again(); } }, 'Tekrar dene'),
        bypass ? h('button', { type: 'button', onclick: () => { close(); bypass(); } }, 'Yazarkasasız kaydet') : null),
      h('button', { type: 'button', class: 'quiet', onclick: close }, 'Kapat')];
    function show(j) {
      if (!open) return;
      if (j.status === 'done') { close(); done(j); return toast(`Fiş kesildi: Z${j.z_no}/${j.receipt_no}`); }
      if (['queued', 'sent'].includes(j.status)) { if (body.dataset.key !== j.status + j.error) body.replaceChildren(...waiting(j).filter(Boolean)); body.dataset.key = j.status + j.error; clearTimeout(timer); timer = setTimeout(poll, j.status === 'queued' ? 300 : 1000); return; }
      body.dataset.key = '';
      if (j.status === 'conflict') return body.replaceChildren(h('h2', {}, 'Fiş kesildi ama adisyona işlenemedi'), h('p', {}, `${j.error}. Fiş Z${j.z_no}/${j.receipt_no}. Kasa ekranında yetkili incelesin.`), h('button', { onclick: close }, 'Tamam'));
      body.replaceChildren(...failed(j).filter(Boolean));
    }
    const poll = () => api(`/fiscal-jobs/${job.id}`).then(show, () => { if (open) timer = setTimeout(poll, 2000); });
    show(job);
    return body;
  }, () => { open = false; clearTimeout(timer); });
}

// Kapanmış adisyonun eksik fişini cihaza gönderir.
export const sendReceipt = (orderId, after) => guard(async () => {
  const j = await api(`/orders/${orderId}/fiscal-receipt`, {});
  watchJob(j, { done: after, again: sendReceipt(orderId, after) });
});

export function fiscalPanel(f, ui) {
  if (!f?.enabled) return null;
  const conflicts = f.jobs.filter((j) => j.status === 'conflict');
  const waiting = f.jobs.filter((j) => j.status !== 'conflict');
  const resolve = (j) => () => {
    const reason = h('input', { required: true, maxlength: 200, autocomplete: 'off', placeholder: 'Örneğin: fiş cihazdan iptal edildi' });
    formDialog(`Fiş Z${j.z_no}/${j.receipt_no}`, [h('p', {}, `${label(j)}, ${j.table_name} (${j.order_no}). ${j.error}.`), field('Ne yapıldı', reason)], async () => { await api(`/fiscal-jobs/${j.id}/resolve`, { reason: reason.value }); ui.reload(); }, 'Kapat');
  };
  return h('section', { class: 'panel scroll' }, h('h2', {}, 'Yazarkasa'),
    h('p', { class: f.connected ? 'muted' : 'bad' }, f.connected ? `${f.model} bağlı. Mali no: ${f.id}` : f.error || 'Yazarkasa bağlı değil. Kabloyu ve cihazdaki TokenX Connect (Kablolu) ekranını kontrol edin.'),
    waiting.length ? h('table', {}, waiting.map((j) => h('tr', {}, h('td', {}, `${j.table_name} (${j.order_no})`), h('td', {}, label(j)), h('td', { class: 'num' },
      h('button', { onclick: () => watchJob(j, { done: () => ui.reload(), again: () => ui.reload() }) }, j.status === 'queued' ? 'Sırada' : 'Cihazda bekliyor'))))) : null,
    conflicts.length ? [h('p', { class: 'bad' }, 'Fişi kesilen ama adisyona işlenemeyen tahsilat var:'), h('table', {}, conflicts.map((j) => h('tr', {}, h('td', {}, `${j.table_name} (${j.order_no})`), h('td', {}, `${label(j)}, fiş Z${j.z_no}/${j.receipt_no}`),
      h('td', { class: 'num' }, can('refund') ? h('button', { onclick: resolve(j) }, 'İncele') : null))))] : null);
}

export async function editFiscal(ui) {
  const [f, menu] = await Promise.all([api('/fiscal'), api('/menu')]);
  const s = state.settings;
  const device = select([['', 'Bağlı değil, fişi elle keseceğim'], ['token', 'Beko X30TR veya 300TR (Token, kablolu)'], ['deneme', 'Deneme cihazı (gerçek fiş basmaz)']], s.fiscal_device);
  const limit = h('input', { inputmode: 'decimal', required: true, value: plain(s.invoice_limit) });
  const rates = f.connected ? [...new Set(menu.products.flatMap((p) => [p.vat_rate, p.takeaway_vat_rate]).filter((r) => r != null))].sort((a, b) => a - b) : [];
  const maps = rates.map((r) => { const list = f.sections.filter((x) => x.taxPercent === r * 100);
    return [r, list.length ? select([['', 'Kendiliğinden'], ...list.map((x) => [String(x.sectionNo), `${x.sectionNo}: ${x.name}`])], String(s.fiscal_sections[r] ?? '')) : h('p', { class: 'bad' }, 'Cihazda bu oranda kısım yok. Yazarkasa servisinden isteyin.')]; });
  formDialog('Yazarkasa', [field('Cihaz', device), f.enabled ? h('p', { class: f.connected ? 'muted' : 'bad' }, f.connected ? `${f.model} bağlı. Mali no: ${f.id}` : f.error || 'Cihaz bağlı değil') : null,
    h('p', { class: 'muted' }, `Token'ın verdiği kitaplık dosyalarının (64 bit) yeri: ${f.dir}`),
    ...maps.map(([r, el]) => (el.tagName === 'P' ? h('div', {}, `%${r} KDV`, el) : field(`%${r} KDV'nin kısmı`, el))), field('Bu tutarı aşan hesapta fatura uyarısı ver (TL, 0 = kapalı)', limit)].filter(Boolean), async () => {
    state.settings = await api('/settings', { fiscal_device: device.value, invoice_limit: needTl(limit),
      ...(maps.length && { fiscal_sections: { ...s.fiscal_sections, ...Object.fromEntries(maps.filter(([, el]) => el.tagName !== 'P').map(([r, el]) => [r, el.value ? Number(el.value) : null])) } }) }, 'PUT');
    await api('/fiscal/reload', {});
    ui.reload();
  });
}
