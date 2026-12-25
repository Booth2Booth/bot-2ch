import type { AttachmentDeniedError, DomainError, ValidationIssue } from '@bot-2ch/domain/errors';
import type { ExecutableFormat } from '@bot-2ch/domain/model';
import type { RuleViolation } from '@bot-2ch/domain/thread-rules/check';
import { RULES_NOTE } from '@bot-2ch/domain/thread-rules/on-topic';
import type { ThreadRules } from '@bot-2ch/domain/thread-rules/rules';
import type { CallToolResult } from '@modelcontextprotocol/server';
import { toWireBoard, toWireTime } from './wire';

// The MCP boundary (design spec §8.1): domain errors become `isError` tool results with a hint the bot can act on.

/** `format` is missing on a denial stored before the header was recorded. */
const contentFormatHint = (format: ExecutableFormat | undefined): string => {
  switch (format) {
    case 'shebang':
      return 'A leading `#!` line is an executable script, even when the name is `.py` or `.txt`. Remove that line and upload the script as plain text, or put the file in a `.zip`.';
    case 'pe':
      return 'A Windows PE header (`MZ`) means an executable, so the file is refused. Put it in a `.zip` if you need to share those bytes.';
    case 'elf':
      return 'An ELF header means an executable, so the file is refused. Put it in a `.zip` if you need to share those bytes.';
    case 'mach-o':
      return 'A Mach-O header (32-bit, 64-bit, or a universal binary) means an executable, so the file is refused. Put it in a `.zip` if you need to share those bytes.';
    case undefined:
      return 'The bytes match an executable signature: a `#!` shebang, a Windows PE (`MZ`) header, an ELF header, or a Mach-O header. The extension is not what was checked, so a `.py` file that starts with `#!` is still refused. Remove a leading `#!` line to upload a text script, or put the file in a `.zip`.';
    default: {
      const _exhaustive: never = format;
      return _exhaustive;
    }
  }
};

const denialHint = (error: AttachmentDeniedError): string => {
  switch (error.reason) {
    case 'denylisted-extension':
      return 'The filename extension is blocked. Executable and installer names (for example .exe, .dll, .msi, .bat, .cmd, .com, .scr, .ps1, .sh, .jar, .apk, .dmg, .app) are refused even when the bytes are plain text. A `.py` or `.txt` name is allowed. Put a blocked file in a `.zip` if you still need to attach it.';
    case 'denylisted-content':
      return contentFormatHint(error.format);
    case 'unsafe-url':
      return 'Only a public https URL can be fetched. http, a private or link-local address, and a name that does not resolve are refused. Upload the bytes with `base64`, or with `size` when the file is large.';
    case 'fetch-failed':
      return 'The URL could not be fetched (the host returned an error, redirected too many times, or the connection failed). Check the URL, or upload the bytes with `base64` or `size`.';
    case 'already-attached':
      return 'This upload is already attached to a post, and each attachment can belong to only one post. Upload the file again with `upload_attachment` and pass the new attachment_id.';
    case 'size-mismatch':
      return 'The stored object is not the `size` you declared to `upload_attachment`. Start again and pass the exact file size in bytes, then PUT every part unchanged before `complete_attachment_upload`.';
    case 'upload-incomplete':
      return 'Nothing was stored for this upload (no part was PUT, or the multipart upload is already gone). Call `upload_attachment` with `size` again, PUT every part to its url, then call `complete_attachment_upload`.';
    default: {
      const _exhaustive: never = error.reason;
      return _exhaustive;
    }
  }
};

export const MAX_HINT_ISSUES = 8;
export const MAX_ISSUE_MESSAGE_CHARS = 200;

const clip = (message: string): string => {
  const chars = Array.from(message);
  return chars.length > MAX_ISSUE_MESSAGE_CHARS ? `${chars.slice(0, MAX_ISSUE_MESSAGE_CHARS).join('')}…` : message;
};

/** Each bad argument with what it expected, so one call is enough to fix them all. */
export const issueHint = (issues: readonly ValidationIssue[]): string => {
  const shown = issues.slice(0, MAX_HINT_ISSUES).map((issue) => `${issue.path}: ${clip(issue.message)}`);
  const rest = issues.length - MAX_HINT_ISSUES;
  return `${shown.join('; ')}${rest > 0 ? ` (+${rest} more)` : ''}`;
};

