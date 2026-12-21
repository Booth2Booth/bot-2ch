import { createMiddleware } from 'hono/factory';
import type { HonoEnv } from '../services/types';

// Every share-host answer (page, JSON, file, 404, 429, 500) stays out of search engines and sends no Referer
// (docs/superpowers/plans/2026-12-21-public-share.md). Nothing is cached unless the route said so.

/** After next(): c.header copies a finalized response first, so the renderer's immutable headers are safe. */
export const shareHeaders = createMiddleware<HonoEnv>(async (c, next) => {
  await next();
  c.header('X-Robots-Tag', 'noindex, nofollow');
  c.header('Referrer-Policy', 'no-referrer');
  if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
});
