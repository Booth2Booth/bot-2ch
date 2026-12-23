import { env } from 'cloudflare:workers';
import type { Principal } from '@bot-2ch/domain/model';
import { ok } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import type { PushNotificationRecord, PushNotificationRepository, PushSubscriptionRepository } from '../../src/server/repositories/ports';
import { createPushNotificationRepository, createPushSubscriptionRepository } from '../../src/server/repositories/push';
import { toBase64URL } from '../../src/server/services/push/base64url';
import { isP256Point } from '../../src/server/services/push/point';
import { countingRoundTrips } from './round-trips';
import { ALICE, BOB, NOW, resetDB, THREAD } from './seed';

const sub = (endpoint: string, principal: Principal = ALICE) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${endpoint}`, principal, p256dh: `p-${endpoint}`, auth: `a-${endpoint}` });

const CAP = 10;

/** Every row is confirmed since then. */
const EVER = 0;

let subscriptions: PushSubscriptionRepository;
let notifications: PushNotificationRepository;
let freshDB: Awaited<ReturnType<typeof resetDB>>;

beforeEach(async () => {
  freshDB = await resetDB();
  subscriptions = createPushSubscriptionRepository(freshDB);
  notifications = createPushNotificationRepository(freshDB);
});

describe('push subscription repository', () => {
  it('stores a subscription, and lets its owner rotate the keys', async () => {
    expect(await subscriptions.upsert(sub('a'), NOW, CAP)).toEqual(ok('stored'));
    expect(await subscriptions.upsert({ ...sub('a'), p256dh: 'p2', auth: 'a2' }, NOW + 1, CAP)).toEqual(ok('stored'));
    expect(await subscriptions.recipients(10, EVER)).toEqual(ok({ recipients: [{ ...sub('a'), p256dh: 'p2', auth: 'a2' }], total: 1 }));
  });

  it('refuses another principal taking over an endpoint, leaving the owner’s row unchanged', async () => {
    await subscriptions.upsert(sub('a'), NOW, CAP);
    expect(await subscriptions.upsert({ ...sub('a', BOB), p256dh: 'evil', auth: 'evil' }, NOW + 1, CAP)).toEqual(ok('taken'));
    expect(await subscriptions.recipients(10, EVER)).toEqual(ok({ recipients: [sub('a')], total: 1 }));
  });

  const endpointsOf = async (limit: number, since = EVER) =>
    (await subscriptions.recipients(limit, since)).map(({ recipients, total }) => ({ names: recipients.map((row) => row.endpoint.replace(sub('').endpoint, '')), total }));

  it('takes the most recently confirmed device of each principal first, then the second ones, up to the limit', async () => {
    const CAROL = 'carol' as Principal;
    for (const [name, principal, at] of [
      ['a1', ALICE, 1],
      ['a2', ALICE, 2],
      ['a3', ALICE, 3],
      ['b1', BOB, 10],
      ['b2', BOB, 9],
      ['c1', CAROL, 5],
    ] as const) {
      await subscriptions.upsert(sub(name, principal), NOW + at, CAP);
    }
    expect(await endpointsOf(10)).toEqual(ok({ names: ['b1', 'c1', 'a3', 'b2', 'a2', 'a1'], total: 6 }));
    expect(await endpointsOf(3)).toEqual(ok({ names: ['b1', 'c1', 'a3'], total: 6 }));
  });

  it('reaches a principal with one old device even when others hold more devices than the limit', async () => {
    await subscriptions.upsert(sub('old', 'zoe' as Principal), NOW, CAP);
    for (const index of Array.from({ length: CAP }, (_, n) => n)) {
      await subscriptions.upsert(sub(`a${index}`), NOW + 1 + index, CAP);
      await subscriptions.upsert(sub(`b${index}`, BOB), NOW + 1 + index, CAP);
    }
    expect(await endpointsOf(3)).toEqual(ok({ names: ['a9', 'b9', 'old'], total: 21 }));
  });

  it('breaks ties by the endpoint, so the choice is the same every time', async () => {
    for (const [name, principal] of [
      ['d', BOB],
      ['b', ALICE],
      ['a', BOB],
      ['c', ALICE],
    ] as const) {
      await subscriptions.upsert(sub(name, principal), NOW, CAP);
    }
    expect(await endpointsOf(10)).toEqual(ok({ names: ['a', 'b', 'c', 'd'], total: 4 }));
  });

  it('ranks by when a device was confirmed, not by when it was made, and never by a lapsed one', async () => {
    await subscriptions.upsert(sub('first'), NOW, CAP);
    await subscriptions.upsert(sub('second'), NOW + 1, CAP);
    await subscriptions.upsert(sub('first'), NOW + 5, CAP);
    await subscriptions.upsert(sub('bob', BOB), NOW + 3, CAP);
    await env.DB.prepare('UPDATE push_subscriptions SET last_confirmed_at = NULL WHERE endpoint = ?').bind(sub('second').endpoint).run();
    expect(await endpointsOf(10)).toEqual(ok({ names: ['first', 'bob', 'second'], total: 3 }));
    expect(await endpointsOf(10, NOW + 3)).toEqual(ok({ names: ['first', 'bob'], total: 2 }));
  });

  it('removes only the caller’s own subscription', async () => {
    await subscriptions.upsert(sub('a'), NOW, CAP);
    expect(await subscriptions.remove(BOB, sub('a').endpoint)).toEqual(ok(false));
    expect(await subscriptions.remove(ALICE, sub('a').endpoint)).toEqual(ok(true));
    expect(await subscriptions.recipients(10, EVER)).toEqual(ok({ recipients: [], total: 0 }));
  });

  it('drops a subscription after the given number of consecutive failures; a success resets the count', async () => {
    await subscriptions.upsert(sub('a'), NOW, CAP);
    await subscriptions.markFailed(sub('a').endpoint, 3);
    await subscriptions.markFailed(sub('a').endpoint, 3);
    await subscriptions.markDelivered(sub('a').endpoint, NOW + 5);
    await subscriptions.markFailed(sub('a').endpoint, 3);
    await subscriptions.markFailed(sub('a').endpoint, 3);
    expect((await subscriptions.recipients(10, EVER)).map(({ recipients }) => recipients.length)).toEqual(ok(1));
    await subscriptions.markFailed(sub('a').endpoint, 3);
    expect(await subscriptions.recipients(10, EVER)).toEqual(ok({ recipients: [], total: 0 }));
  });

  it('refuses a new endpoint once the principal holds the cap, but still lets the owner rotate one it holds', async () => {
    await subscriptions.upsert(sub('a'), NOW, 2);
    await subscriptions.upsert(sub('b'), NOW + 1, 2);
    expect(await subscriptions.upsert(sub('c'), NOW + 2, 2)).toEqual(ok('limited'));
    expect(await subscriptions.upsert({ ...sub('b'), p256dh: 'p2', auth: 'a2' }, NOW + 3, 2)).toEqual(ok('stored'));
    expect(await subscriptions.upsert(sub('c', BOB), NOW + 4, 2)).toEqual(ok('stored'));
    expect(await subscriptions.upsert(sub('a', BOB), NOW + 5, 2)).toEqual(ok('taken'));
    expect((await subscriptions.recipients(10, EVER)).map(({ recipients }) => recipients.map((row) => [row.endpoint, row.p256dh]))).toEqual(
      ok([
        [sub('c').endpoint, sub('c').p256dh],
        [sub('b').endpoint, 'p2'],
        [sub('a').endpoint, sub('a').p256dh],
      ]),
    );
  });

  it('decides a refusal (taken or limited) in the same round trip as the insert, so no write can slip between them', async () => {
    await subscriptions.upsert(sub('a', BOB), NOW, CAP);
    for (const [endpoint, cap, reason] of [
      ['a', CAP, 'taken'],
      ['b', 0, 'limited'],
    ] as const) {
      const { db, trips } = countingRoundTrips(freshDB);
      expect(await createPushSubscriptionRepository(db).upsert(sub(endpoint), NOW + 1, cap)).toEqual(ok(reason));
      expect(trips()).toEqual(['batch']);
    }
  });

  it("is taken, not limited, when the endpoint is another principal's even with the caller over the cap", async () => {
    await subscriptions.upsert(sub('a', BOB), NOW, CAP);
    expect(await subscriptions.upsert(sub('a'), NOW + 1, 0)).toEqual(ok('taken'));
  });

  it('never lets concurrent subscriptions of one principal exceed the cap', async () => {
    const outcomes = await Promise.all(Array.from({ length: 15 }, async (_, index) => subscriptions.upsert(sub(`r${index}`), NOW + index, CAP)));
    expect(outcomes.filter((outcome) => outcome.isOk() && outcome.value === 'stored')).toHaveLength(CAP);
    expect(outcomes.filter((outcome) => outcome.isOk() && outcome.value === 'limited')).toHaveLength(5);
    expect((await subscriptions.recipients(100, EVER)).map(({ total }) => total)).toEqual(ok(CAP));
  });

  it('stores nothing for a banned principal, whatever else would refuse it', async () => {
    await subscriptions.upsert(sub('a'), NOW, CAP);
    await subscriptions.upsert(sub('b', BOB), NOW, CAP);
    await env.DB.prepare("INSERT INTO banned_principals (principal, reason, banned_by, created_at) VALUES (?, 'spam', 'admin', 1)").bind(ALICE).run();
    for (const [name, cap] of [
      ['a', CAP],
      ['b', CAP],
      ['c', CAP],
      ['c', 0],
    ] as const) {
      expect(await subscriptions.upsert({ ...sub(name), p256dh: 'new' }, NOW + 9, cap)).toEqual(ok('banned'));
    }
    expect((await subscriptions.recipients(10, EVER)).map(({ recipients }) => recipients.map((row) => row.p256dh))).toEqual(ok([sub('a').p256dh, sub('b').p256dh]));
    expect((await subscriptions.recipients(10, NOW + 1)).map(({ total }) => total)).toEqual(ok(0));
  });

  it('sends only to rows confirmed since the given time, and a page that registers again confirms its row', async () => {
    await subscriptions.upsert(sub('a'), NOW, CAP);
    await subscriptions.upsert(sub('b'), NOW + 1, CAP);
    expect((await subscriptions.recipients(10, NOW + 1)).map(({ recipients, total }) => [recipients.map((row) => row.endpoint), total])).toEqual(ok([[sub('b').endpoint], 1]));

    await subscriptions.upsert(sub('a'), NOW + 9, CAP);
    expect((await subscriptions.recipients(10, NOW + 9)).map(({ recipients }) => recipients.map((row) => row.endpoint))).toEqual(ok([sub('a').endpoint]));
  });

  it('neither a delivery nor another principal’s attempt confirms a row', async () => {
    await subscriptions.upsert(sub('a'), NOW, CAP);
    await subscriptions.markDelivered(sub('a').endpoint, NOW + 5);
    await subscriptions.upsert(sub('a', BOB), NOW + 5, CAP);
    expect(await subscriptions.recipients(10, NOW + 1)).toEqual(ok({ recipients: [], total: 0 }));
  });

  it('reads a row never confirmed (written by the code before the column) by when it was made', async () => {
    await subscriptions.upsert(sub('a'), NOW, CAP);
    await env.DB.prepare('UPDATE push_subscriptions SET last_confirmed_at = NULL').run();
    expect((await subscriptions.recipients(10, NOW)).map(({ total }) => total)).toEqual(ok(1));
    expect((await subscriptions.recipients(10, NOW + 1)).map(({ total }) => total)).toEqual(ok(0));
  });

  it('purges the rows not confirmed since a time; an expired browser that registers again is back', async () => {
    await subscriptions.upsert(sub('a'), NOW, CAP);
    await subscriptions.upsert(sub('b'), NOW + 1, CAP);
    await env.DB.prepare('UPDATE push_subscriptions SET last_confirmed_at = NULL WHERE endpoint = ?').bind(sub('b').endpoint).run();
    expect(await subscriptions.purgeBefore(NOW + 1)).toEqual(ok(undefined));
    expect((await subscriptions.recipients(10, EVER)).map(({ recipients }) => recipients.map((row) => row.endpoint))).toEqual(ok([sub('b').endpoint]));

    expect(await subscriptions.upsert(sub('a'), NOW + 9, CAP)).toEqual(ok('stored'));
    expect((await subscriptions.recipients(10, NOW + 9)).map(({ total }) => total)).toEqual(ok(1));
  });

  it('drops a gone subscription', async () => {
    await subscriptions.upsert(sub('a'), NOW, CAP);
    await subscriptions.drop(sub('a').endpoint);
    expect(await subscriptions.recipients(10, EVER)).toEqual(ok({ recipients: [], total: 0 }));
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

const OPEN = { hour: { since: 0, limit: 100 }, day: { since: 0, limit: 100 } };

describe('push notification repository', () => {
  it('inserts, and refuses a second row with the same principal and key', async () => {
    expect(await notifications.insert(record({ idempotencyKey: 'k' }), OPEN)).toEqual(ok('inserted'));
    expect(await notifications.insert(record({ id: 'N2', idempotencyKey: 'k' }), OPEN)).toEqual(ok('taken'));
    expect(await notifications.insert(record({ id: 'N3', idempotencyKey: null }), OPEN)).toEqual(ok('inserted'));
    expect(await notifications.insert(record({ id: 'N4', idempotencyKey: null }), OPEN)).toEqual(ok('inserted'));
  });

  it('refuses a row once either window is full, in the same statement', async () => {
    const hourly = { hour: { since: NOW - 100, limit: 2 }, day: { since: 0, limit: 100 } };
    expect(await notifications.insert(record({ id: 'a' }), hourly)).toEqual(ok('inserted'));
    expect(await notifications.insert(record({ id: 'b' }), hourly)).toEqual(ok('inserted'));
    expect(await notifications.insert(record({ id: 'c' }), hourly)).toEqual(ok('limited'));
    expect(await notifications.insert(record({ id: 'd', principal: BOB }), hourly)).toEqual(ok('inserted'));
    expect(await notifications.insert(record({ id: 'e' }), { hour: { since: NOW + 1, limit: 2 }, day: { since: 0, limit: 2 } })).toEqual(ok('limited'));
  });

  it('decides a refusal (taken or limited) in the same round trip as the insert, so no write can slip between them', async () => {
    await notifications.insert(record({ id: 'a', idempotencyKey: 'k' }), OPEN);
    const full = { hour: { since: 0, limit: 1 }, day: { since: 0, limit: 100 } };
    for (const [fields, limits, reason] of [
      [{ id: 'b', idempotencyKey: 'k' }, OPEN, 'taken'],
      [{ id: 'c', idempotencyKey: 'k' }, full, 'taken'],
      [{ id: 'd', idempotencyKey: 'other' }, full, 'limited'],
      [{ id: 'e', idempotencyKey: null }, full, 'limited'],
    ] as const) {
      const counting = countingRoundTrips(freshDB);
      expect(await createPushNotificationRepository(counting.db).insert(record(fields), limits)).toEqual(ok(reason));
      expect(counting.trips()).toEqual(['batch']);
    }
  });

  it('inserts in one round trip', async () => {
    const counting = countingRoundTrips(freshDB);
    expect(await createPushNotificationRepository(counting.db).insert(record({ idempotencyKey: 'k' }), OPEN)).toEqual(ok('inserted'));
    expect(counting.trips()).toEqual(['batch']);
  });

  it('a duplicate key wins over a full window', async () => {
    await notifications.insert(record({ id: 'a', idempotencyKey: 'k' }), OPEN);
    expect(await notifications.insert(record({ id: 'b', idempotencyKey: 'k' }), { hour: { since: 0, limit: 1 }, day: { since: 0, limit: 1 } })).toEqual(ok('taken'));
  });

  it('never lets concurrent inserts exceed the limit', async () => {
    const limits = { hour: { since: 0, limit: 6 }, day: { since: 0, limit: 30 } };
    const outcomes = await Promise.all(Array.from({ length: 12 }, async (_, index) => notifications.insert(record({ id: `r${index}` }), limits)));
    expect(outcomes.filter((outcome) => outcome.isOk() && outcome.value === 'inserted')).toHaveLength(6);
    expect(await notifications.window(ALICE, 0)).toEqual(ok({ count: 6, oldest: NOW }));
  });

  it('finds a notification by its key', async () => {
    await notifications.insert(record({ idempotencyKey: 'k', no: 3 }), OPEN);
    expect(await notifications.findByKey(ALICE, 'k')).toEqual(ok(record({ idempotencyKey: 'k', no: 3 })));
    expect(await notifications.findByKey(BOB, 'k')).toEqual(ok(null));
  });

  it('counts one principal’s notifications since a time, with the oldest', async () => {
    await notifications.insert(record({ id: 'a', createdAt: NOW - 10 }), OPEN);
    await notifications.insert(record({ id: 'b', createdAt: NOW - 5 }), OPEN);
    await notifications.insert(record({ id: 'c', createdAt: NOW - 1 }), OPEN);
    await notifications.insert(record({ id: 'd', principal: BOB, createdAt: NOW - 1 }), OPEN);
    expect(await notifications.window(ALICE, NOW - 5)).toEqual(ok({ count: 2, oldest: NOW - 5 }));
    expect(await notifications.window(ALICE, NOW)).toEqual(ok({ count: 0, oldest: null }));
  });

  it('purges rows older than a time', async () => {
    await notifications.insert(record({ id: 'a', createdAt: NOW - 10 }), OPEN);
    await notifications.insert(record({ id: 'b', createdAt: NOW }), OPEN);
    await notifications.purgeBefore(NOW);
    expect(await notifications.window(ALICE, 0)).toEqual(ok({ count: 1, oldest: NOW }));
  });
});

describe('isP256Point in workerd', () => {
  it('accepts a generated key and refuses a point off the curve', async () => {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
    const raw = await crypto.subtle.exportKey('raw', pair.publicKey);
    expect(raw).toBeInstanceOf(ArrayBuffer);
    expect(await isP256Point(toBase64URL(new Uint8Array(raw as ArrayBuffer)))).toBe(true);
    expect(await isP256Point(toBase64URL(new Uint8Array([4, ...Array.from({ length: 64 }, () => 7)])))).toBe(false);
  });
});
