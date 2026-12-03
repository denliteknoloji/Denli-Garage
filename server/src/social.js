// Google ve Apple kimlik token'larını imzaları ve alıcıları üzerinden doğrular.
import { createRemoteJWKSet, jwtVerify } from 'jose';

const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const appleKeys = createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys'));

const list = (v) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

export async function verifyGoogle(idToken) {
  const audience = list(process.env.GOOGLE_CLIENT_IDS);
  if (!audience.length) throw new Error('GOOGLE_CLIENT_IDS tanımlı değil');
  const { payload } = await jwtVerify(idToken, googleKeys, {
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
    audience,
  });
  return {
    sub: payload.sub,
    email: payload.email_verified ? String(payload.email).toLowerCase() : null,
    name: payload.name ?? null,
  };
}

export async function verifyApple(identityToken) {
  // host.exp.Exponent: Expo Go ile test ederken token'ın alıcısı.
  const audience = list(process.env.APPLE_AUDIENCES || 'com.getdenli.garage');
  const { payload } = await jwtVerify(identityToken, appleKeys, { issuer: 'https://appleid.apple.com', audience });
  const verified = payload.email_verified === true || payload.email_verified === 'true';
  return { sub: payload.sub, email: verified ? String(payload.email).toLowerCase() : null };
}
