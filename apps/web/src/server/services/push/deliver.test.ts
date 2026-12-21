import type { Principal } from '@bot-2ch/domain/model';
import { okAsync, ResultAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import type { PushSubscriptionRepository, PushSubscriptionRow } from '../../repositories/ports';
import { toBase64URL } from './base64url';
import { deliverNotification, PUSH_CONCURRENCY } from './deliver';

const NOW = 1_766_200_000_000;

const vapidKeys = async () => {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return { publicKey: toBase64URL(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))), privateKey: jwk.d ?? '', subject: 'mailto:ops@example.com' };
};

const recipient = async (name: string, origin = 'https://fcm.googleapis.com/fcm/send'): Promise<PushSubscriptionRow> => {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  return {
    endpoint: `${origin}/${name}`,
    principal: 'alice' as Principal,
    p256dh: toBase64URL(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
    auth: toBase64URL(crypto.getRandomValues(new Uint8Array(16))),
  };
};

const fakeSubscriptions = () => ({
  markDelivered: vi.fn<PushSubscriptionRepository['markDelivered']>(() => okAsync(undefined)),
  markFailed: vi.fn<PushSubscriptionRepository['markFailed']>(() => okAsync(undefined)),
  drop: vi.fn<PushSubscriptionRepository['drop']>(() => okAsync(undefined)),
});

describe('deliverNotification', () => {
  it('sends one encrypted request per recipient with the Web Push headers', async () => {
    const keys = await vapidKeys();
    const target = await recipient('a');
    const send = vi.fn<(request: Request) => Promise<Response>>(async () => new Response(null, { status: 201 }));
    const subscriptions = fakeSubscriptions();

    const summary = await deliverNotification({ keys, subscriptions, send, now: () => NOW }, { payload: '{"title":"t"}', topic: 'N1', recipients: [target] });

    expect(summary).toEqual({ delivered: 1, gone: 0, failed: 0 });
    const request = send.mock.calls[0]?.[0];
    expect(request?.url).toBe(target.endpoint);
    expect(request?.method).toBe('POST');
    expect(request?.redirect).toBe('manual');
    expect(Object.fromEntries(['TTL', 'Urgency', 'Topic', 'Content-Encoding', 'Content-Type'].map((name) => [name, request?.headers.get(name)]))).toEqual({
      TTL: '86400',
      Urgency: 'normal',
      Topic: 'N1',
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
    });
    expect(request?.headers.get('Authorization')).toMatch(new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${keys.publicKey}$`));
    expect((await request?.arrayBuffer())?.byteLength).toBe(86 + '{"title":"t"}'.length + 1 + 16);
    expect(subscriptions.markDelivered).toHaveBeenCalledWith(target.endpoint, NOW);
  });

  it('drops gone subscriptions and counts failures, a thrown send included', async () => {
    const keys = await vapidKeys();
    const targets = await Promise.all(['gone', 'busy', 'boom', 'ok'].map(async (name) => recipient(name)));
    const statusOf: Record<string, number> = { gone: 410, busy: 429, ok: 201 };
    const send = vi.fn<(request: Request) => Promise<Response>>(async (request) => {
      const name = request.url.split('/').at(-1) ?? '';
      if (name === 'boom') throw new Error('network');
      return new Response(null, { status: statusOf[name] ?? 500 });
    });
    const subscriptions = fakeSubscriptions();

    const summary = await deliverNotification({ keys, subscriptions, send, now: () => NOW }, { payload: '{}', topic: 'N1', recipients: targets });

    expect(summary).toEqual({ delivered: 1, gone: 1, failed: 2 });
    expect(subscriptions.drop).toHaveBeenCalledWith(targets[0]?.endpoint);
    expect(subscriptions.markFailed.mock.calls).toHaveLength(2);
    expect(subscriptions.markFailed.mock.calls).toEqual(
      expect.arrayContaining([
        [targets[1]?.endpoint, 5],
        [targets[2]?.endpoint, 5],
      ]),
    );
  });

  it('counts a subscription with broken keys as failed instead of throwing', async () => {
    const keys = await vapidKeys();
    const broken = { ...(await recipient('x')), p256dh: 'AAAA' };
    const send = vi.fn<(request: Request) => Promise<Response>>(async () => new Response(null, { status: 201 }));
    const subscriptions = fakeSubscriptions();

    expect(await deliverNotification({ keys, subscriptions, send, now: () => NOW }, { payload: '{}', topic: 'N1', recipients: [broken] })).toEqual({ delivered: 0, gone: 0, failed: 1 });
    expect(send).not.toHaveBeenCalled();
  });

  it('finishes only after every subscription row is updated', async () => {
    const keys = await vapidKeys();
    const targets = await Promise.all(['ok', 'gone', 'busy'].map(async (name) => recipient(name)));
    const statusOf: Record<string, number> = { ok: 201, gone: 404, busy: 500 };
    const send = vi.fn<(request: Request) => Promise<Response>>(async (request) => new Response(null, { status: statusOf[request.url.split('/').at(-1) ?? ''] ?? 500 }));
    const settled: string[] = [];
    const later = (name: string) => () =>
      ResultAsync.fromSafePromise<undefined>(
        new Promise((resolve) => {
          setTimeout(() => {
            settled.push(name);
            resolve(undefined);
          }, 5);
        }),
      );
    const subscriptions = {
      markDelivered: vi.fn<PushSubscriptionRepository['markDelivered']>(later('delivered')),
      drop: vi.fn<PushSubscriptionRepository['drop']>(later('dropped')),
      markFailed: vi.fn<PushSubscriptionRepository['markFailed']>(later('failed')),
    };

    await deliverNotification({ keys, subscriptions, send, now: () => NOW }, { payload: '{}', topic: 'N1', recipients: targets });

    expect([...settled].sort()).toEqual(['delivered', 'dropped', 'failed']);
  });

  it('sends nothing to nobody', async () => {
    const keys = await vapidKeys();
    const send = vi.fn<(request: Request) => Promise<Response>>();
    expect(await deliverNotification({ keys, subscriptions: fakeSubscriptions(), send, now: () => NOW }, { payload: '{}', topic: 'N1', recipients: [] })).toEqual({ delivered: 0, gone: 0, failed: 0 });
    expect(send).not.toHaveBeenCalled();
  });

  it(`keeps at most ${PUSH_CONCURRENCY} requests in flight`, async () => {
    const keys = await vapidKeys();
    const targets = await Promise.all(Array.from({ length: 14 }, async (_, index) => recipient(`r${index}`)));
    // Each fake send waits on a promise the test settles by hand, so no timer speed is involved.
    const held: (() => void)[] = [];
    let inFlight = 0;
    let peak = 0;
    const send = vi.fn<(request: Request) => Promise<Response>>(async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise<void>((resolve) => held.push(resolve));
      inFlight -= 1;
      return new Response(null, { status: 201 });
    });
    const subscriptions = fakeSubscriptions();

    const done = deliverNotification({ keys, subscriptions, send, now: () => NOW }, { payload: '{}', topic: 'N1', recipients: targets });

    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(PUSH_CONCURRENCY));
    expect(PUSH_CONCURRENCY).toBe(6);
    expect(inFlight).toBe(6);

    // A batch ends when all of its sends settle: five released leave the 7th waiting on the sixth.
    for (const release of held.splice(0, 5)) release();
    await vi.waitFor(() => expect(subscriptions.markDelivered).toHaveBeenCalledTimes(5));
    expect(send).toHaveBeenCalledTimes(6);
    expect(inFlight).toBe(1);

    // The sixth settles: the second batch (7th to 12th) starts together, again six in flight.
    for (const release of held.splice(0)) release();
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(12));
    expect(inFlight).toBe(6);

    // Release whatever is held until every recipient has been sent to.
    await vi.waitFor(() => {
      for (const release of held.splice(0)) release();
      expect(send).toHaveBeenCalledTimes(14);
      expect(subscriptions.markDelivered).toHaveBeenCalledTimes(14);
    });

    expect(await done).toEqual({ delivered: 14, gone: 0, failed: 0 });
    expect(peak).toBe(6);
  });
});

describe('deliverNotification bookkeeping', () => {
  it('waits for a gone subscription to be dropped', async () => {
    const keys = await vapidKeys();
    const target = await recipient('gone');
    const send = vi.fn<(request: Request) => Promise<Response>>(async () => new Response(null, { status: 410 }));
    let dropped = false;
    const subscriptions = {
      ...fakeSubscriptions(),
      drop: vi.fn<PushSubscriptionRepository['drop']>(() =>
        ResultAsync.fromSafePromise<undefined>(
          new Promise((resolve) => {
            setTimeout(() => {
              dropped = true;
              resolve(undefined);
            }, 10);
          }),
        ),
      ),
    };

    await deliverNotification({ keys, subscriptions, send, now: () => NOW }, { payload: '{}', topic: 'N1', recipients: [target] });

    expect(dropped).toBe(true);
  });

  it.each([
    [201, 'markDelivered'],
    [500, 'markFailed'],
  ] as const)('waits for the %i bookkeeping (%s)', async (status, method) => {
    const keys = await vapidKeys();
    const target = await recipient('x');
    const send = vi.fn<(request: Request) => Promise<Response>>(async () => new Response(null, { status }));
    let done = false;
    const slow = () =>
      ResultAsync.fromSafePromise<undefined>(
        new Promise((resolve) => {
          setTimeout(() => {
            done = true;
            resolve(undefined);
          }, 10);
        }),
      );
    const subscriptions = { ...fakeSubscriptions(), [method]: vi.fn<typeof slow>(slow) };

    await deliverNotification({ keys, subscriptions, send, now: () => NOW }, { payload: '{}', topic: 'N1', recipients: [target] });

    expect(done).toBe(true);
  });
});

const jwtOf = (request: Request | undefined): { readonly token: string; readonly aud: unknown } => {
  const token = /^vapid t=([^,]+),/.exec(request?.headers.get('Authorization') ?? '')?.[1] ?? '';
  const claims: unknown = JSON.parse(atob((token.split('.')[1] ?? '').replaceAll('-', '+').replaceAll('_', '/')));
  return { token, aud: typeof claims === 'object' && claims !== null ? Reflect.get(claims, 'aud') : undefined };
};

describe('deliverNotification signing and redirects', () => {
  it('signs one VAPID token per push service origin for the whole run', async () => {
    const keys = await vapidKeys();
    const targets = await Promise.all([
      recipient('a'),
      recipient('b'),
      recipient('c', 'https://updates.push.services.mozilla.com/wpush/v2'),
      ...Array.from({ length: 6 }, async (_, index) => recipient(`late${index}`)),
    ]);
    const send = vi.fn<(request: Request) => Promise<Response>>(async () => new Response(null, { status: 201 }));

    await deliverNotification({ keys, subscriptions: fakeSubscriptions(), send, now: () => NOW }, { payload: '{}', topic: 'N1', recipients: targets });

    const tokens = new Map(send.mock.calls.map(([request]) => [request.url, jwtOf(request)]));
    const google = targets.filter((target) => target.endpoint.startsWith('https://fcm.googleapis.com/')).map((target) => tokens.get(target.endpoint));
    expect(new Set(google.map((jwt) => jwt?.token)).size).toBe(1);
    expect(google[0]?.aud).toBe('https://fcm.googleapis.com');
    const mozilla = tokens.get(targets[2]?.endpoint ?? '');
    expect(mozilla?.aud).toBe('https://updates.push.services.mozilla.com');
    expect(mozilla?.token).not.toBe(google[0]?.token);
  });

  it.each([301, 302, 307, 308])('counts a %i redirect as a failure instead of following it', async (status) => {
    const keys = await vapidKeys();
    const target = await recipient('moved');
    const send = vi.fn<(request: Request) => Promise<Response>>(async () => new Response(null, { status, headers: { Location: 'https://evil.example/' } }));
    const subscriptions = fakeSubscriptions();

    expect(await deliverNotification({ keys, subscriptions, send, now: () => NOW }, { payload: '{}', topic: 'N1', recipients: [target] })).toEqual({ delivered: 0, gone: 0, failed: 1 });
    expect(send).toHaveBeenCalledOnce();
    expect(subscriptions.markFailed).toHaveBeenCalledWith(target.endpoint, 5);
  });

  it('counts only the row with an unparseable endpoint as failed, and still delivers to the rest', async () => {
    const keys = await vapidKeys();
    const good = await recipient('ok');
    const bad = { ...(await recipient('bad')), endpoint: 'not a url' };
    const send = vi.fn<(request: Request) => Promise<Response>>(async () => new Response(null, { status: 201 }));
    const subscriptions = fakeSubscriptions();

    expect(await deliverNotification({ keys, subscriptions, send, now: () => NOW }, { payload: '{}', topic: 'N1', recipients: [bad, good] })).toEqual({ delivered: 1, gone: 0, failed: 1 });
    expect(send).toHaveBeenCalledOnce();
    expect(subscriptions.markFailed).toHaveBeenCalledWith('not a url', 5);
  });

  it('counts every recipient of a push service as failed when its token cannot be signed', async () => {
    const keys = { ...(await vapidKeys()), privateKey: 'AAAA' };
    const target = await recipient('a');
    const send = vi.fn<(request: Request) => Promise<Response>>(async () => new Response(null, { status: 201 }));

    expect(await deliverNotification({ keys, subscriptions: fakeSubscriptions(), send, now: () => NOW }, { payload: '{}', topic: 'N1', recipients: [target] })).toEqual({
      delivered: 0,
      gone: 0,
      failed: 1,
    });
    expect(send).not.toHaveBeenCalled();
  });
});
