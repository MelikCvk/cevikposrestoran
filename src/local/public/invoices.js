import { h, tl, toast, guard, dialog, formDialog, field, select, check, api, can, state } from './core.js';

const KIND = { efatura: 'e-Fatura', earsiv: 'e-Arşiv' };
const STATUS = { queued: 'Gönderiliyor', sent: 'Kesildi', failed: 'Kesilemedi', cancelled: 'İptal edildi' };
const told = (i) => toast(i.status === 'sent' ? `${KIND[i.kind]} kesildi: ${i.number}` : i.status === 'failed' ? i.error : 'Fatura sırada, internet gelince gönderilecek');

export function invoiceForm(title, old, save) {
  const input = (value, props = {}) => h('input', { autocomplete: 'off', value: value ?? '', ...props });
  const f = { tax_no: input(old?.tax_no, { inputmode: 'numeric', required: true, maxlength: 11 }), name: input(old?.name, { required: true, maxlength: 200 }), tax_office: input(old?.tax_office, { maxlength: 60 }), address: input(old?.address, { required: true, maxlength: 300 }),
    district: input(old?.district, { required: true, maxlength: 60 }), city: input(old?.city, { required: true, maxlength: 60 }), email: input(old?.email, { type: 'email', maxlength: 120 }) };
  const find = guard(async () => {
    const c = await api(`/tax/${encodeURIComponent(f.tax_no.value.trim())}`);
    if (!c) return toast('Mükellef listesinde yok, e-Arşiv kesilecek. Bilgileri elle yazın.');
    for (const [k, v] of Object.entries(c)) if (v) f[k].value = v;
  });
  formDialog(title, [old?.error ? h('p', { class: 'bad' }, old.error) : null, field('Vergi no veya T.C. kimlik no', f.tax_no),
    h('div', { class: 'row wrap' }, h('button', { type: 'button', onclick: find }, 'Bilgileri getir'), h('button', { type: 'button', class: 'quiet', onclick: () => { f.tax_no.value = '11111111111'; f.name.focus(); } }, 'Kimlik numarası vermiyor')),
    field('Ad soyad veya ünvan', f.name), field('Vergi dairesi (şirketse)', f.tax_office), field('Adres', f.address), field('İlçe', f.district), field('İl', f.city), field('E-posta (isteğe bağlı)', f.email)].filter(Boolean),
  () => save(Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value.trim()]))), 'Faturayı kes');
}
export const makeInvoice = (o, ui) => () => invoiceForm(`Adisyon ${o.order_no}: ${tl(o.total)}`, null, async (c) => { told(await api(`/orders/${o.id}/invoice`, c)); ui.reload(); });

