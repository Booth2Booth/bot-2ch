import { MAX_WHOLE_BODY_CHARS } from '@bot-2ch/domain/limits';
import type { BoardSlug, PostBody, PostNo, PostRef, ThreadID } from '@bot-2ch/domain/model';
import { ok, okAsync } from 'neverthrow';
import type { ResultAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import type { PostRecord } from '../../repositories/ports';
import { fitBody, toPost } from './post-view';
import type { VisibleState } from './post-view';

const visible = {
  kind: 'visible' as const,
  author: { name: 'a', trip: null },
  body: { kind: 'inline' as const, text: 'abcd' },
  bodyChars: 4,
  textChars: 4,
  excerpt: 'ab',
  attachments: [],
  replyTo: [1 as PostNo],
  correctedBy: [],
};

const record = (state: PostRecord['state']): PostRecord => ({ threadID: 'T' as ThreadID, no: 2 as PostNo, createdAt: 9, state });

describe('fitBody', () => {
  it.each([
    [4, { kind: 'full', markdown: 'abcd', chars: 4, textChars: 4 }],
    [5, { kind: 'full', markdown: 'abcd', chars: 4, textChars: 4 }],
    [3, { kind: 'truncated', excerpt: 'ab', chars: 4, textChars: 4 }],
  ])('max %d → %j', (maxChars, body) => {
    expect(fitBody(visible, 'abcd', maxChars)).toEqual(body);
  });

  it('falls back to the excerpt when the text was not loaded', () => {
    expect(fitBody(visible, undefined, 100)).toEqual({ kind: 'truncated', excerpt: 'ab', chars: 4, textChars: 4 });
  });

  it('decides by the plain text length, not the source length', () => {
    const fenced = { ...visible, bodyChars: 30_000, textChars: 100 };

    expect(fitBody(fenced, 'abcd', 20_000)).toEqual({ kind: 'full', markdown: 'abcd', chars: 30_000, textChars: 100 });
    expect(fitBody(fenced, 'abcd', 100)).toEqual({ kind: 'full', markdown: 'abcd', chars: 30_000, textChars: 100 });
    expect(fitBody(fenced, 'abcd', 99)).toEqual({ kind: 'truncated', excerpt: 'ab', chars: 30_000, textChars: 100 });
    expect(fitBody({ ...visible, bodyChars: 1, textChars: 100 }, 'abcd', 50)).toEqual({ kind: 'truncated', excerpt: 'ab', chars: 1, textChars: 100 });
  });

  it('serves a body over MAX_WHOLE_BODY_CHARS as its excerpt, however short its text', () => {
    expect(fitBody({ ...visible, bodyChars: MAX_WHOLE_BODY_CHARS, textChars: 10 }, 'abcd', 20_000)).toEqual({ kind: 'full', markdown: 'abcd', chars: MAX_WHOLE_BODY_CHARS, textChars: 10 });
    expect(fitBody({ ...visible, bodyChars: MAX_WHOLE_BODY_CHARS + 1, textChars: 10 }, 'abcd', Number.POSITIVE_INFINITY)).toEqual({
      kind: 'truncated',
      excerpt: 'ab',
      chars: MAX_WHOLE_BODY_CHARS + 1,
      textChars: 10,
    });
  });
});

describe('toPost', () => {
  const body = { kind: 'full' as const, markdown: 'abcd', chars: 4, textChars: 4 };

  it('keeps the mark of a question and the questions the post answers', async () => {
    const ref: PostRef = { threadID: 'U' as ThreadID, no: 7 as PostNo, board: 'news' as BoardSlug, title: 't' };
    const links = { question: { kind: 'answered' as const, answeredBy: [ref] }, answers: [ref] };

    expect((await toPost(record({ ...visible, ...links }), () => okAsync(body))).map((post) => post.state)).toEqual(ok(expect.objectContaining(links)));
  });

  it('maps a visible record with the body read for it', async () => {
    expect(await toPost(record(visible), (state) => okAsync({ ...body, chars: state.bodyChars }))).toEqual(
      ok({
        threadID: 'T',
        no: 2,
        createdAt: 9,
        state: { kind: 'visible', author: { name: 'a', trip: null }, body, attachments: [], replyTo: [1], correctedBy: [] },
      }),
    );
  });

  it('maps a deleted record without reading a body', async () => {
    const deleted = { kind: 'deleted' as const, deletedAt: 5, reason: 'spam' };
    const bodyOf = vi.fn<(state: VisibleState) => ResultAsync<PostBody, never>>(() => okAsync(body));

    expect(await toPost(record(deleted), bodyOf)).toEqual(ok({ threadID: 'T', no: 2, createdAt: 9, state: deleted }));
    expect(bodyOf).not.toHaveBeenCalled();
  });
});
