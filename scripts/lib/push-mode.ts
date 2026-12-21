// Whether the smoke's target has the VAPID secrets, read from GET /api/web-push/key. The local smoke build has none;
// the reference deployment has them, and the smoke must not send a real push there.

export type PushMode = { readonly kind: 'unavailable' } | { readonly kind: 'configured' } | { readonly kind: 'unexpected' };

// An uncompressed P-256 point (0x04 + 64 bytes) is 87 characters of unpadded base64url, starting with B.
const VAPID_PUBLIC_KEY = /^B[A-Za-z0-9_-]{86}$/;

const field = (body: unknown, name: string): unknown => (body instanceof Object ? (body as Record<string, unknown>)[name] : undefined);

const parseBody = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

export const readPushMode = (status: number, text: string): PushMode => {
  const body = parseBody(text);
  if (status === 503 && field(body, 'error') === 'PUSH_UNAVAILABLE') return { kind: 'unavailable' };
  const key = field(body, 'publicKey');
  if (status === 200 && typeof key === 'string' && VAPID_PUBLIC_KEY.test(key)) return { kind: 'configured' };
  return { kind: 'unexpected' };
};
