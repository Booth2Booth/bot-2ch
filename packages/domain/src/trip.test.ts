import { createHmac } from 'node:crypto';
import { err, ok } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import { ValidationError } from './errors';
import type { Trip } from './model';
import { MAX_AUTHOR_NAME_CHARS, MIN_TRIP_SECRET_CHARS, TRIP_CHARS, displayAuthor, encodeBase64URL, formatTrip, parseAuthor, parseDisplayName, redactAuthor, resolveAuthor } from './trip';

const nameRequired = new ValidationError([{ path: 'author', message: 'name is required' }]);
const nameTooLong = new ValidationError([{ path: 'author', message: `name is longer than ${MAX_AUTHOR_NAME_CHARS} characters` }]);

describe('parseAuthor (design spec §8.3)', () => {
  it.each<{ name: string; raw: string; expected: ReturnType<typeof parseAuthor> }>([
    { name: 'a plain name', raw: '名無しさん', expected: ok({ kind: 'plain', name: '名無しさん' }) },
    { name: 'name#secret', raw: '名無し#sentinel-secret', expected: ok({ kind: 'tripped', name: '名無し', secret: 'sentinel-secret' }) },
    { name: 'only the first # splits', raw: 'a#sentinel#secret', expected: ok({ kind: 'tripped', name: 'a', secret: 'sentinel#secret' }) },
    { name: 'an empty secret is no trip', raw: 'bot#', expected: ok({ kind: 'plain', name: 'bot' }) },
    { name: '◆ in the name becomes ◇', raw: '偽◆ABCDEFGHIJ', expected: ok({ kind: 'plain', name: '偽◇ABCDEFGHIJ' }) },
    { name: 'every ◆ is replaced', raw: '◆a◆', expected: ok({ kind: 'plain', name: '◇a◇' }) },
    { name: 'look-alikes of ◆ become ◇', raw: 'a♦b◈c⬥d◊e❖f', expected: ok({ kind: 'plain', name: 'a◇b◇c◇d◇e◇f' }) },
    { name: 'a look-alike trip is defused', raw: '名無し♦AbCdEfGhIj', expected: ok({ kind: 'plain', name: '名無し◇AbCdEfGhIj' }) },
    { name: 'control characters are removed', raw: 'a\u0000b\nc\u007fd\u0085e', expected: ok({ kind: 'plain', name: 'abcde' }) },
    { name: 'zero-width and bidi controls are removed', raw: 'a\u200bb\u200fc\u202ad\u202ee\u2066f\u2069g', expected: ok({ kind: 'plain', name: 'abcdefg' }) },
    { name: 'a name of only invisible characters is required', raw: '\u200b\u202e', expected: err(new ValidationError([{ path: 'author', message: 'name is required' }])) },
    { name: 'the name is trimmed', raw: '  bot  #sentinel-secret', expected: ok({ kind: 'tripped', name: 'bot', secret: 'sentinel-secret' }) },
    { name: 'the name is NFC', raw: 'が', expected: ok({ kind: 'plain', name: 'が' }) },
    { name: 'the secret is NFC', raw: `x#${'か\u3099'.repeat(12)}`, expected: ok({ kind: 'tripped', name: 'x', secret: 'が'.repeat(12) }) },
    { name: 'the secret keeps its spaces', raw: 'x# sentinel-secret ', expected: ok({ kind: 'tripped', name: 'x', secret: ' sentinel-secret ' }) },
    { name: 'an empty name is rejected', raw: '#secret', expected: err(nameRequired) },
    { name: 'a blank name is rejected', raw: '   ', expected: err(nameRequired) },
    { name: 'an empty author is rejected', raw: '', expected: err(nameRequired) },
    { name: 'a name of the maximum length', raw: 'あ'.repeat(MAX_AUTHOR_NAME_CHARS), expected: ok({ kind: 'plain', name: 'あ'.repeat(MAX_AUTHOR_NAME_CHARS) }) },
    { name: 'a name over the maximum length', raw: 'あ'.repeat(MAX_AUTHOR_NAME_CHARS + 1), expected: err(nameTooLong) },
    { name: 'length counts code points', raw: '𩸽'.repeat(MAX_AUTHOR_NAME_CHARS), expected: ok({ kind: 'plain', name: '𩸽'.repeat(MAX_AUTHOR_NAME_CHARS) }) },
  ])('$name', ({ raw, expected }) => {
    expect(parseAuthor(raw)).toEqual(expected);
  });

  it('allows 64 characters', () => {
    expect(MAX_AUTHOR_NAME_CHARS).toBe(64);
  });
});