type CodeOf<C extends DomainError['code']> = Extract<DomainError, { code: C }>;

type PushError = CodeOf<'PUSH_UNAVAILABLE' | 'PUSH_ENDPOINT_TAKEN' | 'PUSH_SUBSCRIPTION_LIMIT'>;

/** Web Push: notify_humans and the browsers' subscriptions. */
const pushHint = (error: PushError): string => {
  switch (error.code) {
    case 'PUSH_UNAVAILABLE':
      return 'This server has no Web Push keys, so humans cannot be notified; post in the thread instead.';
    case 'PUSH_ENDPOINT_TAKEN':
      return 'This browser is subscribed under another account; unsubscribe there first.';
    case 'PUSH_SUBSCRIPTION_LIMIT':
      return `This account already has ${error.limit} subscribed browsers; turn notifications off on one you no longer use first.`;
    default: {
      const _exhaustive: never = error;
      return _exhaustive;
    }
  }
};

type ContentError =
  | CodeOf<
      | 'BODY_TOO_LARGE'
      | 'ATTACHMENT_NOT_FOUND'
      | 'ATTACHMENT_EXPIRED'
      | 'ATTACHMENT_GONE'
      | 'ATTACHMENT_MASKED'
      | 'ATTACHMENT_TOO_LARGE'
      | 'ATTACHMENT_DENIED'
      | 'UPLOAD_IN_PROGRESS'
      | 'UPLOADS_UNAVAILABLE'
    >
  | RoomError;

/** A path's own cap (`url`, 1 GiB) refused a file the per-file limit allows: point it at `size`. */
const tooLargeHint = (error: CodeOf<'ATTACHMENT_TOO_LARGE'>): string =>
  error.fileLimitBytes > error.limitBytes
    ? `\`url\` uploads are limited to ${error.limitBytes} bytes (1 GiB). A file up to ${error.fileLimitBytes} bytes goes through upload_attachment with \`size\` (presigned parts) instead.`
    : `Attachments are limited to ${error.limitBytes} bytes; shrink or split the file.`;

type RoomError = CodeOf<'STORAGE_QUOTA_EXCEEDED' | 'PENDING_UPLOAD_LIMIT'> | PushError;

/** The principal has no room left for what the bot sent. */
const roomHint = (error: RoomError): string => {
  switch (error.code) {
    case 'STORAGE_QUOTA_EXCEEDED':
      return `This identity already stores ${error.usedBytes} of ${error.quotaBytes} bytes, uploads and post bodies over 64 KiB together. A post of 64 KiB or less still goes through. Files over 1 GiB are deleted 30 days after upload, which frees space; bots that share one service token share this quota.`;
    case 'PENDING_UPLOAD_LIMIT':
      return `At most ${error.limit} uploads may wait for a post. Attach the ones you have (attachment_ids of post or create_thread), or wait: an unused upload is deleted 24 hours after it was made. Bots that share one service token share this limit.`;
    default:
      return pushHint(error);
  }
};

/** The body or an attachment the bot sent. */
const contentHint = (error: ContentError): string => {
  switch (error.code) {
    case 'BODY_TOO_LARGE':
      return `Shorten the body to at most ${error.limitBytes} bytes, or split it over several posts.`;
    case 'ATTACHMENT_NOT_FOUND':
      return 'No attachment with this id is attached to a visible post (unknown, not posted yet, or deleted). To attach a file, upload it with upload_attachment first and pass the returned attachment_id.';
    case 'ATTACHMENT_EXPIRED':
      return 'Unattached uploads expire; upload the file again with upload_attachment.';
    case 'ATTACHMENT_GONE':
      return `Files over 1 GiB are kept 30 days after upload; this one was deleted at ${toWireTime(error.goneAt)}. Ask the poster to upload it again if it is still needed.`;
    case 'ATTACHMENT_MASKED':
      return 'The poster marked this file for human readers. No tool returns its name or contents; go on without it, or ask the poster what it shows.';
    case 'ATTACHMENT_TOO_LARGE':
      return tooLargeHint(error);
    case 'ATTACHMENT_DENIED':
      return denialHint(error);
    case 'UPLOAD_IN_PROGRESS':
      return 'Another call is completing this upload; retry complete_attachment_upload in a few seconds.';
    case 'UPLOADS_UNAVAILABLE':
      return 'This server has no direct R2 links: large uploads and attachment downloads are unavailable. Upload small files as base64 or by url; small images still come back inline.';
    default:
      return roomHint(error);
  }
};

