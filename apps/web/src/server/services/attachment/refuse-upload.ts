import { PendingUploadLimitError, StorageQuotaExceededError } from '@bot-2ch/domain/errors';
import type { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { MAX_PENDING_UPLOADS_PER_PRINCIPAL } from '@bot-2ch/domain/limits';
import type { Principal } from '@bot-2ch/domain/model';
import { errAsync } from 'neverthrow';
import type { ResultAsync } from 'neverthrow';
import type { AttachmentRepository, StorageQuota, UploadOutcome } from '../../repositories/ports';

export type UploadRefusal = StorageQuotaExceededError | PendingUploadLimitError;

type RefusalDeps = { readonly attachments: Pick<AttachmentRepository, 'usage'>; readonly quota: StorageQuota };

/** The error of a conditional INSERT that wrote no row; over the quota it tells what the principal already stores. */
export const refuseUpload = (
  deps: RefusalDeps,
  outcome: Exclude<UploadOutcome, 'inserted'>,
  principal: Principal,
  requestedBytes: number,
): ResultAsync<never, UploadRefusal | StorageUnavailableError> => {
  switch (outcome) {
    case 'overQuota':
      return deps.attachments.usage(principal).andThen((usedBytes) => errAsync(new StorageQuotaExceededError(usedBytes, deps.quota.quotaBytes, requestedBytes)));
    case 'tooManyPending':
      return errAsync(new PendingUploadLimitError(MAX_PENDING_UPLOADS_PER_PRINCIPAL));
    default: {
      const _exhaustive: never = outcome;
      return _exhaustive;
    }
  }
};
