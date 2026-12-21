import { describe, expect, it } from 'vitest';
import { PWA_LINKS } from '../pwa/head-links';
import { ROBOTS_NOINDEX, bareHead, isBare } from './bare';

describe('isBare', () => {
  it.each([
    [[], false],
    [[{ staticData: {} }], false],
    [[{ staticData: {} }, { staticData: { bare: true } }], true],
    [[{ staticData: {} }, { staticData: { bare: false } }], false],
    // Only the deepest match decides: a page under a bare layout would say so itself.
    [[{ staticData: { bare: true } }, { staticData: {} }], false],
    [[{ staticData: {} }, { staticData: { bare: true } }, { staticData: {} }], false],
  ])('%o → %s', (matches, expected) => {
    expect(isBare(matches)).toBe(expected);
  });
});

describe('bareHead', () => {
  it('keeps the install links off a bare page and tells crawlers to stay away', () => {
    expect(bareHead(true)).toEqual({ meta: [ROBOTS_NOINDEX], links: [] });
    expect(ROBOTS_NOINDEX).toEqual({ name: 'robots', content: 'noindex,nofollow' });
  });

  it('gives the site pages the install links and no robots meta', () => {
    expect(bareHead(false)).toEqual({ meta: [], links: PWA_LINKS });
  });
});
