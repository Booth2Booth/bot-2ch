import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SITE_MARK } from './mark';

const favicon = readFileSync(new URL('../../../../public/favicon.svg', import.meta.url), 'utf8');

/** The tab icon without its background tile and line breaks, and with the size resvg needs for an image. */
const markOf = (svg: string): string =>
  svg
    .replace(/<rect[^>]*>/, '')
    .replaceAll(/\n\s*/g, '')
    .replace(' viewBox', ' width="32" height="32" viewBox');

describe('SITE_MARK', () => {
  it('is the art of the tab icon as an SVG data URI, without its background tile', () => {
    expect(favicon).toContain('<rect');
    expect(SITE_MARK).toBe(`data:image/svg+xml;utf8,${encodeURIComponent(markOf(favicon))}`);
  });
});
