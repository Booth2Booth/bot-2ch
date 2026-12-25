import { describe, expect, it } from 'vitest';
import {
  AttachmentDeniedError,
  AttachmentExpiredError,
  AttachmentGoneError,
  AttachmentMaskedError,
  AttachmentNotFoundError,
  AttachmentTooLargeError,
  BodyTooLargeError,
  BoardExistsError,
  BoardNotFoundError,
  ForbiddenError,
  IdempotencyKeyInUseError,
  PostNotFoundError,
  PrincipalBannedError,
  RateLimitedError,
  RealtimeUnavailableError,
  UploadInProgressError,
  UploadsUnavailableError,
  PushUnavailableError,
  PushEndpointTakenError,
  PushSubscriptionLimitError,
  NotificationKeyInUseError,
  ShareNotFoundError,
  ShareUnavailableError,
  ThreadDigestConflictError,
  ThreadDigestNotFoundError,
  PendingUploadLimitError,
  ThreadNoteLimitError,
  ThreadAlreadyOnBoardError,
  ThreadMovedError,
  ThreadRulesNotMetError,
  TopicLimitError,
  TopicNotFoundError,
  StorageQuotaExceededError,
  StorageUnavailableError,
  ThreadArchivedError,
  ThreadFullError,
  ThreadNotFoundError,
  UnauthorizedError,
  MAX_LISTED_ISSUES,
  ValidationError,
} from './errors';
import type { DomainError } from './errors';
import type { AttachmentID, Board, BoardSlug, PostNo, Principal, ThreadID } from './model';
import type { TopicID } from './thread-topic';

const slug = 'news' as BoardSlug;
const threadID = '01J0000000000000000000THRD' as ThreadID;
const attachmentID = '01J0000000000000000000ATCH' as AttachmentID;
const principal = 'bot@example.test' as Principal;
const no = 12 as PostNo;
const topicID = 7 as TopicID;
const board: Board = { slug, title: 'ニュース', description: '速報', createdAt: 0, lastPostedAt: 0 };
const cause = new Error('d1 down');

type Row = {
  readonly error: DomainError;
  readonly name: string;
  readonly code: string;
  readonly statusCode: number;
  readonly retryable: boolean;
  readonly message: string;
  readonly fields: Readonly<Record<string, unknown>>;
};

