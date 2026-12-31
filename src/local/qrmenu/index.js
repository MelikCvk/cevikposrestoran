// QR Menü sitesi (qrmenu.cevikpos.com) bağlantısı: menüyü oraya gönderir, masadan verilen siparişleri ve garson çağrılarını alır,
// sipariş durumunu misafirin telefonuna bildirir. Şubenin dışarıdan erişilen adresi olmadığı için uzun sorgu kullanılır.
import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { HttpError } from '../../shared/util.js';
import { http, PlatformError } from '../../shared/http.js';
import { text } from '../lib.js';
import { ownerOnly } from '../auth.js';
import { saveIncoming } from '../extras.js';
import { loadConfig, saveConfig, secretField, outside } from '../integrations.js';

export const SOURCE = 'qrmenu';
export const DEFAULT_URL = 'https://qrmenu.cevikpos.com/api/v1';
const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const STATE = 'qrmenu_durum';
const PAGE = 200;

// Aynı QR siparişi iki kez gelse de tek kayıt açılır.
export const idFor = (kind, isletme, id) => {
  const x = createHash('sha256').update(`qrmenu:${kind}:${isletme}:${id}`).digest('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-4${x.slice(13, 16)}-a${x.slice(17, 20)}-${x.slice(20, 32)}`;
};
const kurus = (tl) => Math.max(0, Math.round(Number(tl) * 100) || 0);
const lira = (k) => Math.round(k) / 100;

export function checkUrl(v) {
  const s = (typeof v === 'string' ? v.trim() : '') || DEFAULT_URL;
  let u; try { u = new URL(s); } catch { throw new HttpError(400, 'QR Menü adresi hatalı'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new HttpError(400, 'QR Menü adresi https:// ile başlamalı');
  return s.replace(/\/+$/, '');
}

export function qrClient({ url, key }) {
  const headers = { authorization: `Bearer ${key}` };
  const call = async (path, method = 'GET', body) => {
    try { return await http(url + path, { method, body, headers, name: 'QR Menü' }); } catch (e) {
      // Menüde satır satır hata gelir; ilk birkaçı gösterilir.
      const list = e.data?.hatalar;
      if (e instanceof PlatformError && Array.isArray(list) && list.length) e.message = `${e.data.hata ?? e.message} ${list.slice(0, 3).join(' ')}${list.length > 3 ? ` (+${list.length - 3})` : ''}`;
      else if (e instanceof PlatformError && e.data?.hata && e.status !== 401 && e.status !== 403) e.message = `QR Menü: ${e.data.hata}`;
      throw e;
    }
  };
  return {
    isletme: () => call('/isletme'),
    menu: (body) => call('/menu', 'PUT', body),
    siparisler: (sonra) => call(`/siparisler?sonra=${sonra}&adet=${PAGE}`),
    degisen: (ms) => call(`/siparisler?degisen=${ms}&adet=${PAGE}`),
    durum: (id, durum) => call(`/siparisler/${id}/durum`, 'POST', { durum }),
    cagrilar: (sonra) => call(`/cagrilar?sonra=${sonra}&adet=${PAGE}`),
    kapat: (id) => call(`/cagrilar/${id}/kapat`, 'POST', {}),
    // Yeni sipariş ya da çağrı gelene kadar bekler; süre dolarsa aynı sürümü döner.
    async bekle(surum, ms) {
      try {
        const r = await fetch(`${url}/bekle?surum=${surum}`, { headers: { ...headers, accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(ms) });
        if (r.status === 401 || r.status === 403) throw new PlatformError(`QR Menü anahtarı kabul etmedi (${r.status})`, r.status);
        return r.ok ? Number((await r.json()).surum) || surum : surum;
      } catch (e) { if (e instanceof PlatformError) throw e; return surum; }
    },
  };
}

// QR Menü'ye gidecek menü: masada satılan, adetle satılan aktif ürünler. Kod, kasadaki ürün numarasıdır.
export async function buildMenu(db, hideMissing) {
  const [cats, prods] = await Promise.all([
    db.query('select id, name from categories order by sort, name'),
    db.query(`select id, category_id, name, price, description, options, sold_out from products where active and unit = 'adet' and channel <> 'takeaway' order by name`)]);
  const used = new Set(prods.rows.map((p) => p.category_id));
  const kategoriler = cats.rows.filter((k) => used.has(k.id)).slice(0, 50).map((k) => ({ kod: k.id, ad: k.name.trim().slice(0, 40) || 'Menü' }));
  const open = new Set(kategoriler.map((k) => k.kod));
  const all = prods.rows.filter((p) => open.has(p.category_id) && p.name.trim());
  const urunler = all.slice(0, 500).map((p) => {
    // QR Menü tek seçimli porsiyonu bilir: zorunlu, tek seçimli ilk grup gönderilir (en çok 6 seçenek).
    const g = (p.options ?? []).find((x) => x.required && !x.multi && x.choices?.length >= 2 && x.choices.length <= 6);
    return {
      kod: p.id, kategori: p.category_id, ad: p.name.trim().slice(0, 60), fiyat: lira(p.price), aciklama: (p.description ?? '').slice(0, 300), tukendi: p.sold_out, gorunur: true,
      ...(g && { secenekler: g.choices.map((c) => ({ ad: c.name.trim().slice(0, 20) || g.name.slice(0, 20), fiyat: lira(p.price + c.price) })) }),
    };
  });
  return { body: { kategoriler, urunler, eksikleriGizle: hideMissing !== false }, skipped: all.length - urunler.length };
}

export function createQrMenu(db, { wait = 8_000, every = 60_000 } = {}) {
  const config = () => loadConfig(db, SOURCE);
  const readState = async () => (await loadConfig(db, STATE)) ?? {};
  // Durum kaydı denetim günlüğüne yazılmaz; saniyeler içinde değişir.
  const writeState = (s) => db.query('insert into integrations(id, config) values ($1, $2) on conflict (id) do update set config = excluded.config, updated_at = now()', [STATE, s]);
  const patch = async (p) => { const s = { ...(await readState()), ...p }; await writeState(s); return s; };
  // Ayar değişince (başka işletme) çalışan tur eski kaldığı yeri yazmasın.
  let gen = 0;
  const guard = (g) => { if (g !== gen) throw Object.assign(new Error('Ayar değişti'), { restart: true }); };

  // Masa adla eşlenir: "7" ya da "Bahçe 7". Türkçe harfler için karşılaştırma burada yapılır.
  const low = (v) => String(v ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr');
  const tablesBy = async (masa) => {
    const name = low(masa);
    const { rows } = await db.query('select id, area, name from dining_tables where active');
    return name ? rows.filter((t) => low(t.name) === name || low(`${t.area} ${t.name}`) === name) : [];
  };
  async function tableFor(masa) {
    const found = await tablesBy(masa);
    return found.length === 1 ? found[0].id : null; // iki bölümde aynı ad varsa kasiyer seçsin diye masaya bağlanmaz
  }
  async function productFor(k) {
    if (UUID.test(k.urunKod ?? '') && (await db.query('select 1 from products where id = $1', [k.urunKod])).rowCount) return k.urunKod.toLowerCase();
    return (await db.query('select id from products where lower(name) = lower($1) order by active desc limit 1', [k.ad ?? ''])).rows[0]?.id ?? null;
  }
  async function saveOrder(isletme, s) {
    const table = await tableFor(s.masa);
    const items = [];
    for (const [n, k] of (s.kalemler ?? []).slice(0, 50).entries()) {
      items.push({ line: n, product_id: await productFor(k), name: String(k.ad ?? 'Ürün').slice(0, 200), qty: Math.min(999, Math.max(1, k.adet | 0)), unit_price: kurus(k.birimFiyat), extras: k.secenek ? [String(k.secenek)] : [], note: '', removable: 'any' });
    }
    if (!items.length) return;
    const note = [`QR Menü · Masa ${s.masa}${table ? '' : ' (kasada bu adla masa yok)'}`, s.not].filter(Boolean).join('\n').slice(0, 300);
    await saveIncoming(db, { id: idFor('siparis', isletme, s.id), source: SOURCE, external_ref: String(s.id), type: table ? 'table' : 'takeaway', table_id: table, name: table ? '' : `QR masa ${s.masa}`.slice(0, 60), phone: '', address: '', note, items, total: kurus(s.toplam) });
  }
  // QR tarafında (garson ekranından) iptal edilen sipariş: onaylanmadıysa düşer, onaylandıysa kasada uyarı çıkar.
  async function cancelled(isletme, s) {
    const id = idFor('siparis', isletme, s.id);
    const r = await db.query(`update incoming_orders set status = 'rejected', reason = 'QR Menü''de iptal edildi', reported = true where id = $1 and status = 'pending'`, [id]);
    if (!r.rowCount) await db.query(`update incoming_orders set cancelled_at = now(), cancel_seen = false, reported = true where id = $1 and status = 'accepted' and cancelled_at is null`, [id]);
  }

  // Kasadaki kararı misafire bildirir: onay → hazırlanıyor, mutfak bitirince hazır, ödenince teslim, red → iptal.
  async function report(qr, st) {
    const sent = st.sent ?? {};
    const { rows } = await db.query(`select i.id, i.external_ref, i.status, i.reported, i.reason, o.status order_status,
        (select bool_and(x.kitchen_status = 'ready') from order_items x where x.order_id = o.id and x.status <> 'void') ready
      from incoming_orders i left join orders o on o.id = i.order_id
      where i.source = $1 and i.status <> 'pending' and (not i.reported or (i.status = 'accepted' and i.cancelled_at is null and i.created_at > now() - interval '12 hours'))
      order by i.created_at limit 100`, [SOURCE]);
    const rank = { hazirlaniyor: 1, hazir: 2, teslim: 3, iptal: 3 };
    for (const r of rows) {
      const want = r.status === 'rejected' ? 'iptal' : ['cancelled', 'refunded'].includes(r.order_status) ? 'iptal' : r.order_status === 'paid' ? 'teslim' : r.ready ? 'hazir' : 'hazirlaniyor';
      const done = async () => { if (!r.reported) await db.query('update incoming_orders set reported = true where id = $1', [r.id]); };
      if ((rank[sent[r.external_ref]] ?? 0) >= rank[want] || (r.status === 'rejected' && r.reason === "QR Menü'de iptal edildi")) { await done(); continue; }
      try { await qr.durum(r.external_ref, want); } catch (e) { if (e.status !== 404 && e.status !== 409) throw e; } // kapanmış ya da silinmiş sipariş
      sent[r.external_ref] = want; await done();
    }
    // Bir günden eski kayıtlar unutulur.
    const keep = new Set((await db.query(`select external_ref from incoming_orders where source = $1 and created_at > now() - interval '1 day'`, [SOURCE])).rows.map((r) => r.external_ref));
    for (const k of Object.keys(sent)) if (!keep.has(k)) delete sent[k];
    return sent;
  }

  async function pull(qr, c, st, g) {
    const out = { ...st };
    const save = async () => { guard(g); await writeState(out); };
    for (let i = 0; i < 20; i++) {
      const r = await qr.siparisler(out.sonra ?? 0);
      for (const s of r.siparisler) { if (s.durum !== 'iptal') await saveOrder(c.isletme, s); out.sonra = s.id; await save(); }
      if (r.siparisler.length < PAGE) break;
    }
    for (let i = 0; i < 20; i++) {
      const r = await qr.degisen(out.degisen ?? Date.now());
      for (const s of r.siparisler) if (s.durum === 'iptal') await cancelled(c.isletme, s);
      out.degisen = r.degisen ?? out.degisen ?? Date.now();
      if (r.siparisler.length < PAGE) break;
    }
    const calls = { ...(out.calls ?? {}) };
    for (let i = 0; i < 20; i++) {
      const r = await qr.cagrilar(out.cagri ?? 0);
      for (const k of r.cagrilar) {
        out.cagri = k.id;
        if (k.durum !== 'bekliyor') continue;
        const id = idFor('cagri', c.isletme, k.id);
        await db.query('insert into messages(id, title, body) values ($1, $2, $3) on conflict (id) do nothing',
          [id, `Masa ${k.masa} ${k.tur === 'hesap' ? 'hesap istiyor' : 'garson çağırıyor'}`.slice(0, 200), 'QR Menü. “Okudum” deyince misafire “garson geliyor” bildirilir.']);
        calls[id] = { id: k.id, at: Date.now() };
      }
      if (r.cagrilar.length < PAGE) break;
    }
    out.calls = calls;
    return out;
  }
  // Mesajı okunan çağrı QR Menü'de kapanır; misafir "garson geliyor" görür.
  async function closeCalls(qr, st) {
    const calls = { ...(st.calls ?? {}) }; const ids = Object.keys(calls);
    if (!ids.length) return calls;
    const seen = new Set((await db.query('select id from messages where id = any($1::uuid[]) and seen_at is not null', [ids])).rows.map((r) => r.id));
    for (const m of ids) {
      if (seen.has(m)) { try { await qr.kapat(calls[m].id); } catch (e) { if (e.status !== 404) throw e; } delete calls[m]; }
      else if (Date.now() - calls[m].at > 2 * 3600_000) delete calls[m];
    }
    return calls;
  }
  async function pushMenu(qr, c, force) {
    const { body, skipped } = await buildMenu(db, c.hide_missing);
    // Gün değişince yeniden gönderilir: QR Menü "tükendi"yi gece kendisi kaldırır, kasada hâlâ tükendiyse yeniden işaretlenir.
    const hash = createHash('sha256').update(JSON.stringify(body) + new Date().toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul' })).digest('hex');
    const st = await readState();
    if (!force && st.menu_hash === hash) return st.menu_result;
    try {
      const r = await qr.menu(body);
      const result = { ...r, urun: body.urunler.length, atlanan: skipped };
      await patch({ menu_hash: hash, menu_at: new Date().toISOString(), menu_error: null, menu_result: result });
      return result;
    } catch (e) { await patch({ menu_error: e.message, menu_hash: null }); throw e; }
  }

  let lastPull = 0; let lastMenu = 0; let stopped = false; let running = false;
  async function cycle() {
    const g = gen;
    const c = await config();
    if (!c) return false;
    const qr = qrClient(c);
    let st = await readState();
    const due = Date.now() - lastPull >= every;
    if (st.changed || due) { st = await pull(qr, c, st, g); st.changed = false; lastPull = Date.now(); }
    st.sent = await report(qr, st);
    st.calls = await closeCalls(qr, st);
    st.error = null; st.ok_at = new Date().toISOString();
    guard(g); await writeState({ ...(await readState()), ...st });
    if (Date.now() - lastMenu >= every) { lastMenu = Date.now(); await pushMenu(qr, c).catch((e) => console.error('QR Menü menüsü:', e.message)); }
    const surum = await qr.bekle(st.surum ?? 0, wait);
    guard(g);
    if (surum !== (st.surum ?? 0)) await patch({ surum, changed: true });
    return true;
  }
  async function loop() {
    let fail = 0;
    while (!stopped) {
      try { if (!(await cycle())) await sleep(10_000); fail = 0; } catch (e) {
        if (e.restart) continue;
        fail++;
        await patch({ error: e.message }).catch(() => {});
        if (fail === 1) console.error('QR Menü:', e.message);
        await sleep(Math.min(60_000, 2_000 * 2 ** Math.min(fail, 5)));
      }
    }
  }

  // Kurulumda QR Menü'deki eski sipariş ve çağrılar kasaya aktarılmaz.
  async function skipOld(qr) {
    let sonra = 0; let cagri = 0;
    for (let i = 0; i < 50; i++) { const r = await qr.siparisler(sonra); if (!r.siparisler.length) break; sonra = r.sonra; if (r.siparisler.length < PAGE) break; }
    for (let i = 0; i < 50; i++) { const r = await qr.cagrilar(cagri); if (!r.cagrilar.length) break; cagri = r.sonra; if (r.cagrilar.length < PAGE) break; }
    return { sonra, cagri, degisen: Date.now(), surum: 0, sent: {}, calls: {} };
  }

  const pushNow = async () => { const c = await config(); if (!c) throw new HttpError(409, 'QR Menü bağlı değil'); return outside(() => pushMenu(qrClient(c), c, true)); };
  return {
    cycle, pushMenu: pushNow,
    start() { if (running) return; running = true; loop(); },
    stop() { stopped = true; },
    mount(app) {
      app.get('/api/qrmenu/settings', ownerOnly, async (req, res) => {
        const c = await config();
        if (!c) return res.json({ enabled: false, url: DEFAULT_URL });
        const st = await readState();
        const info = await outside(() => qrClient(c).isletme()).catch((e) => ({ error: e.message }));
        const missing = [];
        for (const m of info.masalar ?? []) if ((await tablesBy(m)).length !== 1) missing.push(m);
        res.json({ enabled: true, url: c.url, hide_missing: c.hide_missing !== false, name: info.ad ?? c.name, error: info.error ?? st.error ?? null, ordering: info.siparisAcik ?? null,
          tables: info.masalar ?? [], missing_tables: missing, ok_at: st.ok_at ?? null, menu_at: st.menu_at ?? null, menu_error: st.menu_error ?? null, menu_result: st.menu_result ?? null });
      });
      app.put('/api/qrmenu/settings', ownerOnly, async (req, res) => {
        const b = req.body ?? {};
        if (b.enabled === false) { gen++; await saveConfig(db, req, SOURCE, null); await db.query('delete from integrations where id = $1', [STATE]); return res.json({ enabled: false }); }
        const old = await config();
        const url = checkUrl(b.url);
        const key = secretField(b.key, old?.url === url ? old.key : '', 'API anahtarı');
        if (!/^qrm_[A-Za-z0-9_-]{10,200}$/.test(key)) throw new HttpError(400, 'API anahtarı qrm_ ile başlamalı (QR Menü paneli › ÇevikPos)');
        const qr = qrClient({ url, key });
        const info = await outside(() => qr.isletme());
        const c = { url, key, isletme: info.id, name: text(String(info.ad ?? ''), 200, 'işletme adı', false), hide_missing: b.hide_missing !== false };
        // Başka işletmeye geçildiyse ya da ilk kurulumsa kaldığı yer sıfırlanır.
        if (!old || old.isletme !== c.isletme) { gen++; await writeState(await outside(() => skipOld(qr))); }
        await saveConfig(db, req, SOURCE, c);
        const menu = await outside(() => pushMenu(qr, c, true)).catch((e) => ({ error: e.message }));
        lastMenu = Date.now(); lastPull = 0;
        res.json({ enabled: true, name: c.name, menu });
      });
      app.post('/api/qrmenu/menu', ownerOnly, async (req, res) => res.json(await pushNow()));
    },
  };
}
