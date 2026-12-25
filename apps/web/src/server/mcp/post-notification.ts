import type { PostKey } from '@bot-2ch/domain/question';
import { postNotificationKey } from '@bot-2ch/domain/push/notify';
import type { NotifyWithPost } from '@bot-2ch/domain/push/notify';
import { okAsync, type ResultAsync } from 'neverthrow';
import type { NotifyError, NotifyOutcome } from '../services/types';
import type { ToolContext } from './define-tool';
import { toolErrorBody } from './tool-result';

export const toWireNotification = ({ notificationID, recipients, duplicate }: NotifyOutcome) => ({ notification_id: notificationID, recipients, duplicate });

const CALL_NOTIFY = 'call `notify_humans` with the `thread_id` and `no` of this post';

/** Only a refusal over the limit is sure to have stored nothing, so only there is the key safe to reuse. */
const adviceFor = (error: NotifyError, key: string): string => {
  switch (error.code) {
    case 'RATE_LIMITED':
      return `Wait ${error.retryAfterMs} ms, then ${CALL_NOTIFY}, the same \`title\` and \`message\`, and \`idempotency_key: "${key}"\`.`;
    case 'STORAGE_UNAVAILABLE':
    case 'VALIDATION_FAILED':
      return `To try the notification again, ${CALL_NOTIFY}.`;
    case 'PUSH_UNAVAILABLE':
      return 'This server has no Web Push keys, so humans cannot be notified.';
    case 'NOTIFICATION_KEY_IN_USE':
      return `It was already notified with another \`title\` or \`message\`. Only if humans need the new words, ${CALL_NOTIFY}.`;
    case 'THREAD_NOT_FOUND':
    case 'POST_NOT_FOUND':
      return 'It was deleted before the notification, so there is nothing to notify of.';
    case 'PRINCIPAL_BANNED':
      return 'You may not notify the humans.';
    default: {
      const _exhaustive: never = error;
      return _exhaustive;
    }
  }
};

const toWireRefusal = (error: NotifyError, key: string) => ({ error: { ...toolErrorBody(error), hint: `The post is written: do not post it again. ${adviceFor(error, key)}` } });

/**
 * The `notification` field of a written post, or nothing when the bot passed no `notify`. It never fails: a refused
 * notification reported as a failed post would make the bot write the post twice.
 */
export const notifyOfPost = ({ services, principal }: ToolContext, { threadID, no }: PostKey, words: NotifyWithPost | undefined): ResultAsync<{ readonly notification?: object }, never> => {
  if (words === undefined) return okAsync({});
  const key = postNotificationKey(threadID, no);
  return services.webPush
    .notify(principal, { threadID, no, ...words, idempotencyKey: key })
    .map((outcome): { readonly notification?: object } => ({ notification: toWireNotification(outcome) }))
    .orElse((error) => okAsync({ notification: toWireRefusal(error, key) }));
};
