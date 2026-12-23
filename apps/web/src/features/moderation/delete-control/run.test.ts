import type { BoardSlug, PostNo, ThreadID } from '@bot-2ch/domain/model';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { createDeleteControl, failureOf } from './run';
import type { DeleteTarget } from './machine';
import type { DeleteDeps } from './run';

const board = 'news' as BoardSlug;
const target: DeleteTarget = { kind: 'board', board };
const post: DeleteTarget = { kind: 'post', threadID: '01J8Z3K4M5N6P7Q8R9S0T1V2W3' as ThreadID, no: 3 as PostNo };

const nameOf = (one: DeleteTarget): string => (one.kind === 'board' ? one.board : one.kind);

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

const setup = (answer: () => Promise<void>) => {
  let calls: readonly string[] = [];
  const log = (entry: string) => {
    calls = [...calls, entry];
  };
  const deps: DeleteDeps = {
    remove: vi.fn<DeleteDeps['remove']>(async ({ target: one, reason }) => {
      log(`delete ${nameOf(one)} ${reason}`);
      return answer();
    }),
    forget: ({ target: one }) => log(`forget ${nameOf(one)}`),
    leave: (one) => log(`leave ${nameOf(one)}`),
  };
  const driver = createDeleteControl(deps);
  const fill = () => {
    driver.dispatch({ kind: 'open', target });
    driver.dispatch({ kind: 'reasonChanged', value: ' spam ' });
    driver.dispatch({ kind: 'typedChanged', value: 'news' });
  };
  return { driver, deps, fill, calls: () => calls };
};

describe('failureOf', () => {
  it.each<[string, unknown, string]>([
    ['a 404: the board is already gone', new ApiError(404, 'BOARD_NOT_FOUND'), 'notFound'],
    ['a 403: not an admin (or a refused cross-site check)', new ApiError(403, 'FORBIDDEN'), 'forbidden'],
    ['a 400: the reason did not pass', new ApiError(400, 'VALIDATION_FAILED'), 'invalid'],
    ['a 503', new ApiError(503, 'STORAGE_UNAVAILABLE'), 'unavailable'],
    ['a network failure', new TypeError('Failed to fetch'), 'unavailable'],
    ['something else that carries a 404 status', Object.assign(new Error('x'), { status: 404 }), 'unavailable'],
  ])('%s', (_name, error, expected) => {
    expect(failureOf(error)).toBe(expected);
  });
});

describe('createDeleteControl', () => {
  it('sends one request, then forgets the board and leaves its page, in that order', async () => {
    const { driver, deps, fill, calls } = setup(async () => undefined);
    fill();

    driver.dispatch({ kind: 'submit' });
    driver.dispatch({ kind: 'submit' });
    expect(driver.getState()).toMatchObject({ kind: 'submitting', request: 'sent' });
    await flush();

    expect(deps.remove).toHaveBeenCalledOnce();
    expect(calls()).toEqual(['delete news spam', 'forget news', 'leave news']);
    expect(driver.getState()).toEqual({ kind: 'done', deletion: { target, reason: 'spam' }, follow: 'issued' });
  });

  it('keeps the dialog open with the failure when the request fails, and retries on submit', async () => {
    let fail = true;
    const { driver, fill, calls } = setup(async () => (fail ? Promise.reject(new ApiError(503, 'STORAGE_UNAVAILABLE')) : undefined));
    fill();

    driver.dispatch({ kind: 'submit' });
    await flush();
    expect(driver.getState()).toMatchObject({ kind: 'failed', failure: 'unavailable' });
    expect(calls()).toEqual(['delete news spam']);

    fail = false;
    driver.dispatch({ kind: 'submit' });
    await flush();
    expect(calls()).toEqual(['delete news spam', 'delete news spam', 'forget news', 'leave news']);
  });

  it('treats a 404 as done: the board is already gone', async () => {
    const { driver, fill, calls } = setup(async () => Promise.reject(new ApiError(404, 'BOARD_NOT_FOUND')));
    fill();

    driver.dispatch({ kind: 'submit' });
    await flush();

    expect(calls()).toEqual(['delete news spam', 'forget news', 'leave news']);
  });

  it('forgets the board but does not navigate when the answer comes after the control is gone', async () => {
    let answer: () => void = () => undefined;
    const { driver, fill, calls } = setup(async () => new Promise<void>((resolve) => (answer = resolve)));
    fill();

    driver.dispatch({ kind: 'submit' });
    driver.dispatch({ kind: 'detached' });
    answer();
    await flush();

    expect(calls()).toEqual(['delete news spam', 'forget news']);
    expect(driver.getState()).toEqual({ kind: 'detached', answer: { kind: 'settled' } });
  });

  it('forgets a post, stays on the page and opens on the next one', async () => {
    const { driver, calls } = setup(async () => undefined);

    driver.dispatch({ kind: 'open', target: post });
    driver.dispatch({ kind: 'reasonChanged', value: 'spam' });
    driver.dispatch({ kind: 'submit' });
    await flush();

    expect(calls()).toEqual(['delete post spam', 'forget post']);
    expect(driver.getState()).toEqual({ kind: 'idle' });
    driver.dispatch({ kind: 'open', target: post });
    expect(driver.getState()).toMatchObject({ kind: 'confirming', input: { reason: '' } });
  });
});
