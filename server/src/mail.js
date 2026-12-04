// E-posta gönderimi (SMTP) ve 6 haneli doğrulama kodları.
// SMTP ayarlı değilse kod gönderilemez; uyarı sunucu günlüğüne yazılır (docker compose logs garage-api).
import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';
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
  try {
    await t.sendMail({ from: process.env.SMTP_FROM || `Denli Garage <${process.env.SMTP_USER}>`, to, subject, text, html });
    markSmtp(true);
  } catch (e) {
    markSmtp(false, String(e.message).slice(0, 200));
    throw e;
  }
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Markalı e-posta şablonu (tablo düzeni + satır içi stil: Gmail, Outlook, Apple Mail uyumlu). body güvenilir HTML'dir. */
const UNSUB_KEY = () => process.env.UNSUBSCRIBE_SECRET || process.env.DB_PASSWORD || 'dev';
export const unsubToken = (userId) => createHmac('sha256', UNSUB_KEY()).update(`unsub:${userId}`).digest('base64url').slice(0, 32);
export const unsubUrl = (userId) => `https://garage.getdenli.com/api/unsubscribe?u=${userId}&t=${unsubToken(userId)}`;
export function checkUnsub(userId, token) {
  const a = Buffer.from(unsubToken(userId));
  const b = Buffer.from(String(token ?? ''));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function emailLayout({ preheader = '', title, body, code, cta, footnote, unsubscribe }) {
  const codeBlock = code
    ? `<tr><td style="padding:8px 32px 8px"><div style="background:#F4F1E8;border:1px solid #E3DFD3;border-radius:14px;padding:20px 12px;text-align:center;font-family:'SF Mono',Menlo,Consolas,monospace;font-size:36px;font-weight:700;letter-spacing:10px;color:#0A2A20">${esc(code)}</div></td></tr>`
    : '';
  const ctaBlock = cta
    ? `<tr><td style="padding:16px 32px 8px"><a href="${esc(cta.url)}" style="display:inline-block;background:#0F3D2E;color:#F4F1E8;text-decoration:none;font-weight:600;font-size:15px;padding:14px 24px;border-radius:12px">${esc(cta.label)}</a></td></tr>`
    : '';
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#EEEBE1;-webkit-font-smoothing:antialiased">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEEBE1"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FFFFFF;border-radius:20px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#10261E">
<tr><td style="background:#0A2A20;padding:22px 32px">
  <table role="presentation" cellpadding="0" cellspacing="0"><tr>
    <td style="width:36px;height:36px;background:#0F3D2E;border-radius:10px;text-align:center;vertical-align:middle">
      <div style="width:18px;height:3px;background:#F4F1E8;margin:3px auto;border-radius:1px"></div><div style="width:18px;height:3px;background:#E8B931;margin:3px auto;border-radius:1px"></div>
    </td>
    <td style="padding-left:12px;font-size:17px;font-weight:700;color:#F4F1E8">Denli <span style="color:#E8B931">Garage</span></td>
  </tr></table>
</td></tr>
<tr><td style="height:4px;background:#E8B931;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:32px 32px 4px"><h1 style="margin:0;font-size:24px;line-height:30px;letter-spacing:-0.4px;color:#0A2A20">${esc(title)}</h1></td></tr>
<tr><td style="padding:8px 32px 8px;font-size:15px;line-height:24px;color:#33463E">${body}</td></tr>
${codeBlock}${ctaBlock}
${footnote ? `<tr><td style="padding:16px 32px 0;font-size:13px;line-height:20px;color:#5D6B64">${esc(footnote)}</td></tr>` : ''}
<tr><td style="padding:28px 32px 28px"><div style="border-top:1px solid #E3DFD3;padding-top:18px;font-size:12px;line-height:18px;color:#7A8780">
${unsubscribe ? `Bu e-postayı kampanya ve yenilik e-postalarına izin verdiğin için aldın. <a href="${esc(unsubscribe)}" style="color:#7A8780">Abonelikten çık</a><br>` : 'Bu e-posta Denli Garage hesabınla ilgili olduğu için gönderildi.<br>'}
<a href="https://garage.getdenli.com" style="color:#0F3D2E;font-weight:600;text-decoration:none">garage.getdenli.com</a> · <a href="mailto:info@getdenli.com" style="color:#0F3D2E;text-decoration:none">info@getdenli.com</a> · <a href="https://garage.getdenli.com/gizlilik.html" style="color:#7A8780">Gizlilik</a>
</div></td></tr>
</table>
<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;font-size:11px;color:#8C968F;padding-top:14px">© Denli Garage · Eskişehir, Türkiye</div>
</td></tr></table></body></html>`;
}

/** Admin panelden yazılan düz metni güvenli HTML paragraflarına çevirir */
export function textToHtml(text) {
  return String(text)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

/** SMTP durumu: bağlantı testi 10 dakikada bir yapılır (her istekte giriş denemek hosting'in IP engeline yol açar).
 *  Son gerçek gönderimin sonucu da durumu günceller. */
let smtpCache = { at: 0, value: null };
export function markSmtp(ok, error) {
  smtpCache = { at: Date.now(), value: { configured: true, ok, host: process.env.SMTP_HOST, user: process.env.SMTP_USER, ...(error ? { error } : {}) } };
}
export async function smtpStatus({ fresh = false } = {}) {
  if (process.env.NODE_ENV === 'test') return { configured: true, ok: true };
  const t = getTransport();
  if (!t) return { configured: false, ok: false, error: 'SMTP ayarlı değil' };
  if (!fresh && smtpCache.value && Date.now() - smtpCache.at < 10 * 60_000) return smtpCache.value;
  try {
    await t.verify();
    markSmtp(true);
  } catch (e) {
    markSmtp(false, String(e.message).slice(0, 200));
  }
  return smtpCache.value;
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
  const verify = purpose === 'verify';
  const title = verify ? 'E-posta adresini doğrula' : 'Şifreni yenile';
  const intro = verify
    ? 'Denli Garage hesabını oluşturduğun için teşekkürler. Aşağıdaki kodu uygulamaya yazarak e-posta adresini doğrula.'
    : 'Şifreni yenilemek için aşağıdaki kodu uygulamadaki "Şifremi unuttum" ekranına yaz.';
  const text = `${title}\n\nKodun: ${code}\n\nKod ${CODE_MINUTES} dakika geçerli. Bu isteği sen yapmadıysan bu e-postayı yok sayabilirsin.\n\nDenli Garage · garage.getdenli.com`;
  const html = emailLayout({
    preheader: `${verify ? 'Doğrulama' : 'Şifre sıfırlama'} kodun: ${code}`,
    title,
    body: `<p>${intro}</p>`,
    code,
    footnote: `Kod ${CODE_MINUTES} dakika geçerli. Bu isteği sen yapmadıysan bu e-postayı yok sayabilirsin; hesabında bir değişiklik olmaz.`,
  });
  await sendMail(email, `${code} · Denli Garage ${verify ? 'doğrulama' : 'şifre sıfırlama'} kodun`, text, html);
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
