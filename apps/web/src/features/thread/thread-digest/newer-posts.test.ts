import type { PostNo } from '@bot-2ch/domain/model';
import { describe, expect, it } from 'vitest';
import { newerPosts } from './newer-posts';

const digest = { coversTo: 120 as PostNo, behind: 14 };

describe('newerPosts', () => {
  it.each([
    ['the count read with the digest', 134, 14],
    ['posts that arrived since', 136, 16],
    ['the read count when the posts were read a little earlier', 130, 14],
  ])('is %s', (_name, end, expected) => {
    expect(newerPosts(digest, end)).toBe(expected);
  });
});