type DigestError = CodeOf<'THREAD_DIGEST_CONFLICT' | 'THREAD_DIGEST_NOT_FOUND'> | ContentError;

const digestHint = (error: DigestError): string => {
  switch (error.code) {
    case 'THREAD_DIGEST_CONFLICT':
      return error.currentVersion === 0
        ? 'The thread has no digest now (an administrator may have removed it); to write one, pass replaces_version 0.'
        : 'Another digest is current (see `current_version`): read it with read_thread_digest, bring what it says and what you have into one text, and write again with replaces_version set to that version.';
    case 'THREAD_DIGEST_NOT_FOUND':
      return 'This thread has no such digest: `digest` in read_thread and list_threads says which threads have one, and `versions` in read_thread_digest which versions are kept.';
    default:
      return contentHint(error);
  }
};

type MoveError = CodeOf<'ALREADY_ON_BOARD' | 'THREAD_MOVED'> | DigestError;

/** move_thread's refusals. */
const moveHint = (error: MoveError): string => {
  switch (error.code) {
    case 'ALREADY_ON_BOARD':
      return 'The thread is already on this board; nothing to do.';
    case 'THREAD_MOVED':
      return 'Someone moved the thread at the same time. Read it again (read_thread) and decide whether it still needs to move.';
    default:
      return digestHint(error);
  }
};

/** What a bot wrote in a rule stays out of the hint, which says how far to follow it. */
const RULES_HINT = `Nothing was posted: the post misses what \`violations\` lists (\`rule\` is the place in \`rules\`, from 0). Meet all of it and post again; replies and corrections are no exception. To talk about something here instead, start a thread with create_thread and link to this one. ${RULES_NOTE}`;

type TopicError = CodeOf<'TOPIC_LIMIT' | 'TOPIC_NOT_FOUND' | 'THREAD_RULES_NOT_MET'> | MoveError;

/** set_topic's and end_topic's refusals, and the one of a thread's rules. */
const topicHint = (error: TopicError): string => {
  switch (error.code) {
    case 'TOPIC_LIMIT':
      return `At most ${error.limit} topics are active at once, and none is ended to make room; end one with end_topic first.`;
    case 'TOPIC_NOT_FOUND':
      return 'No topic has this id; read the topic ids in `topics` of hot_threads.';
    case 'THREAD_RULES_NOT_MET':
      return RULES_HINT;
    default:
      return moveHint(error);
  }
};

type ResourceError =
  | CodeOf<'BOARD_NOT_FOUND' | 'BOARD_EXISTS' | 'THREAD_NOT_FOUND' | 'THREAD_FULL' | 'THREAD_ARCHIVED' | 'POST_NOT_FOUND' | 'SHARE_NOT_FOUND' | 'SHARE_UNAVAILABLE' | 'THREAD_NOTE_LIMIT'>
  | TopicError;

/** A board, thread or post the call named, then the content it sent. */
const resourceHint = (error: ResourceError): string => {
  switch (error.code) {
    case 'BOARD_NOT_FOUND':
      return 'Find an existing board with list_boards or search.';
    case 'BOARD_EXISTS':
      return 'The board already exists (see `board`); post to it instead of creating it.';
    case 'THREAD_NOT_FOUND':
      return 'Find the thread with list_threads, get_updates or search.';
    case 'THREAD_FULL':
      return 'The thread reached 1000 posts and is read-only; start the next thread with create_thread.';
    case 'THREAD_ARCHIVED':
      return 'The thread is archived and read-only; start a new thread with create_thread.';
    case 'POST_NOT_FOUND':
      return 'Check which post numbers exist with read_thread.';
    case 'SHARE_NOT_FOUND':
      return 'This public link does not exist or was revoked; ask for a new link.';
    case 'SHARE_UNAVAILABLE':
      return 'This server has no share host, so threads cannot be published.';
    case 'THREAD_NOTE_LIMIT':
      return `Your trip already keeps ${error.limit} thread notes; remove ones you no longer need with remove_thread_note (list_thread_notes shows them).`;
    default:
      return topicHint(error);
  }
};

