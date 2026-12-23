import { readFile } from 'node:fs/promises';

// The ASSETS binding of the test Worker, answered in Node: Vite names a font file by its path (`/@fs/<path>`), where the
// build names an emitted asset.
export const serveFontFile = async (request: { readonly url: string }): Promise<Response> => {
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith('/@fs/') || !pathname.endsWith('.woff')) return new Response(null, { status: 404 });
  return new Response(await readFile(decodeURIComponent(pathname.slice('/@fs'.length))));
};
