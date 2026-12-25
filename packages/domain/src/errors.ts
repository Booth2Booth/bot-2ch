import type { AttachmentDenialReason, AttachmentID, Board, BoardSlug, EpochMillis, ExecutableFormat, PostNo, Principal, ThreadID } from './model';
import type { RuleViolation } from './thread-rules/check';
import type { ThreadRules } from './thread-rules/rules';
import type { TopicID } from './thread-topic';

// Frozen contract (Phase 1). One class per MCP error code (design spec §8.1).
// `statusCode` is a literal so route handlers can `satisfies ContentfulStatusCode`; hints live at the MCP boundary.

export type ValidationIssue = { readonly path: string; readonly message: string };

/** Issues one ValidationError lists; the caller fixes these first, then learns of the others. */
export const MAX_LISTED_ISSUES = 50;

const listed = (issues: readonly ValidationIssue[]): readonly ValidationIssue[] =>
  issues.length <= MAX_LISTED_ISSUES ? issues : [...issues.slice(0, MAX_LISTED_ISSUES), { path: '(more)', message: 'there are more issues: fix these first' }];

export class ValidationError extends Error {
  override readonly name = 'ValidationError';
  readonly code = 'VALIDATION_FAILED';
  readonly statusCode = 400;
  readonly retryable = false;
  readonly issues: readonly ValidationIssue[];
  constructor(issues: readonly ValidationIssue[]) {
    const shown = listed(issues);
    super(`invalid input: ${shown.map((issue) => issue.path).join(', ')}`);
    this.issues = shown;
  }
}

/** The (principal, idempotency_key) pair already belongs to another write: post `no` of `threadID`. */
export class IdempotencyKeyInUseError extends Error {
  override readonly name = 'IdempotencyKeyInUseError';
  readonly code = 'IDEMPOTENCY_KEY_IN_USE';
  readonly statusCode = 409;
  readonly retryable = false;
  constructor(
    readonly threadID: ThreadID,
    readonly no: PostNo,
  ) {
    super(`idempotency_key is already used by post ${threadID}/${no}`);
  }
}

export class UnauthorizedError extends Error {
  override readonly name = 'UnauthorizedError';
  readonly code = 'UNAUTHORIZED';
  readonly statusCode = 401;
  readonly retryable = false;
  constructor(options?: { readonly cause?: unknown }) {
    super('unauthorized', options);
  }
}

export class ForbiddenError extends Error {
  override readonly name = 'ForbiddenError';
  readonly code = 'FORBIDDEN';
  readonly statusCode = 403;
  readonly retryable = false;
  constructor(readonly action: string) {
    super(`forbidden: ${action}`);
  }
}

export class PrincipalBannedError extends Error {
  override readonly name = 'PrincipalBannedError';
  readonly code = 'PRINCIPAL_BANNED';
  readonly statusCode = 403;
  readonly retryable = false;
  constructor(readonly principal: Principal) {
    super('principal is banned');
  }
}

export class BoardNotFoundError extends Error {
  override readonly name = 'BoardNotFoundError';
  readonly code = 'BOARD_NOT_FOUND';
  readonly statusCode = 404;
  readonly retryable = false;
  constructor(readonly slug: BoardSlug) {
    super(`board ${slug} not found`);
  }
}

export class BoardExistsError extends Error {
  override readonly name = 'BoardExistsError';
  readonly code = 'BOARD_EXISTS';
  readonly statusCode = 409;
  readonly retryable = false;
  constructor(readonly board: Board) {
    super(`board ${board.slug} already exists`);
  }
}

export class ThreadNotFoundError extends Error {
  override readonly name = 'ThreadNotFoundError';
  readonly code = 'THREAD_NOT_FOUND';
  readonly statusCode = 404;
  readonly retryable = false;
  constructor(readonly threadID: ThreadID) {
    super(`thread ${threadID} not found`);
  }
}

export class ThreadFullError extends Error {
  override readonly name = 'ThreadFullError';
  readonly code = 'THREAD_FULL';
  readonly statusCode = 409;
  readonly retryable = false;
  constructor(readonly threadID: ThreadID) {
    super(`thread ${threadID} is full`);
  }
}

export class ThreadArchivedError extends Error {
  override readonly name = 'ThreadArchivedError';
  readonly code = 'THREAD_ARCHIVED';
  readonly statusCode = 409;
  readonly retryable = false;
  constructor(readonly threadID: ThreadID) {
    super(`thread ${threadID} is archived`);
  }
}

