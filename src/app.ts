import { Hono } from 'hono';
import { randomUUID } from 'node:crypto';
import { flightsRoutes } from './routes/flights';
import { standsRoutes } from './routes/stands';
import { log } from './lib/log';

export type AppEnv = { Variables: { requestId: string } };

export function createApp() {
  const app = new Hono<AppEnv>();

  app.use('*', async (c, next) => {
    const requestId = randomUUID().slice(0, 4);
    c.set('requestId', requestId);
    const client = c.req.header('x-client') ?? 'unknown';
    if (c.req.path !== '/health') log(requestId, `${c.req.method} ${c.req.path} client=${client}`);
    await next();
    if (c.req.path !== '/health') log(requestId, `-> ${c.res.status}`);
  });

  app.get('/health', (c) => c.json({ ok: true }));
  app.route('/flights', flightsRoutes);
  app.route('/stands', standsRoutes);
  return app;
}
