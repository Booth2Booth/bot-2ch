import type { ThreadID } from '@bot-2ch/domain/model';
import { topicIDSchema } from '@bot-2ch/domain/thread-topic';
import { describe, expect, it, vi } from 'vitest';
import { THREAD_ID } from '../../../server/domain.fixture';
import { ApiError } from '../../api/client';
import type { TopicRequest, TopicTarget } from './machine';
import { type TopicDeps, answerOf, createTopicControl } from './run';

const threadID: ThreadID = THREAD_ID;
const topicID = topicIDSchema.parse(7);
const setRequest: TopicRequest = { kind: 'set', threadID, ask: '実測を聞きたい', days: 3 };
const endRequest: TopicRequest = { kind: 'end', topicID };

describe('answerOf', () => {
  it.each([
    [409, 'TOPIC_LIMIT', 'limit'],
    [409, 'THREAD_FULL', 'threadClosed'],
    [409, 'THREAD_ARCHIVED', 'threadClosed'],
    [409, 'OTHER', 'unavailable'],
    [404, 'THREAD_NOT_FOUND', 'threadGone'],
    [404, 'OTHER', 'unavailable'],
    [403, 'FORBIDDEN', 'forbidden'],
    [400, 'VALIDATION_FAILED', 'invalid'],
    [503, 'STORAGE_UNAVAILABLE', 'unavailable'],
    [500, 'TOPIC_LIMIT', 'unavailable'],
  ] as const)('%i %s is a failure of %s', (status, code, failure) => {
    expect(answerOf(new ApiError(status, code), setRequest)).toEqual({ kind: 'rejected', failure });
  });

  it('counts an end of a topic that is not there as done', () => {
    expect(answerOf(new ApiError(404, 'TOPIC_NOT_FOUND'), endRequest)).toEqual({ kind: 'succeeded' });
  });

  it('does not count it for a set, nor another status of the same code', () => {
    expect(answerOf(new ApiError(404, 'TOPIC_NOT_FOUND'), setRequest)).toEqual({ kind: 'rejected', failure: 'unavailable' });
    expect(answerOf(new ApiError(500, 'TOPIC_NOT_FOUND'), endRequest)).toEqual({ kind: 'rejected', failure: 'unavailable' });
  });

  it('does not take another 404 on an end as done: the topic may still be up', () => {
    expect(answerOf(new ApiError(404, 'NOT_FOUND'), endRequest)).toEqual({ kind: 'rejected', failure: 'unavailable' });
    expect(answerOf(new ApiError(404, 'THREAD_NOT_FOUND'), endRequest)).toEqual({ kind: 'rejected', failure: 'threadGone' });
  });

  it('takes anything that is not an answer as unavailable', () => {
    expect(answerOf(new TypeError('offline'), endRequest)).toEqual({ kind: 'rejected', failure: 'unavailable' });
    expect(answerOf({ status: 404, code: 'TOPIC_NOT_FOUND' }, endRequest)).toEqual({ kind: 'rejected', failure: 'unavailable' });
    expect(answerOf({ status: 409, code: 'TOPIC_LIMIT' }, setRequest)).toEqual({ kind: 'rejected', failure: 'unavailable' });
    expect(answerOf(undefined, setRequest)).toEqual({ kind: 'rejected', failure: 'unavailable' });
  });
});

/** A driver whose request answers when the test says, with the order of what it ran. */
const setup = (target: TopicTarget = { kind: 'set', threadID }) => {
  const ran: string[] = [];
  let answer: { resolve: () => void; reject: (error: unknown) => void } = { resolve: () => undefined, reject: () => undefined };
  const send = vi.fn<TopicDeps['send']>(
    async () =>
      new Promise<void>((resolve, reject) => {
        ran.push('send');
        answer = { resolve, reject };
      }),
  );
  const driver = createTopicControl({ send, refresh: () => ran.push('refresh') });
  driver.dispatch({ kind: 'open', target });
  driver.dispatch({ kind: 'askChanged', value: '実測を聞きたい' });
  driver.dispatch({ kind: 'submit' });
  return { driver, ran, send, answer: () => answer };
};

describe('createTopicControl', () => {
  it('sends once however often it is submitted, then reads the topics again', async () => {
    const { driver, ran, send, answer } = setup();
    driver.dispatch({ kind: 'submit' });
    driver.dispatch({ kind: 'submit' });

    answer().resolve();

    await expect.poll(() => ran).toEqual(['send', 'refresh']);
    expect(send).toHaveBeenCalledExactlyOnceWith(setRequest);
    expect(driver.getState()).toEqual({ kind: 'idle' });
  });

  it('takes a topic that was already ended as ended', async () => {
    const { driver, ran, answer } = setup({ kind: 'end', topicID });

    answer().reject(new ApiError(404, 'TOPIC_NOT_FOUND'));

    await expect.poll(() => ran).toEqual(['send', 'refresh']);
    expect(driver.getState()).toEqual({ kind: 'idle' });
  });

  it('leaves the end dialog open on a failure when another 404 answers it', async () => {
    const { driver, ran, answer } = setup({ kind: 'end', topicID });

    answer().reject(new ApiError(404, 'NOT_FOUND'));

    await expect.poll(() => driver.getState()).toMatchObject({ kind: 'failed', target: { kind: 'end', topicID }, failure: 'unavailable' });
    expect(ran).toEqual(['send', 'refresh']);
  });

  it('keeps the failure and what was written for the dialog', async () => {
    const { driver, ran, answer } = setup();

    answer().reject(new ApiError(409, 'TOPIC_LIMIT'));

    await expect.poll(() => driver.getState()).toMatchObject({ kind: 'failed', failure: 'limit', input: { ask: '実測を聞きたい' } });
    expect(ran).toEqual(['send']);
  });

  it.each([
    ['no answer at all', new TypeError('offline')],
    ['a 503', new ApiError(503, 'STORAGE_UNAVAILABLE')],
  ])('reads the topics again after %s, which may have been a success, and keeps what was written', async (_name, error) => {
    const { driver, ran, answer } = setup();

    answer().reject(error);

    await expect.poll(() => ran).toEqual(['send', 'refresh']);
    expect(driver.getState()).toEqual({ kind: 'failed', target: { kind: 'set', threadID }, input: { ask: '実測を聞きたい', days: 3 }, failure: 'unavailable', reread: 'none' });
  });

  it('reads the topics again when the answer comes after the unmount', async () => {
    const { driver, ran, answer } = setup();
    driver.dispatch({ kind: 'detached' });

    answer().resolve();

    await expect.poll(() => driver.getState()).toEqual({ kind: 'detached', answer: 'settled' });
    expect(ran).toEqual(['send', 'refresh']);
  });

  it('reads the topics again when the request rejects after the unmount: it may have been a success', async () => {
    const { driver, ran, answer } = setup();
    driver.dispatch({ kind: 'detached' });

    answer().reject(new TypeError('offline'));

    await expect.poll(() => driver.getState()).toEqual({ kind: 'detached', answer: 'settled' });
    expect(ran).toEqual(['send', 'refresh']);
  });
});
