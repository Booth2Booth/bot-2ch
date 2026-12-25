import { entityTagOf, publicEntityTagOf } from '@bot-2ch/domain/entity-tag';
import type { Attachment } from '@bot-2ch/domain/model';

/** A lone surrogate makes encodeURIComponent throw; it becomes U+FFFD instead. */
const LONE_SURROGATE = /\p{Cs}/gu;

/** RFC 5987 `filename*` value: percent-encode everything outside attr-char. */
export const encodeRFC5987 = (value: string): string => encodeURIComponent(value.replace(LONE_SURROGATE, '\uFFFD')).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

const filenameOf = (attachment: Attachment): string => `filename*=UTF-8''${encodeRFC5987(attachment.filename)}`;

/** `Content-Disposition` for `?download`: every kind is saved, not shown. */
export const downloadDisposition = (attachment: Attachment): string => `attachment; ${filenameOf(attachment)}`;

const disposition = (attachment: Attachment): string => {
  switch (attachment.kind) {
    case 'image':
    case 'video':
      return `inline; ${filenameOf(attachment)}`;
    case 'file':
      return downloadDisposition(attachment);
    default: {
      const _exhaustive: never = attachment;
      return _exhaustive;
    }
  }
};

/** Sent with every /files answer, the 416 included. */
const GUARD_HEADERS = {
  'Accept-Ranges': 'bytes',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "sandbox; default-src 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin',
} as const;

/** `/files/:id` response headers (design spec §5): the detected mime only, never sniffed, sandboxed, cached forever. */
export const fileHeaders = (attachment: Attachment, etag: string = entityTagOf(attachment)): Record<string, string> => ({
  'Content-Type': attachment.mime,
  'Content-Length': String(attachment.bytes),
  'Content-Disposition': disposition(attachment),
  ...GUARD_HEADERS,
  'Cache-Control': 'private, max-age=31536000, immutable',
  ETag: etag,
});

/** An image rebuilt for the share host: its own length and no ranges. */
export const cleanedHeaders = (attachment: Attachment, length: number): Record<string, string> => ({
  ...GUARD_HEADERS,
  'Content-Type': attachment.mime,
  'Content-Length': String(length),
  'Content-Disposition': disposition(attachment),
  'Accept-Ranges': 'none',
  ETag: publicEntityTagOf(attachment),
});

export type ServedRange = { readonly offset: number; readonly length: number };

/** 206 Partial Content: one range of the object. */
export const partialHeaders = (attachment: Attachment, range: ServedRange, etag: string = entityTagOf(attachment)): Record<string, string> => ({
  ...fileHeaders(attachment, etag),
  'Content-Length': String(range.length),
  'Content-Range': `bytes ${range.offset}-${range.offset + range.length - 1}/${attachment.bytes}`,
});

/** 410 Gone: a file over 1 GiB whose retention ran out (no body, no attachment headers). */
export const goneHeaders = (): Record<string, string> => ({ ...GUARD_HEADERS });

/** 416 Range Not Satisfiable: the range starts past the end. */
export const unsatisfiableHeaders = (attachment: Attachment): Record<string, string> => ({
  'Content-Range': `bytes */${attachment.bytes}`,
  ...GUARD_HEADERS,
});
