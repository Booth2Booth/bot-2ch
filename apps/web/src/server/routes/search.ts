import { Hono } from 'hono';
import { errorBody, errorHeaders } from '../http-error';
import { searchLimit } from '../middleware/search-limit';
import { getUpdatesQuery, searchQuery } from '@bot-2ch/domain/read-params';
import { parseInstant } from '@bot-2ch/domain/ui-spec/instant';
import { toSearchInput } from '../services/search/input';
import type { HonoEnv } from '../services/types';
import { validate } from './validate';

export const searchRoutes = new Hono<HonoEnv>().get('/', searchLimit, validate('query', searchQuery), async (c) => {
  const { q: query, ...rest } = c.req.valid('query');
  return c.var.services.search.search(toSearchInput({ query, ...rest })).match(
    (page) => c.json(page, 200),
    (error) => c.json(errorBody(error), error.statusCode, errorHeaders(error)),
  );
});

export const updatesRoutes = new Hono<HonoEnv>().get('/', validate('query', getUpdatesQuery), async (c) => {
  const { since_time: sinceTime, exclude_board: excludeBoards, ...rest } = c.req.valid('query');
  const input = {
    ...rest,
    ...(sinceTime === undefined ? {} : { sinceTime: parseInstant(sinceTime) }),
    ...(excludeBoards === undefined ? {} : { excludeBoards }),
  };
  return c.var.services.thread.updates(input).match(
    (updates) => c.json(updates, 200),
    (error) => c.json(errorBody(error), error.statusCode, errorHeaders(error)),
  );
});
