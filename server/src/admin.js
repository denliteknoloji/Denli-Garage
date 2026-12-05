// Admin panelin API'si: giriş, istatistik, kullanıcı yönetimi, bildirim gönderme.
import { timingSafeEqual } from 'node:crypto';
import { readdir, stat, statfs } from 'node:fs/promises';
import os from 'node:os';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';

import { userJson } from './api.js';
import { audit, q } from './db.js';
import { notifyUser } from './events.js';
import { FILES_DIR, removeUserFiles } from './files.js';
import { emailLayout, sendCode, sendMail, smtpStatus, textToHtml, unsubUrl } from './mail.js';
import { sendPush, tokensFor } from './push.js';
import { clientIp, newToken, rateLimit, tokenHash, verifyPassword } from './security.js';

const COOKIE = 'dg_admin';
const SESSION_HOURS = 12;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (c, status, error) => c.json({ error }, status);

export const admin = new Hono();

const log = audit;

// Çapraz site istekleri engellensin: çerez SameSite=Strict + değiştiren her istekte özel başlık.
admin.use('*', async (c, next) => {
  if (c.req.method !== 'GET' && c.req.header('x-requested-with') !== 'denli-admin') {
    await log('security', `Panel: başlıksız istek engellendi · ${c.req.method} ${c.req.path} · ${clientIp(c)}`);
    return fail(c, 403, 'forbidden');
  }
  await next();
});

admin.post('/login', async (c) => {
  if (!rateLimit(`admin:${clientIp(c)}`, 5, 15 * 60_000)) {
    if (rateLimit(`adminlog:${clientIp(c)}`, 1, 15 * 60_000)) await log('security', `Panel girişi kilitlendi (çok deneme) · ${clientIp(c)}`);
    return fail(c, 429, 'Çok fazla deneme. 15 dakika bekle.');
  }
  const { email, password } = await c.req.json().catch(() => ({}));
  const wantEmail = Buffer.from(String(process.env.ADMIN_EMAIL ?? '').toLowerCase());
  const gotEmail = Buffer.from(String(email ?? '').trim().toLowerCase());
  const emailOk = wantEmail.length > 0 && wantEmail.length === gotEmail.length && timingSafeEqual(wantEmail, gotEmail);
  const passOk = await verifyPassword(String(password ?? ''), process.env.ADMIN_PASSWORD_HASH);
  if (!emailOk || !passOk) {
    await log('login-fail', `Hatalı admin girişi · ${clientIp(c)}`);
    return fail(c, 401, 'E-posta ya da şifre yanlış.');
  }
  await log('login', `Admin girişi · ${clientIp(c)}`);
  const token = newToken();
  await q(`INSERT INTO admin_sessions (token_hash, expires_at) VALUES ($1, now() + interval '${SESSION_HOURS} hours')`, [
    tokenHash(token),
  ]);
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'Strict',
    path: '/',
    maxAge: SESSION_HOURS * 3600,
  });
  return c.json({ ok: true });
});

const guarded = new Hono();
guarded.use('*', async (c, next) => {
  const token = getCookie(c, COOKIE);
  if (!token) return fail(c, 401, 'Giriş gerekli.');
  const { rows } = await q('SELECT 1 FROM admin_sessions WHERE token_hash = $1 AND expires_at > now()', [tokenHash(token)]);
  if (!rows[0]) return fail(c, 401, 'Oturum sona erdi.');
  c.set('adminToken', token);
  await next();
});

guarded.post('/logout', async (c) => {
  await q('DELETE FROM admin_sessions WHERE token_hash = $1 OR expires_at < now()', [tokenHash(c.get('adminToken'))]);
  deleteCookie(c, COOKIE, { path: '/' });
  return c.json({ ok: true });
});

