import { describe, expect, it, vi } from 'vitest';
import { THREAD_ID } from '../../server/domain.fixture';
import { type ApiFetch, createApiClient, getPost, readChunk, readPosts } from './client';
import { createShareApiFetch } from './share-fetch';
import type { PostNo } from '@bot-2ch/domain/model';

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE';

const sentText = (input: RequestInfo | URL | undefined): string => (input instanceof Request ? input.url : String(input instanceof URL ? input.href : input));

const setup = () => {
  const inner = vi.fn<ApiFetch>(async () => new Response('{}', { headers: { 'content-type': 'application/json' } }));
  return { inner, fetch: createShareApiFetch(TOKEN, inner) };
};

describe('createShareApiFetch: the thread reads go to the share host', () => {
  it.each([
    ['/api/threads/01JFZ8Y3X5K7M9N0P1Q2R3S4TA/posts', `/s/${TOKEN}/api/posts`],
    ['/api/threads/01JFZ8Y3X5K7M9N0P1Q2R3S4TA/posts?limit=50&max_chars=20000', `/s/${TOKEN}/api/posts?limit=50&max_chars=20000`],
    ['/api/threads/x/posts?after=3&until=9', `/s/${TOKEN}/api/posts?after=3&until=9`],
    ['/api/threads/x/posts/12', `/s/${TOKEN}/api/posts/12`],
    ['/api/threads/x/posts/12/chunk?offset=0&length=100', `/s/${TOKEN}/api/posts/12/chunk?offset=0&length=100`],
  ])('%s → %s', async (input, expected) => {
    const { inner, fetch } = setup();
    await fetch(input);
    expect(inner.mock.calls.map(([sent]) => sentText(sent))).toEqual([expected]);
  });

  it('keeps an absolute string absolute, a URL a URL and a Request a Request, with the init', async () => {
    const { inner, fetch } = setup();
    const init = { headers: { accept: 'application/json' } };
    await fetch('https://share.example/api/threads/x/posts?limit=1', init);
    await fetch(new URL('https://share.example/api/threads/x/posts/2'));
    await fetch(new Request('https://share.example/api/threads/x/posts/2/chunk', { headers: { accept: 'text/plain' } }));
    const [first, second, third] = inner.mock.calls;
    expect([first?.[0], first?.[1]]).toEqual([`https://share.example/s/${TOKEN}/api/posts?limit=1`, init]);
    expect(second?.[0]).toBeInstanceOf(URL);
    expect(sentText(second?.[0])).toBe(`https://share.example/s/${TOKEN}/api/posts/2`);
    const request = third?.[0];
    expect(request).toBeInstanceOf(Request);
    expect(request instanceof Request ? [request.url, request.headers.get('accept')] : undefined).toEqual([`https://share.example/s/${TOKEN}/api/posts/2/chunk`, 'text/plain']);
  });

  it('rewrites what the typed client asks for', async () => {
    const { inner, fetch } = setup();
    const client = createApiClient(fetch);
    await readPosts(client, THREAD_ID, { kind: 'after', after: 3 as PostNo }, 100).catch(() => undefined);
    await getPost(client, THREAD_ID, 4 as PostNo).catch(() => undefined);
    await readChunk(client, THREAD_ID, 4 as PostNo, 0, 10).catch(() => undefined);
    expect(inner.mock.calls.map(([sent]) => sentText(sent))).toEqual([
      `/s/${TOKEN}/api/posts?limit=50&max_chars=100&after=3`,
      `/s/${TOKEN}/api/posts/4`,
      `/s/${TOKEN}/api/posts/4/chunk?offset=0&length=10`,
    ]);
  });
});

describe('createShareApiFetch: everything else is a 404 that never leaves the page', () => {
  it.each([
    '/',
    '/api/boards',
    '/api/viewer',
    '/api/search?q=x',
    '/api/threads/x',
    '/api/threads/x/share',
    '/api/threads/x/digest',
    '/api/threads/x/digest/1',
    '/api/threads/x/postsX',
    '/api/threads/x/posts/1/extra',
    '/api/threads/x/posts/abc',
    '/api/threads/x/posts/1/chunkX',
    '/api/threads//posts',
    '/api/threads/a%2Fb/posts',
    '/api/threads/x/posts/../../../boards',
    '/x/api/threads/x/posts',
    '/api/web-push/key',
    '/files/01JFZ8Y3X5K7M9N0P1Q2R3S4TA',
    '/mcp',
    '/ws/threads/x',
  ])('%s', async (input) => {
    const { inner, fetch } = setup();
    const response = await fetch(input);
    expect([response.status, await response.json()]).toEqual([404, { error: 'NOT_FOUND' }]);
    expect(inner).not.toHaveBeenCalled();
  });

  it.each(['POST', 'DELETE', 'PUT'])('a %s of a thread read', async (method) => {
    const { inner, fetch } = setup();
    const fromInit = await fetch('/api/threads/x/posts', { method });
    const fromRequest = await fetch(new Request('https://share.example/api/threads/x/posts', { method }));
    expect([fromInit.status, fromRequest.status]).toEqual([404, 404]);
    expect(inner).not.toHaveBeenCalled();
  });
});
