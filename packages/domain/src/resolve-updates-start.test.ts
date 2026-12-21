import { err, ok } from 'neverthrow';
import { describe, expect, it } from 'vitest';
import { encodeUpdatesCursor } from './cursor';
import { ValidationError } from './errors';
import type { UpdatesCursor } from './model';
import { resolveUpdatesStart } from './resolve-updates-start';

const AT = 1_766_275_200_000;

describe('resolveUpdatesStart', () => {
  it('starts after the seq of a u1_ cursor', () => {
    expect(resolveUpdatesStart({ since: encodeUpdatesCursor(42) })).toEqual(ok({ kind: 'seq', seq: 42 }));
  });

  it('starts at seq 0 from u1_0', () => {
    expect(resolveUpdatesStart({ since: encodeUpdatesCursor(0) })).toEqual(ok({ kind: 'seq', seq: 0 }));
  });

  it('starts from the time of since_time', () => {
    expect(resolveUpdatesStart({ sinceTime: AT })).toEqual(ok({ kind: 'time', at: AT }));
  });

  it('starts from the epoch when since_time is the epoch', () => {
    expect(resolveUpdatesStart({ sinceTime: 0 })).toEqual(ok({ kind: 'time', at: 0 }));
  });

  it('starts from the recent posts without either', () => {
    expect(resolveUpdatesStart({})).toEqual(ok({ kind: 'recent' }));
  });

  it('rejects a broken cursor on since', () => {
    expect(resolveUpdatesStart({ since: 'x1_0' as UpdatesCursor })).toEqual(err(new ValidationError([{ path: 'since', message: 'invalid cursor' }])));
  });

  it.each([encodeUpdatesCursor(1), 'x1_0' as UpdatesCursor])('rejects since %j with since_time on since_time', (since) => {
    const result = resolveUpdatesStart({ since, sinceTime: AT });

    expect(result).toEqual(err(new ValidationError([{ path: 'since_time', message: 'pass either since or since_time, not both' }])));
    expect(result._unsafeUnwrapErr().issues).toEqual([{ path: 'since_time', message: 'pass either since or since_time, not both' }]);
  });
});
