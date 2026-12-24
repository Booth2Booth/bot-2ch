import { QueryClient, onlineManager } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { THREAD_ID } from '../../../server/domain.fixture';
import type { ThreadID } from '@bot-2ch/domain/model';
import { onShareWritten, writeShare } from './writes';

const OTHER_ID = `${THREAD_ID.slice(0, -1)}Z` as ThreadID;

const deferred = <T>() => {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

afterEach(() => onlineManager.setOnline(true));

describe('writeShare', () => {
  it('sends at once and answers what the request answered', async () => {
    const send = vi.fn<() => Promise<string>>(async () => 'answer');

    await expect(writeShare(new QueryClient(), THREAD_ID, send)).resolves.toBe('answer');

    expect(send).toHaveBeenCalledOnce();
  });

  it('fails with the error of the request, sent only once', async () => {
    const error = new TypeError('Failed to fetch');
    const send = vi.fn<() => Promise<string>>(async () => Promise.reject(error));
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: 3, retryDelay: 0 } } });

    await expect(writeShare(queryClient, THREAD_ID, send)).rejects.toBe(error);

    expect(send).toHaveBeenCalledOnce();
  });

  it('does not hold the request back while the browser is offline', async () => {
    onlineManager.setOnline(false);
    const send = vi.fn<() => Promise<string>>(async () => 'answer');

    await expect(writeShare(new QueryClient(), THREAD_ID, send)).resolves.toBe('answer');
  });
});

describe('writeShare, twice', () => {
  it.each(['resolve', 'reject'] as const)('sends the second write of a thread once the first is over, so that they reach the server in order: %s', async (how) => {
    const queryClient = new QueryClient();
    const first = deferred<string>();
    const second = vi.fn<() => Promise<string>>(async () => 'second');
    const before = writeShare(queryClient, THREAD_ID, async () => first.promise);
    const after = writeShare(queryClient, THREAD_ID, second);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(second).not.toHaveBeenCalled();

    if (how === 'resolve') first.resolve('first');
    else first.reject(new Error('lost'));
    await Promise.allSettled([before]);

    await expect(after).resolves.toBe('second');
  });

  it('does not hold back a write of another thread', async () => {
    const queryClient = new QueryClient();
    void writeShare(queryClient, THREAD_ID, async () => new Promise<string>(() => undefined));

    await expect(writeShare(queryClient, OTHER_ID, async () => 'answer')).resolves.toBe('answer');
  });
});

describe('writeShare, when the request is never answered', () => {
  const hangs = async (signal: AbortSignal): Promise<string> => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));

  it('gives it up after 15 seconds, and sends the next write of the thread then', async () => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(limit.signal);
    const queryClient = new QueryClient();
    const listener = vi.fn<() => void>();
    onShareWritten(queryClient, THREAD_ID, listener);
    const second = vi.fn<() => Promise<string>>(async () => 'second');
    const before = writeShare(queryClient, THREAD_ID, hangs);
    const after = writeShare(queryClient, THREAD_ID, second);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(second).not.toHaveBeenCalled();
    // The second one's time does not run while it waits.
    expect(timeout.mock.calls).toEqual([[15_000]]);

    limit.abort(new DOMException('timed out', 'TimeoutError'));

    await expect(before).rejects.toThrow('timed out');
    await expect(after).resolves.toBe('second');
    expect(timeout).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenCalledTimes(2);
    timeout.mockRestore();
  });
});

describe('onShareWritten', () => {
  it.each(['resolve', 'reject'] as const)('hears a write of the thread once, when it is over and not before: %s', async (how) => {
    const queryClient = new QueryClient();
    const listener = vi.fn<() => void>();
    onShareWritten(queryClient, THREAD_ID, listener);
    const { promise, resolve, reject } = deferred<string>();
    const written = writeShare(queryClient, THREAD_ID, async () => promise);
    await Promise.resolve();
    expect(listener).not.toHaveBeenCalled();

    if (how === 'resolve') resolve('answer');
    else reject(new Error('lost'));
    await Promise.allSettled([written]);

    expect(listener).toHaveBeenCalledOnce();
  });

  it.each(['resolve', 'reject'] as const)('hears it before the writer does, whose control still waits for its answer: %s', async (how) => {
    const queryClient = new QueryClient();
    let order: readonly string[] = [];
    const note = (entry: string) => () => {
      order = [...order, entry];
    };
    onShareWritten(queryClient, THREAD_ID, note('heard'));

    await writeShare(queryClient, THREAD_ID, async () => (how === 'resolve' ? 'answer' : Promise.reject(new Error('lost')))).then(note('answered'), note('answered'));

    expect(order).toEqual(['heard', 'answered']);
  });

  it('hears neither another thread, nor another kind of mutation, nor a read', async () => {
    const queryClient = new QueryClient();
    const listener = vi.fn<() => void>();
    onShareWritten(queryClient, THREAD_ID, listener);

    await writeShare(queryClient, OTHER_ID, async () => 'answer');
    await queryClient
      .getMutationCache()
      .build(queryClient, { mutationFn: async () => 'answer' })
      .execute(undefined);
    await queryClient
      .getMutationCache()
      .build(queryClient, { mutationKey: ['other', THREAD_ID], mutationFn: async () => 'answer' })
      .execute(undefined);
    await queryClient.fetchQuery({ queryKey: ['thread-share', THREAD_ID], queryFn: async () => 'answer' });

    expect(listener).not.toHaveBeenCalled();
  });

  it('hears nothing after the subscription ends, nor when an old write is dropped from the cache', async () => {
    const queryClient = new QueryClient();
    const kept = vi.fn<() => void>();
    const ended = vi.fn<() => void>();
    onShareWritten(queryClient, THREAD_ID, kept);
    onShareWritten(queryClient, THREAD_ID, ended)();

    await writeShare(queryClient, THREAD_ID, async () => 'answer');
    queryClient.getMutationCache().clear();

    expect(kept).toHaveBeenCalledOnce();
    expect(ended).not.toHaveBeenCalled();
  });

  it.each<[string, string | undefined, () => Promise<string>, string | undefined]>([
    ['a revoke that was answered', 'https://share.example/s/a', async () => 'answer', 'https://share.example/s/a'],
    ['a revoke without an answer', 'https://share.example/s/a', async () => Promise.reject(new Error('lost')), undefined],
    ['a publish', undefined, async () => 'answer', undefined],
  ])('says which link the write ended: %s', async (_name, ends, send, expected) => {
    const queryClient = new QueryClient();
    const listener = vi.fn<(ended: string | undefined) => void>();
    onShareWritten(queryClient, THREAD_ID, listener);

    await Promise.allSettled([writeShare(queryClient, THREAD_ID, send, ends)]);

    expect(listener.mock.calls).toEqual([[expected]]);
  });
});
