import { isNotFound } from '@tanstack/react-router';
import { describe, expect, it, vi } from 'vitest';
import { THREAD_ID, thread, visiblePost } from '../../server/domain.fixture';
import type { ApiFetch } from '../../features/api/client';
import { ogMeta } from '../../features/share/og-meta';

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE';
const head = { thread, posts: [visiblePost], nextAfterNo: null, nextBeforeNo: null };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const urlText = (input: RequestInfo | URL | undefined): string => (input instanceof Request ? input.url : String(input instanceof URL ? input.href : input));

const apiFetch = vi.fn<ApiFetch>(async () => json(head));

vi.mock('@tanstack/react-start', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-start')>()),
  getGlobalStartContext: () => ({ apiFetch }),
}));

vi.mock('@tanstack/react-start/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-start/server')>()),
  getRequestUrl: () => new URL(`https://share.example.test/s/${TOKEN}`),
}));

const { Route } = await import('./$token');

type Loader = (match: { context: unknown; params: unknown }) => Promise<unknown>;
const loader = Route.options.loader as unknown as Loader;
const metaOf = async (loaderData: unknown): Promise<readonly unknown[]> => {
  const head = Route.options.head as unknown as (match: { loaderData: unknown; params: unknown }) => Promise<{ meta: readonly unknown[] }>;
  return (await head({ loaderData, params: { token: TOKEN } })).meta;
};
const parse = (token: string): unknown => (Route.options.params as unknown as { parse: (raw: Record<string, string>) => unknown }).parse({ token });
const caught = async (run: () => unknown): Promise<unknown> => {
  try {
    await run();
    return undefined;
  } catch (error) {
    return error;
  }
};

describe('/s/$token', () => {
  it('is a bare page', () => {
    expect(Route.options.staticData).toEqual({ bare: true });
  });

  it('never reloads its loader once the page is up', () => {
    expect(Route.options.staleTime).toBe(Number.POSITIVE_INFINITY);
  });

  it('takes a 43-character base64url token and nothing else (a 404)', async () => {
    expect(parse(TOKEN)).toEqual({ token: TOKEN });
    for (const bad of [TOKEN.slice(1), `${TOKEN}A`, `${TOKEN.slice(1)}=`, `${TOKEN.slice(1)}/`]) expect(isNotFound(await caught(() => parse(bad)))).toBe(true);
  });

  it('reads the head page through the share host with the page fetch, and names the thread', async () => {
    apiFetch.mockClear();
    expect(await loader({ context: {}, params: { token: TOKEN } })).toEqual({ threadID: THREAD_ID, title: thread.title, head, origin: 'https://share.example.test' });
    expect(apiFetch.mock.calls.map(([input]) => urlText(input))).toEqual([`/s/${TOKEN}/api/posts?limit=50&max_chars=20000`]);
  });

  it('turns the share host 404 into the not-found page', async () => {
    apiFetch.mockImplementationOnce(async () => json({ error: 'NOT_FOUND' }, 404));
    expect(isNotFound(await caught(async () => loader({ context: {}, params: { token: TOKEN } })))).toBe(true);
  });

  it('titles the page and keeps it out of search engines', async () => {
    const meta = await metaOf({ title: thread.title, origin: 'https://share.example.test' });

    expect(meta.slice(0, 2)).toEqual([{ title: `${thread.title} | bot-2ch` }, { name: 'robots', content: 'noindex,nofollow' }]);
  });

  it('describes a loaded page for link previews, and a not-found page not at all', async () => {
    const origin = 'https://share.example.test';

    expect((await metaOf({ title: thread.title, origin })).slice(2)).toEqual(ogMeta({ origin, token: TOKEN, title: thread.title }));
    expect(await metaOf(undefined)).toEqual([{ title: 'bot-2ch' }, { name: 'robots', content: 'noindex,nofollow' }]);
  });
});
