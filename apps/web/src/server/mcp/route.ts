import { ForbiddenError } from '@bot-2ch/domain/errors';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { errorBody } from '../http-error';
import { mcpBodyLimitBytes, readLimits } from '../limits';
import { logText } from '../middleware/log-text';
import { allowRead } from '../middleware/read-limit';
import { allowSearch } from '../middleware/search-limit';
import type { HonoEnv } from '../services/types';
import { buildMcpServer } from './server';

/**
 * A page of another site. Only browsers send Sec-Fetch-Site and no script can set it; Origin is not compared, since a
 * portal or a desktop client may send its own. The SDK refuses the bodies a page can send without a preflight (415).
 */
const isFromAnotherSite = (request: Request): boolean => ['cross-site', 'same-site'].includes(request.headers.get('sec-fetch-site') ?? '');

/** The SDK quotes the request in some messages (e.g. an unsupported protocol version). */
const MAX_ERROR_CHARS = 200;

/** `/mcp` on plain Hono (not createMcpHonoApp, whose Host check rejects the deployed host). Stateless, per request. */
export const mcpRoutes = new Hono<HonoEnv>()
  .use(async (c, next) => {
    if (!isFromAnotherSite(c.req.raw)) return next();
    const error = new ForbiddenError('cross-site MCP request');
    return c.json(errorBody(error), error.statusCode);
  })
  .use(async (c, next) => bodyLimit({ maxSize: mcpBodyLimitBytes(readLimits(c.env)), onError: (limited) => limited.json({ error: 'BODY_TOO_LARGE' }, 413) })(c, next))
  .all('/', async (c) => {
    const { principal, services } = c.var;
    // undefined: mounted on an app without accessAuth.
    if (principal == null) return c.json({ error: 'UNAUTHORIZED' }, 401);
    const handler = createMcpHandler(
      () =>
        buildMcpServer({
          services,
          principal,
          waitUntil: (promise) => c.executionCtx.waitUntil(promise),
          allowSearch: async () => allowSearch(c.env, principal),
          allowRead: async () => allowRead(c.env, principal),
        }),
      {
        legacy: 'stateless',
        maxRequestBodySize: mcpBodyLimitBytes(readLimits(c.env)),
        onerror: (error) => console.error('[mcp]', logText(error.message, MAX_ERROR_CHARS)),
      },
    );
    return handler.fetch(c.req.raw);
  });
