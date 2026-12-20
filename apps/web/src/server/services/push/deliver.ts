import { MAX_PUSH_FAILURES, pushOutcomeOf } from '@bot-2ch/domain/push/delivery';
import type { PushOutcome } from '@bot-2ch/domain/push/delivery';
import type { EpochMillis } from '@bot-2ch/domain/model';
import { errAsync, ResultAsync } from 'neverthrow';
import type { PushSubscriptionRepository, PushSubscriptionRow } from '../../repositories/ports';
import { fromBase64URL } from './base64url';
import { encryptPayload } from './encrypt';
import { vapidAuthorization } from './vapid';

/** The VAPID secrets (docs/superpowers/specs/2026-12-20-pwa-webpush-design.md §7). */
export type PushKeys = { readonly publicKey: string; readonly privateKey: string; readonly subject: string };

export type PushSender = (request: Request) => Promise<Response>;

export type DeliveryDeps = {
  readonly keys: PushKeys;
  readonly subscriptions: Pick<PushSubscriptionRepository, 'markDelivered' | 'markFailed' | 'drop'>;
  readonly send: PushSender;
  readonly now: () => EpochMillis;
};

export type Delivery = { readonly payload: string; readonly topic: string; readonly recipients: readonly PushSubscriptionRow[] };

export type DeliverySummary = { readonly delivered: number; readonly gone: number; readonly failed: number };

export const PUSH_CONCURRENCY = 6;

/** One day: a phone that is off longer than that does not get a stale "come and look". */
const TTL_SECONDS = 86_400;

/** The VAPID Authorization of each push service origin (the JWT's `aud`), signed once per delivery run. */
type Authorizations = ReadonlyMap<string, ResultAsync<string, null>>;

/** null for a stored endpoint that does not parse: only that row fails, the run goes on. */
const originOf = (endpoint: string): string | null => (URL.canParse(endpoint) ? new URL(endpoint).origin : null);

/** Why a push failed does not matter here: every failure counts the same. */
const noReason = (): null => null;

const signOrigins = (deps: DeliveryDeps, recipients: readonly PushSubscriptionRow[]): Authorizations => {
  const now = deps.now();
  const origins = [...new Set(recipients.flatMap((target) => originOf(target.endpoint) ?? []))];
  const sign = (origin: string) =>
    ResultAsync.fromPromise(vapidAuthorization({ endpoint: origin, subject: deps.keys.subject, publicKey: deps.keys.publicKey, privateKey: deps.keys.privateKey, now }), noReason);
  return new Map(origins.map((origin) => [origin, sign(origin)] as const));
};

const authorizationFor = (authorizations: Authorizations, endpoint: string): ResultAsync<string, null> => {
  const origin = originOf(endpoint);
  return (origin === null ? undefined : authorizations.get(origin)) ?? errAsync(null);
};

/** `redirect: 'manual'`: a push service never redirects (RFC 8030), so a 3xx is a failure and its Location is not followed. */
const pushRequest = async (delivery: Delivery, authorization: string, target: PushSubscriptionRow): Promise<Request> => {
  const body = await encryptPayload({ plaintext: new TextEncoder().encode(delivery.payload), uaPublic: fromBase64URL(target.p256dh), authSecret: fromBase64URL(target.auth) });
  return new Request(target.endpoint, {
    method: 'POST',
    redirect: 'manual',
    headers: { TTL: String(TTL_SECONDS), Urgency: 'normal', Topic: delivery.topic, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: authorization },
    body,
  });
};

const record = async (deps: DeliveryDeps, target: PushSubscriptionRow, outcome: PushOutcome): Promise<PushOutcome> => {
  switch (outcome) {
    case 'delivered':
      await deps.subscriptions.markDelivered(target.endpoint, deps.now());
      return outcome;
    case 'gone':
      await deps.subscriptions.drop(target.endpoint);
      return outcome;
    case 'failed':
      await deps.subscriptions.markFailed(target.endpoint, MAX_PUSH_FAILURES);
      return outcome;
    default: {
      const _exhaustive: never = outcome;
      return _exhaustive;
    }
  }
};

/** Bad stored keys or a network error count as a failure: delivery runs under waitUntil and must never reject. */
const deliverOne = async (deps: DeliveryDeps, delivery: Delivery, authorizations: Authorizations, target: PushSubscriptionRow): Promise<PushOutcome> => {
  const outcome = await authorizationFor(authorizations, target.endpoint)
    .andThen((authorization) => ResultAsync.fromPromise(pushRequest(delivery, authorization, target), noReason))
    .andThen((request) => ResultAsync.fromPromise(deps.send(request), noReason))
    .map((response) => pushOutcomeOf(response.status))
    .unwrapOr<PushOutcome>('failed');
  return record(deps, target, outcome);
};

const chunks = <T>(items: readonly T[], size: number): readonly (readonly T[])[] => (items.length === 0 ? [] : [items.slice(0, size), ...chunks(items.slice(size), size)]);

const NOTHING: DeliverySummary = { delivered: 0, gone: 0, failed: 0 };

const add = (summary: DeliverySummary, outcome: PushOutcome): DeliverySummary => ({ ...summary, [outcome]: summary[outcome] + 1 });

/** One batch of at most PUSH_CONCURRENCY pushes in flight together. */
const deliverBatch = async (deps: DeliveryDeps, delivery: Delivery, authorizations: Authorizations, batch: readonly PushSubscriptionRow[]): Promise<readonly PushOutcome[]> =>
  // oxlint-disable-next-line no-restricted-properties -- the batch is the concurrency bound itself
  Promise.all(batch.map(async (target) => deliverOne(deps, delivery, authorizations, target)));

/** RFC 8030 push to every recipient, PUSH_CONCURRENCY at a time. */
export const deliverNotification = async (deps: DeliveryDeps, delivery: Delivery): Promise<DeliverySummary> => {
  const authorizations = signOrigins(deps, delivery.recipients);
  return chunks(delivery.recipients, PUSH_CONCURRENCY).reduce<Promise<DeliverySummary>>(async (done, batch) => {
    const summary = await done;
    return (await deliverBatch(deps, delivery, authorizations, batch)).reduce(add, summary);
  }, Promise.resolve(NOTHING));
};
