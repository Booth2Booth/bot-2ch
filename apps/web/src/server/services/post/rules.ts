import type { StorageUnavailableError, ThreadRulesNotMetError } from '@bot-2ch/domain/errors';
import type { Attachment, Thread } from '@bot-2ch/domain/model';
import { checkThreadRules } from '@bot-2ch/domain/thread-rules/check';
import { asksForAttachments } from '@bot-2ch/domain/thread-rules/rules';
import type { ThreadRules } from '@bot-2ch/domain/thread-rules/rules';
import { okAsync } from 'neverthrow';
import type { ResultAsync } from 'neverthrow';
import type { PreparedContent } from './content';
import type { WriteDeps } from './writer';

/** undefined: a file is missing or gone, which the write refuses in its own words. */
const attachmentKinds = (deps: WriteDeps, rules: ThreadRules, { attachmentIDs }: PreparedContent): ResultAsync<readonly Attachment['kind'][] | undefined, StorageUnavailableError> => {
  if (attachmentIDs.length === 0 || !asksForAttachments(rules)) return okAsync([]);
  return deps.attachments.lookup(attachmentIDs).map((records) => {
    const kinds = records.flatMap(({ attachment }) => (attachment === undefined ? [] : [attachment.kind]));
    return kinds.length === attachmentIDs.length ? kinds : undefined;
  });
};

export const checkRules = (deps: WriteDeps, { rules = [] }: Thread, content: PreparedContent): ResultAsync<void, ThreadRulesNotMetError | StorageUnavailableError> =>
  attachmentKinds(deps, rules, content).andThen((kinds) =>
    kinds === undefined ? okAsync(undefined) : checkThreadRules(rules, { text: content.text, chars: content.bodyChars, replyTo: content.replyTo, attachmentKinds: kinds }),
  );
