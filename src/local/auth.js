import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError, withTx } from '../shared/util.js';
import { hashPin } from '../shared/pin.js';
import { uuid, text, audit } from './lib.js';
import { useDevice } from './cihaz.js';

export { hashPin };

const scrypt = promisify(scryptCb);
const sha = (s) => createHash('sha256').update(s).digest('hex');
const COOKIE = 'pos_session';
const SESSION_HOURS = 16;

// "approvable" olanlarda "Onayla" seviyesi seçilebilir; diğerleri ekran yetkisidir (var/yok).
export const PERMISSIONS = {
  order: { label: 'Sipariş alma', approvable: false },
  void_new: { label: 'Mutfağa gitmemiş ürünü silme', approvable: true },
  void_sent: { label: 'Mutfağa gitmiş ürünü iptal', approvable: true },
  table_move: { label: 'Masa taşıma ve birleştirme', approvable: true },
  discount: { label: 'İndirim', approvable: true },
  comp: { label: 'İkram', approvable: true },
  price: { label: 'Adisyonda fiyat değiştirme', approvable: true },
  payment: { label: 'Ödeme alma', approvable: false },
  refund: { label: 'Ödeme iadesi ve düzeltme', approvable: true },
  shift: { label: 'Kasa açma ve kapama', approvable: true },
  cash_movement: { label: 'Kasaya para giriş/çıkışı', approvable: true },
  menu: { label: 'Menü ve fiyat değiştirme', approvable: false },
  tables: { label: 'Masa düzenini değiştirme', approvable: false },
  customers: { label: 'Müşteri kayıtları', approvable: false },
  account: { label: 'Veresiye yazma', approvable: true },
  stock: { label: 'Stok ve reçete', approvable: false },
  finance: { label: 'Tedarikçi, alış ve gider', approvable: false },
  staff: { label: 'Personel, vardiya ve hakediş', approvable: false },
  reports: { label: 'Raporları görme', approvable: false },
};
export const levelOf = (user, key) => (user.is_owner ? 'allow' : user.permissions[key] ?? 'deny');

const USER_SQL = `select u.id, u.name, r.name role, r.is_owner, r.permissions, r.discount_limit
  from users u join roles r on r.id = u.role_id`;

// Giriş ve çıkışlar işlem günlüğüne düşer. Kayıt yazılamasa da giriş engellenmez.
const named = async (db, id) => (await db.query('select id, name from users where id = $1', [id])).rows[0];
const note = (db, x) => import('./gunluk.js').then((g) => g.writeLog(db, { area: 'Giriş', ...x })).catch((e) => console.error('Giriş kaydı yazılamadı:', e.message));
// Deneme hakkı PIN kontrolünden ÖNCE düşülür: paralel isteklerle sınır aşılamaz.
async function verifyPin(db, userId, pin) {
  const { rows } = await db.query(
    `update user_credentials c set failed_count = failed_count + 1,
       locked_until = case when failed_count + 1 >= 5 then now() + interval '1 minute' end
     from users u where u.id = c.user_id and u.active and c.user_id = $1 and (locked_until is null or locked_until < now())
     returning pin_hash`, [uuid(userId)]);
  if (!rows[0]) {
    const known = await db.query('select 1 from users where id = $1 and active', [userId]);
    throw known.rowCount ? new HttpError(429, 'Çok fazla hatalı deneme. 1 dakika bekleyin.') : new HttpError(403, 'Personel bulunamadı');
  }
  const [salt, hash] = rows[0].pin_hash.split(':').map((h) => Buffer.from(h, 'hex'));
  if (typeof pin !== 'string' || pin.length > 8 || !timingSafeEqual(await scrypt(pin, salt, 32), hash)) { await note(db, { user: await named(db, userId), title: 'Hatalı PIN' }); throw new HttpError(403, 'PIN hatalı'); }
  await db.query('update user_credentials set failed_count = 0, locked_until = null where user_id = $1', [userId]);
  return (await db.query(`${USER_SQL} where u.id = $1`, [userId])).rows[0];
}

