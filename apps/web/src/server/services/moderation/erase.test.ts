import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { err, errAsync, ok } from 'neverthrow';
import { describe, expect, it } from 'vitest';
import type { ErasureTarget } from '../../repositories/ports';
import { fakeTextErasures, NOW, THREAD_ID } from '../write.fixture';
import { erasableSince, sweepText } from './erase';

const WAIT = 30 * 24 * 60 * 60 * 1000;
const thread: ErasureTarget = { kind: 'thread', threadID: THREAD_ID };
const post: ErasureTarget = { kind: 'post', seq: 7 };
const digest: ErasureTarget = { kind: 'digest', threadID: THREAD_ID, version: 2 };

it('reaches back 30 days', () => {
  expect(erasableSince(NOW)).toBe(NOW - WAIT);
});

describe('sweepText', () => {
  it.each([thread, post, digest])('erases a target that has waited 30 days: %o', async (target) => {
    const erasures = fakeTextErasures();

    expect(await sweepText(erasures, { target, state: { kind: 'waiting', deletedAt: NOW - WAIT } }, NOW)).toEqual(ok(undefined));
    expect(erasures.erase).toHaveBeenCalledExactlyOnceWith(target, NOW - WAIT, NOW);
  });

  it.each([{ kind: 'waiting', deletedAt: NOW - WAIT + 1 }, { kind: 'live' }, { kind: 'erased' }] as const)('leaves %o alone', async (state) => {
    const erasures = fakeTextErasures();

    expect(await sweepText(erasures, { target: thread, state }, NOW)).toEqual(ok(undefined));
    expect(erasures.erase).not.toHaveBeenCalled();
  });

  it('reports a failed write', async () => {
    const erasures = fakeTextErasures();
    const outage = new StorageUnavailableError();
    erasures.erase.mockReturnValue(errAsync(outage));

    expect(await sweepText(erasures, { target: post, state: { kind: 'waiting', deletedAt: 0 } }, NOW)).toEqual(err(outage));
  });
});