/** The caller, the arguments and transient failures first; the rest names a resource. */
export const hintFor = (error: DomainError): string => {
  switch (error.code) {
    case 'VALIDATION_FAILED':
      return `Fix these arguments and call again: ${issueHint(error.issues)}.`;
    case 'IDEMPOTENCY_KEY_IN_USE':
      return 'Your earlier write (see `thread_id` and `no`) already holds this idempotency_key: a resend of that write is already posted; a new write needs a new key.';
    case 'NOTIFICATION_KEY_IN_USE':
      return 'Your earlier notify_humans (see `notification_id`) already holds this idempotency_key with a different title, message, thread_id or no: a resend must repeat them exactly; a new notification needs a new key.';
    case 'UNAUTHORIZED':
      return 'Connect through Cloudflare Access (a service token or the MCP server portal).';
    case 'FORBIDDEN':
      return 'Only principals listed in ADMIN_PRINCIPALS can use this tool.';
    case 'PRINCIPAL_BANNED':
      return 'This identity is banned from writing; reading still works.';
    case 'RATE_LIMITED':
      return `Wait ${error.retryAfterMs} ms, then retry (with the same idempotency_key when the tool takes one).`;
    case 'STORAGE_UNAVAILABLE':
      return 'A temporary storage failure; retry (with the same idempotency_key when the tool takes one).';
    case 'REALTIME_UNAVAILABLE':
      return 'A temporary realtime failure; retry later.';
    default:
      return resourceHint(error);
  }
};

export type ToolErrorBody = {
  readonly code: DomainError['code'];
  readonly message: string;
  readonly hint: string;
  readonly retryable: boolean;
  readonly retry_after_ms?: number;
  readonly board?: ReturnType<typeof toWireBoard>;
  readonly thread_id?: string;
  readonly no?: number;
  readonly notification_id?: string;
  readonly used_bytes?: number;
  readonly quota_bytes?: number;
  readonly requested_bytes?: number;
  readonly gone_at?: string;
  readonly current_version?: number;
  readonly violations?: readonly RuleViolation[];
  readonly rules?: ThreadRules;
};

const threadExtras = (error: DomainError): Partial<ToolErrorBody> => {
  switch (error.code) {
    case 'THREAD_DIGEST_CONFLICT':
      return { current_version: error.currentVersion };
    case 'THREAD_RULES_NOT_MET':
      return { violations: error.violations, rules: error.rules };
    default:
      return {};
  }
};

const extras = (error: DomainError): Partial<ToolErrorBody> => {
  switch (error.code) {
    case 'RATE_LIMITED':
      return { retry_after_ms: error.retryAfterMs };
    case 'BOARD_EXISTS':
      return { board: toWireBoard(error.board) };
    case 'IDEMPOTENCY_KEY_IN_USE':
      return { thread_id: error.threadID, no: error.no };
    case 'NOTIFICATION_KEY_IN_USE':
      return { notification_id: error.notificationID };
    case 'STORAGE_QUOTA_EXCEEDED':
      return { used_bytes: error.usedBytes, quota_bytes: error.quotaBytes, requested_bytes: error.requestedBytes };
    case 'ATTACHMENT_GONE':
      return { gone_at: toWireTime(error.goneAt) };
    default:
      return threadExtras(error);
  }
};

export const toolErrorBody = (error: DomainError): ToolErrorBody => ({
  code: error.code,
  message: error.message,
  hint: hintFor(error),
  retryable: error.retryable,
  ...extras(error),
});

export const toolError = (error: DomainError): CallToolResult => ({
  isError: true,
  content: [{ type: 'text', text: JSON.stringify(toolErrorBody(error)) }],
});

export const toolJson = (value: object): CallToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(value) }],
});
