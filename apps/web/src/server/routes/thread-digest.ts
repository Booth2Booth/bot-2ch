import { threadIDSchema } from '@bot-2ch/domain/schemas';
import { Hono } from 'hono';
import { z } from 'zod';
import { errorBody, errorHeaders } from '../http-error';
import type { HonoEnv } from '../services/types';
import { validate } from './validate';

// Reads for the thread page on the main host. The share host has no such route: only the posts were agreed to be public.

const idParam = z.object({ id: threadIDSchema });
const versionParam = z.object({ id: threadIDSchema, version: z.coerce.number().int().min(1) });

export const threadDigestRoutes = new Hono<HonoEnv>()
  .get('/:id/digest', validate('param', idParam), async (c) => {
    const threadID = c.req.valid('param').id;
    return c.var.services.threadDigest.statusOf([threadID]).match(
      (digests) => c.json({ digest: digests.get(threadID) ?? null }, 200),
      (error) => c.json(errorBody(error), error.statusCode, errorHeaders(error)),
    );
  })
  .get('/:id/digest/:version', validate('param', versionParam), async (c) =>
    c.var.services.threadDigest.read(c.req.valid('param').id, c.req.valid('param').version).match(
      ({ digest }) => c.json({ digest }, 200),
      (error) => c.json(errorBody(error), error.statusCode, errorHeaders(error)),
    ),
  );
