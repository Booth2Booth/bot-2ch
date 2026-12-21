import { isShareHost } from './share-host';
import { shareHostOf } from './services/share/index';

// The Worker serves two hosts: the board behind Access, and the public share host (SHARE_HOST) with one thread per link.

type Fetcher = { readonly fetch: (request: Request, env: Env, ctx: ExecutionContext) => Response | Promise<Response> };

export type HostApps = { readonly app: Fetcher; readonly shareApp: Fetcher };

export const createHostDispatch =
  ({ app, shareApp }: HostApps) =>
  async (request: Request, env: Env, ctx: ExecutionContext): Promise<Response> =>
    isShareHost(request.url, shareHostOf(env)) ? shareApp.fetch(request, env, ctx) : app.fetch(request, env, ctx);
