import type { BoardSlug, ThreadID } from '@bot-2ch/domain/model';
import { CancelledError, QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { PublishedThread } from '../../server/services/types';
import { type SharesAnswer, forgetShare, outdateShares, rereadShare, sharesKey } from './cache';

const share = (token: string): PublishedThread => ({
  threadID: `thread-${token}` as ThreadID,
  board: 'news' as BoardSlug,
  title: `スレ ${token}`,
  url: `https://share.example/s/${token}`,
  publishedAt: 1_700_000_000_000,
});

const listed = (tokens: readonly string[]): SharesAnswer => ({ kind: 'listed', shares: tokens.map(share), truncated: true });

describe('forgetShare', () => {
  it('drops the revoked link, keeps the rest in order and marks the list to be read again', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(sharesKey, listed(['a', 'b', 'c']));

    await forgetShare(queryClient, share('b').url);

    expect(queryClient.getQueryData(sharesKey)).toEqual(listed(['a', 'c']));
    expect(queryClient.getQueryState(sharesKey)?.isInvalidated).toBe(true);
  });

  it('does not let a read that left before the revoke bring the row back', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(sharesKey, listed(['a', 'b']));
    let answer: (value: SharesAnswer) => void = () => undefined;
    const held = new Promise<SharesAnswer>((resolve) => (answer = resolve));
    const reading = queryClient.prefetchQuery({ queryKey: sharesKey, queryFn: async () => held });

    await forgetShare(queryClient, share('b').url);
    answer(listed(['a', 'b']));
    await reading;
    await held;

    expect(queryClient.getQueryData(sharesKey)).toEqual(listed(['a']));
    // The list it kept is an answer, not what a failed read left.
    expect(queryClient.getQueryState(sharesKey)?.status).toBe('success');
  });

  it('touches no other entry: a read of a thread goes on', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(sharesKey, listed(['a']));
    let answer: (value: string) => void = () => undefined;
    const held = new Promise<string>((resolve) => (answer = resolve));
    const reading = queryClient.fetchQuery({ queryKey: ['thread'], queryFn: async () => held });

    await forgetShare(queryClient, share('a').url);
    answer('posts');

    expect(await reading).toBe('posts');
  });

  it('does not make another entry stale', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(['thread'], 'posts');

    await forgetShare(queryClient, share('a').url);

    expect(queryClient.getQueryState(['thread'])?.isInvalidated).toBe(false);
  });

  it.each<[string, SharesAnswer | undefined]>([
    ['a list that was never read', undefined],
    ['a deployment without a share host', { kind: 'unavailable' }],
  ])('leaves %s as it is', async (_name, answer) => {
    const queryClient = new QueryClient();
    if (answer !== undefined) queryClient.setQueryData(sharesKey, answer);

    await forgetShare(queryClient, share('a').url);

    expect(queryClient.getQueryData(sharesKey)).toEqual(answer);
  });
});

describe('rereadShare', () => {
  const answering = (answer: SharesAnswer) => ({ queryKey: sharesKey, queryFn: async () => answer });
  const held = () => ({ queryKey: sharesKey, queryFn: async () => new Promise<SharesAnswer>(() => undefined) });

  it.each<[string, SharesAnswer, { readonly url: string } | null]>([
    ['the link while it is listed', listed(['a', 'b']), { url: share('b').url }],
    ['null once it is not', listed(['a']), null],
    ['null without a share host', { kind: 'unavailable' }, null],
  ])('answers %s, and keeps the list it read', async (_name, answer, expected) => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(sharesKey, listed(['a', 'b', 'c']));

    expect(await rereadShare(queryClient, answering(answer), share('b').url)).toEqual(expected);
    expect(queryClient.getQueryData(sharesKey)).toEqual(answer);
  });

  it('replaces a read already out, which may be older, and gives its answer to whoever waited for that one', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(sharesKey, listed(['a', 'b']));
    const older = queryClient.fetchQuery(held());

    expect(await rereadShare(queryClient, answering(listed(['a'])), share('b').url)).toBeNull();
    expect(await older).toEqual(listed(['a']));
  });

  it('leaves a read of another entry alone', async () => {
    const queryClient = new QueryClient();
    let answer: (value: string) => void = () => undefined;
    const reading = queryClient.fetchQuery({ queryKey: ['thread'], queryFn: async () => new Promise<string>((resolve) => (answer = resolve)) });

    await rereadShare(queryClient, answering(listed([])), share('a').url);
    answer('posts');

    expect(await reading).toBe('posts');
  });

  it('gets no answer, instead of the old list, when the revoke of another row cancels it', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(sharesKey, listed(['a', 'b']));
    const reading = rereadShare(queryClient, held(), share('b').url);

    await Promise.all([expect(reading).rejects.toBeInstanceOf(CancelledError), forgetShare(queryClient, share('a').url)]);

    expect(queryClient.getQueryData(sharesKey)).toEqual(listed(['b']));
  });
});

describe('outdateShares', () => {
  it('marks the list, and no other entry, to be read again and keeps what it holds', () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(sharesKey, listed(['a']));
    queryClient.setQueryData(['thread'], 'posts');

    outdateShares(queryClient);

    expect(queryClient.getQueryData(sharesKey)).toEqual(listed(['a']));
    expect(queryClient.getQueryState(sharesKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(['thread'])?.isInvalidated).toBe(false);
  });

  it.each<[string, SharesAnswer | undefined]>([
    ['the first read', undefined],
    ['a later read', listed(['a', 'b'])],
  ])('replaces %s already out, which may be older, and gives the new answer to the loader waiting for it', async (_name, cached) => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(['another entry, cached first'], 'other');
    if (cached !== undefined) queryClient.setQueryData(sharesKey, cached);
    let answerOlder: (answer: SharesAnswer) => void = () => undefined;
    const queryFn = vi
      .fn<() => Promise<SharesAnswer>>()
      .mockImplementationOnce(async () => new Promise((resolve) => (answerOlder = resolve)))
      .mockResolvedValue(listed(['a']));
    const loading = queryClient.fetchQuery({ queryKey: sharesKey, queryFn });

    outdateShares(queryClient);
    answerOlder(listed(['a', 'b']));

    expect(await loading).toEqual(listed(['a']));
    expect(queryClient.getQueryData(sharesKey)).toEqual(listed(['a']));
    expect(queryFn).toHaveBeenCalledTimes(2);
  });

  it('reads nothing when the list was never read', () => {
    const queryClient = new QueryClient();

    outdateShares(queryClient);

    expect(queryClient.getQueryState(sharesKey)).toBeUndefined();
  });

  it('leaves a failure of the new read to whoever waits for it', async () => {
    const queryClient = new QueryClient();
    const queryFn = vi
      .fn<() => Promise<SharesAnswer>>()
      .mockImplementationOnce(async () => new Promise(() => undefined))
      .mockRejectedValue(new TypeError('offline'));
    const loading = queryClient.fetchQuery({ queryKey: sharesKey, queryFn });

    outdateShares(queryClient);

    await expect(loading).rejects.toThrow('offline');
  });
});
