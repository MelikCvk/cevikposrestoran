// Panel girişi: kurucu (/kurucu/) ve firma (/) ayrı ekranlardan girer, oturum çerezde tutulur.
import express from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { HttpError } from '../shared/util.js';
import { rateLimit } from '../shared/incoming.js';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const HOURS = 12;
export function createSessions(db, masterHash, users) {
  const secure = (req) => (req.secure ? '; Secure' : ''); const master = sha(masterHash);
  const cookie = (req, value, age) => `panel=${value}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${age}${secure(req)}`;
  const tokenOf = (req) => /(?:^|; )panel=([\w-]{43})(?:;|$)/.exec(req.get('cookie') ?? '')?.[1];
  return {
    // null: oturum yok. { user: null }: kurucu.
    async read(req) {
      const token = tokenOf(req); if (!token) return null;
      const s = (await db.query(`select s.secret_hash, s.user_id, u.id, u.username, u.name, u.password_hash, u.sections, u.company_id, u.branch_ids, c.name company from panel_sessions s left join panel_users u on u.id = s.user_id left join companies c on c.id = u.company_id
        where s.token_hash = $1 and s.expires_at > now() and (s.user_id is null or (u.active and coalesce(c.active, true)))`, [sha(token)])).rows[0];
      if (!s || s.secret_hash !== (s.user_id ? sha(s.password_hash) : master)) return null;
      return { user: s.user_id ? s : null };
    },
    mount(app, failures) {
      const byName = rateLimit(10, 15 * 60_000, true); const json = express.json({ limit: '5kb' });
      app.post('/api/panel-giris', failures, json, async (req, res) => {
        if (req.get('x-panel') !== '1') throw new HttpError(403, 'Geçersiz istek');
        const name = String(req.body?.username ?? '').trim().toLowerCase().slice(0, 40); const password = String(req.body?.password ?? '').slice(0, 200);
        byName.check(name); failures.hit(req.ip); byName.hit(name);
        const isMaster = timingSafeEqual(createHash('sha256').update(password).digest(), masterHash); const user = isMaster ? null : await users.verify(name, password);
        if (!isMaster && !user) throw new HttpError(403, 'Kullanıcı adı veya şifre hatalı');
        const token = randomBytes(32).toString('base64url'); await db.query('delete from panel_sessions where expires_at < now()');
        await db.query(`insert into panel_sessions values ($1, $2, $3, now() + interval '${HOURS} hours')`, [sha(token), user?.id ?? null, user ? sha(user.password_hash) : master]);
        // Hangi ekrandan girerse girsin kendi paneline gider.
        res.set('set-cookie', cookie(req, token, HOURS * 3600)).json({ go: user?.company_id ? '/' : '/kurucu/' });
      });
      app.post('/api/panel-cikis', async (req, res) => {
        const token = tokenOf(req); if (token) await db.query('delete from panel_sessions where token_hash = $1', [sha(token)]);
        res.set('set-cookie', cookie(req, '', 0)).json({ ok: true });
      });
    },
  };
}