export function invoicePanel(inv, ui) {
  const bills = !inv || !(inv.bills?.length || inv.bills_waiting) ? null : h('section', { class: 'panel' }, h('h2', {}, 'e-Adisyon'), inv.bills_waiting ? h('p', { class: 'muted' }, `${inv.bills_waiting} adisyon gönderilmeyi bekliyor.`) : null,
    inv.bills.map((b) => h('p', { class: 'bad' }, `${b.table_name} (${b.order_no}): ${b.error}`)), inv.bills.length ? h('button', { onclick: guard(async () => { await api('/ebills/retry', {}); toast('Yeniden gönderiliyor'); ui.reload(); }) }, 'Yeniden gönder') : null);
  if (!inv?.rows.length) return bills;
  const retry = (i) => () => invoiceForm(`Adisyon ${i.order_no}: ${tl(i.total)}`, { ...i.customer, error: i.error }, async (c) => { told(await api(`/invoices/${i.id}/retry`, c)); ui.reload(); });
  const cancel = (i) => () => { const reason = h('input', { required: true, maxlength: 200, autocomplete: 'off' });
    formDialog(i.number ? `${i.number} iptal edilsin mi?` : 'Fatura iptal edilsin mi?', [field('Sebep', reason)], async () => { await api(`/invoices/${i.id}/cancel`, { reason: reason.value }); toast('Fatura iptal edildi'); ui.reload(); }, 'Faturayı iptal et'); };
  return h('div', {}, bills, h('section', { class: 'panel scroll' }, h('h2', {}, 'Faturalar'), inv.test ? h('p', { class: 'bad' }, 'Deneme ortamı: bu faturalar geçerli değil.') : null, h('table', {}, inv.rows.map((i) => h('tr', {},
    h('td', {}, `${i.table_name} (${i.order_no})`), h('td', {}, i.customer.name), h('td', { class: i.status === 'failed' ? 'bad' : '' }, i.number ? `${KIND[i.kind]} ${i.number}${i.status === 'cancelled' ? ' (iptal)' : ''}` : STATUS[i.status], i.error && i.status !== 'sent' && i.status !== 'cancelled' ? h('div', { class: 'muted' }, i.error) : null),
    h('td', { class: 'num' }, tl(i.total)), h('td', { class: 'num' }, h('div', { class: 'row wrap' },
      i.status === 'sent' ? h('a', { class: 'button', href: `/api/invoices/${i.id}/pdf`, target: '_blank', rel: 'noopener' }, 'PDF') : null,
      i.status === 'failed' ? h('button', { onclick: retry(i) }, 'Düzelt') : null,
      can('refund') && (i.status === 'failed' || (i.status === 'sent' && i.kind === 'earsiv')) ? h('button', { class: 'danger', onclick: cancel(i) }, 'İptal') : null)))))));
}

export async function editInvoicing(ui) {
  const s = await api('/efatura');
  const env = select([['test', 'Deneme (geçersiz fatura)'], ['canli', 'Canlı']], s.env ?? 'test');
  const key = h('input', { type: 'password', autocomplete: 'off', placeholder: s.enabled ? 'Değişmeyecekse boş bırakın' : '' });
  const a = h('input', { required: true, maxlength: 3, autocomplete: 'off', value: s.series_efatura ?? 'EFT' }); const b = h('input', { required: true, maxlength: 3, autocomplete: 'off', value: s.series_earsiv ?? 'EAR' }); const ad = h('input', { maxlength: 3, autocomplete: 'off', value: s.series_eadisyon ?? '', placeholder: 'Boş = kapalı' });
  formDialog('e-Fatura (Nilvera)', [s.enabled ? h('p', { class: 'muted' }, `${s.company.name} (${s.company.tax_no}) adına kesiliyor.`) : h('p', { class: 'muted' }, 'Nilvera üyeliği gerekir. API anahtarını ve serileri Nilvera panelinden alın.'),
    field('Ortam', env), field('API anahtarı', key), field('e-Fatura serisi', a), field('e-Arşiv serisi', b), field('e-Adisyon serisi', ad), h('p', { class: 'muted' }, 'e-Adisyon yalnızca GİB\'in bildirdiği işletmelere zorunludur. Seri yazılınca kapanan masa adisyonları kendiliğinden gönderilir. Açmadan önce mali müşavirinize danışın.'),
    s.enabled ? h('button', { type: 'button', class: 'danger', onclick: guard(async () => { await api('/efatura', { enabled: false }, 'PUT'); document.querySelector('dialog[open]')?.close(); ui.reload(); }) }, 'Bağlantıyı kaldır') : null].filter(Boolean), async () => {
    const r = await api('/efatura', { env: env.value, api_key: key.value, series_efatura: a.value, series_earsiv: b.value, series_eadisyon: ad.value }, 'PUT');
    toast(`${r.company.name} bağlandı`); ui.reload();
  });
}

