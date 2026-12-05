// Uçtan uca API testi. Gerçek bir Postgres ister: TEST_DATABASE_URL.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.NODE_ENV = 'test';
process.env.ADMIN_HOST = 'admin.test';
process.env.ADMIN_EMAIL = 'admin@test.dev';
process.env.REVENUECAT_WEBHOOK_SECRET = 'rc-secret';
process.env.FILES_DIR = (await import('node:fs')).mkdtempSync('/tmp/dg-files-');

const { hashPassword } = await import('../src/security.js');
process.env.ADMIN_PASSWORD_HASH = await hashPassword('admin-sifre-123456');
const { app } = await import('../src/index.js');
const { migrate, pool } = await import('../src/db.js');

const realFetch = globalThis.fetch;
let pushCalls = [];
// Google girişi testi: sahte anahtarla imzalanmış token, JWKS isteği buradan cevaplanır.
process.env.GOOGLE_CLIENT_IDS = 'web-client.apps.googleusercontent.com';
const jose = await import('jose');
const gKeys = await jose.generateKeyPair('RS256');
const gJwk = { ...(await jose.exportJWK(gKeys.publicKey)), kid: 'test', alg: 'RS256', use: 'sig' };
const googleToken = (claims) =>
  new jose.SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .setIssuer('https://accounts.google.com')
    .setAudience('web-client.apps.googleusercontent.com')
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(gKeys.privateKey);
globalThis.fetch = async (url, init) => {
  if (String(url).includes('googleapis.com/oauth2/v3/certs')) return new Response(JSON.stringify({ keys: [gJwk] }), { headers: { 'content-type': 'application/json' } });
  if (String(url).includes('exp.host')) {
    const msgs = JSON.parse(init.body);
    pushCalls.push(msgs);
    return new Response(JSON.stringify({ data: msgs.map((m) => (m.to.includes('dead') ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok' })) }));
  }
  return realFetch(url, init);
};

async function req(path, { method = 'GET', body, raw, token, host = 'garage.test', headers = {} } = {}) {
  const h = { host, 'content-type': raw ? 'image/jpeg' : 'application/json', ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  const res = await app.fetch(new Request(`http://${host}${path}`, { method, headers: h, body: raw ?? (body ? JSON.stringify(body) : undefined) }));
  const type = res.headers.get('content-type') ?? '';
  return { status: res.status, json: type.includes('json') ? await res.json() : null, bytes: type.includes('image') ? Buffer.from(await res.arrayBuffer()) : null, headers: res.headers };
}

async function sessionFor(userId) {
  const { newToken, tokenHash } = await import('../src/security.js');
  const t = newToken();
  await pool.query('INSERT INTO sessions (token_hash, user_id) VALUES ($1, $2)', [tokenHash(t), userId]);
  return t;
}

before(async () => {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate();
});
after(async () => {
  globalThis.fetch = realFetch;
  await (await import('../src/receipt.js')).closeOcr();
  await pool.end();
});

const car = (id) => ({ id, type: 'otomobil', brand: 'Fiat', model: 'Egea', plate: '26 ADG 26' });
let token;
let userId;

test('kayıt, giriş ve oturum', async () => {
  let r = await req('/api/auth/register', { method: 'POST', body: { email: 'Ali@Test.dev', password: 'kisa' } });
  assert.equal(r.status, 400);
  r = await req('/api/auth/register', { method: 'POST', body: { email: 'Ali@Test.dev', password: 'sifre12345', name: 'Ali' } });
  assert.equal(r.status, 200);
  assert.ok(r.json.token);
  assert.equal(r.json.user.plus, false);
  userId = r.json.user.id;
  r = await req('/api/auth/register', { method: 'POST', body: { email: 'ali@test.dev', password: 'sifre12345' } });
  assert.equal(r.status, 409, 'e-posta büyük/küçük harf duyarsız tekil');
  r = await req('/api/auth/login', { method: 'POST', body: { email: 'ali@test.dev', password: 'yanlis-sifre' } });
  assert.equal(r.status, 401);
  r = await req('/api/auth/login', { method: 'POST', body: { email: 'ali@test.dev', password: 'sifre12345' } });
  assert.equal(r.status, 200);
  token = r.json.token;
  assert.equal((await req('/api/me')).status, 401);
  assert.equal((await req('/api/me', { token: 'uydurma' })).status, 401);
  r = await req('/api/me', { token });
  assert.equal(r.json.user.email, 'ali@test.dev');
  assert.equal(r.json.user.emailVerified, false);
});

test('Google ile giriş: yeni hesap, tekrar giriş, şifreli hesapla çakışma', async () => {
  let r = await req('/api/auth/google', { method: 'POST', headers: { 'x-forwarded-for': '10.0.0.9' }, body: { idToken: await googleToken({ sub: 'g-1', email: 'veli@gmail.com', email_verified: true, name: 'Veli' }) } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.user.emailVerified, true);
  assert.equal(r.json.user.providers.google, true);
  const id = r.json.user.id;
  r = await req('/api/auth/google', { method: 'POST', headers: { 'x-forwarded-for': '10.0.0.9' }, body: { idToken: await googleToken({ sub: 'g-1', email: 'veli@gmail.com', email_verified: true }) } });
  assert.equal(r.json.user.id, id, 'aynı Google hesabı aynı kullanıcı');
  r = await req('/api/auth/google', { method: 'POST', headers: { 'x-forwarded-for': '10.0.0.9' }, body: { idToken: await googleToken({ sub: 'g-2', email: 'ali@test.dev', email_verified: true }) } });
  assert.equal(r.status, 409, 'şifreli hesabın e-postasıyla otomatik bağlanmaz');
  r = await req('/api/auth/google', { method: 'POST', headers: { 'x-forwarded-for': '10.0.0.9' }, body: { idToken: 'bozuk' } });
  assert.equal(r.status, 401);
  // Şifreli hesaba Google bağla, başka hesabın Google'ı bağlanamaz, tek giriş yolu kaldırılamaz
  r = await req('/api/me/link/google', { method: 'POST', token, body: { idToken: await googleToken({ sub: 'g-1', email: 'veli@gmail.com', email_verified: true }) } });
  assert.equal(r.status, 409);
  r = await req('/api/me/link/google', { method: 'POST', token, body: { idToken: await googleToken({ sub: 'g-ali', email: 'ali@test.dev', email_verified: true }) } });
  assert.equal(r.json.user.providers.google, true);
  assert.equal(r.json.user.emailVerified, true, 'aynı e-posta Google ile doğrulanır');
  r = await req('/api/me/unlink/google', { method: 'POST', token });
  assert.equal(r.json.user.providers.google, false);
  await pool.query('UPDATE users SET email_verified = false WHERE email = $1', ['ali@test.dev']); // sonraki doğrulama testi için
  const g = await req('/api/auth/google', { method: 'POST', headers: { 'x-forwarded-for': '10.0.0.9' }, body: { idToken: await googleToken({ sub: 'g-solo', email: 'solo@gmail.com', email_verified: true }) } });
  r = await req('/api/me/unlink/google', { method: 'POST', token: g.json.token });
  assert.equal(r.status, 400, 'tek giriş yolu kaldırılamaz');
  await pool.query('DELETE FROM users WHERE id = $1', [g.json.user.id]);
  await pool.query('DELETE FROM users WHERE id = $1', [id]); // sonraki testlerin sayıları değişmesin
});

test('e-posta doğrulama ve şifre sıfırlama', async () => {
  const { outbox } = await import('../src/mail.js');
  const lastCode = () => outbox.at(-1).text.match(/\d{6}/)[0];
  assert.equal(outbox.at(-1).to, 'ali@test.dev', 'kayıtta kod gönderilir');
  let r = await req('/api/me/verify-email', { method: 'POST', token, body: { code: '000000' } });
  assert.equal(r.status, 400);
  r = await req('/api/me/verify-email/send', { method: 'POST', token });
  assert.equal(r.status, 200);
  r = await req('/api/me/verify-email', { method: 'POST', token, body: { code: lastCode() } });
  assert.equal(r.json.user.emailVerified, true);

  const n = outbox.length;
  r = await req('/api/auth/forgot', { method: 'POST', body: { email: 'yok@test.dev' } });
  assert.equal(r.status, 200, 'olmayan hesap da aynı yanıtı alır');
  assert.equal(outbox.length, n);
  await req('/api/auth/forgot', { method: 'POST', body: { email: 'ali@test.dev' } });
  const code = lastCode();
  r = await req('/api/auth/reset', { method: 'POST', body: { email: 'ali@test.dev', code: '123', password: 'yenisifre123' } });
  assert.equal(r.status, 400);
  r = await req('/api/auth/reset', { method: 'POST', body: { email: 'ali@test.dev', code, password: 'yenisifre123' } });
  assert.equal(r.status, 200);
  assert.equal((await req('/api/me', { token })).status, 401, 'sıfırlamada eski oturumlar kapanır');
  r = await req('/api/auth/reset', { method: 'POST', body: { email: 'ali@test.dev', code, password: 'baska12345' } });
  assert.equal(r.status, 400, 'kod ikinci kez kullanılamaz');
  r = await req('/api/auth/login', { method: 'POST', body: { email: 'ali@test.dev', password: 'yenisifre123' } });
  token = r.json.token;
  // Sonraki testler eski şifreyi kullanıyor: geri al
  await req('/api/me/credentials', { method: 'POST', token, body: { password: 'sifre12345', currentPassword: 'yenisifre123' } });
});

test('veri senkronu, çakışma ve araç sınırı', async () => {
  let r = await req('/api/data', { token });
  assert.deepEqual(r.json, { data: null, version: 0 });
  const data = { version: 1, onboarded: true, vehicles: [car('a')], expenses: [], docs: [] };
  r = await req('/api/data', { method: 'PUT', token, body: { data, baseVersion: 0 } });
  assert.equal(r.status, 200);
  assert.equal(r.json.version, 1);
  r = await req('/api/data', { method: 'PUT', token, body: { data, baseVersion: 0 } });
  assert.equal(r.status, 409, 'eski sürümden yazma çakışma verir');
  assert.equal(r.json.version, 1);
  const waiter = req('/api/me/wait', { token }); // ikinci cihaz bekliyor
  await new Promise((res) => setTimeout(res, 50));
  r = await req('/api/data', { method: 'PUT', token, body: { data: { ...data, expenses: [{ id: 'e1' }] }, baseVersion: 1 } });
  assert.equal(r.json.version, 2);
  assert.equal((await waiter).json.dataVersion, 2, 'bekleyen cihaz yeni veri sürümünü anında alır');
  r = await req('/api/data', { method: 'PUT', token, body: { data: { ...data, vehicles: [car('a'), car('b')] }, baseVersion: 2 } });
  assert.equal(r.status, 402, 'ücretsiz planda 2. araç reddedilir');
  r = await req('/api/data', { method: 'PUT', token, body: { data: [], baseVersion: 2 } });
  assert.equal(r.status, 400);
  r = await req('/api/data', { token });
  assert.equal(r.json.data.expenses.length, 1);
});

test('push token kaydı', async () => {
  assert.equal((await req('/api/push-token', { method: 'POST', token, body: { token: 'bozuk' } })).status, 400);
  for (const t of ['ExponentPushToken[ok-1]', 'ExponentPushToken[dead-1]'])
    assert.equal((await req('/api/push-token', { method: 'POST', token, body: { token: t, platform: 'ios' } })).status, 200);
});

test('RevenueCat webhook Plus açar', async () => {
  const event = { type: 'INITIAL_PURCHASE', app_user_id: userId, expiration_at_ms: Date.now() + 30 * 864e5 };
  assert.equal((await req('/api/webhooks/revenuecat', { method: 'POST', body: { event } })).status, 401);
  let r = await req('/api/webhooks/revenuecat', { method: 'POST', body: { event }, headers: { authorization: 'Bearer rc-secret' } });
  assert.equal(r.status, 200);
  r = await req('/api/me', { token });
  assert.equal(r.json.user.plus, true);
  const data = { version: 1, vehicles: [car('a'), car('b')], expenses: [], docs: [] };
  r = await req('/api/data', { method: 'PUT', token, body: { data, baseVersion: 2 } });
  assert.equal(r.status, 200, "Plus'ta 2. araç kabul");
});

test('admin panel yalnızca admin alan adında', async () => {
  assert.equal((await req('/admin-api/stats', { host: 'garage.test' })).status, 404);
  assert.equal((await req('/admin-api/stats', { host: 'admin.test' })).status, 401);
  const page = await app.fetch(new Request('http://admin.test/', { headers: { host: 'admin.test' } }));
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
});

test('admin işlemleri', async () => {
  const A = { host: 'admin.test', headers: { 'x-requested-with': 'denli-admin' } };
  let r = await req('/admin-api/login', { method: 'POST', host: 'admin.test', body: { email: 'admin@test.dev', password: 'admin-sifre-123456' } });
  assert.equal(r.status, 403, 'özel başlık olmadan reddedilir');
  r = await req('/admin-api/login', { ...A, method: 'POST', body: { email: 'admin@test.dev', password: 'yanlis' } });
  assert.equal(r.status, 401);
  r = await req('/admin-api/login', { ...A, method: 'POST', body: { email: 'ADMIN@test.dev', password: 'admin-sifre-123456' } });
  assert.equal(r.status, 200);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  assert.match(r.headers.get('set-cookie'), /HttpOnly/);
  assert.match(r.headers.get('set-cookie'), /SameSite=Strict/);
  const C = { ...A, headers: { ...A.headers, cookie } };

  r = await req('/admin-api/stats', C);
  assert.equal(r.json.users, 1);
  assert.equal(r.json.plus, 1);
  assert.equal(r.json.vehicles, 2);

  r = await req('/admin-api/users?q=ali', C);
  assert.equal(r.json.total, 1);
  assert.equal(r.json.users[0].devices, 2);

  r = await req(`/admin-api/users/${userId}/plus`, { ...C, method: 'POST', body: { days: 0 } });
  assert.equal(r.status, 200);
  assert.equal((await req('/api/me', { token })).json.user.plus, false);
  const waiting = req('/api/me/wait', { token });
  await new Promise((res) => setTimeout(res, 50));
  const t0 = Date.now();
  r = await req(`/admin-api/users/${userId}/plus`, { ...C, method: 'POST', body: { days: 30 } });
  const woke = await waiting;
  assert.equal(woke.json.user.plus, true, 'bekleyen uygulama Plus\'ı anında alır');
  assert.ok(Date.now() - t0 < 2000);
  assert.equal((await req('/api/me', { token })).json.user.plus, true);
  assert.equal((await req('/admin-api/users/bozuk-id/plus', { ...C, method: 'POST', body: { days: 30 } })).status, 400);

  r = await req('/admin-api/notify', { ...C, method: 'POST', body: { target: 'all', title: 'Merhaba', body: 'Muayene haftası' } });
  assert.deepEqual(r.json, { devices: 2, sent: 1, failed: 1 });
  r = await req('/admin-api/users?q=ali', C);
  assert.equal(r.json.users[0].devices, 1, 'kayıtsız cihaz silinir');
  r = await req('/admin-api/notify', { ...C, method: 'POST', body: { target: 'user', userId, title: 'Sana özel', body: 'Selam' } });
  assert.equal(r.json.sent, 1);
  r = await req('/admin-api/notifications', C);
  assert.equal(r.json.notifications.length, 2);

  // Yeni: genişletilmiş istatistik, üye detayı, CSV, hedef sayısı, duyuru, işlem geçmişi
  r = await req('/admin-api/stats', C);
  assert.equal(r.json.series.length, 30);
  assert.equal(typeof r.json.plusExpiring, 'number');
  assert.equal(r.json.providers.password, 1);
  assert.equal(r.json.brands[0].brand, 'Fiat');
  r = await req(`/admin-api/users/${userId}`, C);
  assert.equal(r.json.vehicles.length, 2);
  assert.equal(r.json.vehicles[0].brand, 'Fiat');
  assert.equal(r.json.history[0].action, 'notify');
  r = await req('/admin-api/users.csv', C);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/csv/);
  r = await req('/admin-api/notify/count?target=all', C);
  assert.equal(r.json.devices, 1);
  r = await req('/admin-api/announcements', { ...C, method: 'POST', body: { title: 'Kış lastiği', body: 'Takma zamanı', target: 'all', days: 7 } });
  assert.equal(r.status, 200);
  const annId = r.json.announcement.id;
  r = await req('/admin-api/announcements', { ...C, method: 'POST', body: { title: 'Plus özel', body: 'x', target: 'free' } });
  r = await req('/api/announcements', { token });
  assert.deepEqual(r.json.announcements.map((a) => a.title), ['Kış lastiği'], 'Plus üye ücretsiz duyurusunu görmez');
  await req(`/admin-api/announcements/${annId}/toggle`, { ...C, method: 'POST' });
  assert.equal((await req('/api/announcements', { token })).json.announcements.length, 0, 'kaldırılan duyuru görünmez');
  r = await req('/admin-api/log', C);
  assert.ok(r.json.log.some((l) => l.action === 'plus'));
  assert.ok(r.json.log.some((l) => l.action === 'login-fail'), 'hatalı admin girişi kaydedilir');

  // E-posta: test, tek üye, hedef sayısı; sistem durumu
  const { outbox } = await import('../src/mail.js');
  r = await req('/admin-api/mail/test', { ...C, method: 'POST', body: { to: 'bozuk' } });
  assert.equal(r.status, 400);
  r = await req('/admin-api/mail/test', { ...C, method: 'POST', body: { to: 'deneme@test.dev' } });
  assert.equal(r.status, 200);
  assert.match(outbox.at(-1).subject, /test/);
  r = await req(`/admin-api/mail/count?target=users&ids=${userId}`, C);
  assert.equal(r.json.recipients, 1);
  r = await req('/admin-api/mail', { ...C, method: 'POST', body: { target: 'users', userIds: [userId], subject: 'Merhaba', body: 'İlk satır\n\n<b>kalın değil</b>' } });
  assert.equal(r.json.total, 1);
  await new Promise((res) => setTimeout(res, 100));
  assert.equal(outbox.at(-1).to, 'ali@test.dev');
  r = await req('/admin-api/mail', { ...C, method: 'POST', body: { target: 'all', kind: 'marketing', subject: 'Kampanya', body: 'İndirim' } });
  assert.equal(r.status, 400, 'izin vermeyen üyeye kampanya gitmez');
  await req('/api/me', { method: 'PATCH', token, body: { marketingOptIn: true } });
  r = await req('/admin-api/mail', { ...C, method: 'POST', body: { target: 'all', kind: 'marketing', subject: 'Kampanya', body: 'İndirim' } });
  assert.equal(r.json.total, 1);
  await new Promise((res) => setTimeout(res, 100));
  const unsub = outbox.at(-1).text.match(/https:\/\/\S+unsubscribe\S+/)[0].replace('https://garage.getdenli.com', '');
  r = await req(unsub);
  assert.equal(r.status, 200);
  assert.equal((await req('/api/me', { token })).json.user.marketingOptIn, false, 'abonelikten çık bağlantısı çalışır');
  assert.equal((await req(unsub.replace(/t=\w/, 't=x'))).status, 200);
  r = await req(`/admin-api/users/${userId}/send/reset`, { ...C, method: 'POST' });
  assert.equal(r.status, 200);
  assert.match(outbox.at(-1).subject, /şifre sıfırlama/);
  r = await req('/admin-api/mails', C);
  assert.equal(r.json.mails[1].status, 'done');
  assert.equal(r.json.mails[0].sent, 1);
  r = await req('/admin-api/system', C);
  assert.equal(typeof r.json.dbMs, 'number');
  assert.equal(r.json.smtp.ok, true);
  assert.ok(r.json.logins.length >= 1);

  r = await req(`/admin-api/users/${userId}/disable`, { ...C, method: 'POST', body: { disabled: true } });
  assert.equal((await req('/api/me', { token })).status, 401, 'askıya alınca oturum kapanır');
  r = await req('/api/auth/login', { method: 'POST', body: { email: 'ali@test.dev', password: 'sifre12345' } });
  assert.equal(r.status, 403);
  await req(`/admin-api/users/${userId}/disable`, { ...C, method: 'POST', body: { disabled: false } });

  r = await req('/admin-api/logout', { ...C, method: 'POST' });
  assert.equal((await req('/admin-api/stats', C)).status, 401);
});

test('profil: ad değiştirme ve sosyal hesaba e-posta+şifre ekleme', async () => {
  // admin testinde askıya alınca oturumlar kapandı: yeniden giriş
  token = (await req('/api/auth/login', { method: 'POST', body: { email: 'ali@test.dev', password: 'sifre12345' } })).json.token;
  let r = await req('/api/me', { method: 'PATCH', token, body: { name: '  Ali Veli  ' } });
  assert.equal(r.json.user.name, 'Ali Veli');

  const { rows } = await pool.query("INSERT INTO users (apple_sub) VALUES ('apple-123') RETURNING id");
  const t = await sessionFor(rows[0].id);
  r = await req('/api/me/credentials', { method: 'POST', token: t, body: { password: 'yeni-sifre-1' } });
  assert.equal(r.status, 400, 'e-posta yoksa istenir');
  r = await req('/api/me/credentials', { method: 'POST', token: t, body: { email: 'ali@test.dev', password: 'yeni-sifre-1' } });
  assert.equal(r.status, 409, 'başkasının e-postası alınamaz');
  r = await req('/api/me/credentials', { method: 'POST', token: t, body: { email: 'Apple.User@Test.dev', password: 'yeni-sifre-1' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.user.providers.password, true);
  assert.equal(r.json.user.providers.apple, true);
  r = await req('/api/auth/login', { method: 'POST', body: { email: 'apple.user@test.dev', password: 'yeni-sifre-1' } });
  assert.equal(r.status, 200, 'artık e-postayla da girer');
  await pool.query("DELETE FROM users WHERE apple_sub = 'apple-123'");

  r = await req('/api/me/credentials', { method: 'POST', token, body: { currentPassword: 'yanlis', password: 'baska-sifre-9' } });
  assert.equal(r.status, 401);
  r = await req('/api/me/credentials', { method: 'POST', token, body: { currentPassword: 'sifre12345', password: 'baska-sifre-9' } });
  assert.equal(r.status, 200);
  assert.equal((await req('/api/auth/login', { method: 'POST', body: { email: 'ali@test.dev', password: 'sifre12345' } })).status, 401);
  r = await req('/api/auth/login', { method: 'POST', body: { email: 'ali@test.dev', password: 'baska-sifre-9' } });
  assert.equal(r.status, 200);
  token = r.json.token;
  await req('/api/me/credentials', { method: 'POST', token, body: { currentPassword: 'baska-sifre-9', password: 'sifre12345' } });
});

test('belge fotoğrafı: ücretsiz sınırı ve sahiplik', async () => {
  const sharp = (await import('sharp')).default;
  const img = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#0F3D2E' } }).jpeg().toBuffer();
  await pool.query('UPDATE users SET plus_until = NULL WHERE id = $1', [userId]);
  const ids = [];
  for (let i = 0; i < 3; i++) {
    const r = await req('/api/files', { method: 'POST', token, raw: img });
    assert.equal(r.status, 200);
    ids.push(r.json.id);
  }
  let r = await req('/api/files', { method: 'POST', token, raw: img });
  assert.equal(r.status, 402, 'ücretsizde 4. fotoğraf reddedilir');
  r = await req(`/api/files/${ids[0]}`, { token });
  assert.equal(r.status, 200);
  assert.equal(r.bytes[0], 0xff, 'jpeg');
  const { rows } = await pool.query("INSERT INTO users (email) VALUES ('baska@test.dev') RETURNING id");
  const other = await sessionFor(rows[0].id);
  assert.equal((await req(`/api/files/${ids[0]}`, { token: other })).status, 404, 'başkası göremez');
  await pool.query('DELETE FROM users WHERE id = $1', [rows[0].id]);
  await req(`/api/files/${ids[2]}`, { method: 'DELETE', token });
  assert.equal((await req(`/api/files/${ids[2]}`, { token })).status, 404);
  assert.equal((await req('/api/files', { method: 'POST', token, raw: Buffer.from('bozuk') })).status, 400);
});

test('fiş okutma yalnızca Plus', async () => {
  const fs = await import('node:fs');
  const fis = fs.existsSync('/tmp/fis.jpg') ? fs.readFileSync('/tmp/fis.jpg') : null;
  let r = await req('/api/receipts/scan', { method: 'POST', token, raw: fis ?? Buffer.from('x') });
  assert.equal(r.status, 402);
  await pool.query("UPDATE users SET plus_until = now() + interval '30 days' WHERE id = $1", [userId]);
  if (!fis) return;
  r = await req('/api/receipts/scan', { method: 'POST', token, raw: fis });
  assert.equal(r.status, 200);
  assert.equal(r.json.amount, 1850);
  assert.equal(r.json.category, 'Yakıt');
});

test('kullanıcı hesabını siler', async () => {
  const fs2 = await import('node:fs');
  const r0 = await req('/api/auth/login', { method: 'POST', body: { email: 'ali@test.dev', password: 'sifre12345' } });
  const t = r0.json.token;
  assert.equal((await req('/api/me', { method: 'DELETE', token: t })).status, 200);
  assert.equal((await req('/api/me', { token: t })).status, 401);
  const { rows } = await pool.query('SELECT (SELECT count(*) FROM users)::int u, (SELECT count(*) FROM user_data)::int d, (SELECT count(*) FROM push_tokens)::int p, (SELECT count(*) FROM files)::int f');
  assert.deepEqual(rows[0], { u: 0, d: 0, p: 0, f: 0 });
  assert.equal(fs2.existsSync(`${process.env.FILES_DIR}/${userId}`), false, 'fotoğraflar diskten silinir');
});

test('sistem kayıtları: üye olayları, güvenlik ve filtre', async () => {
  const { newToken, tokenHash } = await import('../src/security.js');
  const t = newToken();
  await pool.query(`INSERT INTO admin_sessions (token_hash, expires_at) VALUES ($1, now() + interval '1 hour')`, [tokenHash(t)]);
  const C = { host: 'admin.test', headers: { 'x-requested-with': 'denli-admin', cookie: `dg_admin=${t}` } };
  const ip = { 'x-forwarded-for': '10.0.0.77', 'x-platform': 'ios' };
  let r = await req('/api/auth/register', { method: 'POST', body: { email: 'log@test.dev', password: 'sifre12345' }, headers: ip });
  assert.equal(r.status, 200);
  await req('/api/auth/login', { method: 'POST', body: { email: 'log@test.dev', password: 'yanlis-sifre' }, headers: ip });
  await req('/api/auth/login', { method: 'POST', body: { email: 'yok@test.dev', password: 'yanlis-sifre' }, headers: ip });
  await req('/api/auth/forgot', { method: 'POST', body: { email: 'log@test.dev' }, headers: ip });
  await req('/api/webhooks/revenuecat', { method: 'POST', body: { event: { type: 'RENEWAL' } } });
  await new Promise((res) => setTimeout(res, 100));

  r = await req('/admin-api/log?q=10.0.0.77', C);
  const actions = r.json.log.map((l) => l.action);
  for (const a of ['register', 'user-login-fail', 'reset']) assert.ok(actions.includes(a), `${a} kaydı var`);
  assert.ok(r.json.log.some((l) => l.detail.includes('· ios')), 'platform kaydedilir');
  assert.ok(r.json.log.some((l) => l.detail.includes('Kayıtsız e-posta')));

  r = await req('/admin-api/log?type=security', C);
  assert.ok(r.json.log.every((l) => ['security', 'user-login-fail', 'code-fail', 'login-fail', 'login', 'disable', 'logout'].includes(l.action)));
  assert.ok(r.json.log.some((l) => l.detail.includes('Yetkisiz abonelik webhook')));
  assert.ok(r.json.counts.security >= 2);

  r = await req('/admin-api/log?q=%25', C);
  assert.equal(r.status, 200, 'joker karakter güvenli');
  assert.equal(r.json.log.length, 0);

  // Aynı hesaba 10'dan fazla deneme kilitlenir
  for (let i = 0; i < 10; i++) await req('/api/auth/login', { method: 'POST', body: { email: 'kilit@test.dev', password: 'x' }, headers: { 'x-forwarded-for': `10.1.0.${i}` } });
  r = await req('/api/auth/login', { method: 'POST', body: { email: 'kilit@test.dev', password: 'x' }, headers: { 'x-forwarded-for': '10.1.0.99' } });
  assert.equal(r.status, 429);
});
