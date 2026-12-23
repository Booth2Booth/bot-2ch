import type { DispatchAPI, RenderPage } from '../app';

/** Renders a page whose inline scripts carry `nonce`. */
export type RenderWithNonce = (request: Request, dispatchAPI: DispatchAPI, nonce: string) => Response | Promise<Response>;

const NONCE_BYTES = 16;

const createNonce = (): string => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(NONCE_BYTES))));

// Everything a page loads is same-origin. Shiki and react-aria write style attributes, hence 'unsafe-inline' for styles only.
const pagePolicy = (nonce: string): string =>
  ["default-src 'self'", `script-src 'self' 'nonce-${nonce}'`, "style-src 'self' 'unsafe-inline'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; ');

/** Both hosts render through this. Files keep their own, stricter policy (files/headers.ts). */
export const withPagePolicy =
  (render: RenderWithNonce): RenderPage =>
  async (request, dispatchAPI) => {
    const nonce = createNonce();
    const page = await render(request, dispatchAPI, nonce);
    // A copy: the headers of a redirect are immutable.
    const response = new Response(page.body, page);
    response.headers.set('Content-Security-Policy', pagePolicy(nonce));
    return response;
  };
