// Sunucu girişi: /api (uygulama) her alan adında; admin panel yalnızca ADMIN_HOST'ta.
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';

import { admin } from './admin.js';
import { api, webhooks } from './api.js';
import { migrate } from './db.js';

const ADMIN_HOST = process.env.ADMIN_HOST ?? '';
const isAdminHost = (c) => !ADMIN_HOST || (c.req.header('host') ?? '').split(':')[0] === ADMIN_HOST;

export const app = new Hono();

app.onError((err, c) => {
  console.error(err);
  return c.json({ error: 'Sunucu hatası. Biraz sonra tekrar dene.' }, 500);
});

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
}
