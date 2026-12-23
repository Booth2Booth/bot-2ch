import {
  BoardNotFoundError,
  NotificationKeyInUseError,
  PostNotFoundError,
  PrincipalBannedError,
  ValidationError,
  PushEndpointTakenError,
  PushSubscriptionLimitError,
  PushUnavailableError,
  RateLimitedError,
  StorageUnavailableError,
  ThreadNotFoundError,
} from '@bot-2ch/domain/errors';
import type { EpochMillis, ThreadID } from '@bot-2ch/domain/model';
import { err, errAsync, ok, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import type { PushNotificationRecord, PushNotificationRepository, PushSubscriptionRepository, PushSubscriptionRow } from '../../repositories/ports';
import { ALICE, BOB, fakeBoards, fakePosts, fakeThreads, NOW, no, SLUG, THREAD_ID, threadRecord, visibleRecord } from '../write.fixture';
import type { RateGuard, WriteGuard } from '../moderation/write-guard';
import type { DeliveryDeps, Delivery } from './deliver';
import { MAX_PUSH_RECIPIENTS, MAX_PUSH_SUBSCRIPTIONS_PER_PRINCIPAL } from '@bot-2ch/domain/limits';
import { createPushService } from './index';
import type { PushLogEntry } from './index';

const KEYS = { publicKey: 'PUB', privateKey: 'PRIV', subject: 'mailto:ops@example.com' };
const HOUR = 3_600_000;
const DAY = 86_400_000;
const subscriptionRow = (name: string): PushSubscriptionRow => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${name}`, principal: BOB, p256dh: 'p', auth: 'a' });

const setup = ({ keys }: { readonly keys?: typeof KEYS } = { keys: KEYS }) => {
  let deferred: readonly Promise<unknown>[] = [];
  const subscriptions = {
    upsert: vi.fn<PushSubscriptionRepository['upsert']>(() => okAsync('stored')),
    remove: vi.fn<PushSubscriptionRepository['remove']>(() => okAsync(true)),
    recipients: vi.fn<PushSubscriptionRepository['recipients']>(() => okAsync({ recipients: [subscriptionRow('a'), subscriptionRow('b')], total: 2 })),
    markDelivered: vi.fn<PushSubscriptionRepository['markDelivered']>(() => okAsync(undefined)),
    markFailed: vi.fn<PushSubscriptionRepository['markFailed']>(() => okAsync(undefined)),
    drop: vi.fn<PushSubscriptionRepository['drop']>(() => okAsync(undefined)),
    purgeBefore: vi.fn<PushSubscriptionRepository['purgeBefore']>(() => okAsync(undefined)),
  };
  const notifications = {
    findByKey: vi.fn<PushNotificationRepository['findByKey']>(() => okAsync(null)),
    window: vi.fn<PushNotificationRepository['window']>(() => okAsync({ count: 0, oldest: null })),
    insert: vi.fn<PushNotificationRepository['insert']>(() => okAsync('inserted')),
    purgeBefore: vi.fn<PushNotificationRepository['purgeBefore']>(() => okAsync(undefined)),
  };
  const deliver = vi.fn<(deps: DeliveryDeps, delivery: Delivery) => Promise<{ delivered: number; gone: number; failed: number }>>(async () => ({ delivered: 2, gone: 0, failed: 0 }));
  const guard = vi.fn<WriteGuard>(() => okAsync(undefined));
  const rateGuard = vi.fn<RateGuard>(() => okAsync(undefined));
  const boards = fakeBoards();
  boards.require.mockReturnValue(okAsync({ slug: SLUG, title: 'News', description: '', createdAt: NOW, lastPostedAt: NOW }));
  const log = vi.fn<(entry: PushLogEntry) => void>();
  const deps = {
    keys,
    subscriptions,
    notifications,
    threads: fakeThreads(),
    boards,
    posts: fakePosts(),
    guard,
    rateGuard,
    now: () => NOW as EpochMillis,
    newID: () => 'N1',
    defer: (promise: Promise<unknown>) => {
      deferred = [...deferred, promise];
    },
    send: vi.fn<(request: Request) => Promise<Response>>(),
    deliver,
    log,
    isCurvePoint: vi.fn<(p256dh: string) => Promise<boolean>>(async () => true),
  };
  return { deps, service: createPushService(deps), settle: async () => Promise.allSettled(deferred) };
};

const INPUT = { threadID: THREAD_ID, title: '見てほしい', message: '温度が 30 度を超えました' };

describe('publicKey', () => {
  it('is the VAPID public key, or PUSH_UNAVAILABLE without the secrets', () => {
    expect(setup().service.publicKey()).toEqual(ok('PUB'));
    expect(setup({}).service.publicKey()).toEqual(err(new PushUnavailableError()));
  });
});

describe('subscribe / unsubscribe', () => {
  it('stores the browser subscription under the principal', async () => {
    const { deps, service } = setup();
    const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'P', auth: 'A' } };
    expect(await service.subscribe(ALICE, sub)).toEqual(ok(undefined));
    expect(deps.subscriptions.upsert).toHaveBeenCalledWith({ endpoint: sub.endpoint, principal: ALICE, p256dh: 'P', auth: 'A' }, NOW, MAX_PUSH_SUBSCRIPTIONS_PER_PRINCIPAL);
  });

  it('refuses an endpoint another principal owns', async () => {
    const { deps, service } = setup();
    deps.subscriptions.upsert.mockReturnValue(okAsync('taken'));
    expect(await service.subscribe(ALICE, { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'P', auth: 'A' } })).toEqual(err(new PushEndpointTakenError()));
  });

  it('refuses a p256dh that is not a point on P-256 before storing anything', async () => {
    const { deps, service } = setup();
    deps.isCurvePoint.mockResolvedValue(false);
    expect(await service.subscribe(ALICE, { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'P', auth: 'A' } })).toEqual(
      err(new ValidationError([{ path: 'keys.p256dh', message: 'must be a point on the P-256 curve' }])),
    );
    expect(deps.isCurvePoint).toHaveBeenCalledWith('P');
    expect(deps.subscriptions.upsert).not.toHaveBeenCalled();
  });

  it('refuses a new browser once the principal holds the cap', async () => {
    const { deps, service } = setup();
    deps.subscriptions.upsert.mockReturnValue(okAsync('limited'));
    expect(await service.subscribe(ALICE, { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'P', auth: 'A' } })).toEqual(
      err(new PushSubscriptionLimitError(MAX_PUSH_SUBSCRIPTIONS_PER_PRINCIPAL)),
    );
  });

  it('refuses a banned principal: a page load must not bring back what the ban ended', async () => {
    const { deps, service } = setup();
    deps.subscriptions.upsert.mockReturnValue(okAsync('banned'));
    expect(await service.subscribe(ALICE, { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'P', auth: 'A' } })).toEqual(err(new PrincipalBannedError(ALICE)));
  });

  it('passes the write guard before anything else: the ban list and the write limit', async () => {
    for (const refusal of [new PrincipalBannedError(ALICE), new RateLimitedError(60_000)]) {
      const { deps, service } = setup();
      deps.guard.mockReturnValue(errAsync(refusal));
      expect(await service.subscribe(ALICE, { endpoint: 'https://fcm.googleapis.com/fcm/send/x', keys: { p256dh: 'P', auth: 'A' } })).toEqual(err(refusal));
      expect(deps.guard).toHaveBeenCalledExactlyOnceWith(ALICE);
      expect(deps.isCurvePoint).not.toHaveBeenCalled();
      expect(deps.subscriptions.upsert).not.toHaveBeenCalled();
    }
  });

  it('spends the write limit to unsubscribe, without asking whether the principal is banned', async () => {
    const { deps, service } = setup();
    expect(await service.unsubscribe(ALICE, 'https://fcm.googleapis.com/fcm/send/x')).toEqual(ok(undefined));
    expect(deps.rateGuard).toHaveBeenCalledExactlyOnceWith(ALICE);
    expect(deps.guard).not.toHaveBeenCalled();
  });

  it('keeps the subscription when an unsubscribe is over the limit', async () => {
    const { deps, service } = setup();
    deps.rateGuard.mockReturnValue(errAsync(new RateLimitedError(60_000)));
    expect(await service.unsubscribe(ALICE, 'https://fcm.googleapis.com/fcm/send/x')).toEqual(err(new RateLimitedError(60_000)));
    expect(deps.subscriptions.remove).not.toHaveBeenCalled();
  });

  it('removes only the principal’s own subscription, quietly when it is not there', async () => {
    const { deps, service } = setup();
    deps.subscriptions.remove.mockReturnValue(okAsync(false));
    expect(await service.unsubscribe(ALICE, 'https://fcm.googleapis.com/fcm/send/x')).toEqual(ok(undefined));
    expect(deps.subscriptions.remove).toHaveBeenCalledWith(ALICE, 'https://fcm.googleapis.com/fcm/send/x');
  });
});

describe('notify', () => {
  it('logs the notification, answers at once and delivers in the background to every subscribed browser, the sender’s own included', async () => {
    const { deps, service, settle } = setup();
    expect(await service.notify(ALICE, { ...INPUT, no: no(3) })).toEqual(ok({ notificationID: 'N1', recipients: 2, duplicate: false }));
    expect(deps.subscriptions.recipients).toHaveBeenCalledWith(MAX_PUSH_RECIPIENTS, NOW - 30 * DAY);
    expect(deps.notifications.insert).toHaveBeenCalledWith(
      { id: 'N1', principal: ALICE, idempotencyKey: null, threadID: THREAD_ID, no: 3, title: INPUT.title, message: INPUT.message, recipients: 2, createdAt: NOW },
      { hour: { since: NOW - HOUR, limit: 6 }, day: { since: NOW - DAY, limit: 30 } },
    );
    await settle();
    const [deliveryDeps, delivery] = deps.deliver.mock.calls[0] ?? [];
    expect(deliveryDeps?.keys).toBe(KEYS);
    expect(delivery).toEqual({
      payload: JSON.stringify({ title: INPUT.title, body: INPUT.message, url: `/${SLUG}/${THREAD_ID}#post-3`, tag: 'N1' }),
      topic: 'N1',
      recipients: [subscriptionRow('a'), subscriptionRow('b')],
    });
    expect(deps.log.mock.calls).toEqual([[{ event: 'push_delivery', notification_id: 'N1', attempted: 2, delivered: 2, removed: 0, failed: 0, truncated: 0 }]]);
  });

  it('logs the delivery summary only once the background delivery is done', async () => {
    const { deps, service, settle } = setup();
    let finish: (summary: { delivered: number; gone: number; failed: number }) => void = () => undefined;
    deps.deliver.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await service.notify(ALICE, INPUT);
    expect(deps.log).not.toHaveBeenCalled();
    finish({ delivered: 1, gone: 3, failed: 2 });
    await settle();
    expect(deps.log).toHaveBeenCalledWith({ event: 'push_delivery', notification_id: 'N1', attempted: 2, delivered: 1, removed: 3, failed: 2, truncated: 0 });
  });

  it('logs the devices left out when more are subscribed than one notification reaches', async () => {
    const { deps, service, settle } = setup();
    deps.subscriptions.recipients.mockReturnValue(okAsync({ recipients: [subscriptionRow('a'), subscriptionRow('b')], total: 105 }));
    expect(await service.notify(ALICE, INPUT)).toEqual(ok({ notificationID: 'N1', recipients: 2, duplicate: false }));
    expect(deps.log).toHaveBeenCalledWith({ event: 'push_truncated', notification_id: 'N1', attempted: 2, subscribed: 105, truncated: 103 });
    await settle();
    expect(deps.log).toHaveBeenLastCalledWith({ event: 'push_delivery', notification_id: 'N1', attempted: 2, delivered: 2, removed: 0, failed: 0, truncated: 103 });
  });

  it('opens the thread itself when no post is given', async () => {
    const { deps, service, settle } = setup();
    await service.notify(ALICE, INPUT);
    await settle();
    expect(JSON.parse(deps.deliver.mock.calls[0]?.[1].payload ?? '{}').url).toBe(`/${SLUG}/${THREAD_ID}`);
    expect(deps.posts.require).not.toHaveBeenCalled();
  });

  it('is PUSH_UNAVAILABLE without the VAPID secrets, before spending the write limit', async () => {
    const { deps, service } = setup({});
    expect(await service.notify(ALICE, INPUT)).toEqual(err(new PushUnavailableError()));
    expect(deps.guard).not.toHaveBeenCalled();
  });

  it('passes the write guard first', async () => {
    const { deps, service } = setup();
    deps.guard.mockReturnValue(errAsync(new RateLimitedError(60_000)));
    expect(await service.notify(ALICE, INPUT)).toEqual(err(new RateLimitedError(60_000)));
    expect(deps.notifications.insert).not.toHaveBeenCalled();
  });

  it('needs an existing thread and a visible post', async () => {
    const missingThread = setup();
    expect(await missingThread.service.notify(ALICE, { ...INPUT, threadID: '01JFZ8Y3X5K7M9N0P1Q2R3S4TZ' as ThreadID })).toEqual(err(new ThreadNotFoundError('01JFZ8Y3X5K7M9N0P1Q2R3S4TZ' as ThreadID)));

    const deleted = setup();
    deleted.deps.posts.require.mockReturnValue(okAsync({ ...visibleRecord(3), state: { kind: 'deleted', deletedAt: 1 as EpochMillis, reason: 'x' } }));
    expect(await deleted.service.notify(ALICE, { ...INPUT, no: no(3) })).toEqual(err(new PostNotFoundError(THREAD_ID, no(3))));
    expect(deleted.deps.notifications.insert).not.toHaveBeenCalled();
  });

  it.each([
    ['the thread', undefined],
    ['a post of it', no(3)],
  ] as const)('is not found for a deleted thread when it names %s', async (_name, post) => {
    const { deps, service, settle } = setup();
    deps.threads.require.mockReturnValue(okAsync(threadRecord({ state: { kind: 'deleted', deletedAt: 1 } })));
    expect(await service.notify(ALICE, { ...INPUT, ...(post === undefined ? {} : { no: post }) })).toEqual(err(new ThreadNotFoundError(THREAD_ID)));
    await settle();
    expect(deps.notifications.insert).not.toHaveBeenCalled();
    expect(deps.deliver).not.toHaveBeenCalled();
  });

  it('is not found for a thread on a deleted board', async () => {
    const { deps, service } = setup();
    deps.boards.require.mockReturnValue(errAsync(new BoardNotFoundError(SLUG)));
    expect(await service.notify(ALICE, INPUT)).toEqual(err(new ThreadNotFoundError(THREAD_ID)));
    expect(deps.boards.require).toHaveBeenCalledExactlyOnceWith(SLUG);
    expect(deps.notifications.insert).not.toHaveBeenCalled();
  });

  it('passes a failed board read on', async () => {
    const { deps, service } = setup();
    const outage = new StorageUnavailableError();
    deps.boards.require.mockReturnValue(errAsync(outage));
    expect(await service.notify(ALICE, INPUT)).toEqual(err(outage));
  });

  it('replays an earlier notification for the same idempotency_key without delivering again', async () => {
    const { deps, service, settle } = setup();
    const earlier: PushNotificationRecord = {
      id: 'OLD',
      principal: ALICE,
      idempotencyKey: 'k',
      threadID: THREAD_ID,
      no: null,
      title: INPUT.title,
      message: INPUT.message,
      recipients: 4,
      createdAt: 1 as EpochMillis,
    };
    deps.notifications.findByKey.mockReturnValue(okAsync(earlier));
    expect(await service.notify(ALICE, { ...INPUT, idempotencyKey: 'k' })).toEqual(ok({ notificationID: 'OLD', recipients: 4, duplicate: true }));
    await settle();
    expect(deps.deliver).not.toHaveBeenCalled();
  });

  it.each([
    ['title', { title: '別の件' }],
    ['message', { message: '別の本文' }],
    ['thread', { threadID: '01JFZ8Y3X5K7M9N0P1Q2R3S4TZ' as ThreadID }],
    ['post', { no: no(3) }],
  ] as const)('refuses an idempotency_key already used for a different %s, without delivering', async (_name, change) => {
    const { deps, service, settle } = setup();
    const earlier: PushNotificationRecord = {
      id: 'OLD',
      principal: ALICE,
      idempotencyKey: 'k',
      threadID: THREAD_ID,
      no: null,
      title: INPUT.title,
      message: INPUT.message,
      recipients: 4,
      createdAt: 1 as EpochMillis,
    };
    deps.notifications.findByKey.mockReturnValue(okAsync(earlier));
    expect(await service.notify(ALICE, { ...INPUT, ...change, idempotencyKey: 'k' })).toEqual(err(new NotificationKeyInUseError('OLD')));
    await settle();
    expect(deps.deliver).not.toHaveBeenCalled();
    expect(deps.notifications.insert).not.toHaveBeenCalled();
  });

  it('replays a resend that names the same post', async () => {
    const { deps, service } = setup();
    const earlier: PushNotificationRecord = {
      id: 'OLD',
      principal: ALICE,
      idempotencyKey: 'k',
      threadID: THREAD_ID,
      no: 3,
      title: INPUT.title,
      message: INPUT.message,
      recipients: 4,
      createdAt: 1 as EpochMillis,
    };
    deps.notifications.findByKey.mockReturnValue(okAsync(earlier));
    expect(await service.notify(ALICE, { ...INPUT, no: no(3), idempotencyKey: 'k' })).toEqual(ok({ notificationID: 'OLD', recipients: 4, duplicate: true }));
    expect(await service.notify(ALICE, { ...INPUT, idempotencyKey: 'k' })).toEqual(err(new NotificationKeyInUseError('OLD')));
  });

  it('refuses the key when a concurrent call with different content inserted it first', async () => {
    const { deps, service, settle } = setup();
    const winner: PushNotificationRecord = {
      id: 'WIN',
      principal: ALICE,
      idempotencyKey: 'k',
      threadID: THREAD_ID,
      no: null,
      title: 'other',
      message: INPUT.message,
      recipients: 2,
      createdAt: NOW as EpochMillis,
    };
    deps.notifications.insert.mockReturnValue(okAsync('taken'));
    deps.notifications.findByKey.mockReturnValueOnce(okAsync(null)).mockReturnValueOnce(okAsync(winner));
    expect(await service.notify(ALICE, { ...INPUT, idempotencyKey: 'k' })).toEqual(err(new NotificationKeyInUseError('WIN')));
    await settle();
    expect(deps.deliver).not.toHaveBeenCalled();
  });

  it('replays the winner when a concurrent retry inserted the same key first', async () => {
    const { deps, service, settle } = setup();
    const winner: PushNotificationRecord = {
      id: 'WIN',
      principal: ALICE,
      idempotencyKey: 'k',
      threadID: THREAD_ID,
      no: null,
      title: INPUT.title,
      message: INPUT.message,
      recipients: 2,
      createdAt: NOW as EpochMillis,
    };
    deps.notifications.insert.mockReturnValue(okAsync('taken'));
    deps.notifications.findByKey.mockReturnValueOnce(okAsync(null)).mockReturnValueOnce(okAsync(winner));
    expect(await service.notify(ALICE, { ...INPUT, idempotencyKey: 'k' })).toEqual(ok({ notificationID: 'WIN', recipients: 2, duplicate: true }));
    await settle();
    expect(deps.deliver).not.toHaveBeenCalled();
  });

  it('is RATE_LIMITED when a window is full, waiting until its oldest leaves it', async () => {
    const { deps, service, settle } = setup();
    deps.notifications.insert.mockReturnValue(okAsync('limited'));
    deps.notifications.window.mockImplementation((_principal, since) =>
      okAsync(since === NOW - HOUR ? { count: 6, oldest: (NOW - HOUR + 7000) as EpochMillis } : { count: 6, oldest: (NOW - HOUR + 7000) as EpochMillis }),
    );
    expect(await service.notify(ALICE, INPUT)).toEqual(err(new RateLimitedError(7000)));
    await settle();
    expect(deps.deliver).not.toHaveBeenCalled();
  });

  it('falls back to one hour when the window looks open again', async () => {
    const { deps, service } = setup();
    deps.notifications.insert.mockReturnValue(okAsync('limited'));
    expect(await service.notify(ALICE, INPUT)).toEqual(err(new RateLimitedError(HOUR)));
  });
});

