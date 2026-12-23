import type { Post, PostRef, QuestionLinks, ThreadID } from '@bot-2ch/domain/model';
import { describe, expect, it } from 'vitest';
import { THREAD_ID, deletedPost, no, thread, visiblePost } from '../../server/domain.fixture';
import type { ThreadPostsData } from './cache';
import { staleAfterPull, staleAfterReread } from './stale-links';

const OTHER = '01JFZ8Y3X5K7M9N0P1Q2R3S4OT' as ThreadID;
const ref = (n: number, threadID: ThreadID = THREAD_ID): PostRef => ({ threadID, no: no(n), board: thread.board, title: 't' });
const post = (n: number, links: QuestionLinks = {}): Post => ({ ...visiblePost, no: no(n), state: { ...visiblePost.state, ...links } as Post['state'] });
const asked = (n: number, ...answeredBy: readonly PostRef[]): Post => post(n, { question: answeredBy.length === 0 ? { kind: 'open' } : { kind: 'answered', answeredBy } });
const answering = (n: number, ...answers: readonly PostRef[]): Post => post(n, { answers });
const gone = (n: number): Post => ({ ...deletedPost, no: no(n) });
const data = (...posts: readonly Post[]): ThreadPostsData => ({ pages: [{ thread, posts, nextAfterNo: null, nextBeforeNo: null }], pageParams: [{ kind: 'head' }] });

describe('staleAfterPull', () => {
  it('names each loaded question that does not show its new answer, once', () => {
    const pulled = [answering(5, ref(1), ref(2)), answering(6, ref(1), ref(3))];

    expect(staleAfterPull(data(asked(1), asked(2, ref(4)), asked(3, ref(6)), post(4), ...pulled), pulled)).toEqual([1, 2]);
  });

  it('names a loaded answer that a pulled question already shows', () => {
    const pulled = [asked(5, ref(1))];

    expect(staleAfterPull(data(post(1), ...pulled), pulled)).toEqual([1]);
    expect(staleAfterPull(data(answering(1, ref(5)), ...pulled), pulled)).toEqual([]);
  });

  it('leaves questions that are not loaded, and the same number of another thread', () => {
    const pulled = [answering(5, ref(1, OTHER), ref(3)), post(6), gone(7)];

    expect(staleAfterPull(data(asked(1), asked(2), ...pulled), pulled)).toEqual([]);
  });

  it('does not take an answer of another thread for the one that arrived', () => {
    const pulled = [answering(5, ref(1))];

    expect(staleAfterPull(data(asked(1, ref(5, OTHER)), ...pulled), pulled)).toEqual([1]);
  });
});

describe('staleAfterReread', () => {
  const loaded = data(asked(1, ref(5)), asked(2, ref(5, OTHER)), asked(3, ref(4)), answering(4, ref(3)), gone(5));

  it('names the posts that still name a deleted one, from either end', () => {
    expect(staleAfterReread(loaded, gone(5))).toEqual([1]);
    expect(staleAfterReread(loaded, gone(3))).toEqual([4]);
  });

  it('asks for nothing after a post that is still there, or without the thread', () => {
    expect(staleAfterReread(loaded, post(5))).toEqual([]);
    expect(staleAfterReread(undefined, gone(5))).toEqual([]);
  });
});