guarded.get('/stats', async (c) => {
  const { rows } = await q(`
    SELECT
      (SELECT count(*) FROM users)::int AS users,
      (SELECT count(*) FROM users WHERE plus_until > now())::int AS plus,
      (SELECT count(*) FROM users WHERE created_at > now() - interval '7 days')::int AS new7,
      (SELECT count(*) FROM users WHERE last_seen_at > now() - interval '7 days')::int AS active7,
      (SELECT count(DISTINCT user_id) FROM push_tokens)::int AS reachable,
      (SELECT COALESCE(sum(jsonb_array_length(data->'vehicles')), 0) FROM user_data)::int AS vehicles,
      (SELECT COALESCE(sum(jsonb_array_length(data->'expenses')), 0) FROM user_data)::int AS expenses,
      (SELECT COALESCE(sum(jsonb_array_length(COALESCE(data->'docs', '[]'))), 0) FROM user_data)::int AS docs,
      (SELECT COALESCE(sum(jsonb_array_length(COALESCE(data->'plans', '[]'))), 0) FROM user_data)::int AS plans,
      (SELECT count(*) FROM users WHERE plus_until > now() AND plus_until < now() + interval '7 days')::int AS "plusExpiring",
      (SELECT count(*) FROM users WHERE created_at > now() - interval '1 day')::int AS new1,
      (SELECT count(*) FROM users WHERE last_seen_at > now() - interval '1 day')::int AS active1,
      (SELECT count(*) FROM users WHERE disabled)::int AS disabled,
      (SELECT count(*) FROM files)::int AS files,
      (SELECT count(*) FROM users WHERE email_verified)::int AS verified,
      (SELECT count(*) FROM users WHERE marketing_opt_in)::int AS "marketingOptIn"`);
  const series = await q(`
    SELECT to_char(d, 'YYYY-MM-DD') AS day,
      (SELECT count(*) FROM users WHERE created_at::date = d)::int AS signups,
      (SELECT count(*) FROM users WHERE last_seen_at::date = d)::int AS active
    FROM generate_series(current_date - 29, current_date, interval '1 day') AS d`);
  const providers = await q(`
    SELECT count(*) FILTER (WHERE password_hash IS NOT NULL)::int AS password,
      count(*) FILTER (WHERE google_sub IS NOT NULL)::int AS google,
      count(*) FILTER (WHERE apple_sub IS NOT NULL)::int AS apple FROM users`);
  const platforms = await q(`SELECT COALESCE(platform, 'bilinmiyor') AS platform, count(DISTINCT user_id)::int AS n FROM sessions GROUP BY 1 ORDER BY 2 DESC`);
  const types = await q(`
    SELECT v->>'type' AS type, count(*)::int AS n
    FROM user_data, jsonb_array_elements(data->'vehicles') v GROUP BY 1 ORDER BY 2 DESC`);
  const brands = await q(`
    SELECT v->>'brand' AS brand, count(*)::int AS n
    FROM user_data, jsonb_array_elements(data->'vehicles') v WHERE COALESCE(v->>'brand', '') <> ''
    GROUP BY 1 ORDER BY 2 DESC LIMIT 8`);
  return c.json({
    ...rows[0],
    series: series.rows,
    providers: providers.rows[0],
    platforms: platforms.rows,
    types: types.rows,
    brands: brands.rows,
  });
});

const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

guarded.get('/users.csv', async (c) => {
  const { rows } = await q(`SELECT ${USER_COLS} FROM users u LEFT JOIN user_data d ON d.user_id = u.id ORDER BY u.created_at DESC`);
  const head = ['ID', 'Ad', 'E-posta', 'Giriş', 'Plus bitiş', 'Araç', 'Cihaz', 'Askıda', 'Kayıt', 'Son görülme'];
  const lines = rows.map((r) => {
    const u = adminUser(r);
    const prov = [u.providers.password && 'E-posta', u.providers.google && 'Google', u.providers.apple && 'Apple'].filter(Boolean).join(' ');
    return [u.id, u.name, u.email, prov, u.plus ? new Date(u.plusUntil).toISOString().slice(0, 10) : '', u.vehicles, u.devices, u.disabled ? 'evet' : '', new Date(u.createdAt).toISOString(), new Date(u.lastSeenAt).toISOString()]
      .map(csvCell)
      .join(';');
  });
  await log('export', `${rows.length} üye CSV`);
  c.header('content-type', 'text/csv; charset=utf-8');
  c.header('content-disposition', `attachment; filename="denli-garage-uyeler-${new Date().toISOString().slice(0, 10)}.csv"`);
  return c.body('\ufeff' + [head.map(csvCell).join(';'), ...lines].join('\n'));
});