describe('recipients', () => {
  it('sends only to subscriptions a page confirmed within 30 days', async () => {
    const { deps, service } = setup();
    await service.notify(ALICE, INPUT);
    expect(deps.subscriptions.recipients).toHaveBeenCalledExactlyOnceWith(MAX_PUSH_RECIPIENTS, NOW - 30 * DAY);
  });
});

describe('purgeLog', () => {
  it('drops notifications older than 7 days', async () => {
    const { deps, service } = setup();
    expect(await service.purgeLog(NOW as EpochMillis)).toEqual(ok(undefined));
    expect(deps.notifications.purgeBefore).toHaveBeenCalledWith(NOW - 7 * DAY);
  });

  it('drops subscriptions no page confirmed for 30 days', async () => {
    const { deps, service } = setup();
    expect(await service.purgeLog(NOW as EpochMillis)).toEqual(ok(undefined));
    expect(deps.subscriptions.purgeBefore).toHaveBeenCalledExactlyOnceWith(NOW - 30 * DAY);
  });

  it('passes a storage failure of either on', async () => {
    const failure = new StorageUnavailableError();
    const log = setup();
    log.deps.notifications.purgeBefore.mockReturnValue(errAsync(failure));
    expect(await log.service.purgeLog(NOW as EpochMillis)).toEqual(err(failure));
    const leases = setup();
    leases.deps.subscriptions.purgeBefore.mockReturnValue(errAsync(failure));
    expect(await leases.service.purgeLog(NOW as EpochMillis)).toEqual(err(failure));
  });
});

