import type { BoardSlug, ThreadID } from '@bot-2ch/domain/model';
import { describe, expect, it, vi } from 'vitest';
import { THREAD_ID } from '../../../server/domain.fixture';
import { ApiError } from '../../api/client';
import type { Move } from './machine';
import { type MoveDeps, createMoveControl, failureOf } from './run';

const threadID: ThreadID = THREAD_ID;
const move: Move = { threadID, from: 'news' as BoardSlug, to: 'tech' as BoardSlug, reason: 'wrong board' };

describe('failureOf', () => {
  it.each([
    [409, 'ALREADY_ON_BOARD', 'alreadyThere'],
    [409, 'THREAD_MOVED', 'moved'],
    [409, 'OTHER', 'unavailable'],
    [404, 'THREAD_NOT_FOUND', 'threadGone'],
    [404, 'BOARD_NOT_FOUND', 'boardGone'],
    [404, 'OTHER', 'unavailable'],
    [403, 'FORBIDDEN', 'forbidden'],
    [400, 'VALIDATION_FAILED', 'invalid'],
    [503, 'STORAGE_UNAVAILABLE', 'unavailable'],
    [500, 'ALREADY_ON_BOARD', 'unavailable'],
    [500, 'THREAD_NOT_FOUND', 'unavailable'],
  ] as const)('%i %s means %s', (status, code, failure) => {
    expect(failureOf(new ApiError(status, code))).toBe(failure);
  });

  it('takes anything that is not an answer as unavailable', () => {
    expect(failureOf(new TypeError('offline'))).toBe('unavailable');
  });

  it('does not read a status and a code off a value that is not an ApiError', () => {
    expect(failureOf({ status: 409, code: 'ALREADY_ON_BOARD' })).toBe('unavailable');
  });
});

/** A driver whose request answers when the test says, with the order of what it ran. */
const setup = () => {
  const ran: string[] = [];
  let answer: { resolve: () => void; reject: (error: unknown) => void } = { resolve: () => undefined, reject: () => undefined };
  const send = vi.fn<MoveDeps['move']>(
    async () =>
      new Promise<void>((resolve, reject) => {
        ran.push('move');
        answer = { resolve, reject };
      }),
  );
  const driver = createMoveControl({ move: send, relocate: () => ran.push('relocate'), follow: () => ran.push('follow'), reread: () => ran.push('reread') });
  driver.dispatch({ kind: 'open', target: { threadID, from: move.from } });
  driver.dispatch({ kind: 'destinationChanged', to: move.to });
  driver.dispatch({ kind: 'reasonChanged', value: move.reason });
  driver.dispatch({ kind: 'submit' });
  return { driver, ran, send, answer: () => answer };
};

describe('createMoveControl', () => {
  it('sends once, then fixes the caches before it follows, and is ready to open again', async () => {
    const { driver, ran, send, answer } = setup();
    driver.dispatch({ kind: 'submit' });

    answer().resolve();

    await expect.poll(() => ran).toEqual(['move', 'relocate', 'follow']);
    expect(send).toHaveBeenCalledExactlyOnceWith(move);
    expect(driver.getState()).toEqual({ kind: 'idle' });
  });

  it('takes a move that is already done as a success', async () => {
    const { ran, answer } = setup();

    answer().reject(new ApiError(409, 'ALREADY_ON_BOARD'));

    await expect.poll(() => ran).toEqual(['move', 'relocate', 'follow']);
  });

  it('keeps the failure for the dialog', async () => {
    const { driver, ran, answer } = setup();

    answer().reject(new ApiError(404, 'BOARD_NOT_FOUND'));

    await expect.poll(() => driver.getState()).toMatchObject({ kind: 'failed', failure: 'boardGone', reread: 'none' });
    expect(ran).toEqual(['move', 'reread']);
  });

  it('reads the boards again once, not on every event after it', async () => {
    const { driver, ran, answer } = setup();
    answer().reject(new ApiError(404, 'BOARD_NOT_FOUND'));
    await expect.poll(() => ran).toEqual(['move', 'reread']);

    driver.dispatch({ kind: 'succeeded' });

    expect(ran).toEqual(['move', 'reread']);
  });

  it('only fixes the caches when the answer comes after the unmount', async () => {
    const { driver, ran, answer } = setup();
    driver.dispatch({ kind: 'detached' });

    answer().resolve();

    await expect.poll(() => driver.getState()).toEqual({ kind: 'detached', answer: { kind: 'settled' } });
    expect(ran).toEqual(['move', 'relocate']);
  });
});