const USER_COLS = `u.*, (SELECT count(*) FROM push_tokens t WHERE t.user_id = u.id)::int AS devices,
  COALESCE(jsonb_array_length(d.data->'vehicles'), 0) AS vehicles`;

function adminUser(u) {
  return {
    ...userJson(u),
    plusSource: u.plus_source,
    disabled: u.disabled,
    createdAt: u.created_at,
    lastSeenAt: u.last_seen_at,
    devices: u.devices,
    vehicles: u.vehicles,
  };
}

guarded.get('/users', async (c) => {
  const search = (c.req.query('q') ?? '').trim();
  const filter = c.req.query('filter') ?? 'all';
  const page = Math.max(1, Number(c.req.query('page')) || 1);
  const conds = [];
  const params = [];
  if (search) {
    params.push(`%${search}%`);
    conds.push(`(u.email ILIKE $${params.length} OR u.name ILIKE $${params.length} OR u.id::text = $${params.length + 1})`);
    params.push(search);
  }
  if (filter === 'plus') conds.push('u.plus_until > now()');
  if (filter === 'free') conds.push('(u.plus_until IS NULL OR u.plus_until <= now())');
  if (filter === 'disabled') conds.push('u.disabled');
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const total = await q(`SELECT count(*)::int AS n FROM users u ${where}`, params);
  params.push((page - 1) * 50);
  const { rows } = await q(
    `SELECT ${USER_COLS} FROM users u LEFT JOIN user_data d ON d.user_id = u.id ${where}
     ORDER BY u.created_at DESC LIMIT 50 OFFSET $${params.length}`,
    params,
  );
  return c.json({ total: total.rows[0].n, page, users: rows.map(adminUser) });
});

guarded.use('/users/:id/*', async (c, next) => {
  if (!UUID_RE.test(c.req.param('id'))) return fail(c, 400, 'Geçersiz kullanıcı.');
  await next();
});

guarded.get('/users/:id', async (c) => {
  if (!UUID_RE.test(c.req.param('id'))) return fail(c, 400, 'Geçersiz kullanıcı.');
  const { rows } = await q(`SELECT ${USER_COLS}, d.data, d.updated_at AS synced_at FROM users u LEFT JOIN user_data d ON d.user_id = u.id WHERE u.id = $1`, [
    c.req.param('id'),
  ]);
  const r = rows[0];
  if (!r) return fail(c, 404, 'Kullanıcı bulunamadı.');
  const data = r.data ?? {};
  const arr = (k) => (Array.isArray(data[k]) ? data[k] : []);
  const expenses = arr('expenses');
  const sessions = await q('SELECT platform, created_at, last_used_at FROM sessions WHERE user_id = $1 ORDER BY last_used_at DESC', [r.id]);
  const devices = await q('SELECT platform, updated_at FROM push_tokens WHERE user_id = $1 ORDER BY updated_at DESC', [r.id]);
  const files = await q('SELECT count(*)::int AS n, COALESCE(sum(size), 0)::bigint AS bytes FROM files WHERE user_id = $1', [r.id]);
  const history = await q('SELECT action, detail, created_at FROM admin_log WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20', [r.id]);
  // Gizlilik: masraf/belge içerikleri gösterilmez; yalnız araç kimliği ve sayılar.
  return c.json({
    user: adminUser(r),
    syncedAt: r.synced_at,
    vehicles: arr('vehicles').map((v) => ({ type: v.type, brand: v.brand, model: v.model, year: v.year, plate: v.plate, odometer: v.odometer })),
    counts: { expenses: expenses.length, docs: arr('docs').length, plans: arr('plans').length, files: files.rows[0].n },
    fileBytes: Number(files.rows[0].bytes),
    spend: expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0),
    sessions: sessions.rows,
    devices: devices.rows,
    history: history.rows,
  });
});

