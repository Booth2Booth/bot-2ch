import { Hono } from 'hono';
import { errorBody, errorHeaders } from '../http-error';
import type { HonoEnv } from '../services/types';

/** The published threads (docs/superpowers/plans/2026-12-23-shared-threads-list.md), for readers inside Access only. */
export const sharesRoutes = new Hono<HonoEnv>().get('/', async (c) => {
  c.header('Cache-Control', 'private, no-store');
  return c.var.services.share.list().match(
    (threads) => c.json(threads, 200),
    (error) => c.json(errorBody(error), error.statusCode, errorHeaders(error)),
  );
});
