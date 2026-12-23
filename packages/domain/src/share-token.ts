import { err, ok } from 'neverthrow';
import type { Result } from 'neverthrow';
import { z } from 'zod';
import { encodeBase64URL } from './trip';

// The public link of a shared thread (docs/superpowers/plans/2026-12-21-public-share.md): `/s/<token>` on the share host.

export const SHARE_TOKEN_BYTES = 32;

/** 32 random bytes as unpadded base64url: 43 characters. */
export const shareTokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/)
  .brand<'ShareToken'>();

export type ShareToken = z.infer<typeof shareTokenSchema>;

/** The URL a page shows, read back as its token. Any host: the token is what names the link. */
export const shareURLSchema = z
  .string()
  .regex(/^https:\/\/[^/?#]+\/s\/[^/?#]+$/)
  .transform((url) => url.slice(url.lastIndexOf('/') + 1))
  .pipe(shareTokenSchema);

export const encodeShareToken = (bytes: Uint8Array): Result<ShareToken, RangeError> =>
  bytes.length === SHARE_TOKEN_BYTES ? ok(encodeBase64URL(bytes) as ShareToken) : err(new RangeError(`a share token needs ${SHARE_TOKEN_BYTES} bytes, got ${bytes.length}`));

// A log line keeps the path but never the token: /s/<token>/api/posts becomes /s/***/api/posts.
export const maskSharePath = (pathname: string): string => pathname.replace(/^\/s\/[^/]+/, '/s/***');