// Tüm cihazlardan çıkış yaptır
guarded.post('/users/:id/logout', async (c) => {
  const { rowCount } = await q('DELETE FROM sessions WHERE user_id = $1', [c.req.param('id')]);
  await log('logout', `${rowCount} oturum kapatıldı`, c.req.param('id'));
  return c.json({ ok: true, closed: rowCount });
});

// Plus ver / uzat / kaldır. days > 0: bugünden ya da mevcut bitişten itibaren uzatır. days = 0: kaldırır.
guarded.post('/users/:id/plus', async (c) => {
  const { days } = await c.req.json().catch(() => ({}));
  const n = Number(days);
  if (!Number.isInteger(n) || n < 0 || n > 3650) return fail(c, 400, 'Gün sayısı 0 ile 3650 arasında olmalı.');
  const { rows } = await q(
    n === 0
      ? `UPDATE users SET plus_until = NULL, plus_source = NULL WHERE id = $1 RETURNING id`
      : `UPDATE users SET plus_until = GREATEST(COALESCE(plus_until, now()), now()) + make_interval(days => $2),
           plus_source = 'admin' WHERE id = $1 RETURNING id`,
    n === 0 ? [c.req.param('id')] : [c.req.param('id'), n],
  );
  if (!rows[0]) return fail(c, 404, 'Kullanıcı bulunamadı.');
  await log('plus', n === 0 ? 'Plus kaldırıldı' : `+${n} gün Plus`, c.req.param('id'));
  notifyUser(c.req.param('id'));
  return c.json({ ok: true });
});

// Askıya alma: oturumları kapatır, giriş yapamaz.
guarded.post('/users/:id/disable', async (c) => {
  const { disabled } = await c.req.json().catch(() => ({}));
  const { rows } = await q('UPDATE users SET disabled = $2 WHERE id = $1 RETURNING id', [c.req.param('id'), !!disabled]);
  if (!rows[0]) return fail(c, 404, 'Kullanıcı bulunamadı.');
  if (disabled) await q('DELETE FROM sessions WHERE user_id = $1', [c.req.param('id')]);
  await log('disable', disabled ? 'Askıya alındı' : 'Askı kaldırıldı', c.req.param('id'));
  notifyUser(c.req.param('id'));
  return c.json({ ok: true });
});

guarded.post('/users/:id/delete', async (c) => {
  const { rows } = await q('DELETE FROM users WHERE id = $1 RETURNING id', [c.req.param('id')]);
  if (!rows[0]) return fail(c, 404, 'Kullanıcı bulunamadı.');
  await removeUserFiles(c.req.param('id'));
  await log('delete', 'Hesap silindi', c.req.param('id'));
  return c.json({ ok: true });
});

function parseTarget(target, userId) {
  const tgt = String(target ?? '');
  if (tgt === 'user') return UUID_RE.test(String(userId ?? '')) ? `user:${userId}` : null;
  return ['all', 'plus', 'free'].includes(tgt) ? tgt : null;
}

// Göndermeden önce kaç cihaza ulaşacağını göster
guarded.get('/notify/count', async (c) => {
  const tgt = parseTarget(c.req.query('target'), c.req.query('userId'));
  if (!tgt) return c.json({ devices: 0 });
  return c.json({ devices: (await tokensFor(tgt)).length });
});

