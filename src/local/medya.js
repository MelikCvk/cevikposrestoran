// Kioskun bekleme ekranında dönen tanıtım videosu. Veritabanını ve yedeği büyütmesin diye dosyada durur.
import express from 'express';
import { closeSync, existsSync, openSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { HttpError } from '../shared/util.js';
import { ownerOnly } from './auth.js';
import { DATA_DIR } from './system.js';

const FILE = DATA_DIR ? join(DATA_DIR, 'kiosk-video') : resolve('kiosk-video'); const MAX = '40mb';
const kind = (b) => (b.length > 12 && b.toString('latin1', 4, 8) === 'ftyp' ? 'video/mp4' : b.length > 4 && b.readUInt32BE(0) === 0x1a45dfa3 ? 'video/webm' : null);
const type = () => { const b = Buffer.alloc(16); const f = openSync(FILE, 'r'); try { readSync(f, b, 0, 16, 0); } finally { closeSync(f); } return kind(b) ?? 'video/mp4'; };
export const videoVersion = () => (existsSync(FILE) ? String(Math.round(statSync(FILE).mtimeMs)) : null);

export function mountVideo(app) {
  app.get('/api/public/kiosk-video', (req, res) => { if (!existsSync(FILE)) throw new HttpError(404, 'Video yok'); res.set({ 'cache-control': 'public, max-age=31536000', 'content-type': type() }).sendFile(FILE, { dotfiles: 'allow' }); });
  return {
    admin() {
      app.put('/api/kiosk-video', ownerOnly, express.raw({ type: () => true, limit: MAX }), (req, res) => {
        if (!Buffer.isBuffer(req.body) || !kind(req.body)) throw new HttpError(400, 'Video MP4 veya WebM olmalı'); writeFileSync(`${FILE}.yeni`, req.body); renameSync(`${FILE}.yeni`, FILE); res.json({ version: videoVersion() });
      });
      app.delete('/api/kiosk-video', ownerOnly, (req, res) => { rmSync(FILE, { force: true }); res.json({ ok: true }); });
    },
  };
}
