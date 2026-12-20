export type PushOutcome = 'delivered' | 'gone' | 'failed';

/** RFC 8030: 201 Created (202 for receipts); 404 / 410 mean the subscription is gone. */
export const pushOutcomeOf = (status: number): PushOutcome => {
  if (status === 201 || status === 202) return 'delivered';
  if (status === 404 || status === 410) return 'gone';
  return 'failed';
};

/** Consecutive failures after which a subscription is dropped. */
export const MAX_PUSH_FAILURES = 5;

/** Well under one 4096-octet aes128gcm record, which every push service accepts. */
export const PUSH_PAYLOAD_MAX_BYTES = 3000;

export const notificationURL = (board: string, threadID: string, no: number | undefined): string => (no === undefined ? `/${board}/${threadID}` : `/${board}/${threadID}#post-${no}`);

export type NotificationFields = { readonly title: string; readonly message: string; readonly url: string; readonly tag: string };

/** What the service worker shows. notify_humans' limits (60 + 200 characters) keep it under PUSH_PAYLOAD_MAX_BYTES. */
export const notificationPayload = (fields: NotificationFields): string => JSON.stringify({ title: fields.title, body: fields.message, url: fields.url, tag: fields.tag });
