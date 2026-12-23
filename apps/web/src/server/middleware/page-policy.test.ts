import { describe, expect, it, vi } from 'vitest';
import { withPagePolicy, type RenderWithNonce } from './page-policy';

const request = new Request('https://board.example.test/news');
const dispatchAPI = async () => new Response(null);
const html = () => new Response('<html></html>', { status: 404, headers: { 'content-type': 'text/html', 'cache-control': 'no-store' } });

const directives = (response: Response): ReadonlyMap<string, string> =>
  new Map(
    (response.headers.get('content-security-policy') ?? '').split('; ').map((directive) => {
      const [name = '', ...sources] = directive.split(' ');
      return [name, sources.join(' ')];
    }),
  );

describe('withPagePolicy', () => {
  it('allows only same-origin resources and the page’s own inline scripts, and refuses every frame', async () => {
    const render = vi.fn<RenderWithNonce>(html);

    const policy = directives(await withPagePolicy(render)(request, dispatchAPI));

    const nonce = render.mock.calls[0]?.[2] ?? '';
    expect(Object.fromEntries(policy)).toEqual({
      'default-src': "'self'",
      'script-src': `'self' 'nonce-${nonce}'`,
      'style-src': "'self' 'unsafe-inline'",
      'object-src': "'none'",
      'base-uri': "'none'",
      'form-action': "'self'",
      'frame-ancestors': "'none'",
    });
  });

  it('makes a new 128-bit nonce for every page', async () => {
    const render = vi.fn<RenderWithNonce>(html);
    const renderPage = withPagePolicy(render);

    await renderPage(request, dispatchAPI);
    await renderPage(request, dispatchAPI);

    const [first = '', second = ''] = render.mock.calls.map(([, , nonce]) => nonce);
    expect([first, second].map((nonce) => atob(nonce).length)).toEqual([16, 16]);
    expect(first).not.toBe(second);
  });

  it('passes the request on and keeps the page’s status, headers and body', async () => {
    const render = vi.fn<RenderWithNonce>(html);

    const page = await withPagePolicy(render)(request, dispatchAPI);

    expect(render.mock.calls[0]?.slice(0, 2)).toEqual([request, dispatchAPI]);
    expect([page.status, page.headers.get('content-type'), page.headers.get('cache-control'), await page.text()]).toEqual([404, 'text/html', 'no-store', '<html></html>']);
  });

  it('waits for a page that renders asynchronously', async () => {
    const page = await withPagePolicy(async () => html())(request, dispatchAPI);

    expect([page.status, await page.text(), directives(page).get('frame-ancestors')]).toEqual([404, '<html></html>', "'none'"]);
  });

  it('works on a redirect, whose headers are immutable', async () => {
    const page = await withPagePolicy(() => Response.redirect('https://board.example.test/news', 307))(request, dispatchAPI);

    expect([page.status, page.headers.get('location'), directives(page).get('frame-ancestors')]).toEqual([307, 'https://board.example.test/news', "'none'"]);
  });
});
