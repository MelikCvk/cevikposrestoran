import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from '../scripts/rehber.js';

test('README rehberi kodla aynı: satır numaraları, adresler, tablolar, ayarlar', () => {
  const now = readFileSync(new URL('../README.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n'); const r = build(now);
  assert.deepEqual(r.errors, []); assert.ok(r.text === now, 'README eski. Çalıştırın: npm run rehber');
  const broken = build('[[src/local/lib.js|boyle bir satir yok]]'); assert.equal(broken.errors.length, 1, 'kaybolan yer bildirilir');
});
