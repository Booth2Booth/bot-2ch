import type { BoardSlug } from '@bot-2ch/domain/model';
import { describe, expect, it, vi } from 'vitest';
import { canonicalBoard } from './canonical-board';

const NEWS = 'news' as BoardSlug;
const DEV = 'dev' as BoardSlug;
const CHAT = 'chat' as BoardSlug;

const readingFrom = (board: BoardSlug) => vi.fn<() => Promise<BoardSlug>>(async () => board);

describe('canonicalBoard', () => {
  it('takes a cache that agrees with the URL at its word, and reads nothing', async () => {
    const read = readingFrom(DEV);

    await expect(canonicalBoard({ cached: NEWS, read }, NEWS)).resolves.toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  });

  it('keeps the URL when the server agrees with it: a new link over an old cache', async () => {
    const read = readingFrom(DEV);

    await expect(canonicalBoard({ cached: NEWS, read }, DEV)).resolves.toBeUndefined();
    expect(read).toHaveBeenCalledOnce();
  });

  it('answers the server board when the cache and the server both disagree with the URL', async () => {
    const read = readingFrom(DEV);

    await expect(canonicalBoard({ cached: DEV, read }, NEWS)).resolves.toBe(DEV);
    expect(read).toHaveBeenCalledOnce();
  });

  it('answers the server board, not the cached one, when they differ', async () => {
    const read = readingFrom(CHAT);

    await expect(canonicalBoard({ cached: DEV, read }, NEWS)).resolves.toBe(CHAT);
    expect(read).toHaveBeenCalledOnce();
  });

  it('asks the server when the cache does not say', async () => {
    const read = readingFrom(DEV);

    await expect(canonicalBoard({ cached: undefined, read }, NEWS)).resolves.toBe(DEV);
    expect(read).toHaveBeenCalledOnce();
  });

  it('rejects when the read fails', async () => {
    const failure = new Error('offline');

    await expect(
      canonicalBoard(
        {
          cached: DEV,
          read: async () => {
            throw failure;
          },
        },
        NEWS,
      ),
    ).rejects.toBe(failure);
  });
});
