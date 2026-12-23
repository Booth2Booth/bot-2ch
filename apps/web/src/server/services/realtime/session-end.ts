// When the Access session behind a socket ends, and how long the room therefore keeps the socket (design spec §2.3;
// specs/room.qnt module socketLease). The service writes it to an internal header it always overwrites.

/** When the caller's Access session ends; `unbounded` is development, which has no Access. */
export type SessionEnd = { readonly kind: 'at'; readonly ms: number } | { readonly kind: 'unbounded' };

export type Admitted = { readonly kind: 'refused' } | { readonly kind: 'until'; readonly deadline: number };

/** Even with a longer session a socket ends after this, so the client passes Access again. */
export const MAX_SOCKET_AGE_MS = 60 * 60 * 1000;
export const SESSION_END_HEADER = 'x-bot2ch-session-end';

const UNBOUNDED = 'unbounded';
const EPOCH_MS = /^\d{1,16}$/;

const headerValue = (end: SessionEnd | undefined): string => {
  if (end === undefined) return 'unknown';
  switch (end.kind) {
    case 'at':
      return String(end.ms);
    case 'unbounded':
      return UNBOUNDED;
    default: {
      const _exhaustive: never = end;
      return _exhaustive;
    }
  }
};

/** The request for the room, carrying the session end in place of any the client sent. */
export const withSessionEnd = (request: Request, end: SessionEnd | undefined): Request => {
  const headers = new Headers(request.headers);
  headers.set(SESSION_END_HEADER, headerValue(end));
  return new Request(request, { headers });
};

/** min(session end, accept time + MAX_SOCKET_AGE_MS). A header that is missing, unreadable or over is refused. */
export const admitUntil = (header: string | null, now: number): Admitted => {
  const longest = now + MAX_SOCKET_AGE_MS;
  if (header === UNBOUNDED) return { kind: 'until', deadline: longest };
  if (header === null || !EPOCH_MS.test(header)) return { kind: 'refused' };
  const end = Number(header);
  return end > now ? { kind: 'until', deadline: Math.min(end, longest) } : { kind: 'refused' };
};
