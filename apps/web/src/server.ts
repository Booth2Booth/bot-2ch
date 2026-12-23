import handler from '@tanstack/react-start/server-entry';
import type { ApiFetch } from './features/api/client';
import { createInProcessApiFetch } from './features/api/server-fetch';
import { createApp, defaultAppDeps } from './server/app';
import { createHostDispatch } from './server/dispatch-host';
import { withPagePolicy } from './server/middleware/page-policy';
import { createRateLimit } from './server/repositories/rate-limit';
import { runScheduled } from './server/scheduled';
import { makeRealtimeService } from './server/services/realtime';
import { createShareApp } from './server/share-app';
import type { MakeServices } from './server/services/types';
import { makeWriteServices } from './server/write-services';

export { RoomDO } from './realtime/room';

// Built per request: env and ctx arrive with each request on Workers (design spec §3.2).
const makeServices: MakeServices = (env, ctx) => {
  const realtime = makeRealtimeService({ room: env.ROOM, waitUntil: (promise) => ctx.waitUntil(promise), environment: env.ENVIRONMENT, allowConnection: createRateLimit(env.WS_RATE_LIMITER) });
  return { ...makeWriteServices(env, ctx, realtime), realtime };
};

// SSR loaders reach the API in process (a Worker cannot fetch its own route); see features/api/server-fetch.ts.
const renderPage = withPagePolicy(async (request, dispatchAPI, nonce) => handler.fetch(request, { context: { apiFetch: createInProcessApiFetch(request, dispatchAPI), nonce } }));

// Once per isolate: the Access JWKS cache lives as long as the isolate.
const appDeps = defaultAppDeps(renderPage);
const app = createApp(makeServices, appDeps);
// The public share host (SHARE_HOST): no Access, one shared thread per link.
const shareApp = createShareApp(makeServices, { print: appDeps.print, renderPage });

export default {
  fetch: createHostDispatch({ app, shareApp }),
  scheduled: async (controller, env, ctx) => {
    ctx.waitUntil(runScheduled(makeServices(env, ctx), controller.scheduledTime));
  },
} satisfies ExportedHandler<Env>;

declare module '@tanstack/react-start' {
  interface Register {
    server: { requestContext: { readonly apiFetch: ApiFetch; readonly nonce: string } };
  }
}