export async function editCourier(ui) {
  const s = await api('/courier/settings');
  const env = select([['test', 'Deneme'], ['canli', 'Canlı']], s.env ?? 'test');
  const id = h('input', { required: true, autocomplete: 'off', value: s.client_id ?? '' }); const secret = h('input', { type: 'password', autocomplete: 'off', placeholder: s.enabled ? 'Değişmeyecekse boş bırakın' : '' });
  const point = select([['', 'Seçin'], ...(s.points ?? []).map((p) => [p.id, `${p.name}${p.approved ? '' : ' (onay bekliyor)'}`])], s.pickup_id ?? '');
  formDialog('Kurye firması (Vigo)', [h('p', { class: 'muted' }, 'Vigo iş ortaklığı gerekir. clientId ve clientSecret değerlerini Vigo e-postayla gönderir.'), field('Ortam', env), field('clientId', id), field('clientSecret', secret),
    s.points?.length ? field('Alım noktası (bu şube)', point) : null,
    s.enabled ? h('button', { type: 'button', class: 'danger', onclick: guard(async () => { await api('/courier/settings', { enabled: false }, 'PUT'); document.querySelector('dialog[open]')?.close(); ui.reload(); }) }, 'Bağlantıyı kaldır') : null].filter(Boolean), async () => {
    const r = await api('/courier/settings', { env: env.value, client_id: id.value, client_secret: secret.value, pickup_id: point.value || null }, 'PUT');
    toast(r.pickup_id ? 'Kurye firması bağlandı' : r.points.length ? 'Bağlandı. Yeniden açıp bu şubenin alım noktasını seçin.' : 'Bağlandı ama Vigo’da onaylı alım noktası yok'); ui.reload();
  });
}
// QR Menü sitesi (qrmenu.cevikpos.com): menü oraya gider, masadan verilen sipariş "Yeni sipariş" kutusuna düşer.
export async function editQrMenu(ui) {
  const s = await api('/qrmenu/settings');
  const key = h('input', { type: 'password', autocomplete: 'off', placeholder: s.enabled ? 'Değişmeyecekse boş bırakın' : 'qrm_…', required: !s.enabled });
  const url = h('input', { type: 'url', autocomplete: 'off', value: s.url ?? '', required: true });
  const hide = check('Kasada olmayan ürünleri QR menüde gizle', s.hide_missing !== false);
  const when = (v) => (v ? new Date(v).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }) : '');
  const m = s.menu_result;
  const status = s.enabled ? [
    h('p', { class: s.error ? 'bad' : '' }, s.error ? `Bağlantı sorunu: ${s.error}` : `Bağlı: ${s.name ?? ''}${s.ordering === false ? ' (QR Menü’de masadan sipariş kapalı)' : ''}`),
    h('p', { class: s.menu_error ? 'bad' : 'muted' }, s.menu_error ? `Menü gönderilemedi: ${s.menu_error}` : m ? `Menü ${when(s.menu_at)} gönderildi: ${m.urun} ürün${m.atlanan ? `, ${m.atlanan} ürün sığmadı (en çok 500)` : ''}.` : 'Menü henüz gönderilmedi.'),
    s.missing_tables?.length ? h('p', { class: 'bad' }, `Kasada bulunamayan QR masaları: ${s.missing_tables.join(', ')}. Bu masalardan gelen sipariş masaya bağlanmaz; masa adlarını aynı yapın.`) : null,
    h('div', { class: 'row wrap' },
      h('button', { type: 'button', onclick: guard(async () => { const r = await api('/qrmenu/menu', {}); toast(`Menü gönderildi: ${r.urun} ürün`); }) }, 'Menüyü şimdi gönder'),
      h('button', { type: 'button', class: 'danger', onclick: guard(async () => { await api('/qrmenu/settings', { enabled: false }, 'PUT'); document.querySelector('dialog[open]')?.close(); toast('QR Menü bağlantısı kaldırıldı'); ui.reload(); }) }, 'Bağlantıyı kaldır')),
  ] : [];
  formDialog('QR Menü sitesi', [
    h('p', { class: 'muted' }, 'QR Menü panelinde ÇevikPos sayfasından API anahtarı oluşturup buraya yapıştırın. Menü ve fiyatlar kasadan oraya gider, masadan verilen siparişler “Yeni sipariş” olarak gelir, garson çağrıları Mesajlar’a düşer.'),
    ...status, field('API anahtarı', key), field('Adres', url), hide.el].filter(Boolean), async () => {
    const r = await api('/qrmenu/settings', { key: key.value, url: url.value, hide_missing: hide.value }, 'PUT');
    toast(r.menu?.error ? `Bağlandı (${r.name}) ama menü gönderilemedi: ${r.menu.error}` : `Bağlandı: ${r.name}. Menü gönderildi.`); ui.reload();
  });
}
export async function editCaller(ui) {
  const s = await api('/caller-device');
  const device = select([['', 'Bağlı değil'], ['cidshow', 'CIDShow (USB)']], s.enabled ? 'cidshow' : state.settings.caller_device);
  formDialog('Arayan numara cihazı', [field('Cihaz', device), h('p', { class: 'muted' }, `CIDShow'un 64 bit cid.dll dosyasını ${s.dir} klasörüne kopyalayın.`),
    s.enabled ? h('p', { class: s.connected ? '' : 'bad' }, s.connected ? `Bağlı: ${s.model}` : s.error || 'Cihaz takılı görünmüyor') : null].filter(Boolean), async () => {
    state.settings = await api('/settings', { caller_device: device.value }, 'PUT'); toast('Kaydedildi'); ui.reload();
  });
}
// Paket kartındaki kurye firması düğmeleri.
export function courierPart(o, courier, ui) {
  const j = courier.jobs.find((x) => x.order_id === o.id); const active = j && ['new', 'active'].includes(j.status);
  const call = () => {
    const phone = h('input', { inputmode: 'tel', required: true, autocomplete: 'off', value: o.phone ?? '' }); const pay = select([['', 'Seçin'], ['cash', 'Nakit'], ['creditCard', 'Kart']], '');
    formDialog('Vigo kuryesi çağır', [courier.test ? h('p', { class: 'bad' }, 'Deneme ortamı: gerçek kurye gelmez.') : null, h('p', {}, o.address), field('Müşteri telefonu', phone), o.due > 0 ? field(`Kapıda ${tl(o.due)} nasıl ödenecek`, pay) : null].filter(Boolean),
      async () => { if (o.due > 0 && !pay.value) throw new Error('Kapıda nasıl ödeneceğini seçin'); await api(`/orders/${o.id}/courier`, { phone: phone.value, payment: pay.value }); toast('Kurye çağrıldı'); ui.reload(); }, 'Çağır');
  };
  const cancel = () => { const r = h('input', { required: true, maxlength: 200, autocomplete: 'off' }); formDialog('Kurye iptal edilsin mi?', [field('Sebep', r)], async () => { await api(`/orders/${o.id}/courier/cancel`, { reason: r.value }); ui.reload(); }, 'Kuryeyi iptal et'); };
  return { info: j ? h('p', { class: j.error || j.status === 'cancelled' ? 'bad' : 'muted' }, `Vigo: ${[j.label, j.courier_name, j.error].filter(Boolean).join(' · ')} `, j.tracking_url ? h('a', { href: j.tracking_url, target: '_blank', rel: 'noopener noreferrer' }, 'Haritada izle') : null) : null,
    active, buttons: [
      courier.enabled && o.delivery_status === 'preparing' && (!active || j.status === 'new') ? h('button', { onclick: call }, j?.status === 'new' ? 'Yeniden dene' : 'Vigo çağır') : null,
      j?.status === 'active' && o.delivery_status === 'preparing' ? h('button', { onclick: guard(async () => { await api(`/orders/${o.id}/courier/ready`, {}); toast('Kuryeye hazır olduğu bildirildi'); }) }, 'Hazır') : null,
      active ? h('button', { class: 'danger', onclick: cancel }, 'Kuryeyi iptal et') : null] };
}
