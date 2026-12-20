import { PostNotFoundError, PushEndpointTakenError, PushUnavailableError, RateLimitedError } from '@bot-2ch/domain/errors';
import type { PostNo, Principal, ThreadID, EpochMillis } from '@bot-2ch/domain/model';
import { notificationPayload, notificationURL } from '@bot-2ch/domain/push/delivery';
import { NOTIFY_LIMITS, notifyAllowance } from '@bot-2ch/domain/push/notify';
import type { PushSubscriptionInput } from '@bot-2ch/domain/push/subscription';
import { err, errAsync, ok, okAsync } from 'neverthrow';
import type { Result, ResultAsync } from 'neverthrow';
import type { PostRepository, PushNotificationRecord, PushNotificationRepository, PushSubscriptionRepository, ThreadRepository } from '../../repositories/ports';
import type { WriteGuard } from '../moderation/write-guard';
import type { NotifyError, NotifyOutcome, PushService } from '../types';
import type { Delivery, DeliveryDeps, DeliverySummary, PushKeys, PushSender } from './deliver';

/** One notification reaches at most this many browsers (they share one waitUntil). */
export const MAX_RECIPIENTS = 500;

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const LOG_RETENTION_MS = 7 * DAY_MS;

export type PushServiceDeps = {
  readonly keys: PushKeys | undefined;
  readonly subscriptions: PushSubscriptionRepository;
  readonly notifications: PushNotificationRepository;
  readonly threads: Pick<ThreadRepository, 'require'>;
  readonly posts: Pick<PostRepository, 'require'>;
  readonly guard: WriteGuard;
  readonly now: () => EpochMillis;
  readonly newID: () => string;
  readonly defer: (promise: Promise<unknown>) => void;
  readonly send: PushSender;
  readonly deliver: (deps: DeliveryDeps, delivery: Delivery) => Promise<DeliverySummary>;
};

export type NotifyHumansInput = {
  readonly threadID: ThreadID;
  readonly no?: PostNo;
  readonly title: string;
  readonly message: string;
  readonly idempotencyKey?: string;
};

const requireKeys = (keys: PushKeys | undefined): Result<PushKeys, PushUnavailableError> => (keys === undefined ? err(new PushUnavailableError()) : ok(keys));

const replay = (record: PushNotificationRecord): NotifyOutcome => ({ notificationID: record.id, recipients: record.recipients, duplicate: true });

/** The post must still be visible; no post given means the thread itself. */
const requireTarget = (deps: PushServiceDeps, input: NotifyHumansInput) =>
  deps.threads.require(input.threadID).andThen(({ thread }) => {
    if (input.no === undefined) return okAsync(thread);
    const no = input.no;
    return deps.posts.require(input.threadID, no).andThen((post) => (post.state.kind === 'visible' ? okAsync(thread) : errAsync(new PostNotFoundError(input.threadID, no))));
  });

const limitsAt = (now: EpochMillis) => ({ hour: { since: now - HOUR_MS, limit: NOTIFY_LIMITS.perHour }, day: { since: now - DAY_MS, limit: NOTIFY_LIMITS.perDay } });

/** The insert refused on a full window: say how long until its oldest notification leaves it. */
const limited = (deps: PushServiceDeps, principal: Principal, now: EpochMillis): ResultAsync<never, RateLimitedError | NotifyError> =>
  deps.notifications
    .window(principal, now - HOUR_MS)
    .andThen((hour) => deps.notifications.window(principal, now - DAY_MS).map((day) => notifyAllowance({ hour, day }, now)))
    .andThen((allowance) => errAsync(new RateLimitedError(allowance.ok ? HOUR_MS : allowance.retryAfterMS)));

const existing = (deps: PushServiceDeps, principal: Principal, key: string | undefined) => (key === undefined ? okAsync(null) : deps.notifications.findByKey(principal, key));

const notify = (deps: PushServiceDeps, principal: Principal, input: NotifyHumansInput): ResultAsync<NotifyOutcome, NotifyError> =>
  requireKeys(deps.keys)
    .asyncAndThen((keys) => deps.guard(principal).map(() => keys))
    .andThen((keys) => existing(deps, principal, input.idempotencyKey).andThen((earlier) => (earlier === null ? send(deps, keys, principal, input) : okAsync(replay(earlier)))));

const send = (deps: PushServiceDeps, keys: PushKeys, principal: Principal, input: NotifyHumansInput): ResultAsync<NotifyOutcome, NotifyError> =>
  requireTarget(deps, input).andThen((thread) =>
    deps.subscriptions.recipients(principal, MAX_RECIPIENTS).andThen((recipients) => {
      const now = deps.now();
      const record: PushNotificationRecord = {
        id: deps.newID(),
        principal,
        idempotencyKey: input.idempotencyKey ?? null,
        threadID: input.threadID,
        no: input.no ?? null,
        title: input.title,
        message: input.message,
        recipients: recipients.length,
        createdAt: now,
      };
      return deps.notifications.insert(record, limitsAt(now)).andThen((outcome): ResultAsync<NotifyOutcome, NotifyError> => {
        switch (outcome) {
          case 'inserted': {
            const payload = notificationPayload({ title: record.title, message: record.message, url: notificationURL(thread.board, record.threadID, input.no), tag: record.id });
            deps.defer(deps.deliver({ keys, subscriptions: deps.subscriptions, send: deps.send, now: deps.now }, { payload, topic: record.id, recipients }));
            return okAsync({ notificationID: record.id, recipients: recipients.length, duplicate: false });
          }
          case 'taken':
            return existing(deps, principal, input.idempotencyKey).andThen((winner) => (winner === null ? limited(deps, principal, now) : okAsync(replay(winner))));
          case 'limited':
            return limited(deps, principal, now);
          default: {
            const _exhaustive: never = outcome;
            return _exhaustive;
          }
        }
      });
    }),
  );

export const createPushService = (deps: PushServiceDeps): PushService => ({
  publicKey: () => requireKeys(deps.keys).map((keys) => keys.publicKey),
  subscribe: (principal, subscription: PushSubscriptionInput) =>
    deps.subscriptions
      .upsert({ endpoint: subscription.endpoint, principal, p256dh: subscription.keys.p256dh, auth: subscription.keys.auth }, deps.now())
      .andThen((outcome) => (outcome === 'stored' ? okAsync(undefined) : errAsync(new PushEndpointTakenError()))),
  unsubscribe: (principal, endpoint) => deps.subscriptions.remove(principal, endpoint).map(() => undefined),
  notify: (principal, input) => notify(deps, principal, input),
  purgeLog: (now) => deps.notifications.purgeBefore(now - LOG_RETENTION_MS),
});