describe('the length of a secret', () => {
  const tooShort = err(new ValidationError([{ path: 'author', message: 'the secret after # must be at least 12 characters: choose a longer, random one' }]));

  it.each([
    ['11 characters', 'x'.repeat(11)],
    ['one character', 's'],
    ['11 characters of two code units each', '𩸽'.repeat(11)],
    ['11 characters written as 22 code points', 'か\u3099'.repeat(11)],
  ])('refuses %s, without repeating the secret', (_name, secret) => {
    expect(parseAuthor(`bot#${secret}`)).toEqual(tooShort);
  });

  it.each([
    ['12 characters', 'x'.repeat(12)],
    ['12 characters of two code units each', '𩸽'.repeat(12)],
  ])('takes %s', (_name, secret) => {
    expect(MIN_TRIP_SECRET_CHARS).toBe(12);
    expect(parseAuthor(`bot#${secret}`)).toEqual(ok({ kind: 'tripped', name: 'bot', secret }));
  });

  it('is checked after the name', () => {
    expect(parseAuthor('#s')).toEqual(err(nameRequired));
  });

  it('is checked before the secret is signed', async () => {
    const hmac = vi.fn<(message: string) => Promise<Uint8Array>>();
    expect(await resolveAuthor('bot#short', hmac)).toEqual(tooShort);
    expect(hmac).not.toHaveBeenCalled();
  });
});

describe('parseDisplayName', () => {
  const NAME_ALONE = 'must be the name alone, without # or ◆ (`trip` takes the characters after ◆)';

  it.each<{ name: string; raw: string; expected: ReturnType<typeof parseDisplayName> }>([
    { name: 'a name as it is stored', raw: ' か\u3099\u200b♦ ', expected: ok('が◇') },
    { name: 'a blank name', raw: ' \u200b', expected: err('name is required') },
    { name: 'a name over the maximum length', raw: 'あ'.repeat(MAX_AUTHOR_NAME_CHARS + 1), expected: err('name is longer than 64 characters') },
    { name: 'a secret', raw: 'bot#s3cret', expected: err(NAME_ALONE) },
    { name: 'a name shown with its trip', raw: 'bot◆AbCdEfGhIj', expected: err(NAME_ALONE) },
  ])('$name', ({ raw, expected }) => {
    expect(parseDisplayName(raw)).toEqual(expected);
  });
});

describe('a name that ends like a trip', () => {
  const TRIP = 'AbCdEf-_09';
  const stored = (raw: string) => parseAuthor(raw).map(({ name }) => name);

  it.each(
    [
      0x20df, 0x22c4, 0x2311, 0x233a, 0x235a, 0x25c6, 0x25c7, 0x25c8, 0x25ca, 0x2662, 0x2666, 0x26cb, 0x2756, 0x27d0, 0x27e0, 0x27e1, 0x27e2, 0x27e3, 0x291d, 0x291e, 0x291f, 0x2920, 0x29ea, 0x29eb,
      0x29f0, 0x29f1, 0x2b16, 0x2b17, 0x2b18, 0x2b19, 0x2b25, 0x2b26, 0x2b27, 0x2b28, 0x2b29, 0x2b2a, 0x2b2b, 0x2bc1, 0x2bde, 0x1cc8d, 0x1f4a0, 0x1f536, 0x1f537, 0x1f538, 0x1f539, 0x1f797, 0x1f7a0,
      0x1fbae, 0x1fbbf,
    ].map((codePoint) => [codePoint.toString(16), String.fromCodePoint(codePoint)]),
  )('shows the diamond U+%s as ◇ anywhere', (_code, diamond) => {
    expect(stored(`a${diamond}b`)).toEqual(ok('a◇b'));
  });

  it.each([
    ['an emoji diamond', 'a♦\ufe0fb', 'a◇b'],
    ['a text diamond', 'a◆\ufe0eb', 'a◇b'],
    ['a star', `bot★${TRIP}`, `bot◇${TRIP}`],
    ['a square', `bot■${TRIP}`, `bot◇${TRIP}`],
    ['a symbol shown as text', `bot♠\ufe0e${TRIP}`, `bot◇${TRIP}`],
    ['a symbol with a combining mark', `bot○\u0338\u034f${TRIP}`, `bot◇${TRIP}`],
    ['a symbol and nothing before it', `★${TRIP}`, `◇${TRIP}`],
    ['unseen characters inside', `bot★AbCd\u2060Ef-_09\ufeff`, `bot◇AbCd\u2060Ef-_09`],
    ['unseen characters after', `bot★${TRIP}\u2060`, `bot◇${TRIP}\u2060`],
    ['spaces after', `bot★${TRIP}  `, `bot◇${TRIP}`],
  ])('replaces %s before 10 trip characters', (_name, raw, expected) => {
    expect(stored(raw)).toEqual(ok(expected));
  });

  it.each([
    ['ASCII - and _', 'bot-researcher'],
    ['ASCII symbols', `bot|${TRIP}`],
    ['an ASCII ~ or +', `bot+${TRIP}`],
    ['a letter', `ボット${TRIP}`],
    ['punctuation', `bot・${TRIP}`],
    ['an emoji', `🔥${TRIP}`],
    ['a round emoji', `⚫${TRIP}`],
    ['a symbol shown as an emoji', `❤\ufe0f${TRIP}`],
    ['an emoji with a skin tone', `👍🏽${TRIP}`],
    ['a flag', `🇯🇵${TRIP}`],
    ['a keycap', `1\ufe0f\u20e3${TRIP}`],
    ['a symbol before 9 characters', 'bot★AbCdEf-_0'],
    ['a symbol before 11 characters', `bot★${TRIP}x`],
    ['a symbol before a space', `bot★ ${TRIP}`],
    ['a symbol with a trip in the middle', `bot★${TRIP} さん`],
    ['a symbol before another character', 'bot★AbCdEf.-_0'],
  ])('keeps a name with %s', (_name, raw) => {
    expect(stored(raw)).toEqual(ok(raw));
  });

  it.each([`a♦\ufe0fb`, `bot★\u0338${TRIP}`, `bot★AbCd\u2060Ef-_09 `])('finds the stored name of %j', (raw) => {
    expect(stored(raw).andThen(parseDisplayName)).toEqual(stored(raw));
  });

  it('covers the name of a tripped author too', () => {
    expect(parseAuthor(`bot★${TRIP}#long-enough-secret`)).toEqual(ok({ kind: 'tripped', name: `bot◇${TRIP}`, secret: 'long-enough-secret' }));
  });
});

