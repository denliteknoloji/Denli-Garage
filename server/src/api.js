// Uygulamanın kullandığı API: hesap, oturum, veri senkronu, bildirim token'ı, abonelik webhook'u.
import { timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';

import { q } from './db.js';
import { notifyUser, waitForUser } from './events.js';
import { checkCode, checkUnsub, sendCode } from './mail.js';
import { countImages, deleteImage, FREE_PHOTO_LIMIT, readImage, removeUserFiles, saveImage } from './files.js';
import { ocr, parseReceipt } from './receipt.js';
import { clientIp, hashPassword, newToken, rateLimit, tokenHash, verifyPassword } from './security.js';
import { verifyApple, verifyGoogle } from './social.js';

export const FREE_VEHICLE_LIMIT = 1;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function userJson(u) {
  const plus = !!u.plus_until && new Date(u.plus_until) > new Date();
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    plus,
    plusUntil: u.plus_until,
    emailVerified: !!u.email && !!u.email_verified,
    marketingOptIn: !!u.marketing_opt_in,
    providers: { password: !!u.password_hash, google: !!u.google_sub, apple: !!u.apple_sub },
  };
}

const fail = (c, status, error) => c.json({ error }, status);

async function startSession(c, user) {
  const token = newToken();
  const platform = String(c.req.header('x-platform') ?? '').slice(0, 16) || null;
  await q('INSERT INTO sessions (token_hash, user_id, platform) VALUES ($1, $2, $3)', [tokenHash(token), user.id, platform]);
  return c.json({ token, user: userJson(user) });
}

function authLimit(c) {
  return rateLimit(`auth:${clientIp(c)}`, 20, 10 * 60_000);
}

export const api = new Hono();

api.get('/health', (c) => c.json({ ok: true }));

// ---- Giriş / kayıt ----
api.post('/auth/register', async (c) => {
  if (!authLimit(c)) return fail(c, 429, 'Çok fazla deneme. Biraz sonra tekrar dene.');
  const { email, password, name } = await c.req.json().catch(() => ({}));
  if (typeof email !== 'string' || !EMAIL_RE.test(email.trim())) return fail(c, 400, 'Geçerli bir e-posta yaz.');
  if (typeof password !== 'string' || password.length < 8 || password.length > 200)
    return fail(c, 400, 'Şifre en az 8 karakter olmalı.');
  const cleanName = typeof name === 'string' ? name.trim().slice(0, 80) || null : null;
  const hash = await hashPassword(password);
  const { rows } = await q(
    `INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3)
     ON CONFLICT (email) DO NOTHING RETURNING *`,
    [email.trim().toLowerCase(), hash, cleanName],
  );
  if (!rows[0]) return fail(c, 409, 'Bu e-postayla zaten bir hesap var. Giriş yap.');
  sendCode(rows[0].id, rows[0].email, 'verify').catch((e) => console.error('doğrulama kodu', e.message));
  return startSession(c, rows[0]);
});

api.post('/auth/login', async (c) => {
  if (!authLimit(c)) return fail(c, 429, 'Çok fazla deneme. Biraz sonra tekrar dene.');
  const { email, password } = await c.req.json().catch(() => ({}));
  if (typeof email !== 'string' || typeof password !== 'string') return fail(c, 400, 'E-posta ve şifre gerekli.');
  const { rows } = await q('SELECT * FROM users WHERE email = $1', [email.trim()]);
  const user = rows[0];
  const ok = user ? await verifyPassword(password, user.password_hash) : false;
  if (!ok) return fail(c, 401, 'E-posta ya da şifre yanlış.');
  if (user.disabled) return fail(c, 403, 'Bu hesap askıya alındı. info@getdenli.com adresine yaz.');
  return startSession(c, user);
});