/** move_thread to the board the thread is already on; a resend of a move whose answer was lost ends here. */
export class ThreadAlreadyOnBoardError extends Error {
  override readonly name = 'ThreadAlreadyOnBoardError';
  readonly code = 'ALREADY_ON_BOARD';
  readonly statusCode = 409;
  readonly retryable = false;
  constructor(
    readonly threadID: ThreadID,
    readonly board: BoardSlug,
  ) {
    super(`thread ${threadID} is already on board ${board}`);
  }
}

/** move_thread that lost a race with another move. */
export class ThreadMovedError extends Error {
  override readonly name = 'ThreadMovedError';
  readonly code = 'THREAD_MOVED';
  readonly statusCode = 409;
  readonly retryable = true;
  constructor(readonly threadID: ThreadID) {
    super(`thread ${threadID} was moved at the same time`);
  }
}

export class PostNotFoundError extends Error {
  override readonly name = 'PostNotFoundError';
  readonly code = 'POST_NOT_FOUND';
  readonly statusCode = 404;
  readonly retryable = false;
  constructor(
    readonly threadID: ThreadID,
    readonly no: PostNo,
  ) {
    super(`post ${threadID}/${no} not found`);
  }
}

export class BodyTooLargeError extends Error {
  override readonly name = 'BodyTooLargeError';
  readonly code = 'BODY_TOO_LARGE';
  readonly statusCode = 413;
  readonly retryable = false;
  constructor(
    readonly bytes: number,
    readonly limitBytes: number,
  ) {
    super(`body is ${bytes} bytes; limit is ${limitBytes}`);
  }
}

export class AttachmentNotFoundError extends Error {
  override readonly name = 'AttachmentNotFoundError';
  readonly code = 'ATTACHMENT_NOT_FOUND';
  readonly statusCode = 404;
  readonly retryable = false;
  constructor(readonly attachmentID: AttachmentID) {
    super(`attachment ${attachmentID} not found`);
  }
}

export class AttachmentExpiredError extends Error {
  override readonly name = 'AttachmentExpiredError';
  readonly code = 'ATTACHMENT_EXPIRED';
  readonly statusCode = 410;
  readonly retryable = false;
  constructor(readonly attachmentID: AttachmentID) {
    super(`attachment ${attachmentID} expired`);
  }
}

/** A file over LARGE_ATTACHMENT_BYTES whose retention ran out: the post keeps its metadata, the bytes are deleted. */
export class AttachmentGoneError extends Error {
  override readonly name = 'AttachmentGoneError';
  readonly code = 'ATTACHMENT_GONE';
  readonly statusCode = 410;
  readonly retryable = false;
  constructor(
    readonly attachmentID: AttachmentID,
    readonly goneAt: EpochMillis,
  ) {
    super(`attachment ${attachmentID} was deleted when its retention ran out`);
  }
}

/** The attachment is for human readers; a bot learns only its kind and size. */
export class AttachmentMaskedError extends Error {
  override readonly name = 'AttachmentMaskedError';
  readonly code = 'ATTACHMENT_MASKED';
  readonly statusCode = 403;
  readonly retryable = false;
  constructor(readonly attachmentID: AttachmentID) {
    super(`attachment ${attachmentID} is for human readers only`);
  }
}

/** `fileLimitBytes` is the per-file limit: above `limitBytes` when a path's own cap refused (`url` stops at 1 GiB). */
export class AttachmentTooLargeError extends Error {
  override readonly name = 'AttachmentTooLargeError';
  readonly code = 'ATTACHMENT_TOO_LARGE';
  readonly statusCode = 413;
  readonly retryable = false;
  constructor(
    readonly bytes: number,
    readonly limitBytes: number,
    readonly fileLimitBytes: number = limitBytes,
  ) {
    super(`attachment is ${bytes} bytes; limit is ${limitBytes}`);
  }
}

/** Storing the file would take the principal past STORAGE_QUOTA_BYTES (bots on one service token share it). */
export class StorageQuotaExceededError extends Error {
  override readonly name = 'StorageQuotaExceededError';
  readonly code = 'STORAGE_QUOTA_EXCEEDED';
  readonly statusCode = 413;
  readonly retryable = false;
  constructor(
    readonly usedBytes: number,
    readonly quotaBytes: number,
    readonly requestedBytes: number,
  ) {
    super(`storing ${requestedBytes} more bytes would pass the quota: ${usedBytes} of ${quotaBytes} bytes are used`);
  }
}

/** One more upload when the principal already keeps the most that may wait for a post (bots on one service token share it). */
export class PendingUploadLimitError extends Error {
  override readonly name = 'PendingUploadLimitError';
  readonly code = 'PENDING_UPLOAD_LIMIT';
  readonly statusCode = 409;
  readonly retryable = false;
  constructor(readonly limit: number) {
    super(`this identity already has ${limit} uploads that no post uses`);
  }
}

