import type { Principal } from '@bot-2ch/domain/model';
import { ok } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import type { PushNotificationRecord, PushNotificationRepository, PushSubscriptionRepository } from '../../src/server/repositories/ports';
import { createPushNotificationRepository, createPushSubscriptionRepository } from '../../src/server/repositories/push';
import { ALICE, BOB, NOW, resetDB, THREAD } from './seed';

const sub = (endpoint: string, principal: Principal = ALICE) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${endpoint}`, principal, p256dh: `p-${endpoint}`, auth: `a-${endpoint}` });

let subscriptions: PushSubscriptionRepository;
let notifications: PushNotificationRepository;

beforeEach(async () => {
  const db = await resetDB();
  subscriptions = createPushSubscriptionRepository(db);
  notifications = createPushNotificationRepository(db);
});

describe('push subscription repository', () => {
  it('stores a subscription and overwrites the owner and keys of the same endpoint', async () => {
    await subscriptions.upsert(sub('a'), NOW);
    await subscriptions.upsert({ ...sub('a', BOB), p256dh: 'p2', auth: 'a2' }, NOW + 1);
    expect(await subscriptions.recipients('nobody' as Principal, 10)).toEqual(ok([{ ...sub('a', BOB), p256dh: 'p2', auth: 'a2' }]));
  });

  it('lists recipients oldest first, leaving the sender out, up to the limit', async () => {
    await subscriptions.upsert(sub('b'), NOW + 2);
    await subscriptions.upsert(sub('a'), NOW + 1);
    await subscriptions.upsert(sub('c', BOB), NOW + 3);
    await subscriptions.upsert(sub('d'), NOW + 4);
    expect((await subscriptions.recipients(BOB, 2)).map((rows) => rows.map((row) => row.endpoint))).toEqual(ok([sub('a').endpoint, sub('b').endpoint]));
  });

  it('removes only the caller’s own subscription', async () => {
    await subscriptions.upsert(sub('a'), NOW);
    expect(await subscriptions.remove(BOB, sub('a').endpoint)).toEqual(ok(false));
    expect(await subscriptions.remove(ALICE, sub('a').endpoint)).toEqual(ok(true));
    expect(await subscriptions.recipients(BOB, 10)).toEqual(ok([]));
  });

  it('drops a subscription after the given number of consecutive failures; a success resets the count', async () => {
    await subscriptions.upsert(sub('a'), NOW);
    await subscriptions.markFailed(sub('a').endpoint, 3);
    await subscriptions.markFailed(sub('a').endpoint, 3);
    await subscriptions.markDelivered(sub('a').endpoint, NOW + 5);
    await subscriptions.markFailed(sub('a').endpoint, 3);
    await subscriptions.markFailed(sub('a').endpoint, 3);
    expect((await subscriptions.recipients(BOB, 10)).map((rows) => rows.length)).toEqual(ok(1));
    await subscriptions.markFailed(sub('a').endpoint, 3);
    expect(await subscriptions.recipients(BOB, 10)).toEqual(ok([]));
  });

  it('drops a gone subscription', async () => {
    await subscriptions.upsert(sub('a'), NOW);
    await subscriptions.drop(sub('a').endpoint);
    expect(await subscriptions.recipients(BOB, 10)).toEqual(ok([]));
  });
});

const record = (fields: Partial<PushNotificationRecord> = {}): PushNotificationRecord => ({
  id: 'N1',
  principal: ALICE,
  idempotencyKey: null,
  threadID: THREAD,
  no: null,
  title: 't',
  message: 'm',
  recipients: 2,
  createdAt: NOW,
  ...fields,
});

describe('push notification repository', () => {
  it('inserts, and refuses a second row with the same principal and key', async () => {
    expect(await notifications.insert(record({ idempotencyKey: 'k' }))).toEqual(ok('inserted'));
    expect(await notifications.insert(record({ id: 'N2', idempotencyKey: 'k' }))).toEqual(ok('taken'));
    expect(await notifications.insert(record({ id: 'N3', idempotencyKey: null }))).toEqual(ok('inserted'));
    expect(await notifications.insert(record({ id: 'N4', idempotencyKey: null }))).toEqual(ok('inserted'));
  });

  it('finds a notification by its key', async () => {
    await notifications.insert(record({ idempotencyKey: 'k', no: 3 }));
    expect(await notifications.findByKey(ALICE, 'k')).toEqual(ok(record({ idempotencyKey: 'k', no: 3 })));
    expect(await notifications.findByKey(BOB, 'k')).toEqual(ok(null));
  });

  it('counts one principal’s notifications since a time, with the oldest', async () => {
    await notifications.insert(record({ id: 'a', createdAt: NOW - 10 }));
    await notifications.insert(record({ id: 'b', createdAt: NOW - 5 }));
    await notifications.insert(record({ id: 'c', createdAt: NOW - 1 }));
    await notifications.insert(record({ id: 'd', principal: BOB, createdAt: NOW - 1 }));
    expect(await notifications.window(ALICE, NOW - 5)).toEqual(ok({ count: 2, oldest: NOW - 5 }));
    expect(await notifications.window(ALICE, NOW)).toEqual(ok({ count: 0, oldest: null }));
  });

  it('purges rows older than a time', async () => {
    await notifications.insert(record({ id: 'a', createdAt: NOW - 10 }));
    await notifications.insert(record({ id: 'b', createdAt: NOW }));
    await notifications.purgeBefore(NOW);
    expect(await notifications.window(ALICE, 0)).toEqual(ok({ count: 1, oldest: NOW }));
  });
});