// Sosyal giriş: önce sağlayıcı kimliğiyle bulunur. Aynı e-posta şifreli bir hesaba aitse otomatik bağlanmaz
// (doğrulanmamış e-postayla önceden hesap açıp başkasının hesabını ele geçirmeyi önler).
async function socialLogin(c, column, identity, name) {
  let { rows } = await q(`SELECT * FROM users WHERE ${column} = $1`, [identity.sub]);
  let user = rows[0];
  if (!user) {
    if (identity.email) {
      const existing = await q('SELECT * FROM users WHERE email = $1', [identity.email]);
      const other = existing.rows[0];
      if (other && other.password_hash) {
        return fail(c, 409, 'Bu e-postayla şifreli bir hesap var. E-posta ve şifrenle giriş yap.');
      }
      if (other) {
        ({ rows } = await q(`UPDATE users SET ${column} = $1 WHERE id = $2 RETURNING *`, [identity.sub, other.id]));
        user = rows[0];
      }
    }
    if (!user) {
      ({ rows } = await q(`INSERT INTO users (${column}, email, name, email_verified) VALUES ($1, $2, $3, $4) RETURNING *`, [
        identity.sub,
        identity.email,
        name,
        Boolean(identity.email),
      ]));
      user = rows[0];
    }
  }
  if (user.disabled) return fail(c, 403, 'Bu hesap askıya alındı. info@getdenli.com adresine yaz.');
  return startSession(c, user);
}

api.post('/auth/google', async (c) => {
  if (!authLimit(c)) return fail(c, 429, 'Çok fazla deneme. Biraz sonra tekrar dene.');
  const { idToken } = await c.req.json().catch(() => ({}));
  if (typeof idToken !== 'string') return fail(c, 400, 'Google girişi tamamlanamadı.');
  let identity;
  try {
    identity = await verifyGoogle(idToken);
  } catch {
    return fail(c, 401, 'Google girişi doğrulanamadı.');
  }
  return socialLogin(c, 'google_sub', identity, identity.name);
});

api.post('/auth/apple', async (c) => {
  if (!authLimit(c)) return fail(c, 429, 'Çok fazla deneme. Biraz sonra tekrar dene.');
  const { identityToken, fullName } = await c.req.json().catch(() => ({}));
  if (typeof identityToken !== 'string') return fail(c, 400, 'Apple girişi tamamlanamadı.');
  let identity;
  try {
    identity = await verifyApple(identityToken);
  } catch {
    return fail(c, 401, 'Apple girişi doğrulanamadı.');
  }
  // Apple adı yalnızca ilk girişte gönderir.
  const name = typeof fullName === 'string' ? fullName.trim().slice(0, 80) || null : null;
  return socialLogin(c, 'apple_sub', identity, name);
});

// E-postadaki "Abonelikten çık" bağlantısı: imzalı, oturum gerektirmez
api.get('/unsubscribe', async (c) => {
  const u = c.req.query('u');
  const page = (msg) =>
    c.html(`<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Denli Garage</title>
<body style="font-family:-apple-system,Segoe UI,Arial,sans-serif;background:#F4F1E8;color:#10261E;display:grid;place-items:center;min-height:100vh;margin:0">
<div style="background:#fff;padding:32px;border-radius:20px;max-width:380px;text-align:center"><b style="color:#0F3D2E">Denli Garage</b><p>${msg}</p></div></body></html>`);
  if (!UUID_RE.test(String(u)) || !checkUnsub(u, c.req.query('t'))) return page('Bağlantı geçersiz.');
  await q('UPDATE users SET marketing_opt_in = false WHERE id = $1', [u]);
  return page('Kampanya ve yenilik e-postalarından çıkarıldın. Hesabınla ilgili zorunlu e-postalar (doğrulama, şifre sıfırlama) gelmeye devam eder. İstersen uygulamada Profil &gt; Hesap bilgileri\'nden yeniden açabilirsin.');
});

// ---- Şifremi unuttum: e-postaya 6 haneli kod, kodla yeni şifre ----
api.post('/auth/forgot', async (c) => {
  if (!authLimit(c)) return fail(c, 429, 'Çok fazla deneme. Biraz sonra tekrar dene.');
  const { email } = await c.req.json().catch(() => ({}));
  if (typeof email !== 'string' || !EMAIL_RE.test(email.trim())) return fail(c, 400, 'Geçerli bir e-posta yaz.');
  const { rows } = await q('SELECT id, email, disabled FROM users WHERE email = $1', [email.trim()]);
  const u = rows[0];
  // Hesabın olup olmadığı belli edilmez (e-posta taraması önlenir)
  if (u && !u.disabled && rateLimit(`forgot:${u.id}`, 3, 15 * 60_000)) {
    await sendCode(u.id, u.email, 'reset').catch((e) => console.error('sıfırlama kodu', e.message));
  }
  return c.json({ ok: true });
});

