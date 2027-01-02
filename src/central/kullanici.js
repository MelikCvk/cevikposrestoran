// Panel kullanıcıları: her biri yalnızca izin verilen bölümleri açar. Ana şifre (PANEL_PASSWORD) her şeyi yapar.
import express from 'express';
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError } from '../shared/util.js';

const scrypt = promisify(scryptCb);
export const SECTIONS = { summary: 'Özet', reports: 'Raporlar', menu: 'Menü ve fiyat', stock: 'Stok ve sevkiyat', staff: 'Personel', crm: 'Müşteriler (CRM)', branches: 'Şubeler', platforms: 'Yemek platformları', owners: 'Patronlar', subscriptions: 'Faturalar', send: 'Şubelere gönder', audits: 'Denetim', feedback: 'Değerlendirme ve destek', royalty: 'Franchise bedeli', releases: 'Güncellemeler' };
// Adresin ilk parçası -> bölüm. Burada olmayan her uç yalnızca ana şifreyle açılır.
const PATHS = { demo: 'releases', installers: 'releases', summary: 'summary', tasks: 'staff', reports: 'reports', companies: 'branches', home: 'branches', licenses: 'branches', prices: 'branches', invoices: 'subscriptions', staff: 'staff', stock: 'stock', supply: 'stock', menu: 'menu', templates: 'menu', orderpage: 'menu', crm: 'crm', products: 'menu', categories: 'menu', branches: 'branches', platforms: 'platforms', owners: 'owners', subscriptions: 'subscriptions', sent: 'send', messages: 'send', campaigns: 'send', vouchers: 'send', push: 'send', audits: 'audits', 'audit-forms': 'audits', 'audit-photos': 'audits', feedback: 'feedback', tickets: 'feedback', royalty: 'royalty', releases: 'releases' };
// Firmanın kendi merkez ofisi yalnız bunları açar; hepsi kendi şubeleriyle sınırlıdır. Burada olmayan her istek reddedilir.
export const COMPANY_SECTIONS = ['summary', 'reports', 'menu', 'stock', 'staff', 'crm', 'send', 'feedback', 'royalty'];
const COMPANY_PATHS = { GET: /^\/api\/panel\/(me|summary|reports|branches|menu|categories|sent|feedback|royalty|push\/roles\/[0-9a-f-]+|templates(\/[0-9a-f-]+(\/export)?)?|stock|supply|staff|tasks|orderpage|crm(\/share|\/[0-9a-f-]+)?)\/?$/, POST: /^\/api\/panel\/(tasks|stock\/send|staff\/leaves\/[0-9a-f-]+\/(approve|reject)|supply(\/[0-9a-f-]+\/(approve|reject))?|templates(\/[0-9a-f-]+\/(publish|import))?|menu|menu\/copy|products|messages|campaigns|vouchers|push\/(roles|staff|printer|settings)|crm\/share|crm(\/[0-9a-f-]+\/(erase|limit))?)\/?$/, PUT: /^\/api\/panel\/((crm|templates)\/[0-9a-f-]+|summary\/alerts|orderpage(\/[0-9a-f-]+)?|stock\/items|staff\/plan|supply\/settings)\/?$/, DELETE: /^\/api\/panel\/(templates|tasks)\/[0-9a-f-]+\/?$/ };
// Bölge müdürü: yalnız kendi şubelerini görür. Firma geneline dokunan hiçbir uç burada yoktur; listedeki her uç req.branches ile süzülür.
export const REGION_SECTIONS = ['summary', 'reports', 'staff', 'feedback'];
const REGION_PATHS = { GET: /^\/api\/panel\/(me|summary|reports|branches|feedback|staff|tasks)\/?$/, POST: /^\/api\/panel\/(tasks|staff\/leaves\/[0-9a-f-]+\/(approve|reject))\/?$/, PUT: /^\/api\/panel\/staff\/plan\/?$/, DELETE: /^\/api\/panel\/tasks\/[0-9a-f-]+\/?$/ };
const sha = (s) => createHash('sha256').update(s).digest('hex');
const DUMMY = `${'00'.repeat(16)}:${'00'.repeat(32)}`;
const makeHash = async (password) => { const salt = randomBytes(16); return `${salt.toString('hex')}:${(await scrypt(password, salt, 32)).toString('hex')}`; };

