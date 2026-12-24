import { ForbiddenError, StorageUnavailableError, TopicNotFoundError } from '@bot-2ch/domain/errors';
import type { Topic, TopicID } from '@bot-2ch/domain/thread-topic';
import { Hono } from 'hono';
import { errAsync, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import { requestApp } from '../app.fixture';
import { CSRF_HEADER } from '../csrf-header';
import { SLUG, THREAD_ID } from '../domain.fixture';
import { fakeEnv, fakeExecutionContext } from '../env.fixture';
import { fakeServices } from '../services/fake.fixture';
import type { HonoEnv, TopicService } from '../services/types';
import { topicRoutes } from './topics';

const ID = 7 as TopicID;

const topic: Topic = { id: ID, threadID: THREAD_ID, board: SLUG, title: 'first', ask: 'tell us', startedAt: 1, endsAt: 5, postCount: 12 };

const writeHeaders = { origin: 'http://localhost', [CSRF_HEADER]: '1', 'content-type': 'application/json' };
const endRequest = (body: unknown = {}, headers: Record<string, string> = writeHeaders): RequestInit => ({ method: 'DELETE', headers, body: JSON.stringify(body) });
const endOf = () => vi.fn<TopicService['end']>(() => okAsync(undefined));

describe('GET /api/topics', () => {
  it('answers the time and the fields of a topic, and nothing about who set or ended it', async () => {
    const stored = { ...topic, createdBy: 'admin@example.test', endedBy: 'admin@example.test', joined: true };

    const res = await requestApp('/api/topics', { topic: { list: () => okAsync({ now: 3, topics: [stored] }) } });

    expect([res.status, await res.json()]).toEqual([200, { now: 3, topics: [topic] }]);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });

  it('maps storage down to 503, which is not cached either', async () => {
    const res = await requestApp('/api/topics', { topic: { list: () => errAsync(new StorageUnavailableError()) } });

    expect([res.status, await res.json()]).toEqual([503, { error: 'STORAGE_UNAVAILABLE' }]);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });
});

describe('DELETE /api/topics/:id (admins, from the page)', () => {
  it('ends the topic through the same service as end_topic, as the verified principal', async () => {
    const end = endOf();

    const res = await requestApp('/api/topics/7', { topic: { end } }, endRequest());

    expect([res.status, await res.json()]).toEqual([200, { ended: { topicID: 7 } }]);
    expect(end).toHaveBeenCalledExactlyOnceWith('dev@localhost', ID);
  });

  it.each<[string, Record<string, string>]>([
    ['no Origin', { [CSRF_HEADER]: '1', 'content-type': 'application/json' }],
    ['another Origin', { ...writeHeaders, origin: 'https://evil.example' }],
    ['no custom header', { origin: 'http://localhost', 'content-type': 'application/json' }],
    ['a form body', { ...writeHeaders, 'content-type': 'application/x-www-form-urlencoded' }],
  ])('refuses a request with %s before the service', async (_name, headers) => {
    const end = endOf();

    const res = await requestApp('/api/topics/7', { topic: { end } }, endRequest({}, headers));

    expect([res.status, await res.json()]).toEqual([403, { error: 'FORBIDDEN' }]);
    expect(end).not.toHaveBeenCalled();
  });

  it.each([
    ['a non-admin', new ForbiddenError('end_topic'), 403],
    ['an id no topic has', new TopicNotFoundError(ID), 404],
    ['storage down', new StorageUnavailableError(), 503],
  ])('maps %s', async (_name, error, status) => {
    const res = await requestApp('/api/topics/7', { topic: { end: () => errAsync(error) } }, endRequest());

    expect([res.status, await res.json()]).toEqual([status, { error: error.code }]);
  });

  it.each(['0', '1.5', 'abc'])('rejects the topic id %j', async (id) => {
    const end = endOf();

    const res = await requestApp(`/api/topics/${id}`, { topic: { end } }, endRequest());

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'VALIDATION_FAILED', details: [{ path: 'id' }] });
    expect(end).not.toHaveBeenCalled();
  });

  it('takes no fields in the body', async () => {
    const end = endOf();

    const res = await requestApp('/api/topics/7', { topic: { end } }, endRequest({ reason: 'r' }));

    expect(res.status).toBe(400);
    expect(end).not.toHaveBeenCalled();
  });

  it('answers 401 without a principal', async () => {
    const end = endOf();
    const app = new Hono<HonoEnv>()
      .use(async (c, next) => {
        c.set('services', fakeServices({ topic: { end } }));
        return next();
      })
      .route('/api/topics', topicRoutes);

    const res = await app.request('/api/topics/7', endRequest(), fakeEnv(), fakeExecutionContext());

    expect([res.status, await res.json()]).toEqual([401, { error: 'UNAUTHORIZED' }]);
    expect(end).not.toHaveBeenCalled();
  });
});
