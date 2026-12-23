import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REREAD_BURST, REREAD_EVERY_MS, RereadPace } from './reread-pace';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

/** Asks for `count` turns now; `went` counts the ones that were given. */
const ask = (pace: RereadPace, count: number, signal = new AbortController().signal) => {
  const went = vi.fn<() => void>();
  const wait = async (): Promise<void> => {
    await pace.turn(signal);
    went();
  };
  void Promise.allSettled(Array.from({ length: count }, wait));
  return went;
};

describe('RereadPace', () => {
  it('lets a burst go at once and the rest one per interval', async () => {
    const went = ask(new RereadPace(), REREAD_BURST + 2);

    await vi.advanceTimersByTimeAsync(0);
    expect(went).toHaveBeenCalledTimes(REREAD_BURST);
    await vi.advanceTimersByTimeAsync(REREAD_EVERY_MS - 1);
    expect(went).toHaveBeenCalledTimes(REREAD_BURST);
    await vi.advanceTimersByTimeAsync(1);
    expect(went).toHaveBeenCalledTimes(REREAD_BURST + 1);
    await vi.advanceTimersByTimeAsync(REREAD_EVERY_MS);
    expect(went).toHaveBeenCalledTimes(REREAD_BURST + 2);
  });

  it('saves up a turn per quiet interval, never more than a burst', async () => {
    const pace = new RereadPace();
    ask(pace, REREAD_BURST);
    await vi.advanceTimersByTimeAsync(3 * REREAD_EVERY_MS);

    const some = ask(pace, REREAD_BURST);
    await vi.advanceTimersByTimeAsync(0);
    expect(some).toHaveBeenCalledTimes(3);

    await vi.advanceTimersByTimeAsync(10 * REREAD_BURST * REREAD_EVERY_MS);
    const many = ask(pace, 2 * REREAD_BURST);
    await vi.advanceTimersByTimeAsync(0);
    expect(many).toHaveBeenCalledTimes(REREAD_BURST);
  });

  it('makes a turn wait only until it is due, however long the page has been open', async () => {
    await vi.advanceTimersByTimeAsync(3_600_000);
    const went = ask(new RereadPace(), REREAD_BURST + 1);

    await vi.advanceTimersByTimeAsync(REREAD_EVERY_MS - 1);
    expect(went).toHaveBeenCalledTimes(REREAD_BURST);
    await vi.advanceTimersByTimeAsync(1);
    expect(went).toHaveBeenCalledTimes(REREAD_BURST + 1);
  });

  it('tells a cancelled turn why, so that nothing waits for it for ever', async () => {
    const pace = new RereadPace();
    const page = new AbortController();
    ask(pace, REREAD_BURST);
    const settled = vi.fn<(outcome: PromiseSettledResult<void>) => void>();
    const wait = async (): Promise<void> => {
      const [outcome] = await Promise.allSettled([pace.turn(page.signal)]);
      settled(outcome);
    };
    void wait();
    const reason = new Error('the page was left');

    page.abort(reason);
    await vi.advanceTimersByTimeAsync(0);

    expect(settled.mock.calls).toEqual([[{ status: 'rejected', reason }]]);
  });

  it('hands nothing back for a turn that was given before the abort', async () => {
    const pace = new RereadPace();
    const page = new AbortController();
    const went = ask(pace, REREAD_BURST + 1, page.signal);
    await vi.advanceTimersByTimeAsync(REREAD_EVERY_MS);
    expect(went).toHaveBeenCalledTimes(REREAD_BURST + 1);

    page.abort();

    const next = ask(pace, 1);
    await vi.advanceTimersByTimeAsync(REREAD_EVERY_MS - 1);
    expect(next).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(next).toHaveBeenCalledOnce();
  });

  it('gives no turn after an abort, leaves no timer, and hands the cancelled turns back', async () => {
    const pace = new RereadPace();
    const page = new AbortController();
    const went = ask(pace, 40, page.signal);
    await vi.advanceTimersByTimeAsync(0);

    page.abort();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60 * REREAD_EVERY_MS);
    expect(went).toHaveBeenCalledTimes(REREAD_BURST);

    ask(pace, 40, page.signal);
    const next = ask(pace, REREAD_BURST);
    await vi.advanceTimersByTimeAsync(0);
    expect(next).toHaveBeenCalledTimes(REREAD_BURST);
  });

  it('hands a cancelled turn back at once: the next one waits only for the turns that were given', async () => {
    const pace = new RereadPace();
    const page = new AbortController();
    ask(pace, 40, page.signal);
    await vi.advanceTimersByTimeAsync(0);
    page.abort();

    const next = ask(pace, 1);
    await vi.advanceTimersByTimeAsync(REREAD_EVERY_MS - 1);
    expect(next).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(next).toHaveBeenCalledOnce();
  });

  it('keeps a page that never stops re-reading far below the 300 reads a minute of READ_RATE_LIMITER', async () => {
    const went = ask(new RereadPace(), 1000);

    await vi.advanceTimersByTimeAsync(59_999);
    expect(went.mock.calls.length).toBeLessThanOrEqual(70);
  });
});
