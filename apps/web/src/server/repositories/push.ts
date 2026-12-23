import type { EpochMillis, Principal, ThreadID } from '@bot-2ch/domain/model';
import type { DB } from './d1';
import { fromStorage } from './d1';
import type { PushNotificationRecord, PushNotificationRepository, PushSubscriptionRepository, PushSubscriptionRow } from './ports';

type SubscriptionDBRow = { readonly endpoint: string; readonly principal: string; readonly p256dh: string; readonly auth: string };

const toSubscription = (row: SubscriptionDBRow): PushSubscriptionRow => ({ endpoint: row.endpoint, principal: row.principal as Principal, p256dh: row.p256dh, auth: row.auth });

type UpsertOutcome = 'stored' | 'banned' | 'taken' | 'limited';

/** No row came back: the principal is banned, another principal's endpoint is still there (taken), or the cap held (limited). */
const upsertOutcome = (stored: readonly unknown[], ban: readonly unknown[], owner: readonly unknown[]): UpsertOutcome => {
  if (stored.length === 1) return 'stored';
  if (ban.length === 1) return 'banned';
  return owner.length === 0 ? 'limited' : 'taken';
};

/** NULL on a row written by the code before the column. */
const CONFIRMED_AT = 'COALESCE(last_confirmed_at, created_at)';