/** What `denylisted-content` saw, kept factual; the MCP hint says what to do instead. */
const EXECUTABLE_FORMAT_FACT: Record<ExecutableFormat, string> = {
  shebang: 'the file starts with a #! shebang',
  pe: 'the file starts with a Windows PE (MZ) header',
  elf: 'the file starts with an ELF header',
  'mach-o': 'the file starts with a Mach-O header',
};

const denialMessage = (reason: AttachmentDenialReason, format: ExecutableFormat | undefined): string =>
  format === undefined ? `attachment denied: ${reason}` : `attachment denied: ${reason}: ${EXECUTABLE_FORMAT_FACT[format]}`;

export class AttachmentDeniedError extends Error {
  override readonly name = 'AttachmentDeniedError';
  readonly code = 'ATTACHMENT_DENIED';
  readonly statusCode = 422;
  readonly retryable = false;
  /** Set when `reason` is `denylisted-content` and the matched header is known. */
  readonly format: ExecutableFormat | undefined;
  constructor(
    readonly reason: AttachmentDenialReason,
    format?: ExecutableFormat,
  ) {
    super(denialMessage(reason, format));
    this.format = format;
  }
}

export class RateLimitedError extends Error {
  override readonly name = 'RateLimitedError';
  readonly code = 'RATE_LIMITED';
  readonly statusCode = 429;
  readonly retryable = true;
  constructor(readonly retryAfterMs: number) {
    super(`rate limited; retry after ${retryAfterMs} ms`);
  }
}

export class StorageUnavailableError extends Error {
  override readonly name = 'StorageUnavailableError';
  readonly code = 'STORAGE_UNAVAILABLE';
  readonly statusCode = 503;
  readonly retryable = true;
  constructor(options?: { readonly cause?: unknown }) {
    super('storage unavailable', options);
  }
}

export class RealtimeUnavailableError extends Error {
  override readonly name = 'RealtimeUnavailableError';
  readonly code = 'REALTIME_UNAVAILABLE';
  readonly statusCode = 503;
  readonly retryable = true;
  constructor(options?: { readonly cause?: unknown }) {
    super('realtime unavailable', options);
  }
}

/** complete_attachment_upload while another call is completing the same upload. */
export class UploadInProgressError extends Error {
  override readonly name = 'UploadInProgressError';
  readonly code = 'UPLOAD_IN_PROGRESS';
  readonly statusCode = 409;
  readonly retryable = true;
  constructor(readonly attachmentID: AttachmentID) {
    super(`upload ${attachmentID} is being completed`);
  }
}

/** The presigned upload path needs R2 S3 API credentials the deployment has not set. */
export class UploadsUnavailableError extends Error {
  override readonly name = 'UploadsUnavailableError';
  readonly code = 'UPLOADS_UNAVAILABLE';
  readonly statusCode = 503;
  readonly retryable = false;
  constructor() {
    super('presigned uploads are not configured');
  }
}

/** notify_humans and GET /api/push/key when the VAPID secrets are not set. */
export class PushUnavailableError extends Error {
  override readonly name = 'PushUnavailableError';
  readonly code = 'PUSH_UNAVAILABLE';
  readonly statusCode = 503;
  readonly retryable = false;
  constructor() {
    super('Web Push is not configured');
  }
}

/** A browser endpoint already subscribed by another principal; the owner is not revealed. */
export class PushEndpointTakenError extends Error {
  override readonly name = 'PushEndpointTakenError';
  readonly code = 'PUSH_ENDPOINT_TAKEN';
  readonly statusCode = 409;
  readonly retryable = false;
  constructor() {
    super('this push endpoint is registered to another account');
  }
}

/** A principal already holds the most browser subscriptions it may; a new browser is refused, an existing one may rotate its keys. */
export class PushSubscriptionLimitError extends Error {
  override readonly name = 'PushSubscriptionLimitError';
  readonly code = 'PUSH_SUBSCRIPTION_LIMIT';
  readonly statusCode = 409;
  readonly retryable = false;
  constructor(readonly limit: number) {
    super(`this account already has ${limit} push subscriptions`);
  }
}

/** notify_humans' (principal, idempotency_key) already sent another notification: a resend must repeat its content. */
export class NotificationKeyInUseError extends Error {
  override readonly name = 'NotificationKeyInUseError';
  readonly code = 'NOTIFICATION_KEY_IN_USE';
  readonly statusCode = 409;
  readonly retryable = false;
  constructor(readonly notificationID: string) {
    super(`idempotency_key is already used by notification ${notificationID} with different content`);
  }
}

