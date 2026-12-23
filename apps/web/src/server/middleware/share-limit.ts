import { RateLimitedError } from '@bot-2ch/domain/errors';
import { createMiddleware } from 'hono/factory';
import { errorBody, errorHeaders } from '../http-error';
import { createRateLimit } from '../repositories/rate-limit';
import type { HonoEnv } from '../services/types';
import { networkOf } from './client-network';

// The share host has no Access principal, so SHARE_RATE_LIMITER is keyed by the client's network (CF-Connecting-IP).
// Every request counts, unknown paths included. A missing or failing limiter lets it through (logged), like search.

/** The binding's period: a refused client may try again after it. */
export const SHARE_RETRY_AFTER_MS = 60_000;

export const shareLimitKey = (ip: string | undefined): string => `share:${ip === undefined || ip === '' ? 'unknown' : networkOf(ip)}`;

const allowShare = async (env: Env, ip: string | undefined): Promise<boolean> =>
  createRateLimit(env.SHARE_RATE_LIMITER)(shareLimitKey(ip)).match(
    (allowed) => allowed,
    (error) => {
      console.error('[share] rate limit unavailable', error);
      return true;
    },
  );

export const shareLimit = createMiddleware<HonoEnv>(async (c, next) => {
  if (await allowShare(c.env, c.req.header('cf-connecting-ip'))) return next();
  const refused = new RateLimitedError(SHARE_RETRY_AFTER_MS);
  return c.json(errorBody(refused), refused.statusCode, errorHeaders(refused));
});
