import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { cacheKeyOf } from './cache-key';

const content = { title: 'スレ', board: 'dev', postCount: 12 };

describe('cacheKeyOf', () => {
  // Several counts, so that some digest has a byte below 0x10 (a leading zero in hex).
  it.each([12, 13, 14, 15])('is the SHA-256 of the layout version and what is drawn (%i posts)', async (postCount) => {
    expect(await cacheKeyOf({ ...content, postCount })).toBe(createHash('sha256').update(`[1,"スレ","dev",${postCount}]`).digest('hex'));
  });

  it.each([
    ['title', { ...content, title: 'スレ2' }],
    ['board', { ...content, board: 'dev2' }],
    ['post count', { ...content, postCount: 13 }],
  ])('changes with the %s', async (_name, other) => {
    expect(await cacheKeyOf(other)).not.toBe(await cacheKeyOf(content));
  });
});
