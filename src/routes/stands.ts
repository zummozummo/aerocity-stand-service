import { Hono } from 'hono';
import { db } from '../db/client';
import { stands } from '../db/schema';
import type { AppEnv } from '../app';

export const standsRoutes = new Hono<AppEnv>();

standsRoutes.get('/', async (c) => {
  const rows = await db.select().from(stands);
  return c.json({ stands: rows });
});
