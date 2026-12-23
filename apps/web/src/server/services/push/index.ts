import { MAX_PUSH_RECIPIENTS, MAX_PUSH_SUBSCRIPTIONS_PER_PRINCIPAL } from '@bot-2ch/domain/limits';
import {
  NotificationKeyInUseError,
  PostNotFoundError,
  PrincipalBannedError,
  ValidationError,
  PushEndpointTakenError,
  PushSubscriptionLimitError,
  PushUnavailableError,
  RateLimitedError,
} from '@bot-2ch/domain/errors';
import type { PostNo, Principal, ThreadID, EpochMillis } from '@bot-2ch/domain/model';
import { notificationPayload, notificationURL } from '@bot-2ch/domain/push/delivery';
import { NOTIFY_LIMITS, notifyAllowance } from '@bot-2ch/domain/push/notify';
import type { PushSubscriptionInput } from '@bot-2ch/domain/push/subscription';
import { err, errAsync, ok, okAsync, ResultAsync } from 'neverthrow';
import type { Result } from 'neverthrow';
import type { PostRepository, PushNotificationRecord, PushNotificationRepository, PushSubscriptionRepository } from '../../repositories/ports';
import type { RateGuard, WriteGuard } from '../moderation/write-guard';
import { requireLiveThread } from '../thread/require-live-thread';
import type { LiveThreadDeps } from '../thread/require-live-thread';
import type { NotifyError, NotifyOutcome, PushService } from '../types';
import type { Delivery, DeliveryDeps, DeliverySummary, PushKeys, PushSender } from './deliver';

/** One structured console line per event, for `wrangler tail` and Workers Logs. */
export type PushLogEntry =
  | { readonly event: 'push_truncated'; readonly notification_id: string; readonly attempted: number; readonly subscribed: number; readonly truncated: number }
  | {
      readonly event: 'push_delivery';
      readonly notification_id: string;
      readonly attempted: number;
      readonly delivered: number;
      readonly removed: number;
      readonly failed: number;
      readonly truncated: number;
    };

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const LOG_RETENTION_MS = 7 * DAY_MS;
/** Each page load confirms its browser; without one, the subscriber may have lost Access, so pushing stops. */
const SUBSCRIPTION_LEASE_MS = 30 * DAY_MS;

export type PushServiceDeps = LiveThreadDeps & {
  readonly keys: PushKeys | undefined;
  readonly subscriptions: PushSubscriptionRepository;
  readonly notifications: PushNotificationRepository;
  readonly posts: Pick<PostRepository, 'require'>;
  readonly guard: WriteGuard;
  /** Unsubscribing: a banned principal may still turn its notifications off. */
  readonly rateGuard: RateGuard;
  readonly now: () => EpochMillis;
  readonly newID: () => string;
  readonly defer: (promise: Promise<unknown>) => void;
  readonly send: PushSender;
  readonly deliver: (deps: DeliveryDeps, delivery: Delivery) => Promise<DeliverySummary>;
  readonly log: (entry: PushLogEntry) => void;
  /** Never rejects: false for a p256dh that is not a P-256 public key. */
  readonly isCurvePoint: (p256dh: string) => Promise<boolean>;
};

export type NotifyHumansInput = {
  readonly threadID: ThreadID;
  readonly no?: PostNo;
  readonly title: string;
  readonly message: string;
  readonly idempotencyKey?: string;
};

const requireKeys = (keys: PushKeys | undefined): Result<PushKeys, PushUnavailableError> => (keys === undefined ? err(new PushUnavailableError()) : ok(keys));

/** A resend repeats the same notification; anything else under the same key is refused, as post tools refuse a reused key. */
const sameNotification = (record: PushNotificationRecord, input: NotifyHumansInput): boolean =>
  record.threadID === input.threadID && record.no === (input.no ?? null) && record.title === input.title && record.message === input.message;

const replay = (record: PushNotificationRecord, input: NotifyHumansInput): Result<NotifyOutcome, NotificationKeyInUseError> =>
  sameNotification(record, input) ? ok({ notificationID: record.id, recipients: record.recipients, duplicate: true }) : err(new NotificationKeyInUseError(record.id));