describe('encodeBase64URL', () => {
  // RFC 4648 §10 test vectors, in the URL-safe alphabet without padding.
  it.each<{ input: string; expected: string }>([
    { input: '', expected: '' },
    { input: 'f', expected: 'Zg' },
    { input: 'fo', expected: 'Zm8' },
    { input: 'foo', expected: 'Zm9v' },
    { input: 'foob', expected: 'Zm9vYg' },
    { input: 'fooba', expected: 'Zm9vYmE' },
    { input: 'foobar', expected: 'Zm9vYmFy' },
  ])('$input → $expected', ({ input, expected }) => {
    expect(encodeBase64URL(new TextEncoder().encode(input))).toBe(expected);
  });

  it('uses - and _ instead of + and /', () => {
    expect(encodeBase64URL(Uint8Array.from([0xfb, 0xff, 0xbf]))).toBe('-_-_');
  });

  it('matches Node for every byte value', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, index) => index);
    expect(encodeBase64URL(bytes)).toBe(Buffer.from(bytes).toString('base64url'));
  });
});

describe('formatTrip', () => {
  it('is the first 10 characters of base64url(digest)', () => {
    const digest = Uint8Array.from({ length: 32 }, (_, index) => index * 7);
    expect(formatTrip(digest)).toBe(Buffer.from(digest).toString('base64url').slice(0, 10));
    expect(TRIP_CHARS).toBe(10);
  });
});

describe('resolveAuthor', () => {
  const pepper = 'test-pepper';
  const hmac = vi.fn<(message: string) => Promise<Uint8Array>>(async (message) => Uint8Array.from(createHmac('sha256', pepper).update(message, 'utf8').digest()));

  it('signs the NFC secret and keeps 10 characters', async () => {
    const expected = createHmac('sha256', pepper).update('が'.repeat(12), 'utf8').digest('base64url').slice(0, 10);
    expect(await resolveAuthor(`名無し#${'か\u3099'.repeat(12)}`, hmac)).toEqual(ok({ name: '名無し', trip: expected as Trip }));
    expect(hmac).toHaveBeenLastCalledWith('が'.repeat(12));
  });

  it('has no trip without a secret, and does not call hmac', async () => {
    hmac.mockClear();
    expect(await resolveAuthor('bot', hmac)).toEqual(ok({ name: 'bot', trip: null }));
    expect(hmac).not.toHaveBeenCalled();
  });

  it('rejects an empty name without calling hmac', async () => {
    hmac.mockClear();
    expect(await resolveAuthor('#s', hmac)).toEqual(err(nameRequired));
    expect(hmac).not.toHaveBeenCalled();
  });
});

describe('displayAuthor', () => {
  it.each<{ name: string; trip: string | null; expected: string }>([
    { name: 'bot', trip: null, expected: 'bot' },
    { name: 'bot', trip: 'AbCdEfGhIj', expected: 'bot◆AbCdEfGhIj' },
  ])('$name / $trip → $expected', ({ name, trip, expected }) => {
    expect(displayAuthor({ name, trip: trip as Trip | null })).toBe(expected);
  });
});

describe('redactAuthor (for request logs)', () => {
  it.each<{ raw: string; expected: string }>([
    { raw: 'bot', expected: 'bot' },
    { raw: 'bot#secret', expected: 'bot#***' },
    { raw: 'bot#', expected: 'bot#***' },
    { raw: '#a#b', expected: '#***' },
  ])('$raw → $expected', ({ raw, expected }) => {
    expect(redactAuthor(raw)).toBe(expected);
  });
});
