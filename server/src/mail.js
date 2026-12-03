// E-posta gönderimi (SMTP) ve 6 haneli doğrulama kodları.
// SMTP ayarlı değilse kod gönderilemez; uyarı sunucu günlüğüne yazılır (docker compose logs garage-api).
import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import nodemailer from 'nodemailer';

import { q } from './db.js';

const CODE_MINUTES = 15;
const MAX_ATTEMPTS = 5;
let transport = null;
export const outbox = []; // testler için son gönderilenler

function getTransport() {
  if (transport || !process.env.SMTP_HOST) return transport;
  const port = Number(process.env.SMTP_PORT ?? 465);
  transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  return transport;
}

export async function sendMail(to, subject, text, html) {
  if (process.env.NODE_ENV === 'test') {
    outbox.push({ to, subject, text });
    return;
  }
  const t = getTransport();
  if (!t) {
    console.warn(`[mail] SMTP ayarlı değil, gönderilemedi: ${to} · ${subject.replace(/\d{6}/, '******')}`);
    return;
  }
  await t.sendMail({ from: process.env.SMTP_FROM || `Denli Garage <${process.env.SMTP_USER}>`, to, subject, text, html });
}

const hashCode = (code) => createHash('sha256').update(code).digest();

/** Yeni kod üretir (eskisinin yerine geçer) ve e-postayla gönderir */
export async function sendCode(userId, email, purpose) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await q(
    `INSERT INTO email_codes (user_id, purpose, code_hash, expires_at) VALUES ($1, $2, $3, now() + make_interval(mins => $4))
     ON CONFLICT (user_id, purpose) DO UPDATE SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at, attempts = 0`,
    [userId, purpose, hashCode(code), CODE_MINUTES],
  );
  const what = purpose === 'verify' ? 'E-posta doğrulama kodun' : 'Şifre sıfırlama kodun';
  const text = `${what}: ${code}\n\nKod ${CODE_MINUTES} dakika geçerli. Bu isteği sen yapmadıysan bu e-postayı yok say.\n\nDenli Garage`;
  const html = `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;max-width:440px;margin:auto;padding:24px;color:#10261E">
    <div style="font-weight:700;font-size:16px;color:#0F3D2E">Denli Garage</div>
    <p style="font-size:15px">${what}:</p>
    <div style="font-size:34px;font-weight:700;letter-spacing:8px;background:#F4F1E8;border-radius:12px;padding:16px;text-align:center">${code}</div>
    <p style="font-size:13px;color:#5D6B64">Kod ${CODE_MINUTES} dakika geçerli. Bu isteği sen yapmadıysan bu e-postayı yok say.</p></div>`;
  await sendMail(email, `Denli Garage: ${code} ${purpose === 'verify' ? 'doğrulama' : 'şifre sıfırlama'} kodun`, text, html);
}

/** Kodu kontrol eder; doğruysa kullanılmış sayar ve true döner. 5 yanlış denemede kod iptal olur. */
export async function checkCode(userId, purpose, code) {
  const { rows } = await q('SELECT * FROM email_codes WHERE user_id = $1 AND purpose = $2 AND expires_at > now()', [userId, purpose]);
  const row = rows[0];
  if (!row || row.attempts >= MAX_ATTEMPTS) return false;
  const ok = /^\d{6}$/.test(String(code ?? '')) && timingSafeEqual(Buffer.from(row.code_hash), hashCode(String(code)));
  await q(
    ok
      ? `UPDATE email_codes SET expires_at = now() - interval '1 second' WHERE user_id = $1 AND purpose = $2`
      : 'UPDATE email_codes SET attempts = attempts + 1 WHERE user_id = $1 AND purpose = $2',
    [userId, purpose],
  );
  return ok;
}
