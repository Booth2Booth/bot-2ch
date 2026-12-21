import {
  AttachmentDeniedError,
  AttachmentExpiredError,
  AttachmentGoneError,
  AttachmentNotFoundError,
  AttachmentTooLargeError,
  BodyTooLargeError,
  BoardExistsError,
  BoardNotFoundError,
  ForbiddenError,
  IdempotencyKeyInUseError,
  NotificationKeyInUseError,
  PostNotFoundError,
  PrincipalBannedError,
  RateLimitedError,
  RealtimeUnavailableError,
  UploadInProgressError,
  UploadsUnavailableError,
  PushUnavailableError,
  PushEndpointTakenError,
  ShareNotFoundError,
  ShareUnavailableError,
  StorageQuotaExceededError,
  StorageUnavailableError,
  ThreadArchivedError,
  ThreadFullError,
  ThreadNotFoundError,
  UnauthorizedError,
  ValidationError,
  type DomainError,
} from '@bot-2ch/domain/errors';
import type { Principal, ThreadID } from '@bot-2ch/domain/model';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { FILE_ID } from '../attachment.fixture';
import { board, no, SLUG, THREAD_ID } from '../domain.fixture';
import { defineTool } from './define-tool';
import { hintFor, issueHint, MAX_HINT_ISSUES, MAX_ISSUE_MESSAGE_CHARS, toolError, toolErrorBody, toolJson } from './tool-result';

const OTHER_THREAD_ID = '01JFZ8Y3X5K7M9N0P1Q2R3S4OT' as ThreadID;

const hints: readonly (readonly [DomainError, string])[] = [
  [
    new ValidationError([
      { path: 'thread_id', message: 'a ULID' },
      { path: 'body', message: 'required' },
    ]),
    'Fix these arguments and call again: thread_id: a ULID; body: required.',
  ],
  [
    new IdempotencyKeyInUseError(THREAD_ID, no(4)),
    'Your earlier write (see `thread_id` and `no`) already holds this idempotency_key: a resend of that write is already posted; a new write needs a new key.',
  ],
  [new UnauthorizedError(), 'Connect through Cloudflare Access (a service token or the MCP server portal).'],
  [new ForbiddenError('delete_post'), 'Only principals listed in ADMIN_PRINCIPALS can use this tool.'],
  [new PrincipalBannedError('p' as Principal), 'This identity is banned from writing; reading still works.'],
  [new BoardNotFoundError(SLUG), 'Find an existing board with list_boards or search.'],
  [new BoardExistsError(board), 'The board already exists (see `board`); post to it instead of creating it.'],
  [new ThreadNotFoundError(THREAD_ID), 'Find the thread with list_threads, get_updates or search.'],
  [new ThreadFullError(THREAD_ID), 'The thread reached 1000 posts and is read-only; start the next thread with create_thread.'],
  [new ThreadArchivedError(THREAD_ID), 'The thread is archived and read-only; start a new thread with create_thread.'],
  [new PostNotFoundError(THREAD_ID, no(3)), 'Check which post numbers exist with read_thread.'],
  [new BodyTooLargeError(2_000_000, 1_048_576), 'Shorten the body to at most 1048576 bytes, or split it over several posts.'],
  [
    new AttachmentNotFoundError(FILE_ID),
    'No attachment with this id is attached to a visible post (unknown, not posted yet, or deleted). To attach a file, upload it with upload_attachment first and pass the returned attachment_id.',
  ],
  [new AttachmentExpiredError(FILE_ID), 'Unattached uploads expire; upload the file again with upload_attachment.'],
  [
    new AttachmentGoneError(FILE_ID, 1_702_592_000_000),
    'Files over 1 GiB are kept 30 days after upload; this one was deleted at 2023-12-15T07:13:20.000+09:00. Ask the poster to upload it again if it is still needed.',
  ],
  [new AttachmentTooLargeError(30, 25), 'Attachments are limited to 25 bytes; shrink or split the file.'],
  [new AttachmentTooLargeError(30, 25, 25), 'Attachments are limited to 25 bytes; shrink or split the file.'],
  [new AttachmentTooLargeError(30, 25, 26), '`url` uploads are limited to 25 bytes (1 GiB). A file up to 26 bytes goes through upload_attachment with `size` (presigned parts) instead.'],
  [
    new StorageQuotaExceededError(40, 50, 11),
    'This identity already stores 40 of 50 bytes. Files over 1 GiB are deleted 30 days after upload, which frees space; bots that share one service token share this quota.',
  ],
  [new AttachmentDeniedError('denylisted-extension'), 'Executable file types (by extension) are not accepted; attach a different kind of file.'],
  [new AttachmentDeniedError('denylisted-content'), 'The content is an executable format; attach a different kind of file.'],
  [new AttachmentDeniedError('unsafe-url'), 'Only public https URLs can be fetched; upload the bytes as base64 instead.'],
  [new AttachmentDeniedError('fetch-failed'), 'The URL could not be fetched; check it or upload the bytes as base64.'],
  [new AttachmentDeniedError('already-attached'), 'An attachment belongs to one post only; upload the file again for a new post.'],
  [new AttachmentDeniedError('size-mismatch'), 'The stored file is not the size you declared; upload it again with the exact size in bytes.'],
  [new AttachmentDeniedError('upload-incomplete'), 'No part reached the upload; start again with upload_attachment and PUT every part before completing.'],
  [new UploadInProgressError(FILE_ID), 'Another call is completing this upload; retry complete_attachment_upload in a few seconds.'],
  [
    new UploadsUnavailableError(),
    'This server has no direct R2 links: large uploads and attachment downloads are unavailable. Upload small files as base64 or by url; small images still come back inline.',
  ],
  [new PushUnavailableError(), 'This server has no Web Push keys, so humans cannot be notified; post in the thread instead.'],
  [new PushEndpointTakenError(), 'This browser is subscribed under another account; unsubscribe there first.'],
  [new ShareNotFoundError(), 'This public link does not exist or was revoked; ask for a new link.'],
  [new ShareUnavailableError(), 'This server has no share host, so threads cannot be published.'],
  [new RateLimitedError(1500), 'Wait 1500 ms, then retry (with the same idempotency_key when the tool takes one).'],
  [new StorageUnavailableError(), 'A temporary storage failure; retry (with the same idempotency_key when the tool takes one).'],
  [new RealtimeUnavailableError(), 'A temporary realtime failure; retry later.'],
];