// İşlemin yetkisini denetler. "approve" ise istekte yetkili birinin PIN'i gelmelidir.
// PIN hata sayacı geri alınmasın diye transaction DIŞINDA çağrılır.
export async function authorize(db, req, key, { pct = 0 } = {}) {
  const user = req.user;
  const level = levelOf(user, key);
  if (level === 'deny') throw new HttpError(403, `Yetkiniz yok: ${PERMISSIONS[key].label}`);
  const can = (u) => levelOf(u, key) === 'allow' && (key !== 'discount' || u.is_owner || pct <= u.discount_limit);
  if (can(user)) return { user, approver: null };
  const approval = req.body?.approval;
  if (!approval) {
    const { rows } = await db.query(`${USER_SQL} where u.active order by u.name`);
    const err = new HttpError(403, `Onay gerekli: ${PERMISSIONS[key].label}`);
    err.extra = { approval_required: true, approvers: rows.filter(can).map((u) => ({ id: u.id, name: u.name })) };
    throw err;
  }
  const approver = await verifyPin(db, approval.user_id, approval.pin);
  if (!can(approver)) throw new HttpError(403, `${approver.name} bu işlemi onaylayamaz`);
  return { user, approver };
}
// Arka ofis yetkileri: bu uçlar yalnız PIN girilip arka ofis açılmışken çalışır ve işlem PIN'i girenin adına yazılır.
const OFFICE_KEYS = ['menu', 'tables', 'stock', 'finance', 'staff', 'reports']; const OFFICE_MIN = 10;
export const canOffice = (u) => OFFICE_KEYS.some((k) => levelOf(u, k) === 'allow');
function toOffice(req) {
  if (!req.officeLock) return;
  if (!req.office) { const e = new HttpError(403, 'Arka ofis kilitli. Yetkili PIN\'i girin.'); e.extra = { office_locked: true }; throw e; }
  req.user = req.office;
}
// Satış ekranında da kullanılan uçlar arka ofis kilidine bağlı değildir.
export const needHere = (key) => (req, res, next) => { if (levelOf(req.user, key) === 'deny') throw new HttpError(403, `Yetkiniz yok: ${PERMISSIONS[key].label}`); next(); };
export const need = (key) => (req, res, next) => {
  if (OFFICE_KEYS.includes(key)) toOffice(req);
  if (levelOf(req.user, key) === 'deny') throw new HttpError(403, `Yetkiniz yok: ${PERMISSIONS[key].label}`);
  next();
};
export const ownerHere = (req, res, next) => { if (!req.user.is_owner) throw new HttpError(403, 'Bunu yalnızca işletme sahibi yapabilir'); next(); };
export const ownerOnly = (req, res, next) => {
  toOffice(req);
  if (!req.user.is_owner) throw new HttpError(403, 'Bu ayarı yalnızca işletme sahibi değiştirebilir');
  next();
};

const publicUser = (u) => ({
  id: u.id, name: u.name, role: u.role, is_owner: u.is_owner, discount_limit: u.is_owner ? 100 : u.discount_limit,
  device_kind: u.device_kind ?? null,
  permissions: Object.fromEntries(Object.keys(PERMISSIONS).map((k) => [k, levelOf(u, k)])),
});
const tokenOf = (req) => /(?:^|;\s*)pos_session=([\w-]+)/.exec(req.get('cookie') ?? '')?.[1];
const cookieOptions = { httpOnly: true, sameSite: 'strict', path: '/' };

async function startSession(db, req, res, user, office = false) {
  const device = await useDevice(db, req, res);
  const token = randomBytes(32).toString('base64url');
  await db.query('delete from sessions where expires_at < now()');
  await db.query(`insert into sessions(token_hash, user_id, expires_at, device_id, office_user_id, office_until) values ($1, $2, now() + make_interval(hours => $3), $4, $5, now() + interval '${OFFICE_MIN} minutes')`,
    [sha(token), user.id, SESSION_HOURS, device.id, office ? user.id : null]);
  res.cookie(COOKIE, token, { ...cookieOptions, maxAge: SESSION_HOURS * 3600_000 }); device.cookie?.();
  const { kind, name: machine } = (await db.query('select kind, name from devices where id = $1', [device.id])).rows[0]; await note(db, { user, title: office ? 'Yönetime giriş' : 'Giriş yapıldı', device: machine });
  res.json({ user: publicUser({ ...user, device_kind: kind }) });
}

