import { describe, expect, it } from 'vitest';
import { toBase64URL } from './base64url';
import { isP256Point } from './point';

const generated = async (): Promise<string> => {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  return toBase64URL(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
};

describe('isP256Point', () => {
  it('accepts a browser public key', async () => {
    expect(await isP256Point(await generated())).toBe(true);
  });

  it.each([
    ['a point off the curve', toBase64URL(new Uint8Array([4, ...Array.from({ length: 64 }, () => 7)]))],
    ['a compressed-looking prefix', toBase64URL(new Uint8Array([5, ...Array.from({ length: 64 }, () => 7)]))],
    ['not base64url at all', '***'],
    ['nothing', ''],
  ])('refuses %s', async (_name, p256dh) => {
    expect(await isP256Point(p256dh)).toBe(false);
  });
});
