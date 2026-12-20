import { pushSubscriptionSchema } from '@bot-2ch/domain/push/subscription';
import { Hono } from 'hono';
import { z } from 'zod';
import { errorBody, errorHeaders } from '../http-error';
import { requireSameOriginJSON } from '../middleware/csrf';
import type { HonoEnv } from '../services/types';
import { validate } from './validate';

// The browser's own notification setting (docs/superpowers/specs/2026-12-20-pwa-webpush-design.md §8, §9).
// Like the admin board delete, these are writes from the page: same-origin JSON, the verified principal only.

const unsubscribeBody = z.object({ endpoint: z.string().min(1).max(1024) });

export const webPushRoutes = new Hono<HonoEnv>()
  .get('/key', (c) => {
    c.header('Cache-Control', 'private, no-store');
    return c.var.services.webPush.publicKey().match(
      (publicKey) => c.json({ publicKey }, 200),
      (error) => c.json(errorBody(error), error.statusCode, errorHeaders(error)),
    );
  })
  .post('/subscriptions', requireSameOriginJSON, validate('json', pushSubscriptionSchema), async (c) => {
    const { principal } = c.var;
    if (principal == null) return c.json({ error: 'UNAUTHORIZED' } as const, 401);
    return c.var.services.webPush.subscribe(principal, c.req.valid('json')).match(
      () => c.body(null, 204),
      (error) => c.json(errorBody(error), error.statusCode, errorHeaders(error)),
    );
  })
  .delete('/subscriptions', requireSameOriginJSON, validate('json', unsubscribeBody), async (c) => {
    const { principal } = c.var;
    if (principal == null) return c.json({ error: 'UNAUTHORIZED' } as const, 401);
    return c.var.services.webPush.unsubscribe(principal, c.req.valid('json').endpoint).match(
      () => c.body(null, 204),
      (error) => c.json(errorBody(error), error.statusCode, errorHeaders(error)),
    );
  });
