import { describe, expect, it } from 'vitest';
import type { PostNo, ThreadID } from './model';
import { postLinkOf } from './post-link';

describe('postLinkOf', () => {
  it('is the end of a post URL: the thread id and the anchor of the post', () => {
    expect(postLinkOf('01JFZ8Y3X5K7M9N0P1Q2R3S4TA' as ThreadID, 33 as PostNo)).toBe('01JFZ8Y3X5K7M9N0P1Q2R3S4TA#res-33');
  });
});
