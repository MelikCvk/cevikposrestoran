import { randomBytes, scrypt as scryptCb } from 'node:crypto';
import { promisify } from 'node:util';
import { HttpError } from './util.js';

const scrypt = promisify(scryptCb);
export async function hashPin(pin) {
  if (typeof pin !== 'string' || !/^\d{4,8}$/.test(pin)) throw new HttpError(400, 'PIN 4-8 rakam olmalı');
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(pin, salt, 32)).toString('hex')}`;
}
