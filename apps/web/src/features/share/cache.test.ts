import type { BoardSlug, ThreadID } from '@bot-2ch/domain/model';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import type { PublishedThread } from '../../server/services/types';
import { type SharesAnswer, forgetShare, sharesKey } from './cache';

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
