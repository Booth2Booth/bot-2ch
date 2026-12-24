import type { ImageMIME } from '@bot-2ch/domain/attachment-kind';
import { overwritten, spansOf } from '@bot-2ch/domain/byte-patch';
import type { Patch } from '@bot-2ch/domain/byte-patch';
import type { ByteRange } from '@bot-2ch/domain/byte-range';
import type { Scan } from '@bot-2ch/domain/byte-scan';
import { AttachmentNotFoundError } from '@bot-2ch/domain/errors';
import type { StorageUnavailableError } from '@bot-2ch/domain/errors';
import type { Attachment } from '@bot-2ch/domain/model';
import { cut, spansOfLayout } from '@bot-2ch/domain/public-image/layout';
import { imageLayout } from '@bot-2ch/domain/public-image/public-image';
import { mp4Patches } from '@bot-2ch/domain/public-video/mp4';
import { webmPatches } from '@bot-2ch/domain/public-video/webm';
import { SHARE_HEAD_BYTES, shareServingOf } from '@bot-2ch/domain/share-serving';
import type { ShareServing } from '@bot-2ch/domain/share-serving';
import { errAsync, okAsync } from 'neverthrow';
import type { ResultAsync } from 'neverthrow';
import type { FileStore, ObjectRange, ObjectSnapshot, ObjectSpan } from '../../repositories/ports';
import type { AttachmentContent, SharedContent } from '../types';
import { scanObject } from './scan-object';

/** Nothing of an image is held, but every byte of it is read twice, the first time before the answer starts. */
export const MAX_CLEANED_BYTES = 32 * 1024 * 1024;

const UNDETECTED = 'application/octet-stream';

export type OpenOriginal = () => ResultAsync<AttachmentContent, StorageUnavailableError>;

type OpenSharedDeps = { readonly files: Pick<FileStore, 'snapshot'>; readonly original: OpenOriginal };

type SharedError = AttachmentNotFoundError | StorageUnavailableError;

type Shared = ResultAsync<SharedContent, SharedError>;

type Container = Extract<ShareServing, { kind: 'blank' }>['container'];

const startOf = function* (length: number): Scan<Uint8Array> {
  return (yield { at: 0, length }).slice(0, length);
};

/** Only a type that upload could not name needs its first bytes looked at. */
const headOf = (object: ObjectSnapshot, attachment: Attachment): ResultAsync<Uint8Array, StorageUnavailableError> =>
  attachment.mime === UNDETECTED ? scanObject(object, attachment.bytes, startOf(SHARE_HEAD_BYTES)).map((head) => head ?? new Uint8Array(0)) : okAsync(new Uint8Array(0));

/** A scan that gave no answer did not understand the file, so nobody outside Access gets it. */
const understood = <T>(object: ObjectSnapshot, attachment: Attachment, scan: Scan<T | undefined>): ResultAsync<T, SharedError> =>
  scanObject(object, attachment.bytes, scan).andThen((answer): ResultAsync<T, SharedError> => (answer === undefined ? errAsync(new AttachmentNotFoundError(attachment.id)) : okAsync(answer)));

const clean = (object: ObjectSnapshot, attachment: Attachment, mime: ImageMIME): Shared => {
  if (attachment.bytes > MAX_CLEANED_BYTES) return errAsync(new AttachmentNotFoundError(attachment.id));
  return understood(object, attachment, imageLayout(mime, attachment.bytes)).andThen((layout) => {
    const rewrite = (chunk: Uint8Array, at: number) => cut(chunk, at, layout);
    const spans = spansOfLayout(layout).map(({ start, end, plain }) => ({ offset: start, length: end - start, ...(plain ? {} : { rewrite }) }));
    return object.getSpans(spans, layout.length).map((body) => ({ kind: 'cleaned' as const, attachment, length: layout.length, body }));
  });
};

const patchesOf = (container: Container, size: number): Scan<readonly Patch[] | undefined> => {
  switch (container) {
    case 'mp4':
      return mp4Patches(size);
    case 'webm':
      return webmPatches(size);
    default: {
      const _exhaustive: never = container;
      return _exhaustive;
    }
  }
};

const patchedSpans = (patches: readonly Patch[], range: ObjectRange): readonly ObjectSpan[] =>
  spansOf(patches, range).map(({ start, end, patches: touching }) => ({
    offset: start,
    length: end - start,
    ...(touching.length === 0 ? {} : { rewrite: (chunk: Uint8Array, at: number) => overwritten(chunk, at, touching) }),
  }));

/** The file at its own length with everything but its playback overwritten, whole or one range of it. */
const blank = (object: ObjectSnapshot, attachment: Attachment, container: Container, range: ByteRange): Shared =>
  understood(object, attachment, patchesOf(container, attachment.bytes)).andThen((patches): Shared => {
    const read = (part: ObjectRange) => object.getSpans(patchedSpans(patches, part), part.length);
    switch (range.kind) {
      case 'full':
        return read({ offset: 0, length: attachment.bytes }).map((body) => ({ kind: 'whole', attachment, body }));
      case 'partial': {
        const part = { offset: range.offset, length: range.length };
        return read(part).map((body) => ({ kind: 'part', attachment, range: part, body }));
      }
      case 'unsatisfiable':
        return okAsync({ kind: 'unsatisfiable', attachment });
      default: {
        const _exhaustive: never = range;
        return _exhaustive;
      }
    }
  });

/** An attachment as the share host may serve it: an image is rebuilt, a movie is blanked, and what cannot be is a miss. */
export const openShared = ({ files, original }: OpenSharedDeps, attachment: Attachment, key: string, range: ByteRange): Shared => {
  const object = files.snapshot(key);
  return headOf(object, attachment).andThen((head): Shared => {
    const serving = shareServingOf(attachment.mime, head, attachment.bytes);
    switch (serving.kind) {
      case 'clean':
        return clean(object, attachment, serving.mime);
      case 'blank':
        return blank(object, attachment, serving.container, range);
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
};