export function createPanelUsers(db) {
  const verified = new Map(); // tarayıcı şifreyi her istekte yollar; pahalı kontrol 5 dakikada bir yapılır
  return {
    async verify(username, password) {
      const u = (await db.query('select u.id, u.username, u.name, u.password_hash, u.sections, u.company_id, u.branch_ids, c.name company from panel_users u left join companies c on c.id = u.company_id where u.username = $1 and u.active and coalesce(c.active, true)', [username.trim().toLowerCase().slice(0, 40)])).rows[0];
      const key = sha(`${username}|${password}|${u?.password_hash}`);
      if (u && verified.get(key) > Date.now()) return u;
      const [salt, hash] = (u?.password_hash ?? DUMMY).split(':').map((x) => Buffer.from(x, 'hex'));
      if (!timingSafeEqual(await scrypt(password.slice(0, 200), salt, 32), hash) || !u) return null;
      if (verified.size > 1000) verified.clear();
      verified.set(key, Date.now() + 300_000);
      return u;
    },
    allowed(user, req) {
      const m = /^\/api\/panel\/([a-z-]+)(\/.*)?$/.exec(req.path.toLowerCase());
      if (!m) return !req.path.toLowerCase().startsWith('/api/');
      if (user.company_id && !COMPANY_PATHS[req.method]?.test(req.path.toLowerCase())) return false;
      if (user.branch_ids && !REGION_PATHS[req.method]?.test(req.path.toLowerCase())) return false;
      if (m[1] === 'me') return true;
      // Şube adları çoğu ekranda gerekir; anahtar ve ayar içermez.
      if (m[1] === 'branches' && !m[2] && req.method === 'GET') return true;
      if (m[1] === 'menu' && m[2]?.startsWith('/copy')) return user.sections.includes('send');
      return !!PATHS[m[1]] && user.sections.includes(PATHS[m[1]]);
    },
  };
}

export function mountPanelUsers(app, db) {
  const json = express.json({ limit: '20kb' });
  const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
  const id = (v) => { if (!UUID.test(v ?? '')) throw new HttpError(400, 'Geçersiz kayıt'); return v; };
  const fields = async (b = {}) => {
    const name = String(b.name ?? '').trim(); if (!name || name.length > 60) throw new HttpError(400, 'Ad yazın');
    if (!Array.isArray(b.sections) || !b.sections.length || b.sections.some((s) => !Object.hasOwn(SECTIONS, s))) throw new HttpError(400, 'En az bir bölüm seçin');
    const company = b.company_id ? id(b.company_id) : null;
    if (company && b.sections.some((s) => !COMPANY_SECTIONS.includes(s))) throw new HttpError(400, 'Firma kullanıcısına bu bölüm verilemez');
    let branches = null;
    if (Array.isArray(b.branch_ids)) {
      branches = [...new Set(b.branch_ids.map(id))]; if (!branches.length || branches.length > 500) throw new HttpError(400, 'Bölge müdürü için en az bir şube seçin');
      if (!company || (await db.query('select count(*)::int n from restaurants where id = any($1::uuid[]) and company_id = $2', [branches, company])).rows[0].n !== branches.length) throw new HttpError(400, 'Şubeler seçilen firmaya ait olmalı');
      if (b.sections.some((s) => !REGION_SECTIONS.includes(s))) throw new HttpError(400, 'Bölge müdürüne bu bölüm verilemez');
    }
    return [name, [...new Set(b.sections)], b.active !== false, company, branches];
  };
  app.get('/api/panel/me', (req, res) => res.json({ name: req.panelUser?.name ?? null, sections: req.panelUser?.sections ?? null, company: req.panelUser?.company ?? null, region: !!req.panelUser?.branch_ids }));
  app.get('/api/panel/users', async (req, res) => {
    await db.query(`delete from panel_log where at < now() - interval '1 year'`);
    const [users, log] = await Promise.all([db.query('select u.id, u.username, u.name, u.sections, u.active, u.company_id, u.branch_ids, c.name company from panel_users u left join companies c on c.id = u.company_id order by u.active desc, u.name'), db.query('select at, who, method, path, status from panel_log order by id desc limit 100')]);
    res.json({ sections: SECTIONS, company_sections: COMPANY_SECTIONS, region_sections: REGION_SECTIONS, users: users.rows, log: log.rows });
  });
  app.post('/api/panel/users', json, async (req, res) => {
    const username = String(req.body?.username ?? '').trim().toLowerCase(); if (!/^[a-z0-9._-]{3,40}$/.test(username)) throw new HttpError(400, 'Kullanıcı adı en az 3 karakter olmalı; Türkçe karakter kullanmayın');
    const f = await fields(req.body); const password = randomBytes(12).toString('base64url');
    const r = await db.query('insert into panel_users(username, name, sections, active, company_id, branch_ids, password_hash) values ($1, $2, $3, $4, $5, $6, $7) on conflict (username) do nothing', [username, ...f, await makeHash(password)]);
    if (!r.rowCount) throw new HttpError(409, 'Bu kullanıcı adı alınmış');
    res.status(201).json({ password });
  });
  app.put('/api/panel/users/:id', json, async (req, res) => {
    if (!(await db.query('update panel_users set name = $2, sections = $3, active = $4, company_id = $5, branch_ids = $6 where id = $1', [id(req.params.id), ...(await fields(req.body))])).rowCount) throw new HttpError(404, 'Kullanıcı bulunamadı');
    res.json({ ok: true });
  });
  app.post('/api/panel/users/:id/password', json, async (req, res) => {
    const password = randomBytes(12).toString('base64url');
    if (!(await db.query('update panel_users set password_hash = $2 where id = $1', [id(req.params.id), await makeHash(password)])).rowCount) throw new HttpError(404, 'Kullanıcı bulunamadı');
    res.json({ password });
  });
}
