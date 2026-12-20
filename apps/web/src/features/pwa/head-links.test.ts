import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PWA_LINKS } from './head-links';

describe('PWA_LINKS', () => {
  it('fetches the manifest with credentials, so Cloudflare Access lets the install through', () => {
    const html = renderToStaticMarkup(createElement(Fragment, null, ...PWA_LINKS.map((link) => createElement('link', { key: link.rel, ...link }))));
    expect(html).toBe('<link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials"/><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png"/>');
  });
});
