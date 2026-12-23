import { err, ok } from 'neverthrow';
import { describe, expect, it } from 'vitest';
import { encodeShareToken, maskSharePath, SHARE_TOKEN_BYTES, shareTokenSchema, shareURLSchema } from './share-token';

const bytes = (length: number, fill: (index: number) => number = () => 0) => Uint8Array.from({ length }, (_, index) => fill(index));

describe('encodeShareToken', () => {
  it('takes 32 bytes', () => {
    expect(SHARE_TOKEN_BYTES).toBe(32);
  });

  it.each<[string, Uint8Array, string]>([
    ['zero bytes', bytes(32), 'A'.repeat(43)],
    ['0xff bytes', bytes(32, () => 255), `${'_'.repeat(42)}8`],
    ['counting bytes', bytes(32, (index) => index), 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8'],
    ['the URL-safe alphabet', bytes(32, (index) => (index % 3 === 0 ? 0xfb : index % 3 === 1 ? 0xef : 0xbe)), `${'----'.repeat(10)}--8`],
  ])('encodes %s as 43 unpadded base64url characters', (_name, input, token) => {
    expect(encodeShareToken(input)).toEqual(ok(token));
    expect(shareTokenSchema.safeParse(token).success).toBe(true);
  });

  it.each([0, 31, 33, 64])('refuses %i bytes', (length) => {
    expect(encodeShareToken(bytes(length))).toEqual(err(new RangeError(`a share token needs 32 bytes, got ${length}`)));
  });
});

describe('shareTokenSchema', () => {
  it.each<[string, string, boolean]>([
    ['43 base64url characters', `${'aZ09-_'.repeat(7)}x`, true],
    ['42 characters', 'a'.repeat(42), false],
    ['44 characters', 'a'.repeat(44), false],
    ['padding', `${'a'.repeat(42)}=`, false],
    ['a standard base64 character', `${'a'.repeat(42)}+`, false],
    ['a slash', `${'a'.repeat(42)}/`, false],
    ['a dot', `${'a'.repeat(42)}.`, false],
    ['a trailing newline', `${'a'.repeat(43)}\n`, false],
    ['empty', '', false],
  ])('%s → %s', (_name, input, valid) => {
    expect(shareTokenSchema.safeParse(input).success).toBe(valid);
  });
});

describe('shareURLSchema', () => {
  const token = `${'aZ09-_'.repeat(7)}x`;

  it.each<[string, string]>([
    ['a public link', `https://share.example.test/s/${token}`],
    ['the same link on another host (the share host moved)', `https://other.example.test/s/${token}`],
    ['a host with a port', `https://localhost:8443/s/${token}`],
  ])('reads the token of %s', (_name, input) => {
    expect(shareURLSchema.parse(input)).toBe(token);
  });

  it.each<[string, unknown]>([
    ['a bare token', token],
    ['a path without a host', `/s/${token}`],
    ['an empty host', `https:///s/${token}`],
    ['another scheme', `http://share.example.test/s/${token}`],
    ['something before the scheme', ` https://share.example.test/s/${token}`],
    ['another path', `https://share.example.test/t/${token}`],
    ['a deeper path', `https://share.example.test/x/s/${token}`],
    ['a path after the token', `https://share.example.test/s/${token}/og.png`],
    ['a query', `https://share.example.test/s/${token}?x=1`],
    ['a token at the end of a query', `https://share.example.test/s/x?next=/${token}`],
    ['a path inside a query', `https://share.example.test?/s/${token}`],
    ['a path inside a fragment', `https://share.example.test#/s/${token}`],
    ['a short token', `https://share.example.test/s/${token.slice(1)}`],
    ['a long token', `https://share.example.test/s/${token}x`],
    ['a trailing newline', `https://share.example.test/s/${token}\n`],
    ['nothing', undefined],
    ['null', null],
  ])('refuses %s, without repeating it', (_name, input) => {
    const parsed = shareURLSchema.safeParse(input);

    expect(parsed.success).toBe(false);
    expect(JSON.stringify(parsed.error?.issues)).not.toContain(token.slice(1));
  });
});

describe('maskSharePath', () => {
  it.each<[string, string]>([
    ['/s/AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8', '/s/***'],
    ['/s/AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8/api/posts', '/s/***/api/posts'],
    ['/s/AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8/files/01J0', '/s/***/files/01J0'],
    ['/s/not-a-token', '/s/***'],
    ['/s/x/', '/s/***/'],
    ['/s', '/s'],
    ['/s/', '/s/'],
    ['/sx/y', '/sx/y'],
    ['/api/s/x', '/api/s/x'],
    ['/', '/'],
    ['/news/01J0', '/news/01J0'],
  ])('%s → %s', (pathname, masked) => {
    expect(maskSharePath(pathname)).toBe(masked);
  });
});
