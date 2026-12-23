import { z } from 'zod';
import { BOARD_BATCH_MS } from './board-batch';

// How long the room's sockets live, and the one alarm their deadlines share with the board batch (design spec §2.3;
// specs/room.qnt module socketLease). The DO hibernates: each event rebuilds the leases from the open sockets'
// attachments, runs one transition and runs fx once.

/** Told to a client whose socket reached its deadline; the client reconnects as after any drop. */
export const EXPIRED_CLOSE_CODE = 4001;
export const EXPIRED_CLOSE_REASON = 'session expired';

/** S is the socket handle (WebSocket in the DO). */
export type Lease<S> = { readonly socket: S; readonly deadline: number };

/** `keep`: the alarm already set is early enough, or there is nothing to wake for. */
export type Wake = { readonly kind: 'keep' } | { readonly kind: 'set'; readonly at: number };

export type LeaseState<S> =
  | { readonly kind: 'idle'; readonly leases: readonly Lease<S>[] }
  | { readonly kind: 'sending'; readonly data: string; readonly expired: readonly S[]; readonly live: readonly S[] }
  | { readonly kind: 'settling'; readonly expired: readonly S[]; readonly alarm: Wake };

export type LeaseEvent =
  | { readonly kind: 'signal'; readonly data: string; readonly now: number }
  /** A socket joined or the alarm ran: `alarm` is the time set now (null inside alarm(), which consumed it). */
  | { readonly kind: 'settle'; readonly now: number; readonly alarm: number | null; readonly batch: 'empty' | 'pending' };

export type LeaseEffect<S> =
  | { readonly kind: 'closeSocket'; readonly socket: S; readonly code: number; readonly reason: string }
  | { readonly kind: 'send'; readonly socket: S; readonly data: string }
  | { readonly kind: 'setAlarm'; readonly at: number };

const attachmentSchema = z.object({ deadline: z.number() });

/** What the room stores with a socket (serializeAttachment), so that it survives hibernation. */
export type SocketAttachment = z.infer<typeof attachmentSchema>;

/** A socket without a readable deadline (accepted before deadlines existed) counts as expired. */
export const deadlineOf = (attachment: unknown): number => {
  const parsed = attachmentSchema.safeParse(attachment);
  return parsed.success ? parsed.data.deadline : 0;
};

export const restoreLeases = <S>(leases: readonly Lease<S>[]): LeaseState<S> => ({ kind: 'idle', leases });

const socketOf = <S>(lease: Lease<S>): S => lease.socket;
const expiredAt = <S>(leases: readonly Lease<S>[], now: number): readonly S[] => leases.filter((lease) => lease.deadline <= now).map(socketOf);
const liveAt = <S>(leases: readonly Lease<S>[], now: number): readonly Lease<S>[] => leases.filter((lease) => lease.deadline > now);

/** One alarm serves every deadline, so it only ever moves earlier. */
const moveEarlier = (alarm: number | null, wanted: number): Wake => (wanted < (alarm ?? Number.POSITIVE_INFINITY) ? { kind: 'set', at: wanted } : { kind: 'keep' });

const onIdle = <S>(leases: readonly Lease<S>[], event: LeaseEvent): LeaseState<S> => {
  const expired = expiredAt(leases, event.now);
  const live = liveAt(leases, event.now);
  switch (event.kind) {
    case 'signal':
      return { kind: 'sending', data: event.data, expired, live: live.map(socketOf) };
    case 'settle': {
      const batchDue = event.batch === 'pending' ? [event.now + BOARD_BATCH_MS] : [];
      return { kind: 'settling', expired, alarm: moveEarlier(event.alarm, Math.min(...live.map((lease) => lease.deadline), ...batchDue)) };
    }
    default: {
      const _exhaustive: never = event;
      return _exhaustive;
    }
  }
};

/** A rebuilt state handles one event; every later event is a no-op. */
export const transition = <S>(state: LeaseState<S>, event: LeaseEvent): LeaseState<S> => {
  switch (state.kind) {
    case 'idle':
      return onIdle(state.leases, event);
    case 'sending':
    case 'settling':
      return state;
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

const close = <S>(socket: S): LeaseEffect<S> => ({ kind: 'closeSocket', socket, code: EXPIRED_CLOSE_CODE, reason: EXPIRED_CLOSE_REASON });

export const fx = <S>(state: LeaseState<S>): readonly LeaseEffect<S>[] => {
  switch (state.kind) {
    case 'idle':
      return [];
    case 'sending':
      return [...state.expired.map(close), ...state.live.map((socket): LeaseEffect<S> => ({ kind: 'send', socket, data: state.data }))];
    case 'settling':
      return [...state.expired.map(close), ...(state.alarm.kind === 'set' ? [{ kind: 'setAlarm', at: state.alarm.at } as const] : [])];
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};