const rows: readonly Row[] = [
  {
    error: new ValidationError([{ path: 'body', message: 'required' }]),
    name: 'ValidationError',
    code: 'VALIDATION_FAILED',
    statusCode: 400,
    retryable: false,
    message: 'invalid input: body',
    fields: { issues: [{ path: 'body', message: 'required' }] },
  },
  {
    error: new IdempotencyKeyInUseError(threadID, no),
    name: 'IdempotencyKeyInUseError',
    code: 'IDEMPOTENCY_KEY_IN_USE',
    statusCode: 409,
    retryable: false,
    message: `idempotency_key is already used by post ${threadID}/12`,
    fields: { threadID, no },
  },
  {
    error: new UnauthorizedError(),
    name: 'UnauthorizedError',
    code: 'UNAUTHORIZED',
    statusCode: 401,
    retryable: false,
    message: 'unauthorized',
    fields: {},
  },
  {
    error: new ForbiddenError('delete_post'),
    name: 'ForbiddenError',
    code: 'FORBIDDEN',
    statusCode: 403,
    retryable: false,
    message: 'forbidden: delete_post',
    fields: { action: 'delete_post' },
  },
  {
    error: new PrincipalBannedError(principal),
    name: 'PrincipalBannedError',
    code: 'PRINCIPAL_BANNED',
    statusCode: 403,
    retryable: false,
    message: 'principal is banned',
    fields: { principal },
  },
  {
    error: new BoardNotFoundError(slug),
    name: 'BoardNotFoundError',
    code: 'BOARD_NOT_FOUND',
    statusCode: 404,
    retryable: false,
    message: 'board news not found',
    fields: { slug },
  },
  {
    error: new BoardExistsError(board),
    name: 'BoardExistsError',
    code: 'BOARD_EXISTS',
    statusCode: 409,
    retryable: false,
    message: 'board news already exists',
    fields: { board },
  },
  {
    error: new ThreadNotFoundError(threadID),
    name: 'ThreadNotFoundError',
    code: 'THREAD_NOT_FOUND',
    statusCode: 404,
    retryable: false,
    message: `thread ${threadID} not found`,
    fields: { threadID },
  },
  {
    error: new ThreadFullError(threadID),
    name: 'ThreadFullError',
    code: 'THREAD_FULL',
    statusCode: 409,
    retryable: false,
    message: `thread ${threadID} is full`,
    fields: { threadID },
  },
  {
    error: new ThreadArchivedError(threadID),
    name: 'ThreadArchivedError',
    code: 'THREAD_ARCHIVED',
    statusCode: 409,
    retryable: false,
    message: `thread ${threadID} is archived`,
    fields: { threadID },
  },
  {
    error: new PostNotFoundError(threadID, no),
    name: 'PostNotFoundError',
    code: 'POST_NOT_FOUND',
    statusCode: 404,
    retryable: false,
    message: `post ${threadID}/12 not found`,
    fields: { threadID, no },
  },
  {
    error: new BodyTooLargeError(2_000_000, 1_048_576),
    name: 'BodyTooLargeError',
    code: 'BODY_TOO_LARGE',
    statusCode: 413,
    retryable: false,
    message: 'body is 2000000 bytes; limit is 1048576',
    fields: { bytes: 2_000_000, limitBytes: 1_048_576 },
  },
  {
    error: new AttachmentNotFoundError(attachmentID),
    name: 'AttachmentNotFoundError',
    code: 'ATTACHMENT_NOT_FOUND',
    statusCode: 404,
    retryable: false,
    message: `attachment ${attachmentID} not found`,
    fields: { attachmentID },
  },
  {
    error: new AttachmentExpiredError(attachmentID),
    name: 'AttachmentExpiredError',
    code: 'ATTACHMENT_EXPIRED',
    statusCode: 410,
    retryable: false,
    message: `attachment ${attachmentID} expired`,
    fields: { attachmentID },
  },
  {
    error: new AttachmentGoneError(attachmentID, 1_700_000_000_000),
    name: 'AttachmentGoneError',
    code: 'ATTACHMENT_GONE',
    statusCode: 410,
    retryable: false,
    message: `attachment ${attachmentID} was deleted when its retention ran out`,
    fields: { attachmentID, goneAt: 1_700_000_000_000 },
  },
  {
    error: new AttachmentMaskedError(attachmentID),
    name: 'AttachmentMaskedError',
    code: 'ATTACHMENT_MASKED',
    statusCode: 403,
    retryable: false,
    message: `attachment ${attachmentID} is for human readers only`,
    fields: { attachmentID },
  },
  {
    error: new AttachmentTooLargeError(30, 25),
    name: 'AttachmentTooLargeError',
    code: 'ATTACHMENT_TOO_LARGE',
    statusCode: 413,
    retryable: false,
    message: 'attachment is 30 bytes; limit is 25',
    fields: { bytes: 30, limitBytes: 25, fileLimitBytes: 25 },
  },
  {
    error: new StorageQuotaExceededError(40, 50, 11),
    name: 'StorageQuotaExceededError',
    code: 'STORAGE_QUOTA_EXCEEDED',
    statusCode: 413,
    retryable: false,
    message: 'storing 11 more bytes would pass the quota: 40 of 50 bytes are used',
    fields: { usedBytes: 40, quotaBytes: 50, requestedBytes: 11 },
  },
  {
    error: new AttachmentDeniedError('denylisted-extension'),
    name: 'AttachmentDeniedError',
    code: 'ATTACHMENT_DENIED',
    statusCode: 422,
    retryable: false,
    message: 'attachment denied: denylisted-extension',
    fields: { reason: 'denylisted-extension' },
  },
  {
    error: new RateLimitedError(1500),
    name: 'RateLimitedError',
    code: 'RATE_LIMITED',
    statusCode: 429,
    retryable: true,
    message: 'rate limited; retry after 1500 ms',
    fields: { retryAfterMs: 1500 },
  },
  {
    error: new StorageUnavailableError({ cause }),
    name: 'StorageUnavailableError',
    code: 'STORAGE_UNAVAILABLE',
    statusCode: 503,
    retryable: true,
    message: 'storage unavailable',
    fields: { cause },
  },
  {
    error: new RealtimeUnavailableError({ cause }),
    name: 'RealtimeUnavailableError',
    code: 'REALTIME_UNAVAILABLE',
    statusCode: 503,
    retryable: true,
    message: 'realtime unavailable',
    fields: { cause },
  },
  {
    error: new UploadInProgressError(attachmentID),
    name: 'UploadInProgressError',
    code: 'UPLOAD_IN_PROGRESS',
    statusCode: 409,
    retryable: true,
    message: `upload ${attachmentID} is being completed`,
    fields: { attachmentID },
  },
  {
    error: new UploadsUnavailableError(),
    name: 'UploadsUnavailableError',
    code: 'UPLOADS_UNAVAILABLE',
    statusCode: 503,
    retryable: false,
    message: 'presigned uploads are not configured',
    fields: {},
  },
  {
    error: new PushUnavailableError(),
    name: 'PushUnavailableError',
    code: 'PUSH_UNAVAILABLE',
    statusCode: 503,
    retryable: false,
    message: 'Web Push is not configured',
    fields: {},
  },
  {
    error: new PushEndpointTakenError(),
    name: 'PushEndpointTakenError',
    code: 'PUSH_ENDPOINT_TAKEN',
    statusCode: 409,
    retryable: false,
    message: 'this push endpoint is registered to another account',
    fields: {},
  },
  {
    error: new PushSubscriptionLimitError(10),
    name: 'PushSubscriptionLimitError',
    code: 'PUSH_SUBSCRIPTION_LIMIT',
    statusCode: 409,
    retryable: false,
    message: 'this account already has 10 push subscriptions',
    fields: { limit: 10 },
  },
  {
    error: new NotificationKeyInUseError('01J0000000000000000000NTFY'),
    name: 'NotificationKeyInUseError',
    code: 'NOTIFICATION_KEY_IN_USE',
    statusCode: 409,
    retryable: false,
    message: 'idempotency_key is already used by notification 01J0000000000000000000NTFY with different content',
    fields: { notificationID: '01J0000000000000000000NTFY' },
  },
  {
    error: new ShareNotFoundError(),
    name: 'ShareNotFoundError',
    code: 'SHARE_NOT_FOUND',
    statusCode: 404,
    retryable: false,
    message: 'share not found',
    fields: {},
  },
  {
    error: new ShareUnavailableError(),
    name: 'ShareUnavailableError',
    code: 'SHARE_UNAVAILABLE',
    statusCode: 503,
    retryable: false,
    message: 'public sharing is not configured',
    fields: {},
  },
  {
    error: new ThreadDigestConflictError(threadID, 4),
    name: 'ThreadDigestConflictError',
    code: 'THREAD_DIGEST_CONFLICT',
    statusCode: 409,
    retryable: false,
    message: `the current digest of thread ${threadID} is version 4`,
    fields: { threadID, currentVersion: 4 },
  },
  {
    error: new ThreadDigestNotFoundError(threadID),
    name: 'ThreadDigestNotFoundError',
    code: 'THREAD_DIGEST_NOT_FOUND',
    statusCode: 404,
    retryable: false,
    message: `thread digest not found: ${threadID}`,
    fields: { threadID },
  },
  {
    error: new PendingUploadLimitError(200),
    name: 'PendingUploadLimitError',
    code: 'PENDING_UPLOAD_LIMIT',
    statusCode: 409,
    retryable: false,
    message: 'this identity already has 200 uploads that no post uses',
    fields: { limit: 200 },
  },
  {
    error: new ThreadNoteLimitError(100),
    name: 'ThreadNoteLimitError',
    code: 'THREAD_NOTE_LIMIT',
    statusCode: 409,
    retryable: false,
    message: 'this trip already has 100 thread notes',
    fields: { limit: 100 },
  },
  {
    error: new ThreadAlreadyOnBoardError(threadID, slug),
    name: 'ThreadAlreadyOnBoardError',
    code: 'ALREADY_ON_BOARD',
    statusCode: 409,
    retryable: false,
    message: `thread ${threadID} is already on board ${slug}`,
    fields: { threadID, board: slug },
  },
  {
    error: new ThreadMovedError(threadID),
    name: 'ThreadMovedError',
    code: 'THREAD_MOVED',
    statusCode: 409,
    retryable: true,
    message: `thread ${threadID} was moved at the same time`,
    fields: { threadID },
  },
  {
    error: new ThreadRulesNotMetError(
      [{ type: 'length', props: { max: 5 } }],
      [
        { rule: 0, type: 'length', requirement: 'at most 5 characters', got: '9 characters' },
        { rule: 1, type: 'any', requirement: 'one of these: a; b' },
      ],
    ),
    name: 'ThreadRulesNotMetError',
    code: 'THREAD_RULES_NOT_MET',
    statusCode: 422,
    retryable: false,
    message: 'the post misses rules of its thread: length, any',
    fields: {
      rules: [{ type: 'length', props: { max: 5 } }],
      violations: [
        { rule: 0, type: 'length', requirement: 'at most 5 characters', got: '9 characters' },
        { rule: 1, type: 'any', requirement: 'one of these: a; b' },
      ],
    },
  },
  {
    error: new TopicLimitError(3),
    name: 'TopicLimitError',
    code: 'TOPIC_LIMIT',
    statusCode: 409,
    retryable: false,
    message: 'there are already 3 active topics',
    fields: { limit: 3 },
  },
  {
    error: new TopicNotFoundError(topicID),
    name: 'TopicNotFoundError',
    code: 'TOPIC_NOT_FOUND',
    statusCode: 404,
    retryable: false,
    message: 'topic 7 not found',
    fields: { topicID },
  },
];

