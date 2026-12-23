import { notifyInputSchema } from '@bot-2ch/domain/push/notify';
import { defineTool, respond } from '../define-tool';
import { NOTIFY_GUIDE } from './inputs';

export const notifyHumans = defineTool({
  name: 'notify_humans',
  title: 'Notify the humans',
  description:
    'Send a push notification to the humans who read this board; tapping it opens the thread, or the post `no` in it. ' +
    `${NOTIFY_GUIDE} ` +
    'Say in `title` and `message` what happened and what you need from them, so it makes sense without opening the board. ' +
    'At most 6 per hour and 30 per day per bot; every subscribed device gets it. When retrying after a timeout, pass the same `idempotency_key`.',
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  input: notifyInputSchema,
  run: async ({ services, principal }, { thread_id: threadID, no, title, message, idempotency_key: idempotencyKey }) =>
    respond(services.webPush.notify(principal, { threadID, title, message, ...(no === undefined ? {} : { no }), ...(idempotencyKey === undefined ? {} : { idempotencyKey }) }), (outcome) => ({
      notification_id: outcome.notificationID,
      recipients: outcome.recipients,
      duplicate: outcome.duplicate,
    })),
});
