// Expo Push servisi üzerinden bildirim gönderir; geçersiz cihaz token'larını siler.
import { q } from './db.js';

const EXPO_URL = 'https://exp.host/--/api/v2/push/send';

// target: 'all' | 'plus' | 'free' | 'user:<uuid>'
export async function tokensFor(target) {
  if (target.startsWith('user:')) {
    const { rows } = await q('SELECT token FROM push_tokens WHERE user_id = $1', [target.slice(5)]);
    return rows.map((r) => r.token);
  }
  const where = {
    all: 'true',
    plus: 'u.plus_until > now()',
    free: '(u.plus_until IS NULL OR u.plus_until <= now())',
  }[target];
  if (!where) throw new Error('Geçersiz hedef');
  const { rows } = await q(
    `SELECT t.token FROM push_tokens t JOIN users u ON u.id = t.user_id WHERE NOT u.disabled AND ${where}`,
  );
  return rows.map((r) => r.token);
}

export async function sendPush(tokens, title, body, fetchImpl = fetch) {
  let sent = 0;
  let failed = 0;
  const dead = [];
  for (let i = 0; i < tokens.length; i += 100) {
    const batch = tokens.slice(i, i + 100);
    const headers = { 'content-type': 'application/json', accept: 'application/json' };
    if (process.env.EXPO_ACCESS_TOKEN) headers.authorization = `Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
    try {
      const res = await fetchImpl(EXPO_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify(batch.map((to) => ({ to, title, body, sound: 'default' }))),
      });
      const json = await res.json();
      (json.data ?? []).forEach((ticket, j) => {
        if (ticket.status === 'ok') sent += 1;
        else {
          failed += 1;
          if (ticket.details?.error === 'DeviceNotRegistered') dead.push(batch[j]);
        }
      });
      if (!json.data) failed += batch.length;
    } catch (err) {
      console.error('push gönderilemedi', err.message);
      failed += batch.length;
    }
  }
  if (dead.length) await q('DELETE FROM push_tokens WHERE token = ANY($1)', [dead]);
  return { sent, failed };
}