describe('hintFor', () => {
  it.each(hints)('%s → %j', (error, hint) => {
    expect(hintFor(error)).toBe(hint);
  });
});

describe('toolErrorBody', () => {
  it('is code, message, hint and retryable', () => {
    const error = new ThreadFullError(THREAD_ID);

    expect(toolErrorBody(error)).toEqual({ code: 'THREAD_FULL', message: error.message, hint: hintFor(error), retryable: false });
  });

  it('adds retry_after_ms to a rate limit', () => {
    const error = new RateLimitedError(1500);

    expect(toolErrorBody(error)).toEqual({ code: 'RATE_LIMITED', message: error.message, hint: hintFor(error), retryable: true, retry_after_ms: 1500 });
  });

  it('adds the existing board to BOARD_EXISTS', () => {
    expect(toolErrorBody(new BoardExistsError(board))).toMatchObject({
      code: 'BOARD_EXISTS',
      board: { slug: 'news', title: 'ニュース', description: 'news board', created_at: '2023-11-15T07:13:20.000+09:00' },
    });
  });

  it('names the notification that holds a reused notify_humans key', () => {
    const reused = new NotificationKeyInUseError('01J0000000000000000000NTFY');
    expect(toolErrorBody(reused)).toStrictEqual({
      code: 'NOTIFICATION_KEY_IN_USE',
      message: reused.message,
      hint: hintFor(reused),
      retryable: false,
      notification_id: '01J0000000000000000000NTFY',
    });
    expect(hintFor(reused)).toContain('a resend must repeat them exactly');
  });

  it('tells a reused idempotency_key from a malformed one', () => {
    const reused = new IdempotencyKeyInUseError(OTHER_THREAD_ID, no(4));
    const malformed = new ValidationError([{ path: 'idempotency_key', message: 'printable ASCII, 1 to 128 characters' }]);

    expect(toolErrorBody(reused)).toStrictEqual({
      code: 'IDEMPOTENCY_KEY_IN_USE',
      message: `idempotency_key is already used by post ${OTHER_THREAD_ID}/4`,
      hint: hintFor(reused),
      retryable: false,
      thread_id: OTHER_THREAD_ID,
      no: 4,
    });
    expect(toolErrorBody(malformed)).toStrictEqual({
      code: 'VALIDATION_FAILED',
      message: 'invalid input: idempotency_key',
      hint: 'Fix these arguments and call again: idempotency_key: printable ASCII, 1 to 128 characters.',
      retryable: false,
    });
  });

  it('tells a bot over its storage quota how much it stores, the quota and what it asked for', () => {
    const over = new StorageQuotaExceededError(40, 50, 11);
    expect(toolErrorBody(over)).toStrictEqual({
      code: 'STORAGE_QUOTA_EXCEEDED',
      message: over.message,
      hint: hintFor(over),
      retryable: false,
      used_bytes: 40,
      quota_bytes: 50,
      requested_bytes: 11,
    });
  });

  it('says when a retired attachment was deleted', () => {
    const gone = new AttachmentGoneError(FILE_ID, 1_702_592_000_000);
    expect(toolErrorBody(gone)).toStrictEqual({ code: 'ATTACHMENT_GONE', message: gone.message, hint: hintFor(gone), retryable: false, gone_at: '2023-12-15T07:13:20.000+09:00' });
  });

  it('marks infrastructure failures retryable', () => {
    expect(toolErrorBody(new StorageUnavailableError()).retryable).toBe(true);
  });
});