guarded.post('/notify', async (c) => {
  const { title, body, target, userId, announce } = await c.req.json().catch(() => ({}));
  const t = String(title ?? '').trim();
  const b = String(body ?? '').trim();
  if (!t || t.length > 65) return fail(c, 400, 'Başlık 1-65 karakter olmalı.');
  if (!b || b.length > 240) return fail(c, 400, 'Mesaj 1-240 karakter olmalı.');
  const tgt = parseTarget(target, userId);
  if (!tgt) return fail(c, 400, target === 'user' ? 'Kullanıcı seç.' : 'Hedef seç.');
  // İstenirse uygulama içi duyuru olarak da yayınla (push almayanlar da görür; tek üyeye değil)
  if (announce && !tgt.startsWith('user:')) {
    await q('INSERT INTO announcements (title, body, target) VALUES ($1, $2, $3)', [t, b, tgt]);
  }
  const tokens = await tokensFor(tgt);
  const { sent, failed } = await sendPush(tokens, t, b);
  await q('INSERT INTO notifications (title, body, target, sent, failed) VALUES ($1, $2, $3, $4, $5)', [t, b, tgt, sent, failed]);
  await log('notify', `${t} → ${tgt} (${sent}/${tokens.length})`, tgt.startsWith('user:') ? tgt.slice(5) : null);
  return c.json({ devices: tokens.length, sent, failed });
});

// ---- E-posta: test, tek/çok üye, toplu ----
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function brandedMail(subject, body, unsubscribe) {
  return {
    text: `${body}\n\nDenli Garage · garage.getdenli.com${unsubscribe ? `\nAbonelikten çık: ${unsubscribe}` : ''}`,
    html: emailLayout({ preheader: body.slice(0, 90), title: subject, body: textToHtml(body), unsubscribe }),
  };
}

// Tek tuşla: şifre sıfırlama kodu / doğrulama kodu gönder
guarded.post('/users/:id/send/:kind', async (c) => {
  const kind = c.req.param('kind');
  if (!['reset', 'verify'].includes(kind)) return fail(c, 400, 'Geçersiz işlem.');
  const { rows } = await q('SELECT id, email, email_verified FROM users WHERE id = $1', [c.req.param('id')]);
  const u = rows[0];
  if (!u) return fail(c, 404, 'Kullanıcı bulunamadı.');
  if (!u.email) return fail(c, 400, 'Bu üyenin e-postası yok.');
  if (kind === 'verify' && u.email_verified) return fail(c, 400, 'E-postası zaten doğrulanmış.');
  if (!(await smtpStatus()).configured) return fail(c, 400, 'SMTP ayarlı değil.');
  try {
    await sendCode(u.id, u.email, kind);
  } catch (e) {
    return fail(c, 502, `Gönderilemedi: ${String(e.message).slice(0, 200)}`);
  }
  await log('mail', kind === 'reset' ? `Şifre sıfırlama kodu → ${u.email}` : `Doğrulama kodu → ${u.email}`, u.id);
  return c.json({ ok: true });
});

guarded.post('/mail/test', async (c) => {
  const { to } = await c.req.json().catch(() => ({}));
  const addr = String(to ?? '').trim();
  if (!EMAIL_RE.test(addr)) return fail(c, 400, 'Geçerli bir e-posta yaz.');
  if (!(await smtpStatus()).configured) return fail(c, 400, 'SMTP ayarlı değil.');
  const m = brandedMail('Test e-postası', `Bu bir test e-postasıdır. Denli Garage e-posta gönderimi çalışıyor.\n\nGönderim zamanı: ${new Date().toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' })}`);
  try {
    await sendMail(addr, 'Denli Garage test e-postası', m.text, m.html);
  } catch (e) {
    return fail(c, 502, `Gönderilemedi: ${String(e.message).slice(0, 200)}`);
  }
  await q(`INSERT INTO emails (subject, body, target, total, sent, status) VALUES ('Test e-postası', '', $1, 1, 1, 'done')`, [`test:${addr}`]);
  await log('mail', `Test e-postası → ${addr}`);
  return c.json({ ok: true });
});

