// Sunucu girişi: /api (uygulama) her alan adında; admin panel yalnızca ADMIN_HOST'ta.
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';

import { admin } from './admin.js';
import { api, webhooks } from './api.js';
import { audit, migrate, q } from './db.js';
import { rateLimit } from './security.js';

const ADMIN_HOST = process.env.ADMIN_HOST ?? '';
const isAdminHost = (c) => !ADMIN_HOST || (c.req.header('host') ?? '').split(':')[0] === ADMIN_HOST;

export const app = new Hono();

app.onError((err, c) => {
  console.error(err);
  // Aynı uçtan hata seli kayıtları doldurmasın: 10 dakikada en fazla 5 kayıt.
  if (rateLimit(`errlog:${c.req.path}`, 5, 10 * 60_000))
    audit('error', `${c.req.method} ${c.req.path.slice(0, 80)}: ${String(err?.message ?? err).slice(0, 160)}`);
  return c.json({ error: 'Sunucu hatası. Biraz sonra tekrar dene.' }, 500);
});

app.use('/api/*', secureHeaders());
app.route('/api/webhooks', webhooks);
app.route('/api', api);

const adminSite = new Hono();
adminSite.use(
  '*',
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'"],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      frameAncestors: ["'none'"],
      formAction: ["'self'"],
    },
    xRobotsTag: 'noindex, nofollow',
  }),
);
adminSite.route('/admin-api', admin);
adminSite.use('/*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-cache');
});
adminSite.use('/*', serveStatic({ root: new URL('../admin', import.meta.url).pathname }));

app.use('*', async (c, next) => (isAdminHost(c) ? adminSite.fetch(c.req.raw, c.env) : next()));
app.notFound((c) => c.json({ error: 'Bulunamadı' }, 404));

if (process.argv[1] === new URL(import.meta.url).pathname) {
  await migrate();
  const port = Number(process.env.PORT ?? 3000);
  serve({ fetch: app.fetch, port }, () => console.log(`Denli Garage API :${port}`));
  audit('system', `Sunucu başlatıldı · Node ${process.version}`);
  // Kayıtlar 1 yıl saklanır; süresi geçen oturumlar ve kodlar temizlenir.
  const cleanup = () =>
    Promise.all([
      q(`DELETE FROM admin_log WHERE created_at < now() - interval '365 days'`),
      q(`DELETE FROM sessions WHERE last_used_at < now() - interval '90 days'`),
      q(`DELETE FROM admin_sessions WHERE expires_at < now()`),
      q(`DELETE FROM email_codes WHERE expires_at < now() - interval '1 day'`),
    ]).catch((e) => console.error('temizlik', e.message));
  cleanup();
  setInterval(cleanup, 6 * 60 * 60_000).unref();
  process.on('unhandledRejection', (e) => {
    console.error(e);
    audit('error', `Yakalanmamış hata: ${String(e?.message ?? e).slice(0, 200)}`);
  });
}