/** The thread must be live and the post visible; no post given means the thread itself. */
const requireTarget = (deps: PushServiceDeps, input: NotifyHumansInput) =>
  requireLiveThread(deps, input.threadID).andThen((thread) => {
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

/** Runs under waitUntil; deliver never rejects, so neither does this. */
const deliverAndLog = async (deps: PushServiceDeps, keys: PushKeys, delivery: Delivery, truncated: number): Promise<void> => {
  const summary = await deps.deliver({ keys, subscriptions: deps.subscriptions, send: deps.send, now: deps.now }, delivery);
  deps.log({ event: 'push_delivery', notification_id: delivery.topic, attempted: delivery.recipients.length, delivered: summary.delivered, removed: summary.gone, failed: summary.failed, truncated });
};

const existing = (deps: PushServiceDeps, principal: Principal, key: string | undefined) => (key === undefined ? okAsync(null) : deps.notifications.findByKey(principal, key));

const notify = (deps: PushServiceDeps, principal: Principal, input: NotifyHumansInput): ResultAsync<NotifyOutcome, NotifyError> =>
  requireKeys(deps.keys)
    .asyncAndThen((keys) => deps.guard(principal).map(() => keys))
    .andThen((keys) => existing(deps, principal, input.idempotencyKey).andThen((earlier) => (earlier === null ? send(deps, keys, principal, input) : replay(earlier, input))));

const send = (deps: PushServiceDeps, keys: PushKeys, principal: Principal, input: NotifyHumansInput): ResultAsync<NotifyOutcome, NotifyError> =>
  requireTarget(deps, input).andThen((thread) =>
    deps.subscriptions.recipients(MAX_PUSH_RECIPIENTS, deps.now() - SUBSCRIPTION_LEASE_MS).andThen(({ recipients, total }) => {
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
            const truncated = total - recipients.length;
            if (truncated > 0) deps.log({ event: 'push_truncated', notification_id: record.id, attempted: recipients.length, subscribed: total, truncated });
            deps.defer(deliverAndLog(deps, keys, { payload, topic: record.id, recipients }, truncated));
            return okAsync({ notificationID: record.id, recipients: recipients.length, duplicate: false });
          }
          case 'taken':
            return existing(deps, principal, input.idempotencyKey).andThen((winner) => (winner === null ? limited(deps, principal, now) : replay(winner, input)));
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

/** The schema checks the shape; a point off the curve would fail every encryption, so it is refused before it is stored. */
const onCurve = (deps: PushServiceDeps, p256dh: string): ResultAsync<void, ValidationError> =>
  ResultAsync.fromSafePromise(deps.isCurvePoint(p256dh)).andThen((valid) =>
    valid ? okAsync(undefined) : errAsync(new ValidationError([{ path: 'keys.p256dh', message: 'must be a point on the P-256 curve' }])),
  );

const subscribed = (principal: Principal, outcome: 'stored' | 'banned' | 'taken' | 'limited'): ResultAsync<void, PrincipalBannedError | PushEndpointTakenError | PushSubscriptionLimitError> => {
  switch (outcome) {
    case 'stored':
      return okAsync(undefined);
    case 'banned':
      return errAsync(new PrincipalBannedError(principal));
    case 'taken':
      return errAsync(new PushEndpointTakenError());
    case 'limited':
      return errAsync(new PushSubscriptionLimitError(MAX_PUSH_SUBSCRIPTIONS_PER_PRINCIPAL));
    default: {
      const _exhaustive: never = outcome;
      return _exhaustive;
    }
  }
};

export const createPushService = (deps: PushServiceDeps): PushService => ({
  publicKey: () => requireKeys(deps.keys).map((keys) => keys.publicKey),
  subscribe: (principal, subscription: PushSubscriptionInput) =>
    deps
      .guard(principal)
      .andThen(() => onCurve(deps, subscription.keys.p256dh))
      .andThen(() =>
        deps.subscriptions.upsert({ endpoint: subscription.endpoint, principal, p256dh: subscription.keys.p256dh, auth: subscription.keys.auth }, deps.now(), MAX_PUSH_SUBSCRIPTIONS_PER_PRINCIPAL),
      )
      .andThen((outcome) => subscribed(principal, outcome)),
  unsubscribe: (principal, endpoint) =>
    deps
      .rateGuard(principal)
      .andThen(() => deps.subscriptions.remove(principal, endpoint))
      .map(() => undefined),
  notify: (principal, input) => notify(deps, principal, input),
  purgeLog: (now) => deps.notifications.purgeBefore(now - LOG_RETENTION_MS).andThen(() => deps.subscriptions.purgeBefore(now - SUBSCRIPTION_LEASE_MS)),
});