const MAIL_WHERE = {
  all: 'true',
  plus: 'u.plus_until > now()',
  free: '(u.plus_until IS NULL OR u.plus_until <= now())',
  verified: 'u.email_verified',
};

async function mailRecipients(target, userIds, kind = 'info') {
  // Kampanya e-postası yalnızca izin verenlere (6563 sayılı Kanun); bilgilendirme herkese.
  const consent = kind === 'marketing' ? ' AND u.marketing_opt_in' : '';
  if (target === 'users') {
    const ids = (Array.isArray(userIds) ? userIds : []).filter((x) => UUID_RE.test(String(x))).slice(0, 500);
    if (!ids.length) return [];
    const { rows } = await q(`SELECT id, email, name FROM users u WHERE u.id = ANY($1::uuid[]) AND u.email IS NOT NULL AND NOT u.disabled${consent}`, [ids]);
    return rows;
  }
  const where = MAIL_WHERE[target];
  if (!where) return null;
  const { rows } = await q(`SELECT id, email, name FROM users u WHERE u.email IS NOT NULL AND NOT u.disabled AND ${where}${consent}`);
  return rows;
}

guarded.get('/mail/count', async (c) => {
  const ids = (c.req.query('ids') ?? '').split(',').filter(Boolean);
  const list = await mailRecipients(c.req.query('target'), ids, c.req.query('kind'));
  return c.json({ recipients: list ? list.length : 0 });
});

guarded.post('/mail', async (c) => {
  const { subject, body, target, userIds, kind: rawKind } = await c.req.json().catch(() => ({}));
  const kind = rawKind === 'marketing' ? 'marketing' : 'info';
  const sub = String(subject ?? '').trim();
  const txt = String(body ?? '').trim();
  if (!sub || sub.length > 120) return fail(c, 400, 'Konu 1-120 karakter olmalı.');
  if (!txt || txt.length > 5000) return fail(c, 400, 'Mesaj 1-5000 karakter olmalı.');
  if (!(await smtpStatus()).configured) return fail(c, 400, 'SMTP ayarlı değil.');
  const list = await mailRecipients(target, userIds, kind);
  if (list === null) return fail(c, 400, 'Hedef seç.');
  if (!list.length) return fail(c, 400, kind === 'marketing' ? 'Bu hedefte kampanya e-postasına izin veren üye yok.' : 'Bu hedefte e-postası olan üye yok.');
  const tgt = target === 'users' ? `users:${list.length}` : target;
  const { rows } = await q('INSERT INTO emails (subject, body, target, total, kind) VALUES ($1, $2, $3, $4, $5) RETURNING id', [sub, txt, tgt, list.length, kind]);
  const id = rows[0].id;
  await log('mail', `${sub} → ${tgt} (${list.length} kişi)`, list.length === 1 ? list[0].id : null);
  // Arka planda sırayla gönder (SMTP sağlayıcısının hız sınırına takılmamak için yavaş).
  (async () => {
    let sent = 0;
    let failed = 0;
    for (const r of list) {
      const hello = r.name ? `Merhaba ${r.name},\n\n` : 'Merhaba,\n\n';
      const m = brandedMail(sub, hello + txt, kind === 'marketing' ? unsubUrl(r.id) : undefined);
      try {
        await sendMail(r.email, sub, m.text, m.html);
        sent++;
      } catch (e) {
        failed++;
        console.error('toplu mail', r.email, e.message);
      }
      if ((sent + failed) % 10 === 0) await q('UPDATE emails SET sent = $2, failed = $3 WHERE id = $1', [id, sent, failed]).catch(() => {});
      await new Promise((res) => setTimeout(res, process.env.NODE_ENV === 'test' ? 0 : 400));
    }
    await q(`UPDATE emails SET sent = $2, failed = $3, status = 'done' WHERE id = $1`, [id, sent, failed]).catch(() => {});
  })();
  return c.json({ id, total: list.length });
});

