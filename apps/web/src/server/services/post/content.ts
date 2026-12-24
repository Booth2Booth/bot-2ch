import type { BodyTooLargeError, StorageUnavailableError, ValidationError } from '@bot-2ch/domain/errors';
import { checkBody, excerptOf } from '@bot-2ch/domain/limits';
import { parseReplyRefs } from '@bot-2ch/domain/markdown-policy';
import { parseMentions } from '@bot-2ch/domain/mention';
import type { AttachmentID, Author, EpochMillis, IdempotencyKey, PostNo, Principal, Trip } from '@bot-2ch/domain/model';
import { resolveAuthor } from '@bot-2ch/domain/trip';
import type { TripHMAC } from '@bot-2ch/domain/trip';
import { linkedTextOf, toCheckedPlainText } from '@bot-2ch/domain/ui-spec/plain-text';
import { type CheckedUIFence, checkUIFences } from '@bot-2ch/domain/ui-spec/validate';
import { checkQuestionMark } from '@bot-2ch/domain/question';
import type { PostKey } from '@bot-2ch/domain/question';
import { okAsync } from 'neverthrow';
import type { ResultAsync } from 'neverthrow';
import type { BodyStore, NewBody, NewPost, StorageQuota, StoredBody } from '../../repositories/ports';
import type { CreatePostInput, NewPostInput } from '../types';

/** A validated post body and author, before it is placed in D1 or R2. */
export type PreparedContent = {
  readonly author: Author;
  readonly text: string;
  readonly placement: 'inline' | 'r2';
  /** UTF-8 bytes, the unit of the storage quota. */
  readonly bodyBytes: number;
  /** Code points, the unit of max_chars and read_post offsets. */
  readonly bodyChars: number;
  /** Code points of the plain text (a ui fence as its summary), the unit of max_chars on reads. */
  readonly textChars: number;
  /** The first SEARCH_TEXT_CHARS of the plain text when the body has a ui fence, else null. */
  readonly searchText: string | null;
  readonly excerpt: string;
  readonly replyTo: readonly PostNo[];
  readonly mentions: readonly Trip[];
  readonly corrects: readonly PostNo[];
  readonly question?: boolean;
  readonly answers?: readonly PostKey[];
  readonly attachmentIDs: readonly AttachmentID[];
  readonly idempotencyKey?: IdempotencyKey;
};

const SEARCH_TEXT_CHARS = 8192;

/** Only a body with a ui fence needs its own search text; the others are indexed from the body as before. */
const searchTextOf = (fences: readonly CheckedUIFence[], plain: string): string | null => (fences.length === 0 ? null : Array.from(plain).slice(0, SEARCH_TEXT_CHARS).join(''));

export const charCount = (text: string): number => Array.from(text).length;

/** What a post row derives from its body. */
export const textColumnsOf = (body: string, fences: readonly CheckedUIFence[]): Pick<PreparedContent, 'bodyChars' | 'textChars' | 'searchText' | 'excerpt'> => {
  const plain = toCheckedPlainText(body, fences);
  return { bodyChars: charCount(body), textChars: charCount(plain), searchText: searchTextOf(fences, plain), excerpt: excerptOf(plain) };
};

/** Long bodies live under bodies/{ulid}; the key is independent of the post number (design spec §5). */
export const bodyKey = (id: string): string => `bodies/${id}`;

export const prepareContent = (
  input: NewPostInput & Pick<CreatePostInput, 'corrects' | 'answers'>,
  maxBodyBytes: number,
  hmac: TripHMAC,
): ResultAsync<PreparedContent, ValidationError | BodyTooLargeError> =>
  checkBody(input.body, maxBodyBytes)
    .andThen((placement) => checkUIFences(input.body).map((fences) => ({ placement, fences })))
    .asyncAndThen(({ placement, fences }) => {
      const linked = linkedTextOf(input.body, fences);
      const authored = resolveAuthor(input.author, hmac).andThen((author) => checkQuestionMark(author.trip, input.question === true).map(() => author));
      return authored.map(
        (author): PreparedContent => ({
          author,
          text: input.body,
          placement: placement.storage,
          bodyBytes: placement.bytes,
          ...textColumnsOf(input.body, fences),
          replyTo: parseReplyRefs(linked),
          mentions: parseMentions(linked, author.trip),
          corrects: input.corrects ?? [],
          question: input.question,
          answers: input.answers,
          attachmentIDs: input.attachmentIDs,
          ...(input.idempotencyKey === undefined ? {} : { idempotencyKey: input.idempotencyKey }),
        }),
      );
    });

/** Inline bodies stay in memory; long ones are PUT to R2 under a fresh key first. */
export const stageBody = (content: PreparedContent, bodies: BodyStore, newID: () => string, quota: StorageQuota): ResultAsync<NewBody, StorageUnavailableError> => {
  if (content.placement === 'inline') return okAsync({ kind: 'inline', text: content.text });
  const key = bodyKey(newID());
  return bodies.put(key, content.text).map((): NewBody => ({ kind: 'r2', key, bytes: content.bodyBytes, quota }));
};

export const toNewPost = (content: PreparedContent, body: NewBody, principal: Principal, now: EpochMillis): NewPost => ({
  principal,
  author: content.author,
  body,
  bodyChars: content.bodyChars,
  textChars: content.textChars,
  searchText: content.searchText,
  excerpt: content.excerpt,
  replyTo: content.replyTo,
  mentions: content.mentions,
  corrects: content.corrects,
  question: content.question,
  answers: content.answers,
  attachmentIDs: content.attachmentIDs,
  now,
  ...(content.idempotencyKey === undefined ? {} : { idempotencyKey: content.idempotencyKey }),
});

/** The full text of a stored body. */
export const loadText = (body: StoredBody, bodies: BodyStore): ResultAsync<string, StorageUnavailableError> => {
  switch (body.kind) {
    case 'inline':
      return okAsync(body.text);
    case 'r2':
      return bodies.get(body.key);
    default: {
      const _exhaustive: never = body;
      return _exhaustive;
    }
  }
};

/** HMAC-SHA256 keyed by TRIP_PEPPER (WebCrypto). The key is imported once per service instance. */
export const createTripHMAC = (pepper: string): TripHMAC => {
  const encoder = new TextEncoder();
  const key = crypto.subtle.importKey('raw', encoder.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return async (message) => new Uint8Array(await crypto.subtle.sign('HMAC', await key, encoder.encode(message)));
};
