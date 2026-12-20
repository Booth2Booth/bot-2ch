import { describe, expect, it } from 'vitest';
import { fromBase64URL, toBase64URL } from './base64url';
import { vapidAuthorization } from './vapid';

const decodeJSON = (part: string): unknown => JSON.parse(new TextDecoder().decode(fromBase64URL(part)));

const newKeys = async () => {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const publicKey = toBase64URL(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return { publicKey, privateKey: jwk.d ?? '', verifyKey: pair.publicKey };
};

describe('vapidAuthorization (RFC 8292)', () => {
  it('signs a JWT for the endpoint origin that the public key verifies', async () => {
    const keys = await newKeys();
    const now = 1_766_200_000_000;
    const header = await vapidAuthorization({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc', subject: 'mailto:ops@example.com', publicKey: keys.publicKey, privateKey: keys.privateKey, now });
    const match = /^vapid t=([^,]+), k=(.+)$/.exec(header);
    expect(match?.[2]).toBe(keys.publicKey);
    const [head = '', payload = '', signature = ''] = (match?.[1] ?? '').split('.');
    expect(decodeJSON(head)).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(decodeJSON(payload)).toEqual({ aud: 'https://fcm.googleapis.com', exp: Math.floor(now / 1000) + 12 * 3600, sub: 'mailto:ops@example.com' });
    const verified = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, keys.verifyKey, fromBase64URL(signature), new TextEncoder().encode(`${head}.${payload}`));
    expect(verified).toBe(true);
  });
});