export const createPushSubscriptionRepository = (db: DB): PushSubscriptionRepository => {
  const d1 = db.$client;
  return {
    // One batch is one transaction: the ban and owner reads see the same table the insert did, so the reason cannot be raced.
    upsert: (subscription, now, limit) =>
      fromStorage(
        d1.batch([
          d1
            .prepare(
              `INSERT INTO push_subscriptions (endpoint, principal, p256dh, auth, created_at, last_confirmed_at) SELECT ?1, ?2, ?3, ?4, ?5, ?5
             WHERE NOT EXISTS (SELECT 1 FROM banned_principals WHERE principal = ?2)
             AND ((SELECT COUNT(*) FROM push_subscriptions WHERE principal = ?2) < ?6 OR EXISTS (SELECT 1 FROM push_subscriptions WHERE endpoint = ?1))
             ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, last_confirmed_at = excluded.last_confirmed_at, failure_count = 0
             WHERE push_subscriptions.principal = excluded.principal RETURNING endpoint`,
            )
            .bind(subscription.endpoint, subscription.principal, subscription.p256dh, subscription.auth, now, limit),
          d1.prepare('SELECT 1 AS found FROM banned_principals WHERE principal = ?1').bind(subscription.principal),
          d1.prepare('SELECT 1 AS found FROM push_subscriptions WHERE endpoint = ?1 AND principal <> ?2').bind(subscription.endpoint, subscription.principal),
        ]),
      ).map(([inserted, ban, owner]) => upsertOutcome(inserted?.results ?? [], ban?.results ?? [], owner?.results ?? [])),
    remove: (principal, endpoint) =>
      fromStorage(d1.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1 AND principal = ?2 RETURNING endpoint').bind(endpoint, principal).all()).map(({ results }) => results.length === 1),
    recipients: (limit, confirmedSince) =>
      fromStorage(
        d1
          .prepare(
            `SELECT endpoint, principal, p256dh, auth, COUNT(*) OVER () AS total
             FROM (SELECT endpoint, principal, p256dh, auth, ${CONFIRMED_AT} AS confirmed_at, ROW_NUMBER() OVER (PARTITION BY principal ORDER BY ${CONFIRMED_AT} DESC, endpoint) AS turn
                   FROM push_subscriptions WHERE ${CONFIRMED_AT} >= ?2)
             ORDER BY turn, confirmed_at DESC, endpoint LIMIT ?1`,
          )
          .bind(limit, confirmedSince)
          .all<SubscriptionDBRow & { readonly total: number }>(),
      ).map(({ results }) => ({ recipients: results.map(toSubscription), total: results[0]?.total ?? 0 })),
    markDelivered: (endpoint, now) =>
      fromStorage(d1.prepare('UPDATE push_subscriptions SET last_success_at = ?2, failure_count = 0 WHERE endpoint = ?1').bind(endpoint, now).run()).map(() => undefined),
    markFailed: (endpoint, maxFailures) =>
      fromStorage(
        d1.batch([
          d1.prepare('UPDATE push_subscriptions SET failure_count = failure_count + 1 WHERE endpoint = ?1').bind(endpoint),
          d1.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1 AND failure_count >= ?2').bind(endpoint, maxFailures),
        ]),
      ).map(() => undefined),
    drop: (endpoint) => fromStorage(d1.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?1').bind(endpoint).run()).map(() => undefined),
    purgeBefore: (time) => fromStorage(d1.prepare(`DELETE FROM push_subscriptions WHERE ${CONFIRMED_AT} < ?1`).bind(time).run()).map(() => undefined),
  };
};

type NotificationDBRow = {
  readonly id: string;
  readonly principal: string;
  readonly idempotency_key: string | null;
  readonly thread_id: string;
  readonly no: number | null;
  readonly title: string;
  readonly message: string;
  readonly recipients: number;
  readonly created_at: number;
};

const toNotification = (row: NotificationDBRow): PushNotificationRecord => ({
  id: row.id,
  principal: row.principal as Principal,
  idempotencyKey: row.idempotency_key,
  threadID: row.thread_id as ThreadID,
  no: row.no,
  title: row.title,
  message: row.message,
  recipients: row.recipients,
  createdAt: row.created_at as EpochMillis,
});

/** No row came back: the same key in the same batch means a duplicate, otherwise a window was full. */
const notificationOutcome = (inserted: number, sameKey: number): 'inserted' | 'taken' | 'limited' => {
  if (inserted === 1) return 'inserted';
  return sameKey > 0 ? 'taken' : 'limited';
};

export const createPushNotificationRepository = (db: DB): PushNotificationRepository => {
  const d1 = db.$client;
  return {
    findByKey: (principal, idempotencyKey) =>
      fromStorage(d1.prepare('SELECT * FROM push_notifications WHERE principal = ?1 AND idempotency_key = ?2').bind(principal, idempotencyKey).first<NotificationDBRow>()).map((row) =>
        row === null ? null : toNotification(row),
      ),
    window: (principal, since) =>
      fromStorage(
        d1
          .prepare('SELECT COUNT(*) AS count, MIN(created_at) AS oldest FROM push_notifications WHERE principal = ?1 AND created_at >= ?2')
          .bind(principal, since)
          .first<{ count: number; oldest: number | null }>(),
      ).map((row) => ({ count: row?.count ?? 0, oldest: (row?.oldest ?? null) as EpochMillis | null })),
    // One batch is one transaction: the key read sees the same table the insert did, so the reason cannot be raced.
    insert: (record, limits) =>
      fromStorage(
        d1.batch([
          d1
            .prepare(
              `INSERT INTO push_notifications (id, principal, idempotency_key, thread_id, no, title, message, recipients, created_at)
             SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
             WHERE (SELECT COUNT(*) FROM push_notifications WHERE principal = ?2 AND created_at >= ?10) < ?11
               AND (SELECT COUNT(*) FROM push_notifications WHERE principal = ?2 AND created_at >= ?12) < ?13
             ON CONFLICT (principal, idempotency_key) DO NOTHING RETURNING id`,
            )
            .bind(
              record.id,
              record.principal,
              record.idempotencyKey,
              record.threadID,
              record.no,
              record.title,
              record.message,
              record.recipients,
              record.createdAt,
              limits.hour.since,
              limits.hour.limit,
              limits.day.since,
              limits.day.limit,
            ),
          d1.prepare('SELECT 1 AS found FROM push_notifications WHERE principal = ?1 AND idempotency_key = ?2').bind(record.principal, record.idempotencyKey),
        ]),
      ).map(([insert, sameKey]) => notificationOutcome(insert?.results.length ?? 0, sameKey?.results.length ?? 0)),
    purgeBefore: (time) => fromStorage(d1.prepare('DELETE FROM push_notifications WHERE created_at < ?1').bind(time).run()).map(() => undefined),
  };
};