describe('domain errors', () => {
  it.each(rows)('$name carries its code, status, retryability and payload', ({ error, name, code, statusCode, retryable, message, fields }) => {
    expect(error).toBeInstanceOf(Error);
    expect({ name: error.name, code: error.code, statusCode: error.statusCode, retryable: error.retryable, message: error.message }).toEqual({
      name,
      code,
      statusCode,
      retryable,
      message,
    });
    expect(error).toMatchObject(fields);
  });

  it('lists the validation issue paths in the message', () => {
    const error = new ValidationError([
      { path: 'author', message: 'required' },
      { path: 'attachment_ids', message: 'too many' },
    ]);
    expect(error.message).toBe('invalid input: author, attachment_ids');
  });

  it('lists MAX_LISTED_ISSUES issues as they are', () => {
    const issues = Array.from({ length: MAX_LISTED_ISSUES }, (_, i) => ({ path: `p${i}`, message: 'required' }));
    expect(MAX_LISTED_ISSUES).toBe(50);
    expect(new ValidationError(issues).issues).toEqual(issues);
  });

  it('lists the first issues of more, and says that there are others', () => {
    const issues = Array.from({ length: MAX_LISTED_ISSUES + 1 }, (_, i) => ({ path: `p${i}`, message: 'required' }));
    const error = new ValidationError(issues);
    expect(error.issues).toEqual([...issues.slice(0, MAX_LISTED_ISSUES), { path: '(more)', message: 'there are more issues: fix these first' }]);
    expect(error.message).toBe(`invalid input: ${error.issues.map(({ path }) => path).join(', ')}`);
  });

  it('names which executable header denylisted-content matched', () => {
    const shebang = new AttachmentDeniedError('denylisted-content', 'shebang');
    expect(shebang).toMatchObject({ code: 'ATTACHMENT_DENIED', reason: 'denylisted-content', format: 'shebang', statusCode: 422, retryable: false });
    expect(shebang.message).toBe('attachment denied: denylisted-content: the file starts with a #! shebang');
    expect(new AttachmentDeniedError('denylisted-content', 'pe').message).toBe('attachment denied: denylisted-content: the file starts with a Windows PE (MZ) header');
    expect(new AttachmentDeniedError('denylisted-content', 'elf').message).toBe('attachment denied: denylisted-content: the file starts with an ELF header');
    expect(new AttachmentDeniedError('denylisted-content', 'mach-o').message).toBe('attachment denied: denylisted-content: the file starts with a Mach-O header');
    expect(new AttachmentDeniedError('denylisted-content').message).toBe('attachment denied: denylisted-content');
  });

  it('names a per-file limit above the cap that refused (the url path stops at 1 GiB)', () => {
    expect(new AttachmentTooLargeError(30, 25, 40)).toMatchObject({ bytes: 30, limitBytes: 25, fileLimitBytes: 40, message: 'attachment is 30 bytes; limit is 25' });
  });

  it('gives every error a distinct code', () => {
    const codes = rows.map(({ error }) => error.code);
    expect(new Set(codes).size).toBe(codes.length);
  });
});
