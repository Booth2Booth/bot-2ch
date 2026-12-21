import { describe, expect, it, vi } from 'vitest';

import { createHash, randomBytes } from 'node:crypto';

import { base64url, fieldOf, isRecord, parseURL, randomToken, sha16, timeoutSignal, toIOError } from './values.ts';

describe('isRecord', () => {
  it.each<[unknown, boolean]>([
    [{}, true],
    [{ a: 1 }, true],
    [[], false],
    [null, false],
    ['x', false],
    [undefined, false],
  ])('%o → %s', (value, expected) => {
    expect(isRecord(value)).toBe(expected);
  });
});

describe('fieldOf', () => {
  it('reads a field of an object or an array and nothing of anything else', () => {
    expect(fieldOf({ a: 1 }, 'a')).toBe(1);
    expect(fieldOf([5], '0')).toBe(5);
    expect(fieldOf({ a: 1 }, 'b')).toBeUndefined();
    expect(fieldOf('abc', 'length')).toBeUndefined();
    expect(fieldOf(null, 'a')).toBeUndefined();
    expect(fieldOf(undefined, 'a')).toBeUndefined();
  });
});

describe('toIOError', () => {
  it('keeps a string code and nothing else', () => {
    expect(toIOError(Object.assign(new Error('x'), { code: 'ENOENT' }))).toEqual({ kind: 'io', code: 'ENOENT' });
    expect(toIOError({ code: 5 })).toEqual({ kind: 'io', code: null });
    expect(toIOError('boom')).toEqual({ kind: 'io', code: null });
  });
});

describe('sha16', () => {
  it('is the first 16 hex digits of sha256', () => {
    // printf 'o/r' | shasum -a 256
    expect(sha16('o/r')).toBe('964584196b5c2751');
  });
});

describe('base64url', () => {
  it.each([
    [[], ''],
    [[0xfb], '-w'],
    [[0xff, 0xfe], '__4'],
    [[0, 1, 2], 'AAEC'],
  ])('%j → %s', (bytes, text) => {
    expect(base64url(new Uint8Array(bytes))).toBe(text);
  });

  it('matches node:crypto for random bytes', () => {
    const bytes = randomBytes(97);
    expect(base64url(new Uint8Array(bytes))).toBe(bytes.toString('base64url'));
  });

  // The PKCE challenge: base64url of the verifier's sha256.
  it('writes a sha256 digest as node:crypto does', () => {
    expect(base64url(new Uint8Array(createHash('sha256').update('v').digest()))).toBe(createHash('sha256').update('v').digest('base64url'));
  });
});

describe('randomToken', () => {
  it('is base64url of that many random bytes, different each time', () => {
    const tokens = [randomToken(24), randomToken(24)];
    expect(tokens.map((token) => token.length)).toEqual([32, 32]);
    expect(tokens.every((token) => /^[A-Za-z0-9_-]+$/.test(token))).toBe(true);
    expect(tokens[0]).not.toBe(tokens[1]);
    expect(randomToken(32)).toHaveLength(43);
  });
});

// A mod's types have no URL.parse, so the helper must not lean on it.
describe('parseURL', () => {
  it('reads a URL, and gives null for text that is none, without URL.parse', () => {
    const parse = Reflect.get(URL, 'parse');
    Reflect.deleteProperty(URL, 'parse');
    try {
      expect(parseURL('https://portal.example.com/mcp')?.href).toBe('https://portal.example.com/mcp');
      expect(parseURL('not a url')).toBeNull();
      expect(parseURL('')).toBeNull();
    } finally {
      Reflect.set(URL, 'parse', parse);
    }
  });
});

// The mod's test kit has no AbortSignal.timeout: the deadline must hold without it.
describe('timeoutSignal', () => {
  it('aborts with a TimeoutError once the time is up, with or without AbortSignal.timeout', async () => {
    const native = Reflect.get(AbortSignal, 'timeout');
    const reasons: unknown[] = [];
    for (const timeout of [native, undefined]) {
      Reflect.set(AbortSignal, 'timeout', timeout);
      try {
        const signal = timeoutSignal(5);
        const early = signal.aborted;
        await new Promise((resolve) => setTimeout(resolve, 30));
        reasons.push([early, signal.aborted, Reflect.get(Object(signal.reason), 'name')]);
      } finally {
        Reflect.set(AbortSignal, 'timeout', native);
      }
    }
    expect(reasons).toEqual([
      [false, true, 'TimeoutError'],
      [false, true, 'TimeoutError'],
    ]);
  });

  it('keeps the native TimeoutError where the runtime has AbortSignal.timeout', async () => {
    const signal = timeoutSignal(5);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(signal.reason).toBeInstanceOf(DOMException);
  });

  it('says the operation timed out when it falls back to a timer', async () => {
    const native = Reflect.get(AbortSignal, 'timeout');
    Reflect.set(AbortSignal, 'timeout', undefined);
    try {
      const signal = timeoutSignal(5);
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(Reflect.get(Object(signal.reason), 'message')).toBe('The operation timed out.');
    } finally {
      Reflect.set(AbortSignal, 'timeout', native);
    }
  });

  it('gives a signal that never aborts where there is neither AbortSignal.timeout nor a timer', () => {
    const native = Reflect.get(AbortSignal, 'timeout');
    Reflect.set(AbortSignal, 'timeout', undefined);
    vi.stubGlobal('setTimeout', undefined);
    try {
      expect(timeoutSignal(5).aborted).toBe(false);
    } finally {
      vi.unstubAllGlobals();
      Reflect.set(AbortSignal, 'timeout', native);
    }
  });
});