api.post('/auth/reset', async (c) => {
  if (!authLimit(c)) return fail(c, 429, 'Çok fazla deneme. Biraz sonra tekrar dene.');
  const { email, code, password } = await c.req.json().catch(() => ({}));
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) return fail(c, 400, 'Yeni şifre en az 8 karakter olmalı.');
  const { rows } = await q('SELECT * FROM users WHERE email = $1', [String(email ?? '').trim()]);
  const u = rows[0];
  if (!u || u.disabled || !(await checkCode(u.id, 'reset', code))) return fail(c, 400, 'Kod yanlış ya da süresi doldu.');
  const hash = await hashPassword(password);
  // Kod e-postaya geldiği için e-posta da doğrulanmış olur; eski oturumlar kapanır.
  const upd = await q('UPDATE users SET password_hash = $2, email_verified = true WHERE id = $1 RETURNING *', [u.id, hash]);
  await q('DELETE FROM sessions WHERE user_id = $1', [u.id]);
  return startSession(c, upd.rows[0]);
});

// ---- Oturum gerektiren uçlar ----
const authed = new Hono();

authed.use('*', async (c, next) => {
  const header = c.req.header('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return fail(c, 401, 'Oturum gerekli.');
  const { rows } = await q(
    `UPDATE sessions s SET last_used_at = now() FROM users u
     WHERE s.token_hash = $1 AND u.id = s.user_id RETURNING u.*`,
    [tokenHash(token)],
  );
  const user = rows[0];
  if (!user) return fail(c, 401, 'Oturumun sona erdi. Tekrar giriş yap.');
  if (user.disabled) return fail(c, 403, 'Bu hesap askıya alındı.');
  q('UPDATE users SET last_seen_at = now() WHERE id = $1', [user.id]).catch(() => {});
  c.set('user', user);
  c.set('token', token);
  await next();
});

authed.get('/me', (c) => c.json({ user: userJson(c.get('user')) }));

// Uzun bekleme: hesap değişene (Plus, askı) ya da 25 sn dolana kadar yanıtı tutar; uygulama döngüyle çağırır.
authed.get('/me/wait', async (c) => {
  const id = c.get('user').id;
  await waitForUser(id, 25_000, c.req.raw.signal);
  const { rows } = await q(
    'SELECT u.*, (SELECT version FROM user_data WHERE user_id = u.id) AS data_version FROM users u WHERE u.id = $1',
    [id],
  );
  if (!rows[0] || rows[0].disabled) return fail(c, 401, 'Oturum kapandı.');
  return c.json({ user: userJson(rows[0]), dataVersion: rows[0].data_version ?? 0 });
});

// Uygulama içi duyurular: kullanıcının planına uyan, yayında ve süresi geçmemiş olanlar
authed.get('/announcements', async (c) => {
  const plus = userJson(c.get('user')).plus;
  const { rows } = await q(
    `SELECT id, title, body, created_at FROM announcements
     WHERE active AND (expires_at IS NULL OR expires_at > now()) AND target IN ('all', $1)
     ORDER BY created_at DESC LIMIT 5`,
    [plus ? 'plus' : 'free'],
  );
  return c.json({ announcements: rows });
});

authed.post('/auth/logout', async (c) => {
  await q('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(c.get('token'))]);
  return c.json({ ok: true });
});

// Hesap silme: kullanıcı, oturumlar, veri, bildirim token'ları ve fotoğraflar birlikte silinir.
authed.delete('/me', async (c) => {
  const id = c.get('user').id;
  await q('DELETE FROM users WHERE id = $1', [id]);
  await removeUserFiles(id);
  return c.json({ ok: true });
});

authed.patch('/me', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const user = c.get('user');
  let row = user;
  if ('name' in body) {
    const clean = typeof body.name === 'string' ? body.name.trim().slice(0, 80) || null : null;
    ({ rows: [row] } = await q('UPDATE users SET name = $2 WHERE id = $1 RETURNING *', [user.id, clean]));
  }
  if (typeof body.marketingOptIn === 'boolean') {
    // İzin zamanı ispat için saklanır (6563 / İYS)
    ({ rows: [row] } = await q(
      'UPDATE users SET marketing_opt_in = $2, marketing_opt_in_at = CASE WHEN $2 THEN now() ELSE marketing_opt_in_at END WHERE id = $1 RETURNING *',
      [user.id, body.marketingOptIn],
    ));
  }
  return c.json({ user: userJson(row) });
});

// Hesaba Google / Apple bağla: e-posta+şifreyle kayıtlı kullanıcı sonradan sosyal giriş ekler.
async function linkProvider(c, column, identity) {
  const user = c.get('user');
  const other = await q(`SELECT id FROM users WHERE ${column} = $1 AND id <> $2`, [identity.sub, user.id]);
  if (other.rows[0]) return fail(c, 409, 'Bu hesap başka bir Denli Garage üyeliğine bağlı.');
  // Sağlayıcının doğruladığı e-posta hesaptakiyle aynıysa e-posta da doğrulanmış sayılır.
  const sameEmail = Boolean(identity.email && user.email && identity.email.toLowerCase() === String(user.email).toLowerCase());
  const { rows } = await q(`UPDATE users SET ${column} = $2, email_verified = email_verified OR $3 WHERE id = $1 RETURNING *`, [
    user.id,
    identity.sub,
    sameEmail,
  ]);
  return c.json({ user: userJson(rows[0]) });
}

authed.post('/me/link/google', async (c) => {
  const { idToken } = await c.req.json().catch(() => ({}));
  let identity;
  try {
    identity = await verifyGoogle(String(idToken ?? ''));
  } catch {
    return fail(c, 401, 'Google hesabı doğrulanamadı.');
  }
  return linkProvider(c, 'google_sub', identity);
});

authed.post('/me/link/apple', async (c) => {
  const { identityToken } = await c.req.json().catch(() => ({}));
  let identity;
  try {
    identity = await verifyApple(String(identityToken ?? ''));
  } catch {
    return fail(c, 401, 'Apple hesabı doğrulanamadı.');
  }
  return linkProvider(c, 'apple_sub', identity);
});

// Bağlantıyı kaldır: en az bir giriş yolu kalmalı.
authed.post('/me/unlink/:provider', async (c) => {
  const user = c.get('user');
  const column = { google: 'google_sub', apple: 'apple_sub' }[c.req.param('provider')];
  if (!column) return fail(c, 400, 'Geçersiz sağlayıcı.');
  if (!user[column]) return c.json({ user: userJson(user) });
  const left = [user.password_hash, user.google_sub, user.apple_sub].filter(Boolean).length;
  if (left <= 1) return fail(c, 400, 'Hesabına girebileceğin başka bir yol yok. Önce e-posta ve şifre ekle.');
  const { rows } = await q(`UPDATE users SET ${column} = NULL WHERE id = $1 RETURNING *`, [user.id]);
  return c.json({ user: userJson(rows[0]) });
});

// E-posta doğrulama: kod gönder / kodu onayla
authed.post('/me/verify-email/send', async (c) => {
  const user = c.get('user');
  if (!user.email) return fail(c, 400, 'Hesabında e-posta yok.');
  if (user.email_verified) return c.json({ ok: true, already: true });
  if (!rateLimit(`verify:${user.id}`, 5, 60 * 60_000)) return fail(c, 429, 'Çok fazla kod istendi. Bir saat sonra tekrar dene.');
  await sendCode(user.id, user.email, 'verify');
  return c.json({ ok: true });
});

authed.post('/me/verify-email', async (c) => {
  const user = c.get('user');
  const { code } = await c.req.json().catch(() => ({}));
  if (!(await checkCode(user.id, 'verify', code))) return fail(c, 400, 'Kod yanlış ya da süresi doldu.');
  const { rows } = await q('UPDATE users SET email_verified = true WHERE id = $1 RETURNING *', [user.id]);
  notifyUser(user.id);
  return c.json({ user: userJson(rows[0]) });
});

// E-posta ve şifre: Apple/Google ile girenler e-posta+şifre ekleyebilir; şifresi olan değiştirir (mevcut şifreyle).
authed.post('/me/credentials', async (c) => {
  if (!rateLimit(`cred:${c.get('user').id}`, 10, 15 * 60_000)) return fail(c, 429, 'Çok fazla deneme. Biraz sonra tekrar dene.');
  const user = c.get('user');
  const { email, password, currentPassword } = await c.req.json().catch(() => ({}));
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) return fail(c, 400, 'Yeni şifre en az 8 karakter olmalı.');
  if (user.password_hash) {
    if (!(await verifyPassword(String(currentPassword ?? ''), user.password_hash))) return fail(c, 401, 'Mevcut şifren yanlış.');
  }
  let newEmail = user.email;
  if (!user.password_hash && typeof email === 'string' && email.trim()) {
    if (!EMAIL_RE.test(email.trim())) return fail(c, 400, 'Geçerli bir e-posta yaz.');
    newEmail = email.trim().toLowerCase();
  }
  if (!newEmail) return fail(c, 400, 'Şifreyle giriş için bir e-posta adresi gerekli.');
  const taken = await q('SELECT 1 FROM users WHERE email = $1 AND id <> $2', [newEmail, user.id]);
  if (taken.rows[0]) return fail(c, 409, 'Bu e-posta başka bir hesapta kayıtlı.');
  const hash = await hashPassword(password);
  const changed = newEmail !== user.email;
  const { rows } = await q(
    'UPDATE users SET email = $2, password_hash = $3, email_verified = CASE WHEN $4 THEN false ELSE email_verified END WHERE id = $1 RETURNING *',
    [user.id, newEmail, hash, changed],
  );
  if (changed) sendCode(user.id, newEmail, 'verify').catch((e) => console.error('doğrulama kodu', e.message));
  // Diğer cihazlardaki oturumlar kapanır, bu cihaz açık kalır.
  await q('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [user.id, tokenHash(c.get('token'))]);
  return c.json({ user: userJson(rows[0]) });
});

// ---- Fotoğraflar ----
const IMAGE_TYPES = /^image\/(jpeg|png|webp|heic|heif)$/;
const imageLimit = bodyLimit({ maxSize: 10 * 1024 * 1024, onError: (c) => fail(c, 413, 'Fotoğraf çok büyük (en fazla 10 MB).') });

async function readImageBody(c) {
  if (!IMAGE_TYPES.test(c.req.header('content-type') ?? '')) return null;
  const buf = Buffer.from(await c.req.arrayBuffer());
  return buf.length ? buf : null;
}

authed.post('/files', imageLimit, async (c) => {
  const user = c.get('user');
  if (!userJson(user).plus && (await countImages(user.id)) >= FREE_PHOTO_LIMIT)
    return fail(c, 402, `Ücretsiz planda ${FREE_PHOTO_LIMIT} belge fotoğrafı eklenebilir. Sınırsız fotoğraf için Plus gerekli.`);
  const buf = await readImageBody(c);
  if (!buf) return fail(c, 400, 'Fotoğraf okunamadı.');
  try {
    return c.json({ id: await saveImage(user.id, buf) });
  } catch {
    return fail(c, 400, 'Bu fotoğraf biçimi desteklenmiyor.');
  }
});

authed.get('/files/:id', async (c) => {
  if (!UUID_RE.test(c.req.param('id'))) return fail(c, 404, 'Bulunamadı');
  const img = await readImage(c.get('user').id, c.req.param('id'));
  if (!img) return fail(c, 404, 'Bulunamadı');
  return c.body(img, 200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=31536000, immutable' });
});

authed.delete('/files/:id', async (c) => {
  if (UUID_RE.test(c.req.param('id'))) await deleteImage(c.get('user').id, c.req.param('id'));
  return c.json({ ok: true });
});

// ---- Fiş okutma (Plus) ----
authed.post('/receipts/scan', imageLimit, async (c) => {
  const user = c.get('user');
  if (!userJson(user).plus) return fail(c, 402, 'Fiş okutma Plus üyelere özel.');
  if (!rateLimit(`scan:${user.id}`, 60, 60 * 60_000)) return fail(c, 429, 'Bir saatte en fazla 60 fiş okutabilirsin.');
  const buf = await readImageBody(c);
  if (!buf) return fail(c, 400, 'Fotoğraf okunamadı.');
  let text;
  try {
    text = await ocr(buf);
  } catch {
    return fail(c, 400, 'Fiş okunamadı. Daha aydınlık bir yerde, fişi düz tutarak tekrar dene.');
  }
  const result = parseReceipt(text);
  if (!result.amount && !result.date) return fail(c, 422, 'Fişte tutar bulunamadı. Fişin tamamı görünecek şekilde tekrar çek.');
  return c.json(result);
});

authed.get('/data', async (c) => {
  const { rows } = await q('SELECT data, version, updated_at FROM user_data WHERE user_id = $1', [c.get('user').id]);
  const row = rows[0];
  return c.json(row ? { data: row.data, version: row.version, updatedAt: row.updated_at } : { data: null, version: 0 });
});

authed.put('/data', bodyLimit({ maxSize: 2 * 1024 * 1024, onError: (c) => fail(c, 413, 'Veri çok büyük.') }), async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => null);
  const data = body?.data;
  const baseVersion = Number(body?.baseVersion ?? 0);
  if (!data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.vehicles))
    return fail(c, 400, 'Veri biçimi hatalı.');
  if (data.vehicles.length > FREE_VEHICLE_LIMIT && !userJson(user).plus)
    return fail(c, 402, 'Ücretsiz planda 1 araç eklenebilir. Daha fazlası için Plus gerekli.');

  if (baseVersion === 0) {
    const { rows } = await q(
      `INSERT INTO user_data (user_id, data) VALUES ($1, $2)
       ON CONFLICT (user_id) DO NOTHING RETURNING version, updated_at`,
      [user.id, data],
    );
    if (rows[0]) {
      notifyUser(user.id);
      return c.json({ version: rows[0].version, updatedAt: rows[0].updated_at });
    }
  } else {
    const { rows } = await q(
      `UPDATE user_data SET data = $2, version = version + 1, updated_at = now()
       WHERE user_id = $1 AND version = $3 RETURNING version, updated_at`,
      [user.id, data, baseVersion],
    );
    if (rows[0]) {
      notifyUser(user.id);
      return c.json({ version: rows[0].version, updatedAt: rows[0].updated_at });
    }
  }
  // Başka bir cihaz daha yeni veri yazmış: güncel hali dönülür, uygulama birleştirir.
  const cur = await q('SELECT data, version, updated_at FROM user_data WHERE user_id = $1', [user.id]);
  return c.json({ error: 'conflict', data: cur.rows[0]?.data ?? null, version: cur.rows[0]?.version ?? 0 }, 409);
});

