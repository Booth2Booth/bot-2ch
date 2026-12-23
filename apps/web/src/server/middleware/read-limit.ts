import { RateLimitedError } from '@bot-2ch/domain/errors';
import type { Principal } from '@bot-2ch/domain/model';
import { rateLimitSubject } from '@bot-2ch/domain/rate-limit-key';
import { createMiddleware } from 'hono/factory';
import { errorBody, errorHeaders } from '../http-error';
import { createRateLimit } from '../repositories/rate-limit';
import type { HonoEnv } from '../services/types';

// Every read (REST under /api and /files, page loaders included, and every read-only MCP tool) spends one unit of the
// principal's READ_RATE_LIMITER bucket. A search spends its own bucket as well. A missing or failing limiter lets the
// read through (logged), like SEARCH_RATE_LIMITER.

/** The binding's period: a refused client may try again after it. */
export const READ_RETRY_AFTER_MS = 60_000;

/** The shared buckets of rateLimitKey's other scopes. */
const SHARED_BUCKETS = { development: 'dev', unverified: 'unverified' } as const;

const readKey = (principal: Principal | undefined, environment: string): string => {
  const subject = rateLimitSubject(principal, environment);
  return `read:${subject.kind === 'verified' ? subject.principal : SHARED_BUCKETS[subject.kind]}`;
};

/** Spends one read from the principal's bucket: `false` once it is over the limit. */
export const allowRead = async (env: Env, principal: Principal | undefined): Promise<boolean> =>
  createRateLimit(env.READ_RATE_LIMITER)(readKey(principal, env.ENVIRONMENT)).match(
    (ok) => ok,
    (error) => {
      console.error('[read] rate limit unavailable', error);
      return true;
    },
  );

const isRead = (method: string): boolean => method === 'GET' || method === 'HEAD';

/** Runs after accessAuth and before validation, so a malformed read counts too. Writes have their own limit. */
export const readLimit = createMiddleware<HonoEnv>(async (c, next) => {
  if (!isRead(c.req.method) || (await allowRead(c.env, c.var.principal ?? undefined))) return next();
  const refused = new RateLimitedError(READ_RETRY_AFTER_MS);
  return c.json(errorBody(refused), refused.statusCode, errorHeaders(refused));
});
