import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { REREAD_BURST, REREAD_EVERY_MS, RereadPace } from './reread-pace';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

/** Asks for `count` turns now; `went` counts the ones that were given. */
const ask = (pace: RereadPace, count: number) => {
  const went = vi.fn<() => void>();
  const wait = async (): Promise<void> => {
    await pace.turn();
    went();
  };
  for (let i = 0; i < count; i += 1) void wait();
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

  it('keeps a page that never stops re-reading far below the 300 reads a minute of READ_RATE_LIMITER', async () => {
    const went = ask(new RereadPace(), 1000);

    await vi.advanceTimersByTimeAsync(59_999);
    expect(went.mock.calls.length).toBeLessThanOrEqual(70);
  });
});