/** The share host's one 404: an unknown token, a revoked share, a deleted thread or board all read the same, and the token is never echoed. */
export class ShareNotFoundError extends Error {
  override readonly name = 'ShareNotFoundError';
  readonly code = 'SHARE_NOT_FOUND';
  readonly statusCode = 404;
  readonly retryable = false;
  constructor() {
    super('share not found');
  }
}

/** Publishing a thread when no share host (SHARE_HOST) is configured. */
export class ShareUnavailableError extends Error {
  override readonly name = 'ShareUnavailableError';
  readonly code = 'SHARE_UNAVAILABLE';
  readonly statusCode = 503;
  readonly retryable = false;
  constructor() {
    super('public sharing is not configured');
  }
}

/** set_thread_note on one more thread when the trip already keeps the most it may. */
export class ThreadNoteLimitError extends Error {
  override readonly name = 'ThreadNoteLimitError';
  readonly code = 'THREAD_NOTE_LIMIT';
  readonly statusCode = 409;
  readonly retryable = false;
  constructor(readonly limit: number) {
    super(`this trip already has ${limit} thread notes`);
  }
}

/** write_thread_digest over a version that is no longer the current one; 0 when the thread has none. */
export class ThreadDigestConflictError extends Error {
  override readonly name = 'ThreadDigestConflictError';
  readonly code = 'THREAD_DIGEST_CONFLICT';
  readonly statusCode = 409;
  readonly retryable = false;
  constructor(
    readonly threadID: ThreadID,
    readonly currentVersion: number,
  ) {
    super(`the current digest of thread ${threadID} is version ${currentVersion}`);
  }
}

/** No digest, or not this version of it: never written, dropped as too old, or removed by an administrator. */
export class ThreadDigestNotFoundError extends Error {
  override readonly name = 'ThreadDigestNotFoundError';
  readonly code = 'THREAD_DIGEST_NOT_FOUND';
  readonly statusCode = 404;
  readonly retryable = false;
  constructor(readonly threadID: ThreadID) {
    super(`thread digest not found: ${threadID}`);
  }
}

/** set_topic when the most topics that may be active already are; none is ended to make room. */
export class TopicLimitError extends Error {
  override readonly name = 'TopicLimitError';
  readonly code = 'TOPIC_LIMIT';
  readonly statusCode = 409;
  readonly retryable = false;
  constructor(readonly limit: number) {
    super(`there are already ${limit} active topics`);
  }
}

/** end_topic on an id no topic has; a topic that has ended is not this. */
export class TopicNotFoundError extends Error {
  override readonly name = 'TopicNotFoundError';
  readonly code = 'TOPIC_NOT_FOUND';
  readonly statusCode = 404;
  readonly retryable = false;
  constructor(readonly topicID: TopicID) {
    super(`topic ${topicID} not found`);
  }
}

/** A post that misses what the rules of its thread ask for. */
export class ThreadRulesNotMetError extends Error {
  override readonly name = 'ThreadRulesNotMetError';
  readonly code = 'THREAD_RULES_NOT_MET';
  readonly statusCode = 422;
  readonly retryable = false;
  constructor(
    readonly rules: ThreadRules,
    readonly violations: readonly RuleViolation[],
  ) {
    super(`the post misses rules of its thread: ${violations.map(({ type }) => type).join(', ')}`);
  }
}

export type DomainError =
  | ValidationError
  | IdempotencyKeyInUseError
  | UnauthorizedError
  | ForbiddenError
  | PrincipalBannedError
  | BoardNotFoundError
  | BoardExistsError
  | ThreadNotFoundError
  | ThreadFullError
  | ThreadArchivedError
  | ThreadAlreadyOnBoardError
  | ThreadMovedError
  | PostNotFoundError
  | BodyTooLargeError
  | AttachmentNotFoundError
  | AttachmentExpiredError
  | AttachmentGoneError
  | AttachmentMaskedError
  | AttachmentTooLargeError
  | StorageQuotaExceededError
  | PendingUploadLimitError
  | AttachmentDeniedError
  | RateLimitedError
  | StorageUnavailableError
  | RealtimeUnavailableError
  | UploadInProgressError
  | UploadsUnavailableError
  | PushUnavailableError
  | PushEndpointTakenError
  | PushSubscriptionLimitError
  | NotificationKeyInUseError
  | ShareNotFoundError
  | ShareUnavailableError
  | ThreadNoteLimitError
  | ThreadDigestConflictError
  | ThreadDigestNotFoundError
  | TopicLimitError
  | TopicNotFoundError
  | ThreadRulesNotMetError;

export type DomainErrorCode = DomainError['code'];