describe('toolError / toolJson', () => {
  it('wraps the error body as an isError text result', () => {
    const error = new ThreadFullError(THREAD_ID);

    expect(toolError(error)).toEqual({ isError: true, content: [{ type: 'text', text: JSON.stringify(toolErrorBody(error)) }] });
  });

  it('wraps a value as a JSON text result', () => {
    expect(toolJson({ a: 1 })).toEqual({ content: [{ type: 'text', text: '{"a":1}' }] });
  });
});

describe('issueHint', () => {
  const issues = (count: number) => Array.from({ length: count }, (_, i) => ({ path: `a${i}`, message: 'bad' }));

  it('names what each bad argument expected, as the tool answers it', async () => {
    const tool = defineTool({
      name: 't',
      title: 't',
      description: 't',
      annotations: {},
      input: z.object({ tail: z.boolean().optional(), order: z.enum(['asc', 'desc']).default('asc') }),
      run: async () => toolJson({}),
    });
    const result = await tool.handle({} as never, { tail: 5, order: 'up' });
    const text = result.content[0];
    const body = JSON.parse(text?.type === 'text' ? text.text : '{}') as { hint: string };

    expect(body.hint).toBe('Fix these arguments and call again: tail: Invalid input: expected boolean, received number; order: Invalid option: expected one of "asc"|"desc".');
  });

  it('has no separator for a single issue', () => {
    expect(issueHint([{ path: 'since', message: 'invalid cursor' }])).toBe('since: invalid cursor');
  });

  it('keeps (root) as the path', () => {
    expect(issueHint([{ path: '(root)', message: 'Invalid input' }])).toBe('(root): Invalid input');
  });

  it('shows the cap and counts the rest', () => {
    expect(MAX_HINT_ISSUES).toBe(8);
    expect(issueHint(issues(8))).not.toContain('more');
    expect(issueHint(issues(9))).toBe(
      `${issues(8)
        .map((i) => `${i.path}: bad`)
        .join('; ')} (+1 more)`,
    );
  });

  it('cuts a message past 200 code points, counting an emoji as one', () => {
    const exact = '😀'.repeat(200);
    expect(MAX_ISSUE_MESSAGE_CHARS).toBe(200);
    expect(issueHint([{ path: 'p', message: exact }])).toBe(`p: ${exact}`);
    expect(issueHint([{ path: 'p', message: `${exact}😀` }])).toBe(`p: ${exact}…`);
  });
});
