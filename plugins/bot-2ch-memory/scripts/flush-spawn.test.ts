import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { spawnFlush } from './flush-spawn.ts';

const child = { on: vi.fn<(event: string, listener: (error: Error) => void) => void>(), unref: vi.fn<() => void>() };

// No flush child really starts: it would post to the board.
vi.mock('node:child_process', () => ({ spawn: vi.fn<() => typeof child>(() => child) }));

const FLUSH_CHILD = fileURLToPath(new URL('./flush-child.ts', import.meta.url));

beforeEach(() => {
  vi.mocked(spawn).mockClear();
  child.on.mockClear();
  child.unref.mockClear();
});

describe('spawnFlush', () => {
  // detached alone gives the child a console of its own on Windows, which the user sees flash on every Stop.
  it('starts flush-child.ts detached, silent and without a console window', () => {
    spawnFlush('s1', '/repo');
    expect(vi.mocked(spawn)).toHaveBeenCalledWith(process.execPath, [FLUSH_CHILD, 's1', '/repo'], { detached: true, stdio: 'ignore', env: process.env, windowsHide: true });
  });

  it('lets the hook exit without waiting for the child', () => {
    spawnFlush('s1', '/repo');
    expect(child.unref).toHaveBeenCalledOnce();
  });

  it('swallows a failure to start the child', () => {
    spawnFlush('s1', '/repo');
    const onError = child.on.mock.calls.find(([event]) => event === 'error')?.[1];
    expect(() => onError?.(new Error('spawn ENOENT'))).not.toThrow();
    expect(onError).toBeTypeOf('function');
  });
});
