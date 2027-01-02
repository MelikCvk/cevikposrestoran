// Merkezden gelen personel, rol, yazıcı ve ayar değişiklikleri. İşletme sahibi Ayarlar > Genel bölümünden izin vermedikçe uygulanmaz.
// Sahip rolüne ve sahip hesaplarına merkezden dokunulamaz.
import { withTx, BUSINESS_DAY_SQL } from '../shared/util.js';
import { MAX_KURUS, int, text, getSettings } from './lib.js';
import { decideLeave } from './izin.js';
import { PERMISSIONS } from './auth.js';

const CENTRAL_USER = '00000000-0000-0000-0000-000000000000';
export const REMOTE = ['roles', 'staff', 'printer', 'branch_settings', 'customer_limit', 'shift_plan', 'leave_decision'];

export const applyRemote = (db, type, p) => withTx(db, async (c) => {
  if (!(await getSettings(c)).central_manage) throw new Error('Şubede merkez yönetimi kapalı (Ayarlar > Genel)');
  await c.query('select pg_advisory_xact_lock(727402)');
  const log = (action, detail) => c.query(`insert into audit_log(business_day, user_id, user_name, action, detail) values (${BUSINESS_DAY_SQL}, $1, 'Merkez', $2, $3)`, [CENTRAL_USER, action, JSON.stringify(detail)]);
  if (type === 'roles') {
    for (const r of p.roles) {
      const permissions = Object.fromEntries(Object.entries(PERMISSIONS).map(([k, x]) => { const v = r.permissions?.[k] ?? 'deny'; return [k, ['allow', 'deny', ...(x.approvable ? ['approve'] : [])].includes(v) ? v : 'deny']; }));
      const f = [text(r.name, 40, 'rol adı'), JSON.stringify(permissions), int(r.discount_limit ?? 0, 0, 100, 'indirim sınırı')];
      const old = (await c.query('select id, is_owner from roles where lower(name) = lower($1)', [f[0]])).rows[0];
      if (old?.is_owner) continue;
      if (old) await c.query('update roles set permissions = $2, discount_limit = $3 where id = $1', [old.id, f[1], f[2]]); else await c.query('insert into roles(name, permissions, discount_limit) values ($1, $2, $3)', f);
      await log('role_save', { name: f[0] });
    }
    return;
  }
  if (type === 'leave_decision') { const l = await decideLeave(c, p.id, p.approve === true, text(p.by, 90, 'ad')); if (!l) throw new Error('İzin isteği şubede zaten yanıtlanmış'); await log('leave_decision', { reason: p.approve ? 'Onaylandı' : 'Reddedildi' }); return; }
  if (type === 'shift_plan') {
    if (!(await c.query('select 1 from users where id = $1 and active', [p.user_id])).rowCount) throw new Error('Personel şubede bulunamadı');
    if (!p.kind) await c.query('delete from shift_plans where user_id = $1 and day = $2', [p.user_id, p.day]);
    else await c.query('insert into shift_plans(user_id, day, kind, start_time, end_time, note) values ($1, $2, $3, $4, $5, $6) on conflict (user_id, day) do update set kind = excluded.kind, start_time = excluded.start_time, end_time = excluded.end_time, note = excluded.note', [p.user_id, p.day, p.kind, p.start_time, p.end_time, p.note ?? '']);
    return;
  }
  if (type === 'customer_limit') {
    const limit = int(p.credit_limit, 0, MAX_KURUS, 'veresiye sınırı');
    const old = (await c.query('select name, credit_limit from customers where id = $1 and active for update', [p.customer_id])).rows[0]; if (!old) throw new Error('Müşteri bulunamadı');
    await c.query('update customers set credit_limit = $2 where id = $1', [p.customer_id, limit]);
    await log('credit_limit', { from: old.credit_limit, to: limit });
    return;
  }
  if (type === 'staff') {
    const name = text(p.name, 60, 'ad');
    const role = (await c.query('select id, is_owner from roles where lower(name) = lower($1)', [p.role])).rows[0];
    if (!role) throw new Error(`Rol yok: ${p.role}. Önce rolleri gönderin.`);
    if (role.is_owner) throw new Error('Sahip rolü merkezden verilemez');
    const old = (await c.query('select u.id, r.is_owner from users u join roles r on r.id = u.role_id where lower(u.name) = lower($1) order by u.active desc limit 1', [name])).rows[0];
    if (old?.is_owner) throw new Error('İşletme sahibinin hesabı merkezden değiştirilemez');
    if (!old && !p.pin_hash) throw new Error('Yeni personel için PIN gerekli');
    const f = [name, role.id, p.active !== false, p.is_courier === true];
    const id = (old ? await c.query('update users set name = $1, role_id = $2, active = $3, is_courier = $4 where id = $5 returning id', [...f, old.id]) : await c.query('insert into users(name, role_id, active, is_courier) values ($1, $2, $3, $4) returning id', f)).rows[0].id;
    if (p.pin_hash) {
      if (!/^[0-9a-f]{32}:[0-9a-f]{64}$/.test(p.pin_hash)) throw new Error('PIN bilgisi hatalı');
      await c.query('insert into user_credentials(user_id, pin_hash) values ($1, $2) on conflict (user_id) do update set pin_hash = excluded.pin_hash, failed_count = 0, locked_until = null', [id, p.pin_hash]);
    }
    if (p.pin_hash || p.active === false) await c.query('delete from sessions where user_id = $1', [id]);
    await log('staff_save', { name, active: f[2], pin_changed: !!p.pin_hash });
    return;
  }
  if (type === 'printer') {
    const f = [text(p.name, 40, 'yazıcı adı'), text(p.host, 100, 'adres'), int(p.port, 1, 65535, 'port'), int(p.width, 32, 48, 'genişlik'), p.active !== false, p.per_item === true];
    if (!/^[A-Za-z0-9.-]+$/.test(f[1])) throw new Error('Yazıcı adresi hatalı');
    const old = (await c.query('select id from printers where lower(name) = lower($1) limit 1', [f[0]])).rows[0];
    const id = (old ? await c.query('update printers set name = $1, host = $2, port = $3, width = $4, active = $5, per_item = $6 where id = $7 returning id', [...f, old.id]) : await c.query('insert into printers(name, host, port, width, active, per_item) values ($1, $2, $3, $4, $5, $6) returning id', f)).rows[0].id;
    for (const k of p.categories ?? []) if (!(await c.query('update categories set printer_id = $2 where lower(name) = lower($1)', [k, id])).rowCount) throw new Error(`Kategori yok: ${k}`);
    for (const key of ['kitchen_printer_id', 'receipt_printer_id']) if (p[key.replace('_printer_id', '')]) await c.query('insert into settings values ($1, $2) on conflict (key) do update set value = excluded.value', [key, JSON.stringify(id)]);
    await log('settings_save', { name: `Yazıcı: ${f[0]}` });
    return;
  }
  const s = {};
  if (p.receipt_footer != null) s.receipt_footer = text(p.receipt_footer, 120, 'fiş alt yazısı', false);
  if (p.void_reasons?.length) s.void_reasons = p.void_reasons.slice(0, 12).map((x) => text(x, 60, 'iptal sebebi'));
  for (const k of ['require_shift', 'ask_guests', 'serve_tracking']) if (typeof p[k] === 'boolean') s[k] = p[k];
  for (const [k, v] of Object.entries(s)) await c.query('insert into settings values ($1, $2) on conflict (key) do update set value = excluded.value', [k, JSON.stringify(v)]);
  await log('settings_save', { name: Object.keys(s).join(', ') });
});
