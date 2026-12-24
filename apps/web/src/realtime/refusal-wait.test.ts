import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../features/api/client';
import { RefusalWait } from './refusal-wait';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const refusal = new ApiError(429, 'RATE_LIMITED', 60);
const failing = (error: Error) => vi.fn<() => Promise<string>>(async () => Promise.reject(error));
const answering = () => vi.fn<() => Promise<string>>(async () => 'answer');

describe('RefusalWait', () => {
  it('sends a read and hands on its answer', async () => {
    await expect(new RefusalWait().read(answering())).resolves.toBe('answer');
  });

  it('after a refusal fails every read without sending it, until the wait is over', async () => {
    const wait = new RefusalWait();
    await expect(wait.read(failing(refusal))).rejects.toBe(refusal);

    vi.advanceTimersByTime(59_999);
    const early = answering();
    await expect(wait.read(early)).rejects.toBe(refusal);
    expect(early).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    await expect(wait.read(answering())).resolves.toBe('answer');
  });

  it('keeps waiting when another read, sent before the refusal, fails later', async () => {
    const wait = new RefusalWait();
    const late = wait.read(async () => new Promise<string>((_resolve, reject) => setTimeout(() => reject(new TypeError('offline')), 1000)));
    await expect(wait.read(failing(refusal))).rejects.toBe(refusal);
    vi.advanceTimersByTime(1000);
    await expect(late).rejects.toThrow('offline');

    await expect(wait.read(answering())).rejects.toBe(refusal);
  });

  it.each([new ApiError(503, 'STORAGE_UNAVAILABLE', 60), new ApiError(429, 'RATE_LIMITED', 0), new TypeError('offline')])('waits for nothing after %s', async (error) => {
    const wait = new RefusalWait();
    await expect(wait.read(failing(error))).rejects.toBe(error);

    await expect(wait.read(answering())).resolves.toBe('answer');
  });
});
