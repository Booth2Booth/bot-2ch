import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import { requestLog } from './request-log';

const setup = () => {
  const print = vi.fn<(line: string) => void>();
  const app = new Hono()
    .use(requestLog(print, { summarizeMCP: true }))
    .post('/mcp', async (c) => c.json({ echoed: await c.req.json<unknown>() }, 200))
    .get('/api/boards', (c) => c.json({ items: [] }, 200));
  return { app, print };
};

const postMCP = (app: ReturnType<typeof setup>['app'], body: string, headers: Record<string, string> = {}) =>
  app.request('/mcp', { method: 'POST', body, headers: { 'content-type': 'application/json', 'content-length': String(new TextEncoder().encode(body).length), ...headers } });

const callPost = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'post', arguments: { author: '名無し#とても秘密', body: 'hi' } } });

describe('requestLog', () => {
  it('logs the tool and the masked author, never the secret or the body', async () => {
    const { app, print } = setup();

    const res = await postMCP(app, callPost);

    expect(res.status).toBe(200);
    expect(print).toHaveBeenCalledOnce();
    expect(print.mock.calls[0]?.[0]).toMatch(/^POST \/mcp tools\/call post author=名無し#\*\*\* -> 200 \d+ms$/);
    expect(print.mock.calls[0]?.[0]).not.toContain('とても秘密');
  });

  it('leaves the body readable for the handler', async () => {
    const { app } = setup();

    const res = await postMCP(app, callPost);

    expect(await res.json()).toEqual({ echoed: JSON.parse(callPost) });
  });

  it('logs only the method and path of other requests', async () => {
    const { app, print } = setup();

    await app.request('/api/boards');

    expect(print.mock.calls[0]?.[0]).toMatch(/^GET \/api\/boards -> 200 \d+ms$/);
  });

  it('does not parse a body that is not JSON', async () => {
    const { app, print } = setup();

    await postMCP(app, 'not json');

    expect(print.mock.calls[0]?.[0]).toMatch(/^POST \/mcp -> 500 \d+ms$/);
  });

  it.each([
    ['without a content-length', { 'content-length': '' }],
    ['above the summary size', { 'content-length': '262145' }],
  ])('does not parse a body %s', async (_name, headers) => {
    const { app, print } = setup();
    const res = await app.request('/mcp', { method: 'POST', body: callPost, headers: { 'content-type': 'application/json', ...headers } });

    expect(res.status).toBe(200);
    expect(print.mock.calls[0]?.[0]).toMatch(/^POST \/mcp -> 200 \d+ms$/);
  });

  it.each([
    ['PUT', '/mcp'],
    ['POST', '/api/boards'],
  ])('only summarizes POST /mcp, not %s %s', async (method, path) => {
    const print = vi.fn<(line: string) => void>();
    const app = new Hono().use(requestLog(print, { summarizeMCP: true })).all('*', (c) => c.text('ok'));

    await app.request(path, { method, body: callPost, headers: { 'content-type': 'application/json', 'content-length': String(new TextEncoder().encode(callPost).length) } });

    expect(print.mock.calls[0]?.[0]).toMatch(new RegExp(`^${method} ${path} -> 200 \\d+ms$`));
  });

  it('logs the elapsed time', async () => {
    const { app, print } = setup();
    vi.spyOn(Date, 'now').mockReturnValueOnce(1000).mockReturnValueOnce(1012);

    await app.request('/api/boards');
    vi.restoreAllMocks();

    expect(print.mock.calls[0]?.[0]).toBe('GET /api/boards -> 200 12ms');
  });

  it('parses a body exactly at the summary size', async () => {
    const { app, print } = setup();
    const padded = callPost.replace('"hi"', `"${'x'.repeat(262_144 - new TextEncoder().encode(callPost).length + 2)}"`);

    await postMCP(app, padded);

    expect(new TextEncoder().encode(padded).length).toBe(262_144);
    expect(print.mock.calls[0]?.[0]).toContain('author=名無し#***');
  });

  it('never reads a body unless the summary is turned on', async () => {
    const print = vi.fn<(line: string) => void>();
    const clone = vi.spyOn(Request.prototype, 'clone');
    const app = new Hono().use(requestLog(print)).all('*', (c) => c.text('ok'));

    await app.request('/mcp', { method: 'POST', body: callPost, headers: { 'content-type': 'application/json', 'content-length': String(new TextEncoder().encode(callPost).length) } });
    const reads = clone.mock.calls.length;
    vi.restoreAllMocks();

    expect(reads).toBe(0);
    expect(print.mock.calls[0]?.[0]).toMatch(/^POST \/mcp -> 200 \d+ms$/);
  });

  it('cuts a long path, after the mask', async () => {
    const print = vi.fn<(line: string) => void>();
    const app = new Hono().use(requestLog(print, { maskPath: (pathname) => pathname.replace('secret', '***') })).all('*', (c) => c.text('ok'));

    await app.request(`/secret/${'a'.repeat(5000)}`);

    expect(print.mock.calls[0]?.[0]).toMatch(/^GET \/\*\*\*\/a{195}… -> 200 \d+ms$/);
  });

  it('cuts a long HTTP method', async () => {
    const print = vi.fn<(line: string) => void>();
    const app = new Hono().use(requestLog(print)).all('*', (c) => c.text('ok'));

    await app.request('/x', { method: 'M'.repeat(100) });

    expect(print.mock.calls[0]?.[0]).toMatch(/^M{64}… \/x -> \d+ \d+ms$/);
  });

  it('logs the path through the given mask', async () => {
    const print = vi.fn<(line: string) => void>();
    const app = new Hono().use(requestLog(print, { maskPath: (pathname) => pathname.replace('secret', '***') })).all('*', (c) => c.text('ok'));

    await app.request('/s/secret/api/posts?after=secret');

    expect(print.mock.calls[0]?.[0]).toMatch(/^GET \/s\/\*\*\*\/api\/posts -> 200 \d+ms$/);
  });
});
