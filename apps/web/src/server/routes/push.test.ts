import { PushEndpointTakenError, PushSubscriptionLimitError, PushUnavailableError, StorageUnavailableError } from '@bot-2ch/domain/errors';
import { err, errAsync, ok, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import { requestApp } from '../app.fixture';
import { CSRF_HEADER } from '../csrf-header';
import type { PushService } from '../services/types';

const ORIGIN = 'http://localhost';
const headers = { origin: ORIGIN, [CSRF_HEADER]: '1', 'content-type': 'application/json' };
const b64 = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
const subscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
  expirationTime: null,
  keys: { p256dh: b64(new Uint8Array([4, ...Array.from({ length: 64 }, () => 1)])), auth: b64(new Uint8Array(16)) },
};
const send = (method: string, body: unknown, requestHeaders: Record<string, string> = headers): RequestInit => ({ method, headers: requestHeaders, body: JSON.stringify(body) });

describe('GET /api/web-push/key', () => {
  it('returns the VAPID public key, not cached', async () => {
    const res = await requestApp('/api/web-push/key', { webPush: { publicKey: () => ok('PUB') } });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ publicKey: 'PUB' });
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });

  it('is 503 PUSH_UNAVAILABLE without the secrets', async () => {
    const res = await requestApp('/api/web-push/key', { webPush: { publicKey: () => err(new PushUnavailableError()) } });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'PUSH_UNAVAILABLE' });
  });
});

describe('POST /api/web-push/subscriptions', () => {
  it('stores the browser subscription for the verified principal', async () => {
    const subscribe = vi.fn<PushService['subscribe']>(() => okAsync(undefined));
    const res = await requestApp('/api/web-push/subscriptions', { webPush: { subscribe } }, send('POST', subscription));
    expect(res.status).toBe(204);
    expect(subscribe).toHaveBeenCalledWith('dev@localhost', { endpoint: subscription.endpoint, keys: subscription.keys });
  });

  it('refuses an endpoint outside the known push services', async () => {
    const subscribe = vi.fn<PushService['subscribe']>(() => okAsync(undefined));
    const res = await requestApp('/api/web-push/subscriptions', { webPush: { subscribe } }, send('POST', { ...subscription, endpoint: 'https://169.254.169.254/latest' }));
    expect(res.status).toBe(400);
    expect(subscribe).not.toHaveBeenCalled();
  });

  it('is 409 when another account owns the endpoint', async () => {
    const res = await requestApp('/api/web-push/subscriptions', { webPush: { subscribe: () => errAsync(new PushEndpointTakenError()) } }, send('POST', subscription));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'PUSH_ENDPOINT_TAKEN' });
  });

  it('is 409 when the account already holds the most browsers it may', async () => {
    const res = await requestApp('/api/web-push/subscriptions', { webPush: { subscribe: () => errAsync(new PushSubscriptionLimitError(10)) } }, send('POST', subscription));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'PUSH_SUBSCRIPTION_LIMIT' });
  });

  it('refuses a cross-site request before the service', async () => {
    const subscribe = vi.fn<PushService['subscribe']>(() => okAsync(undefined));
    const res = await requestApp('/api/web-push/subscriptions', { webPush: { subscribe } }, send('POST', subscription, { ...headers, origin: 'https://evil.example' }));
    expect(res.status).toBe(403);
    expect(subscribe).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/web-push/subscriptions', () => {
  it('removes the principal’s subscription for that endpoint', async () => {
    const unsubscribe = vi.fn<PushService['unsubscribe']>(() => okAsync(undefined));
    const res = await requestApp('/api/web-push/subscriptions', { webPush: { unsubscribe } }, send('DELETE', { endpoint: subscription.endpoint }));
    expect(res.status).toBe(204);
    expect(unsubscribe).toHaveBeenCalledWith('dev@localhost', subscription.endpoint);
  });

  it('maps a storage failure', async () => {
    const res = await requestApp('/api/web-push/subscriptions', { webPush: { unsubscribe: () => errAsync(new StorageUnavailableError()) } }, send('DELETE', { endpoint: subscription.endpoint }));
    expect(res.status).toBe(503);
  });

  it('needs an endpoint', async () => {
    expect((await requestApp('/api/web-push/subscriptions', {}, send('DELETE', {}))).status).toBe(400);
  });
});