guarded.get('/mails', async (c) => {
  const { rows } = await q('SELECT id, subject, target, total, sent, failed, status, kind, created_at FROM emails ORDER BY created_at DESC LIMIT 50');
  return c.json({ mails: rows });
});

// ---- Sistem: sağlık, yedekler, güvenlik ----
const BACKUP_DIR = process.env.BACKUP_DIR ?? '/backups';

guarded.get('/system', async (c) => {
  const t0 = Date.now();
  await q('SELECT 1');
  const dbMs = Date.now() - t0;
  const db = await q(`SELECT pg_database_size(current_database())::bigint AS size,
      (SELECT count(*) FROM sessions)::int AS sessions,
      (SELECT count(*) FROM sessions WHERE last_used_at > now() - interval '1 day')::int AS sessions_active,
      (SELECT COALESCE(sum(size), 0) FROM files)::bigint AS files_bytes,
      (SELECT count(*) FROM files)::int AS files,
      (SELECT count(*) FROM admin_sessions WHERE expires_at > now())::int AS admin_sessions,
      (SELECT count(*) FROM admin_log WHERE action = 'login-fail' AND created_at > now() - interval '1 day')::int AS admin_fails,
      (SELECT count(*) FROM users WHERE disabled)::int AS disabled,
      (SELECT count(*) FROM email_codes WHERE attempts >= 5 AND expires_at > now())::int AS locked_codes`);
  let disk = null;
  try {
    const f = await statfs(FILES_DIR).catch(() => statfs('/'));
    disk = { total: f.blocks * f.bsize, free: f.bavail * f.bsize };
  } catch {}
  let backups = null;
  try {
    const names = await readdir(BACKUP_DIR);
    const items = await Promise.all(
      names.map(async (name) => {
        const st = await stat(`${BACKUP_DIR}/${name}`);
        return st.isFile() ? { name, size: st.size, at: st.mtime } : null;
      }),
    );
    backups = items.filter(Boolean).sort((a, b) => b.at - a.at).slice(0, 30);
  } catch {}
  const smtp = await smtpStatus({ fresh: c.req.query('smtp') === '1' });
  const logins = await q(`SELECT action, detail, created_at FROM admin_log WHERE action IN ('login', 'login-fail') ORDER BY created_at DESC LIMIT 15`);
  const mem = process.memoryUsage();
  return c.json({
    now: new Date(),
    uptime: process.uptime(),
    node: process.version,
    memory: { rss: mem.rss, heap: mem.heapUsed, osFree: os.freemem(), osTotal: os.totalmem() },
    load: os.loadavg(),
    dbMs,
    db: db.rows[0],
    disk,
    backups,
    smtp,
    security: {
      googleLogin: Boolean(process.env.GOOGLE_CLIENT_IDS),
      appleLogin: Boolean(process.env.APPLE_AUDIENCES),
      revenuecat: Boolean(process.env.REVENUECAT_WEBHOOK_SECRET),
      expoToken: Boolean(process.env.EXPO_ACCESS_TOKEN),
    },
    logins: logins.rows,
  });
});

// Tüm admin oturumlarını kapat (şüpheli giriş görürsen)
guarded.post('/sessions/revoke-all', async (c) => {
  await q('DELETE FROM admin_sessions');
  await log('logout', 'Tüm admin oturumları kapatıldı');
  return c.json({ ok: true });
});

// ---- Uygulama içi duyurular ----
guarded.get('/announcements', async (c) => {
  const { rows } = await q('SELECT * FROM announcements ORDER BY created_at DESC LIMIT 50');
  return c.json({ announcements: rows });
});

