import { describe, expect, it, vi } from 'vitest';
import { SHOWN_INTERVAL_MS, onShown } from './on-shown';

const setup = () => {
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState });
  const run = vi.fn<() => void>();
  let time = 1_000_000;
  const stop = onShown(page, () => time, run);
  const become = (visibilityState: DocumentVisibilityState, after: number) => {
    time += after;
    page.visibilityState = visibilityState;
    page.dispatchEvent(new Event('visibilitychange'));
  };
  return { run, stop, become };
};

describe('onShown', () => {
  it('runs when the page is shown again an hour after it was mounted, and then at most hourly', () => {
    const { run, become } = setup();
    become('visible', SHOWN_INTERVAL_MS - 1);
    expect(run).not.toHaveBeenCalled();
    become('visible', 1);
    expect(run).toHaveBeenCalledTimes(1);
    become('visible', SHOWN_INTERVAL_MS - 1);
    expect(run).toHaveBeenCalledTimes(1);
    become('visible', 1);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('waits an hour', () => {
    expect(SHOWN_INTERVAL_MS).toBe(3_600_000);
  });

  it('does not run, nor start the hour over, when the page is hidden', () => {
    const { run, become } = setup();
    become('hidden', SHOWN_INTERVAL_MS);
    expect(run).not.toHaveBeenCalled();
    become('visible', 0);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('stops', () => {
    const { run, stop, become } = setup();
    stop();
    become('visible', SHOWN_INTERVAL_MS);
    expect(run).not.toHaveBeenCalled();
  });
});
