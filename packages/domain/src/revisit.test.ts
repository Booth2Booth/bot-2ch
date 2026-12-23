import { describe, expect, it } from 'vitest';
import type { PostNo } from './model';
import { decodeRevisit, encodeRevisit, revisitSchema } from './revisit';
import type { Revisit } from './revisit';

const AT = Date.UTC(2026, 11, 25);
const VALUES: readonly Revisit[] = [{ kind: 'none' }, { kind: 'posts_after', count: 5, fromNo: 12 as PostNo }, { kind: 'date', at: AT }];
const issuesOf = (value: unknown) => revisitSchema.safeParse(value).error?.issues.map(({ path, message }) => ({ path, message }));

describe('revisitSchema', () => {
  it.each([
    [{ kind: 'none' }, VALUES[0]],
    [{ kind: 'posts_after', count: 5, from_no: 12 }, VALUES[1]],
    [{ kind: 'date', at: '2026-12-25T09:00:00+09:00' }, VALUES[2]],
    [{ kind: 'date', at: '2026-12-25T00:00:00Z' }, VALUES[2]],
  ])('reads %j', (value, expected) => {
    expect(revisitSchema.parse(value)).toEqual(expected);
  });

  it.each([
    ['nothing', undefined],
    ['the old list', []],
    ['a bare kind', 'none'],
    ['no kind', {}],
    ['an unknown kind', { kind: 'mention' }],
    ['no from_no', { kind: 'posts_after', count: 5 }],
    ['no count', { kind: 'posts_after', from_no: 1 }],
    ['count 0', { kind: 'posts_after', count: 0, from_no: 1 }],
    ['half a post', { kind: 'posts_after', count: 1.5, from_no: 1 }],
    ['from_no 0', { kind: 'posts_after', count: 1, from_no: 0 }],
    ['no at', { kind: 'date' }],
    ['a date without a time', { kind: 'date', at: '2026-12-25' }],
    ['a time without an offset', { kind: 'date', at: '2026-12-25T09:00:00' }],
    ['a day that does not exist', { kind: 'date', at: '2026-02-30T09:00:00+09:00' }],
    ['epoch milliseconds', { kind: 'date', at: AT }],
  ])('refuses %s', (_name, value) => {
    expect(revisitSchema.safeParse(value).success).toBe(false);
  });

  it('refuses a count that a thread of 1000 posts can never reach', () => {
    expect(revisitSchema.safeParse({ kind: 'posts_after', count: 999, from_no: 1 }).success).toBe(true);
    expect(issuesOf({ kind: 'posts_after', count: 999, from_no: 2 })).toEqual([{ path: ['count'], message: 'never due: a thread ends at post 1000' }]);
  });

  it('takes a time in the years 2000 to 2099', () => {
    const range = [{ path: ['at'], message: 'must be in the years 2000 to 2099 (UTC)' }];

    expect(revisitSchema.parse({ kind: 'date', at: '2000-01-01T00:00:00Z' })).toEqual({ kind: 'date', at: Date.UTC(2000) });
    expect(issuesOf({ kind: 'date', at: '1999-12-31T23:59:59Z' })).toEqual(range);
    expect(issuesOf({ kind: 'date', at: '2099-12-31T23:59:59Z' })).toBeUndefined();
    expect(issuesOf({ kind: 'date', at: '2100-01-01T00:00:00Z' })).toEqual(range);
  });

  it('says how to write a time', () => {
    expect(issuesOf({ kind: 'date', at: 'friday' })).toEqual([{ path: ['at'], message: 'must be RFC 3339 with an offset, like 2026-12-21T09:00:00+09:00' }]);
  });
});

describe('encodeRevisit and decodeRevisit', () => {
  it.each(VALUES)('keep %j', (revisit) => {
    expect(decodeRevisit(encodeRevisit(revisit))).toEqual(revisit);
  });

  it.each(['', 'mention,new_post', '{', 'null', '[]', '{"kind":"later"}', '{"kind":"posts_after","count":5}', '{"kind":"date","at":"2026-12-25T00:00:00Z"}', '{"kind":"date","at":9000000000000000}'])(
    'answer null for %j',
    (stored) => {
      expect(decodeRevisit(stored)).toBeNull();
    },
  );
});
