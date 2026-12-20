import { describe, expect, it } from 'vitest';
import { pushSubscriptionSchema } from './subscription';

const b64 = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
const p256dh = b64(new Uint8Array([4, ...Array.from({ length: 64 }, () => 7)]));
const auth = b64(new Uint8Array(16).fill(9));
const endpoint = 'https://fcm.googleapis.com/fcm/send/abc';

describe('pushSubscriptionSchema', () => {
  it('accepts PushSubscription.toJSON()', () => {
    expect(pushSubscriptionSchema.parse({ endpoint, expirationTime: null, keys: { p256dh, auth } })).toEqual({ endpoint, keys: { p256dh, auth } });
  });

  it.each([
    ['an endpoint outside the allowlist', { endpoint: 'https://evil.test/x', keys: { p256dh, auth } }, 'endpoint'],
    ['a p256dh of 64 bytes', { endpoint, keys: { p256dh: b64(new Uint8Array(64).fill(4)), auth } }, 'keys.p256dh'],
    ['a p256dh not starting with 0x04', { endpoint, keys: { p256dh: b64(new Uint8Array(65).fill(3)), auth } }, 'keys.p256dh'],
    ['a p256dh starting with 0x05 (same first base64url character as 0x04)', { endpoint, keys: { p256dh: b64(new Uint8Array([5, ...Array.from({ length: 64 }, () => 7)])), auth } }, 'keys.p256dh'],
    ['a p256dh starting with 0x07', { endpoint, keys: { p256dh: b64(new Uint8Array([7, ...Array.from({ length: 64 }, () => 7)])), auth } }, 'keys.p256dh'],
    ['a p256dh of 66 bytes', { endpoint, keys: { p256dh: b64(new Uint8Array([4, ...Array.from({ length: 65 }, () => 7)])), auth } }, 'keys.p256dh'],
    ['an auth of 15 bytes', { endpoint, keys: { p256dh, auth: b64(new Uint8Array(15)) } }, 'keys.auth'],
    ['padding in base64url', { endpoint, keys: { p256dh, auth: `${auth}==` } }, 'keys.auth'],
    ['a bad character first', { endpoint, keys: { p256dh, auth: `+${auth.slice(1)}` } }, 'keys.auth'],
    ['a bad character last', { endpoint, keys: { p256dh, auth: `${auth.slice(0, -1)}/` } }, 'keys.auth'],
    ['an endpoint over 1024 characters', { endpoint: `${endpoint}/${'a'.repeat(1024)}`, keys: { p256dh, auth } }, 'endpoint'],
  ])('refuses %s', (_name, input, path) => {
    const result = pushSubscriptionSchema.safeParse(input);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toContain(path);
  });
});

describe('pushSubscriptionSchema messages', () => {
  it('names what is wrong', () => {
    const messages = pushSubscriptionSchema.safeParse({ endpoint: 'http://x', keys: { p256dh: '+', auth: 'a=' } }).error?.issues.map((issue) => issue.message);
    expect(messages).toEqual(
      expect.arrayContaining(['must be an https URL of a known push service', 'must be unpadded base64url', 'must encode 65 bytes', 'must be an uncompressed P-256 point', 'must encode 16 bytes']),
    );
  });
});
