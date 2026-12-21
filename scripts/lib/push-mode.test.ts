import { describe, expect, it } from 'vitest';
import { generateVAPIDKeys } from './vapid-keys';
import { readPushMode } from './push-mode';

describe('readPushMode', () => {
  it('reads 503 PUSH_UNAVAILABLE as a server without VAPID secrets (the local smoke)', () => {
    expect(readPushMode(503, JSON.stringify({ error: 'PUSH_UNAVAILABLE' }))).toEqual({ kind: 'unavailable' });
  });

  it('reads 200 with a P-256 public key as a server with VAPID secrets (production)', async () => {
    const { publicKey } = await generateVAPIDKeys();
    expect(readPushMode(200, JSON.stringify({ publicKey }))).toEqual({ kind: 'configured' });
  });

  it.each([
    ['503 with another error', 503, { error: 'STORAGE_UNAVAILABLE' }],
    ['503 with a body that is not JSON', 503, 'Service Unavailable'],
    ['503 with JSON null', 503, 'null'],
    ['200 that says PUSH_UNAVAILABLE', 200, { error: 'PUSH_UNAVAILABLE' }],
    ['200 without a key', 200, {}],
    ['200 with the key inside an array', 200, { publicKey: [`B${'A'.repeat(86)}`] }],
    ['200 with junk before a key', 200, { publicKey: `xB${'A'.repeat(86)}` }],
    ['200 with an empty key', 200, { publicKey: '' }],
    ['200 with a key that is not base64url', 200, { publicKey: `B${'+'.repeat(86)}` }],
    ['200 with a key one character short', 200, { publicKey: `B${'A'.repeat(85)}` }],
    ['200 with a key one character long', 200, { publicKey: `B${'A'.repeat(87)}` }],
    ['200 with a key that is not an uncompressed point', 200, { publicKey: `A${'A'.repeat(86)}` }],
    ['another status', 500, { publicKey: `B${'A'.repeat(86)}` }],
  ])('reads %s as unexpected', (_, status, body) => {
    expect(readPushMode(status, typeof body === 'string' ? body : JSON.stringify(body))).toEqual({ kind: 'unexpected' });
  });
});
