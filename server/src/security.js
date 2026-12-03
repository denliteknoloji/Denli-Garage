// Şifre karma, oturum token'ı, istemci IP'si ve basit hız sınırı.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);
const KEYLEN = 64;

// Biçim: scrypt:<salt hex>:<hash hex> ($ yok: docker compose .env içinde $ değişken sanılır)
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, KEYLEN);
  return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  if (!stored?.startsWith('scrypt:')) return false;
  const [, saltHex, hashHex] = stored.split(':');
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(expected, actual);
}

export const newToken = () => randomBytes(32).toString('base64url');
export const tokenHash = (token) => createHash('sha256').update(token).digest();

// Traefik gerçek istemci IP'sini X-Forwarded-For'un sonuna ekler; baştaki değerler istemci tarafından uydurulabilir.
export function clientIp(c) {
  const xff = c.req.header('x-forwarded-for');
  if (xff) return xff.split(',').pop().trim();
  return c.env?.incoming?.socket?.remoteAddress ?? 'unknown';
}

// shortcut: bellekte tutulur, tek sunucu için yeterli; birden çok kopya çalışırsa Redis'e taşınmalı.
const hits = new Map();
export function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const entry = hits.get(key);
  if (!entry || entry.reset < now) {
    hits.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  entry.count += 1;
  return entry.count <= max;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
}, 60_000).unref();
