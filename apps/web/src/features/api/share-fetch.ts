import type { ApiFetch } from './client';

// The share page reads one thread through the share host: the thread routes the client builds
// (/api/threads/<id>/posts…) go to /s/<token>/api/posts…, and nothing else leaves the page.

/** Only resolves relative inputs; it never shows in what is sent. */
const BASE = 'http://share.invalid';

const THREAD_READ = /^\/api\/threads\/[0-9A-Za-z]+\/posts((?:\/\d+(?:\/chunk)?)?)$/;

const notFound = (): Response => Response.json({ error: 'NOT_FOUND' }, { status: 404 });

const textOf = (input: RequestInfo | URL): string => (input instanceof Request ? input.url : String(input));

const methodOf = (input: RequestInfo | URL, init: RequestInit | undefined): string => (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();

/** The share host's path for a thread read, or undefined for anything else. */
const sharePath = (token: string, url: URL): string | undefined => {
  const match = THREAD_READ.exec(url.pathname);
  if (match === null) return undefined;
  return `/s/${encodeURIComponent(token)}/api/posts${match[1] ?? ''}${url.search}`;
};

/** The input in the form it came: a Request, a URL, an absolute string, or a path. */
const rewritten = (input: RequestInfo | URL, url: URL, path: string): RequestInfo | URL => {
  const target = new URL(path, url);
  if (input instanceof Request) return new Request(target, input);
  if (input instanceof URL) return target;
  return URL.canParse(input) ? target.href : path;
};

export const createShareApiFetch =
  (token: string, fetch: ApiFetch): ApiFetch =>
  async (input, init) => {
    if (methodOf(input, init) !== 'GET') return notFound();
    const url = new URL(textOf(input), BASE);
    const path = sharePath(token, url);
    if (path === undefined) return notFound();
    return fetch(rewritten(input, url, path), init);
  };