authed.post('/push-token', async (c) => {
  const { token, platform } = await c.req.json().catch(() => ({}));
  if (typeof token !== 'string' || !/^Expo(nent)?PushToken\[.+\]$/.test(token)) return fail(c, 400, 'Geçersiz token.');
  await q(
    `INSERT INTO push_tokens (token, user_id, platform) VALUES ($1, $2, $3)
     ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform, updated_at = now()`,
    [token, c.get('user').id, String(platform ?? '').slice(0, 16) || null],
  );
  return c.json({ ok: true });
});

authed.delete('/push-token', async (c) => {
  const { token } = await c.req.json().catch(() => ({}));
  await q('DELETE FROM push_tokens WHERE token = $1 AND user_id = $2', [String(token ?? ''), c.get('user').id]);
  return c.json({ ok: true });
});

api.route('/', authed);

// ---- RevenueCat webhook: Plus aboneliğini günceller ----
function safeEqual(a, b) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const ACTIVE_EVENTS = new Set(['INITIAL_PURCHASE', 'RENEWAL', 'UNCANCELLATION', 'PRODUCT_CHANGE', 'NON_RENEWING_PURCHASE']);

export const webhooks = new Hono();
webhooks.post('/revenuecat', async (c) => {
  const secret = process.env.REVENUECAT_WEBHOOK_SECRET;
  if (!secret || !safeEqual(c.req.header('authorization') ?? '', `Bearer ${secret}`)) return fail(c, 401, 'unauthorized');
  const { event } = await c.req.json().catch(() => ({}));
  const userId = event?.app_user_id;
  const exp = event?.expiration_at_ms ? new Date(Number(event.expiration_at_ms)) : null;
  if (!event || !UUID_RE.test(String(userId))) return c.json({ ok: true, ignored: true });
  if (ACTIVE_EVENTS.has(event.type) && exp) {
    await q(
      `UPDATE users SET plus_until = GREATEST(COALESCE(plus_until, 'epoch'), $2), plus_source = 'store' WHERE id = $1`,
      [userId, exp],
    );
  } else if (event.type === 'EXPIRATION' && exp) {
    await q(`UPDATE users SET plus_until = $2 WHERE id = $1 AND plus_source = 'store'`, [userId, exp]);
  }
  notifyUser(userId);
  return c.json({ ok: true });
});
