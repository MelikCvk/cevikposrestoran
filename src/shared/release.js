import { createHash, sign, verify, createPublicKey } from 'node:crypto';

export const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
export const compareVersions = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const message = (version, hash) => Buffer.from(`cevikpos-guncelleme\n${version}\n${hash}`);
export const signRelease = (privateKey, version, hash) => sign(null, message(version, hash), privateKey).toString('base64');
export function verifyRelease(publicKeyPem, version, hash, signature) {
  try {
    const key = createPublicKey(publicKeyPem);
    return key.asymmetricKeyType === 'ed25519' && verify(null, message(version, hash), key, Buffer.from(signature, 'base64'));
  } catch { return false; }
}
