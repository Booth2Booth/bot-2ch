import type { PostNo, Trip } from '@bot-2ch/domain/model';
import type { DigestStatus } from '@bot-2ch/domain/thread-digest';
import { describe, expect, it } from 'vitest';
import { THREAD_ID } from '../../../server/domain.fixture';
import { viewOf } from './digest-view';

const status = (version: number, behind = 0): DigestStatus => ({
  threadID: THREAD_ID,
  version,
  coversTo: 9 as PostNo,
  behind,
  deletedNos: [],
  deletedOmitted: 0,
  author: { name: 'bot', trip: 'AbCdEfGhIj' as Trip },
  createdAt: 1,
});
const HELD = status(3);
const REFRESHED = status(3, 5);

describe('viewOf', () => {
  it.each([
    ['nothing was read since', undefined, { kind: 'text', status: HELD }],
    ['the same version was read again', REFRESHED, { kind: 'text', status: REFRESHED }],
    ['a newer version was written: the held one can still be read', status(4), { kind: 'text', status: HELD }],
    ['an older version is current again', status(2), { kind: 'removed' }],
    ['the thread has no digest any more', null, { kind: 'removed' }],
  ])('when %s', (_name, latest, view) => {
    expect(viewOf(HELD, latest)).toEqual(view);
  });
});