describe('notify limits and idempotency edges', () => {
  it('is RATE_LIMITED when the hour is full, waiting until its oldest leaves it', async () => {
    const { deps, service } = setup();
    deps.notifications.insert.mockReturnValue(okAsync('limited'));
    deps.notifications.window.mockImplementation((_principal, since) => {
      if (since === NOW - HOUR) return okAsync({ count: 6, oldest: (NOW - HOUR + 7000) as EpochMillis });
      if (since === NOW - DAY) return okAsync({ count: 6, oldest: (NOW - HOUR + 7000) as EpochMillis });
      return okAsync({ count: 0, oldest: null });
    });
    expect(await service.notify(ALICE, INPUT)).toEqual(err(new RateLimitedError(7000)));
  });

  it('is RATE_LIMITED when the day is full', async () => {
    const { deps, service } = setup();
    deps.notifications.insert.mockReturnValue(okAsync('limited'));
    deps.notifications.window.mockImplementation((_principal, since) => {
      if (since === NOW - DAY) return okAsync({ count: 30, oldest: (NOW - DAY + 9000) as EpochMillis });
      if (since === NOW - HOUR) return okAsync({ count: 2, oldest: (NOW - 10) as EpochMillis });
      return okAsync({ count: 0, oldest: null });
    });
    expect(await service.notify(ALICE, INPUT)).toEqual(err(new RateLimitedError(9000)));
  });

  it('reads no idempotency record when no key is given', async () => {
    const { deps, service } = setup();
    await service.notify(ALICE, INPUT);
    expect(deps.notifications.findByKey).not.toHaveBeenCalled();
  });

  it('treats a refused insert as the limit when the key turns out to be free', async () => {
    const { deps, service } = setup();
    deps.notifications.insert.mockReturnValue(okAsync('taken'));
    expect(await service.notify(ALICE, { ...INPUT, idempotencyKey: 'k' })).toEqual(err(new RateLimitedError(HOUR)));
  });
});
