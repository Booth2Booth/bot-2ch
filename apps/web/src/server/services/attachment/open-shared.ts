import type { ImageMIME } from '@bot-2ch/domain/attachment-kind';
import { AttachmentNotFoundError, StorageUnavailableError } from '@bot-2ch/domain/errors';
import type { Attachment } from '@bot-2ch/domain/model';
import { publicImage } from '@bot-2ch/domain/public-image/public-image';
import { SHARE_HEAD_BYTES, shareServingOf } from '@bot-2ch/domain/share-serving';
import { errAsync, okAsync, ResultAsync } from 'neverthrow';
import type { FileStore } from '../../repositories/ports';
import type { AttachmentContent, SharedContent } from '../types';

/** An image is held whole, twice, while it is cleaned; a Worker has 128 MB. */
export const MAX_CLEANED_BYTES = 32 * 1024 * 1024;

const UNDETECTED = 'application/octet-stream';

export type OpenOriginal = () => ResultAsync<AttachmentContent, StorageUnavailableError>;

type OpenSharedDeps = { readonly files: Pick<FileStore, 'get'>; readonly original: OpenOriginal };

type SharedError = AttachmentNotFoundError | StorageUnavailableError;

const bytesOf = (body: ReadableStream<Uint8Array>): ResultAsync<Uint8Array, StorageUnavailableError> =>
  ResultAsync.fromPromise(new Response(body).arrayBuffer(), (cause) => new StorageUnavailableError({ cause })).map((buffer) => new Uint8Array(buffer));

/** Only a type that upload could not name needs its first bytes looked at (R2 refuses a range of an empty object). */
const headOf = (files: OpenSharedDeps['files'], attachment: Attachment, key: string): ResultAsync<Uint8Array, StorageUnavailableError> =>
  attachment.mime === UNDETECTED && attachment.bytes > 0 ? files.get(key, { offset: 0, length: Math.min(attachment.bytes, SHARE_HEAD_BYTES) }).andThen(bytesOf) : okAsync(new Uint8Array(0));

const clean = (files: OpenSharedDeps['files'], attachment: Attachment, key: string, mime: ImageMIME): ResultAsync<SharedContent, SharedError> => {
  if (attachment.bytes > MAX_CLEANED_BYTES) return errAsync(new AttachmentNotFoundError(attachment.id));
  return files
    .get(key, undefined)
    .andThen(bytesOf)
    .andThen((original): ResultAsync<SharedContent, SharedError> => {
      const bytes = publicImage(mime, original);
      return bytes === undefined ? errAsync(new AttachmentNotFoundError(attachment.id)) : okAsync({ kind: 'cleaned', attachment, bytes });
    });
};

/** An attachment as the share host may serve it: an image is rebuilt, and what cannot be is a miss. */
export const openShared = ({ files, original }: OpenSharedDeps, attachment: Attachment, key: string): ResultAsync<SharedContent, SharedError> =>
  headOf(files, attachment, key).andThen((head): ResultAsync<SharedContent, SharedError> => {
    const serving = shareServingOf(attachment.mime, head);
    switch (serving.kind) {
      case 'clean':
        return clean(files, attachment, key, serving.mime);
      case 'withhold':
        return errAsync(new AttachmentNotFoundError(attachment.id));
      case 'asIs':
        return original();
      default: {
        const _exhaustive: never = serving;
        return _exhaustive;
      }
    }
  });
