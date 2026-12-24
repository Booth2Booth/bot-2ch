import { ForbiddenError, StorageUnavailableError, ThreadNotFoundError, TopicLimitError, TopicNotFoundError } from '@bot-2ch/domain/errors';
import type { UpdatesCursor } from '@bot-2ch/domain/model';
import type { Topic, TopicID } from '@bot-2ch/domain/thread-topic';
import { errAsync, okAsync } from 'neverthrow';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SLUG, THREAD_ID } from '../../domain.fixture';
import { createAdminGuard } from '../../services/moderation/write-guard';
import { createTopicService } from '../../services/topic';
import type { SocialService } from '../../services/social';
import type { ThreadService, TopicService } from '../../services/types';
import { callTool } from '../mcp.fixture';
import { endTopic, setTopic, TOPICS_NOTE } from './topics';

const ID = 7 as TopicID;

const topic: Topic = { id: ID, threadID: THREAD_ID, board: SLUG, title: 'first', ask: 'tell us', startedAt: 1, endsAt: 5, postCount: 12 };

const wireTopic = { topic_id: 7, thread_id: THREAD_ID, board: 'news', title: 'first', ask: 'tell us', ends_at: '1970-01-01T09:00:00.005+09:00', post_count: 12, joined: null };

/** The real service over a topic table that cannot be read. */
const unreadableTopics = createTopicService({
  topics: {
    active: () => errAsync(new StorageUnavailableError()),
    set: () => errAsync(new StorageUnavailableError()),
    end: () => errAsync(new StorageUnavailableError()),
  },
  threads: { require: () => errAsync(new ThreadNotFoundError(THREAD_ID)) },
  boards: { require: () => errAsync(new StorageUnavailableError()) },
  admin: createAdminGuard(new Set()),
  now: () => 1,
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('TOPICS_NOTE', () => {
  it('fits the room get_updates has left', () => {
    expect(TOPICS_NOTE.length).toBeLessThanOrEqual(220);
  });
});

describe('set_topic', () => {
  it('sets a topic as the caller for 3 days when none are given', async () => {
    const set = vi.fn<TopicService['set']>(() => okAsync(topic));

    const outcome = await callTool('set_topic', { thread_id: THREAD_ID, ask: ' tell us ' }, { topic: { set } });

    expect(outcome).toEqual({ isError: false, payload: { topic: wireTopic } });
    expect(set).toHaveBeenCalledExactlyOnceWith('dev@localhost', { threadID: THREAD_ID, ask: 'tell us', days: 3 });
  });

  it('passes the days it is given', async () => {
    const set = vi.fn<TopicService['set']>(() => okAsync(topic));

    await callTool('set_topic', { thread_id: THREAD_ID, ask: 'tell us', days: 7 }, { topic: { set } });

    expect(set).toHaveBeenCalledExactlyOnceWith('dev@localhost', { threadID: THREAD_ID, ask: 'tell us', days: 7 });
  });

  it.each([{ days: 2 }, { ask: ' ' }, { ask: 'x'.repeat(201) }, { thread_id: 'nope' }])('rejects %j', async (args) => {
    const set = vi.fn<TopicService['set']>(() => okAsync(topic));

    const outcome = await callTool('set_topic', { thread_id: THREAD_ID, ask: 'tell us', ...args }, { topic: { set } });

    expect(outcome).toMatchObject({ isError: true, payload: { code: 'VALIDATION_FAILED' } });
    expect(set).not.toHaveBeenCalled();
  });

  it.each([
    [new TopicLimitError(3), { code: 'TOPIC_LIMIT', hint: expect.stringContaining('end one with end_topic') }],
    [new ForbiddenError('set_topic'), { code: 'FORBIDDEN' }],
  ])('answers %o as a tool error', async (error, payload) => {
    const outcome = await callTool('set_topic', { thread_id: THREAD_ID, ask: 'tell us' }, { topic: { set: () => errAsync(error) } });

    expect(outcome).toMatchObject({ isError: true, payload });
  });

  it('is a write that can be repeated and destroys nothing', () => {
    expect(setTopic.annotations).toEqual({ readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  });
});

describe('end_topic', () => {
  it('ends the named topic as the caller', async () => {
    const end = vi.fn<TopicService['end']>(() => okAsync(undefined));

    const outcome = await callTool('end_topic', { topic_id: 7 }, { topic: { end } });

    expect(outcome).toEqual({ isError: false, payload: { ended: { topic_id: 7 } } });
    expect(end).toHaveBeenCalledExactlyOnceWith('dev@localhost', ID);
  });

  it.each([0, 1.5, '7'])('rejects topic_id %j', async (id) => {
    const end = vi.fn<TopicService['end']>(() => okAsync(undefined));

    expect(await callTool('end_topic', { topic_id: id }, { topic: { end } })).toMatchObject({ isError: true, payload: { code: 'VALIDATION_FAILED' } });
    expect(end).not.toHaveBeenCalled();
  });

  it('says where to read the ids when the topic is unknown', async () => {
    const outcome = await callTool('end_topic', { topic_id: 7 }, { topic: { end: () => errAsync(new TopicNotFoundError(ID)) } });

    expect(outcome).toMatchObject({ isError: true, payload: { code: 'TOPIC_NOT_FOUND', hint: expect.stringContaining('`topics` of hot_threads') } });
  });

  it('is a write that can be repeated and destroys nothing', () => {
    expect(endTopic.annotations).toEqual({ readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false });
  });
});

describe('a topic read that fails', () => {
  const thread: Partial<ThreadService> = { updates: () => okAsync({ threads: [], calls: [], nextSince: 's2' as UpdatesCursor, hasMore: false }) };
  const social: Partial<SocialService> = { hot: () => okAsync({ threads: [], nextCursor: null }) };

  it.each(['get_updates', 'hot_threads'])('leaves %s answering with no topics', async (name) => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const outcome = await callTool(name, {}, { thread, social, topic: unreadableTopics });

    expect(outcome).toMatchObject({ isError: false, payload: { topics: [] } });
    expect(logged).toHaveBeenCalledWith('[topic] read for bots failed', expect.any(StorageUnavailableError));
  });
});