// Girişten önce erişilebilen uçlar + oturum kontrolü. Bundan sonra eklenen her uç giriş ister.
export function mountAuth(app, db) {
  app.get('/api/session', async (req, res) => {
    const [user, users, name] = await Promise.all([
      findSession(db, req),
      db.query('select u.id, u.name, r.name role from users u join roles r on r.id = u.role_id where u.active order by u.name'),
      db.query(`select value from settings where key = 'restaurant_name'`),
    ]);
    res.json({ user: user && publicUser(user), users: users.rows, restaurant_name: name.rows[0]?.value ?? null });
  });

  // İlk açılış: işletme sahibini oluşturur. Yalnızca kasa bilgisayarından ve hiç personel yokken çalışır.
  app.post('/api/setup', async (req, res) => {
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) throw new HttpError(403, 'İlk kurulum kasa bilgisayarından yapılmalı');
    const restaurant = text(req.body?.restaurant_name, 80, 'restoran adı');
    const name = text(req.body.name, 60, 'ad');
    const hash = await hashPin(req.body.pin);
    const id = await withTx(db, async (c) => {
      await c.query('select pg_advisory_xact_lock(727402)');
      if ((await c.query('select 1 from users limit 1')).rowCount) throw new HttpError(409, 'Kurulum zaten yapılmış');
      const u = (await c.query('insert into users(name, role_id) select $1, id from roles where is_owner limit 1 returning id, name', [name])).rows[0];
      await c.query('insert into user_credentials(user_id, pin_hash) values ($1, $2)', [u.id, hash]);
      await c.query(`insert into settings values ('restaurant_name', $1) on conflict (key) do update set value = excluded.value`, [JSON.stringify(restaurant)]);
      await audit(c, { user: u }, 'setup');
      return u.id;
    });
    await startSession(db, req, res, (await db.query(`${USER_SQL} where u.id = $1`, [id])).rows[0], true);
  });

  app.post('/api/login', async (req, res) => {
    await startSession(db, req, res, await verifyPin(db, req.body?.user_id, req.body?.pin));
  });
  app.post('/api/logout', async (req, res) => {
    const token = tokenOf(req);
    const gone = token && (await db.query('delete from sessions where token_hash = $1 returning user_id', [sha(token)])).rows[0]; if (gone) await note(db, { user: await named(db, gone.user_id), title: 'Çıkış yapıldı' });
    res.clearCookie(COOKIE, cookieOptions).json({ ok: true });
  });

  app.use('/api', async (req, res, next) => {
    req.user = await findSession(db, req);
    if (!req.user) throw new HttpError(401, 'Giriş yapın');
    req.officeLock = req.user.office_lock;
    if (req.user.office_id) {
      const o = (await db.query(`${USER_SQL} where u.id = $1 and u.active`, [req.user.office_id])).rows[0];
      if (o && canOffice(o)) {
        req.office = { ...o, device_kind: req.user.device_kind };
        if (req.get('x-ofis') === '1') req.user = req.office;
        await db.query(`update sessions set office_until = now() + interval '${OFFICE_MIN} minutes' where token_hash = $1 and office_until < now() + interval '${OFFICE_MIN - 1} minutes'`, [sha(tokenOf(req))]);
      }
    }
    next();
  });
  // Kimin PIN'iyle girilebileceği; giriş yapan yetkiliyse listenin başındadır.
  app.get('/api/office', async (req, res) => {
    const { rows } = await db.query(`${USER_SQL} where u.active order by u.id = $1 desc, r.is_owner desc, u.name`, [req.user.id]);
    res.json(rows.filter(canOffice).map((u) => ({ id: u.id, name: u.name, role: u.role })));
  });
  app.post('/api/office', async (req, res) => {
    const u = await verifyPin(db, req.body?.user_id, req.body?.pin); if (!canOffice(u)) throw new HttpError(403, `${u.name} arka ofise giremez`);
    await db.query(`update sessions set office_user_id = $2, office_until = now() + interval '${OFFICE_MIN} minutes' where token_hash = $1`, [sha(tokenOf(req)), u.id]);
    if (u.id !== req.user.id) await audit(db, { user: u }, 'office_open', null, { name: req.user.name });
    res.json({ user: publicUser({ ...u, device_kind: req.user.device_kind }) });
  });
  app.post('/api/office/close', async (req, res) => { await db.query('update sessions set office_user_id = null where token_hash = $1', [sha(tokenOf(req))]); res.json({ ok: true }); });
}
async function findSession(db, req) {
  const token = tokenOf(req);
  if (!token) return null;
  return (await db.query(
    `${USER_SQL.replace('r.discount_limit', 'r.discount_limit, (select kind from devices d where d.id = s.device_id) device_kind, case when s.office_until > now() then s.office_user_id end office_id, coalesce((select value from settings where key = \'office_lock\'), \'true\') <> \'false\' office_lock')} join sessions s on s.user_id = u.id where s.token_hash = $1 and s.expires_at > now() and u.active`, [sha(token)])).rows[0] ?? null;
}
