import { maskSharePath } from '@bot-2ch/domain/share-token';
import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import type { DispatchAPI, RenderPage } from './app';
import { requestLog } from './middleware/request-log';
import { shareHeaders } from './middleware/share-headers';
import { shareLimit } from './middleware/share-limit';
import { SHARE_NOT_FOUND, shareAPIRoutes, shareFileRoutes, shareImageRoutes } from './routes/share';
import type { HonoEnv, MakeServices } from './services/types';

// The share host (docs/superpowers/plans/2026-12-21-public-share.md): no Access, no principal, GET only, and nothing
// but one thread's page, reads, files and link preview image. Every other path is a JSON 404 that never reaches a service or the renderer.

export type ShareAppDeps = {
  readonly print: (line: string) => void;
  readonly renderPage: RenderPage;
};

const notFound = (c: Context<HonoEnv>) => c.json(SHARE_NOT_FOUND, 404);

const onError = (error: Error, c: Context<HonoEnv>) => {
  console.error('[share] unhandled error', error);
  return c.json({ error: 'INTERNAL' } as const, 500);
};

/** The same per-request DI as createApp; the share host has no viewer. */
const withServices = (makeServices: MakeServices) =>
  createMiddleware<HonoEnv>(async (c, next) => {
    // Hono types its own ExecutionContext; on Workers it is the runtime's ctx.
    c.set('services', makeServices(c.env, c.executionCtx as ExecutionContext));
    c.set('principal', null);
    await next();
  });

const isReadMethod = (method: string): boolean => method === 'GET' || method === 'HEAD';

/** SSR of `/s/<token>` may read `/s/<token>/api/*` and nothing else: not another token, not a page, not a file. */
const isTokenAPI = (request: Request, token: string): boolean => isReadMethod(request.method) && new URL(request.url).pathname.startsWith(`/s/${token}/api/`);

export const createShareApp = (makeServices: MakeServices, deps: ShareAppDeps) => {
  // In-process reads skip the log and the limit: the page request already spent the visitor's bucket.
  const reads = new Hono<HonoEnv>().use(withServices(makeServices)).route('/', shareAPIRoutes).notFound(notFound).onError(onError);

  const dispatchAPIOf =
    (c: Context<HonoEnv>, token: string): DispatchAPI =>
    async (request) =>
      isTokenAPI(request, token) ? reads.fetch(request, c.env, c.executionCtx as ExecutionContext) : Response.json(SHARE_NOT_FOUND, { status: 404 });

  return (
    new Hono<HonoEnv>()
      .use(requestLog(deps.print, { maskPath: maskSharePath }))
      // Before the limit and the services, so a 429 or a throwing makeServices still carries them.
      .use(shareHeaders)
      .use(shareLimit)
      .use(withServices(makeServices))
      .route('/', shareAPIRoutes)
      .route('/', shareFileRoutes)
      .route('/', shareImageRoutes)
      .get('/s/:token', async (c) => deps.renderPage(c.req.raw, dispatchAPIOf(c, c.req.param('token'))))
      .notFound(notFound)
      .onError(onError)
  );
};