guarded.post('/announcements', async (c) => {
  const { title, body, target, days } = await c.req.json().catch(() => ({}));
  const t = String(title ?? '').trim();
  const b = String(body ?? '').trim();
  if (!t || t.length > 65) return fail(c, 400, 'Başlık 1-65 karakter olmalı.');
  if (!b || b.length > 240) return fail(c, 400, 'Mesaj 1-240 karakter olmalı.');
  if (!['all', 'plus', 'free'].includes(target)) return fail(c, 400, 'Hedef seç.');
  const d = Number(days) || 0;
  if (!Number.isInteger(d) || d < 0 || d > 365) return fail(c, 400, 'Süre 0-365 gün olmalı.');
  const { rows } = await q(
    `INSERT INTO announcements (title, body, target, expires_at) VALUES ($1, $2, $3, CASE WHEN $4::int > 0 THEN now() + make_interval(days => $4::int) END) RETURNING *`,
    [t, b, target, d],
  );
  await log('announce', `${t} → ${target}`);
  return c.json({ announcement: rows[0] });
});

guarded.post('/announcements/:id/toggle', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isInteger(id)) return fail(c, 400, 'Geçersiz duyuru.');
  const { rows } = await q('UPDATE announcements SET active = NOT active WHERE id = $1 RETURNING active, title', [id]);
  if (!rows[0]) return fail(c, 404, 'Duyuru bulunamadı.');
  await log('announce', `${rows[0].title}: ${rows[0].active ? 'yayında' : 'kaldırıldı'}`);
  return c.json({ active: rows[0].active });
});

// Kayıt türleri: panel > Kayıtlar filtreleri
const LOG_TYPES = {
  user: ['register', 'user-login', 'verify', 'link', 'password', 'consent', 'account-delete', 'reset', 'limit'],
  purchase: ['purchase', 'plus'],
  mail: ['mail', 'mail-fail', 'verify', 'reset'],
  security: ['security', 'user-login-fail', 'code-fail', 'login-fail', 'login', 'disable', 'logout'],
  receipt: ['receipt'],
  admin: ['login', 'login-fail', 'plus', 'disable', 'delete', 'notify', 'announce', 'logout', 'export', 'mail'],
  system: ['system', 'error', 'mail-fail'],
};

guarded.get('/log', async (c) => {
  const types = LOG_TYPES[c.req.query('type')] ?? null;
  const search = String(c.req.query('q') ?? '').trim().slice(0, 80);
  const before = Number(c.req.query('before'));
  const { rows } = await q(
    `SELECT l.*, u.email, u.name FROM admin_log l LEFT JOIN users u ON u.id = l.user_id
     WHERE ($1::text[] IS NULL OR l.action = ANY($1))
       AND ($2 = '' OR l.detail ILIKE '%' || $2 || '%' OR u.email ILIKE '%' || $2 || '%' OR u.name ILIKE '%' || $2 || '%')
       AND ($3::bigint IS NULL OR l.id < $3)
     ORDER BY l.id DESC LIMIT 100`,
    [types, search.replace(/[%_\\]/g, '\\$&'), Number.isSafeInteger(before) && before > 0 ? before : null],
  );
  const { rows: [counts] } = await q(
    `SELECT count(*) FILTER (WHERE created_at > now() - interval '1 day')::int AS day,
            count(*) FILTER (WHERE created_at > now() - interval '1 day' AND action = ANY($1))::int AS security,
            count(*) FILTER (WHERE created_at > now() - interval '1 day' AND action IN ('error', 'mail-fail'))::int AS errors
     FROM admin_log`,
    [['security', 'user-login-fail', 'code-fail', 'login-fail']],
  );
  return c.json({ log: rows, counts, more: rows.length === 100 });
});

guarded.get('/notifications', async (c) => {
  const { rows } = await q('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 50');
  return c.json({ notifications: rows });
});

admin.route('/', guarded);
