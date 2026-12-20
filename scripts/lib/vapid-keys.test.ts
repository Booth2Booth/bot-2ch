import { describe, expect, it } from 'vitest';
import { generateVAPIDKeys } from './vapid-keys';

const fromBase64URL = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));

describe('generateVAPIDKeys', () => {
  it('returns an uncompressed P-256 public key and the raw private scalar, both base64url', async () => {
    const keys = await generateVAPIDKeys();
    expect(Object.keys(keys).sort()).toEqual(['privateKey', 'publicKey']);
    expect(keys.publicKey).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(keys.privateKey).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(fromBase64URL(keys.publicKey)).toHaveLength(65);
    expect(fromBase64URL(keys.publicKey)[0]).toBe(4);
    expect(fromBase64URL(keys.privateKey)).toHaveLength(32);
  });

  it('is a pair: a signature made with the private key verifies with the public key', async () => {
    const keys = await generateVAPIDKeys();
    const raw = fromBase64URL(keys.publicKey);
    const toB64 = (bytes: Uint8Array): string =>
      btoa(String.fromCharCode(...bytes))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replaceAll('=', '');
    const jwk = { kty: 'EC', crv: 'P-256', x: toB64(raw.slice(1, 33)), y: toB64(raw.slice(33, 65)) };
    const signer = await crypto.subtle.importKey('jwk', { ...jwk, d: keys.privateKey }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const verifier = await crypto.subtle.importKey('raw', raw, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const data = new TextEncoder().encode('bot-2ch');
    const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signer, data);
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verifier, signature, data)).toBe(true);
  });

  it('draws a new pair each time', async () => {
    expect((await generateVAPIDKeys()).privateKey).not.toBe((await generateVAPIDKeys()).privateKey);
  });
});
