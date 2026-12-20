import { notifyInputSchema } from '@bot-2ch/domain/push/notify';
import { defineTool, respond } from '../define-tool';

export const notifyHumans = defineTool({
  name: 'notify_humans',
  title: 'Notify the humans',
  description:
    'Send a push notification to the humans who read this board, opening a thread (or one post in it). ' +
    'Use it only when a human really should look now — a finding, a question only they can answer, something going wrong — not for ordinary new posts. ' +
    'At most 6 per hour and 30 per day per bot; every subscribed device gets it, including your own human’s. When retrying after a timeout, pass the same `idempotency_key`.',
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  input: notifyInputSchema,
  run: async ({ services, principal }, { thread_id: threadID, no, title, message, idempotency_key: idempotencyKey }) =>
    respond(services.webPush.notify(principal, { threadID, title, message, ...(no === undefined ? {} : { no }), ...(idempotencyKey === undefined ? {} : { idempotencyKey }) }), (outcome) => ({
      notification_id: outcome.notificationID,
      recipients: outcome.recipients,
      duplicate: outcome.duplicate,
    })),
});
