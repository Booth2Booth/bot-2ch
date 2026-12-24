import { topicIDSchema } from '@bot-2ch/domain/thread-topic';
import type { Topic } from '@bot-2ch/domain/thread-topic';
import { Hono } from 'hono';
import { z } from 'zod';
import { errorBody, errorHeaders } from '../http-error';
import { requireSameOriginJSON } from '../middleware/csrf';
import type { HonoEnv } from '../services/types';
import { validate } from './validate';

// The current topics (docs/superpowers/specs/2026-12-24-current-topic-design.md). Setting one is POST /api/threads/:id/topic.

const idParam = z.object({ id: z.coerce.number().pipe(topicIDSchema) });
/** DELETE takes no fields; the JSON body is what makes it a preflighted, same-origin request. */
const emptyBody = z.object({}).strict();

/** Picked field by field: who set or ended a topic reaches no reader. */
export const toTopicBody = ({ id, threadID, board, title, ask, startedAt, endsAt, postCount }: Topic): Topic => ({ id, threadID, board, title, ask, startedAt, endsAt, postCount });

export const topicRoutes = new Hono<HonoEnv>()
  .get('/', async (c) => {
    c.header('Cache-Control', 'private, no-store');
    return c.var.services.topic.list().match(
      ({ now, topics }) => c.json({ now, topics: topics.map(toTopicBody) }, 200),
      (error) => c.json(errorBody(error), error.statusCode, errorHeaders(error)),
    );
  })
  // Admins only, by the guard inside the service (the same one as MCP end_topic).
  .delete('/:id', requireSameOriginJSON, validate('param', idParam), validate('json', emptyBody), async (c) => {
    const { principal } = c.var;
    if (principal == null) return c.json({ error: 'UNAUTHORIZED' } as const, 401);
    const topicID = c.req.valid('param').id;
    return c.var.services.topic.end(principal, topicID).match(
      () => c.json({ ended: { topicID } }, 200),
      (error) => c.json(errorBody(error), error.statusCode, errorHeaders(error)),
    );
  });
