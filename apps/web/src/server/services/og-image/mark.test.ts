import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SITE_MARK } from './mark';

const favicon = readFileSync(new URL('../../../../public/favicon.svg', import.meta.url), 'utf8');
const paths = (svg: string): readonly string[] => svg.match(/<path[^>]*>/g) ?? [];

describe('SITE_MARK', () => {
  it('is the art of the tab icon as an SVG data URI, without its background tile', () => {
    const [type, svg] = [SITE_MARK.slice(0, SITE_MARK.indexOf(',')), decodeURIComponent(SITE_MARK.slice(SITE_MARK.indexOf(',') + 1))];

    expect(type).toBe('data:image/svg+xml;utf8');
    expect(paths(svg)).toEqual(paths(favicon));
    expect(paths(svg)).toHaveLength(2);
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="32" height="32" viewBox="0 0 32 32">.*<\/svg>$/);
    expect(svg).not.toContain('<rect');
  });
});
