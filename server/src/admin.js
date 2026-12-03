// Admin panelin API'si: giriş, istatistik, kullanıcı yönetimi, bildirim gönderme.
import { timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';

import { userJson } from './api.js';
import { q } from './db.js';
import { removeUserFiles } from './files.js';
import { sendPush, tokensFor } from './push.js';
import { clientIp, newToken, rateLimit, tokenHash, verifyPassword } from './security.js';

const COOKIE = 'dg_admin';
const SESSION_HOURS = 12;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (c, status, error) => c.json({ error }, status);

export const admin = new Hono();

// Çapraz site istekleri engellensin: çerez SameSite=Strict + değiştiren her istekte özel başlık.
admin.use('*', async (c, next) => {
  if (c.req.method !== 'GET' && c.req.header('x-requested-with') !== 'denli-admin') return fail(c, 403, 'forbidden');
  await next();
});

admin.post('/login', async (c) => {
  if (!rateLimit(`admin:${clientIp(c)}`, 5, 15 * 60_000)) return fail(c, 429, 'Çok fazla deneme. 15 dakika bekle.');
  const { email, password } = await c.req.json().catch(() => ({}));
  const wantEmail = Buffer.from(String(process.env.ADMIN_EMAIL ?? '').toLowerCase());
  const gotEmail = Buffer.from(String(email ?? '').trim().toLowerCase());
  const emailOk = wantEmail.length > 0 && wantEmail.length === gotEmail.length && timingSafeEqual(wantEmail, gotEmail);
  const passOk = await verifyPassword(String(password ?? ''), process.env.ADMIN_PASSWORD_HASH);
  if (!emailOk || !passOk) return fail(c, 401, 'E-posta ya da şifre yanlış.');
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
      (SELECT COALESCE(sum(jsonb_array_length(data->'expenses')), 0) FROM user_data)::int AS expenses`);
  return c.json(rows[0]);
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
  return c.json({ ok: true });
});

// Askıya alma: oturumları kapatır, giriş yapamaz.
guarded.post('/users/:id/disable', async (c) => {
  const { disabled } = await c.req.json().catch(() => ({}));
  const { rows } = await q('UPDATE users SET disabled = $2 WHERE id = $1 RETURNING id', [c.req.param('id'), !!disabled]);
  if (!rows[0]) return fail(c, 404, 'Kullanıcı bulunamadı.');
  if (disabled) await q('DELETE FROM sessions WHERE user_id = $1', [c.req.param('id')]);
  return c.json({ ok: true });
});

guarded.post('/users/:id/delete', async (c) => {
  const { rows } = await q('DELETE FROM users WHERE id = $1 RETURNING id', [c.req.param('id')]);
  if (!rows[0]) return fail(c, 404, 'Kullanıcı bulunamadı.');
  await removeUserFiles(c.req.param('id'));
  return c.json({ ok: true });
});

guarded.post('/notify', async (c) => {
  const { title, body, target, userId } = await c.req.json().catch(() => ({}));
  const t = String(title ?? '').trim();
  const b = String(body ?? '').trim();
  if (!t || t.length > 65) return fail(c, 400, 'Başlık 1-65 karakter olmalı.');
  if (!b || b.length > 240) return fail(c, 400, 'Mesaj 1-240 karakter olmalı.');
  let tgt = String(target ?? '');
  if (tgt === 'user') {
    if (!UUID_RE.test(String(userId ?? ''))) return fail(c, 400, 'Kullanıcı seç.');
    tgt = `user:${userId}`;
  } else if (!['all', 'plus', 'free'].includes(tgt)) return fail(c, 400, 'Hedef seç.');
  const tokens = await tokensFor(tgt);
  const { sent, failed } = await sendPush(tokens, t, b);
  await q('INSERT INTO notifications (title, body, target, sent, failed) VALUES ($1, $2, $3, $4, $5)', [t, b, tgt, sent, failed]);
  return c.json({ devices: tokens.length, sent, failed });
});

guarded.get('/notifications', async (c) => {
  const { rows } = await q('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 50');
  return c.json({ notifications: rows });
});

admin.route('/', guarded);
