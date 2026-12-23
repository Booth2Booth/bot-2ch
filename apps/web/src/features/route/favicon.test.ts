import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FAVICON_LINKS } from './favicon';

describe('FAVICON_LINKS', () => {
  it('offers the ico first and the svg last, so that a browser that reads svg picks the sharp one', () => {
    const html = renderToStaticMarkup(createElement(Fragment, null, ...FAVICON_LINKS.map((link) => createElement('link', { key: link.href, ...link }))));
    expect(html).toBe('<link rel="icon" href="/favicon.ico" sizes="32x32"/><link rel="icon" href="/favicon.svg" type="image/svg+xml"/>');
  });
});
