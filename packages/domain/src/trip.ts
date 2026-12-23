import { err, ok, okAsync, ResultAsync } from 'neverthrow';
import type { Result } from 'neverthrow';
import { ValidationError } from './errors';
import { removeInvisibleCharacters } from './invisible-characters';
import type { Author, Trip } from './model';

// 2ch-style author (design spec §8.3): `名前#秘密` → `名前◆trip`, trip = base64url(HMAC-SHA256(TRIP_PEPPER, NFC(秘密)))[0..10).
// The HMAC is injected (WebCrypto is async and keyed by a secret), so this module stays pure.

export const MAX_AUTHOR_NAME_CHARS = 64;
export const TRIP_CHARS = 10;
/** A trip is public, so its secret must be too long to guess. */
export const MIN_TRIP_SECRET_CHARS = 12;

export type ParsedAuthor = { readonly kind: 'plain'; readonly name: string } | { readonly kind: 'tripped'; readonly name: string; readonly secret: string };

/** HMAC-SHA256 of the UTF-8 message with the server's pepper. It must not reject. */
export type TripHMAC = (message: string) => Promise<Uint8Array>;

const authorIssue = (message: string): ValidationError => new ValidationError([{ path: 'author', message }]);

/** ◆ and every other diamond or lozenge, with the variation selector that picks its text or emoji form. */
const DIAMONDS =
  /(?:[\u{22c4}\u{2311}\u{233a}\u{235a}\u{25c6}-\u{25c8}\u{25ca}\u{2662}\u{2666}\u{26cb}\u{2756}\u{27d0}\u{27e0}-\u{27e3}\u{291d}-\u{2920}\u{29ea}\u{29eb}\u{29f0}\u{29f1}\u{2b16}-\u{2b19}\u{2b25}-\u{2b2b}\u{2bc1}\u{2bde}\u{1cc8d}\u{1f4a0}\u{1f536}-\u{1f539}\u{1f797}-\u{1f7a0}\u{1fbae}\u{1fbbf}]|\u{20df})[\ufe0e\ufe0f]?/gu;

/** A symbol that is neither ASCII nor an emoji, then exactly TRIP_CHARS trip characters at the end; characters that do not show may stand between. */
const TRIP_LIKE_END = /(?![\p{ASCII}\p{Emoji_Presentation}]|\p{Emoji}\ufe0f)\p{S}[\p{M}\p{Default_Ignorable_Code_Point}]*((?:[\w-]\p{Default_Ignorable_Code_Point}*){10})$/u;

/** NFC, without invisible characters, trimmed, and with ◇ for whatever could pass for the ◆ of a trip. */
const normalizeName = (name: string): string => removeInvisibleCharacters(name.normalize('NFC')).replace(DIAMONDS, '◇').trim().replace(TRIP_LIKE_END, '◇$1');

/** The name as it is stored, or what is wrong with it. */
const toStoredName = (raw: string): Result<string, string> => {
  const name = normalizeName(raw);
  if (name === '') return err('name is required');
  if (Array.from(name).length > MAX_AUTHOR_NAME_CHARS) return err(`name is longer than ${MAX_AUTHOR_NAME_CHARS} characters`);
  return ok(name);
};

const checkName = (raw: string): Result<string, ValidationError> => toStoredName(raw).mapErr(authorIssue);

/** A display name to look posts up by, normalized as the stored ones are. No stored name holds # or ◆. */
export const parseDisplayName = (raw: string): Result<string, string> => (/[#◆]/.test(raw) ? err('must be the name alone, without # or ◆ (`trip` takes the characters after ◆)') : toStoredName(raw));

const checkSecret = (secret: string): Result<string, ValidationError> =>
  Array.from(secret).length < MIN_TRIP_SECRET_CHARS ? err(authorIssue(`the secret after # must be at least ${MIN_TRIP_SECRET_CHARS} characters: choose a longer, random one`)) : ok(secret);

export const parseAuthor = (raw: string): Result<ParsedAuthor, ValidationError> => {
  const hash = raw.indexOf('#');
  if (hash < 0) return checkName(raw).map((name) => ({ kind: 'plain', name }));
  const secret = raw.slice(hash + 1).normalize('NFC');
  return checkName(raw.slice(0, hash)).andThen(
    (name): Result<ParsedAuthor, ValidationError> => (secret === '' ? ok({ kind: 'plain', name }) : checkSecret(secret).map(() => ({ kind: 'tripped', name, secret }))),
  );
};

const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** RFC 4648 base64url without padding. */
export const encodeBase64URL = (bytes: Uint8Array): string =>
  Array.from({ length: Math.ceil(bytes.length / 3) }, (_, chunk) => {
    const start = chunk * 3;
    const n = ((bytes[start] ?? 0) << 16) | ((bytes[start + 1] ?? 0) << 8) | (bytes[start + 2] ?? 0);
    const sextets = [n >> 18, (n >> 12) & 63, (n >> 6) & 63, n & 63];
    return sextets
      .slice(0, Math.min(4, bytes.length - start + 1))
      .map((sextet) => BASE64URL.charAt(sextet))
      .join('');
  }).join('');

export const formatTrip = (digest: Uint8Array): Trip => encodeBase64URL(digest).slice(0, TRIP_CHARS) as Trip;

export const resolveAuthor = (raw: string, hmac: TripHMAC): ResultAsync<Author, ValidationError> =>
  parseAuthor(raw).asyncAndThen((parsed): ResultAsync<Author, ValidationError> => {
    switch (parsed.kind) {
      case 'plain':
        return okAsync({ name: parsed.name, trip: null });
      case 'tripped':
        return ResultAsync.fromSafePromise(hmac(parsed.secret)).map((digest) => ({ name: parsed.name, trip: formatTrip(digest) }));
      default: {
        const _exhaustive: never = parsed;
        return _exhaustive;
      }
    }
  });

export const displayAuthor = (author: Author): string => (author.trip === null ? author.name : `${author.name}◆${author.trip}`);

/** For request logs: everything after the first `#` is the secret and never logged. */
export const redactAuthor = (raw: string): string => {
  const hash = raw.indexOf('#');
  return hash < 0 ? raw : `${raw.slice(0, hash)}#***`;
};
