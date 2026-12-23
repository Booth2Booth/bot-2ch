import { sendableCloseCode } from '@bot-2ch/domain/room';
import { describe, expect, it } from 'vitest';
import { BOARD_BATCH_MS } from './board-batch';
import { deadlineOf, EXPIRED_CLOSE_CODE, EXPIRED_CLOSE_REASON, fx, restoreLeases, transition } from './socket-lease';
import type { Lease, LeaseEffect, LeaseEvent, LeaseState } from './socket-lease';

const NOW = 1_800_000_000_000;
const lease = (socket: string, deadline: number): Lease<string> => ({ socket, deadline });
const past = lease('past', NOW - 1);
const due = lease('due', NOW);
const soon = lease('soon', NOW + 1);
const later = lease('later', NOW + 60_000);
const idle = (...leases: readonly Lease<string>[]): LeaseState<string> => restoreLeases(leases);
const signal: LeaseEvent = { kind: 'signal', data: 'hello', now: NOW };
const settle = (alarm: number | null = null, batch: 'empty' | 'pending' = 'empty'): LeaseEvent => ({ kind: 'settle', now: NOW, alarm, batch });
const keep = { kind: 'keep' } as const;
const at = (ms: number) => ({ kind: 'set', at: ms }) as const;

describe('transition', () => {
  it.each<{ name: string; state: LeaseState<string>; event: LeaseEvent; expected: LeaseState<string> }>([
    {
      name: 'signal: a socket at or past its deadline is left out and closed',
      state: idle(past, due, soon, later),
      event: signal,
      expected: { kind: 'sending', data: 'hello', expired: ['past', 'due'], live: ['soon', 'later'] },
    },
    {
      name: 'settle: expired sockets go, the alarm covers the first deadline left',
      state: idle(later, due, soon),
      event: settle(),
      expected: { kind: 'settling', expired: ['due'], alarm: at(NOW + 1) },
    },
    { name: 'settle: nothing left to wake for', state: idle(past), event: settle(), expected: { kind: 'settling', expired: ['past'], alarm: keep } },
    { name: 'settle: an earlier alarm is kept', state: idle(later), event: settle(NOW + 500), expected: { kind: 'settling', expired: [], alarm: keep } },
    { name: 'settle: an alarm at that very time is kept', state: idle(later), event: settle(NOW + 60_000), expected: { kind: 'settling', expired: [], alarm: keep } },
    { name: 'settle: a later alarm moves earlier', state: idle(later), event: settle(NOW + 60_001), expected: { kind: 'settling', expired: [], alarm: at(NOW + 60_000) } },
    { name: 'settle: an overdue alarm is kept (the runtime still runs it)', state: idle(later), event: settle(NOW - 5), expected: { kind: 'settling', expired: [], alarm: keep } },
    { name: 'settle: a pending batch without an alarm gets one', state: idle(later), event: settle(null, 'pending'), expected: { kind: 'settling', expired: [], alarm: at(NOW + BOARD_BATCH_MS) } },
    { name: 'settle: a deadline before the batch wins', state: idle(soon), event: settle(null, 'pending'), expected: { kind: 'settling', expired: [], alarm: at(NOW + 1) } },
  ])('$name', ({ state, event, expected }) => {
    expect(transition(state, event)).toEqual(expected);
  });

  const handled: readonly LeaseState<string>[] = [
    { kind: 'sending', data: 'x', expired: [], live: ['a'] },
    { kind: 'settling', expired: ['a'], alarm: keep },
  ];
  it.each(handled.flatMap((state) => [signal, settle()].map((event) => ({ state, event }))))('$state.kind has handled its event: $event.kind changes nothing', ({ state, event }) => {
    expect(transition(state, event)).toBe(state);
  });
});

describe('fx', () => {
  const close = (socket: string): LeaseEffect<string> => ({ kind: 'closeSocket', socket, code: 4001, reason: 'session expired' });

  it.each<{ name: string; state: LeaseState<string>; expected: readonly LeaseEffect<string>[] }>([
    { name: 'idle does nothing', state: idle(later), expected: [] },
    {
      name: 'sending closes the expired sockets before it sends to the live ones',
      state: { kind: 'sending', data: 'hello', expired: ['a', 'b'], live: ['c', 'd'] },
      expected: [close('a'), close('b'), { kind: 'send', socket: 'c', data: 'hello' }, { kind: 'send', socket: 'd', data: 'hello' }],
    },
    { name: 'settling closes, then sets the alarm', state: { kind: 'settling', expired: ['a'], alarm: at(NOW) }, expected: [close('a'), { kind: 'setAlarm', at: NOW }] },
    { name: 'settling leaves a good alarm alone', state: { kind: 'settling', expired: ['a'], alarm: keep }, expected: [close('a')] },
  ])('$name', ({ state, expected }) => {
    expect(fx(state)).toEqual(expected);
  });

  it('closes with an application code that close() accepts, not a policy violation', () => {
    expect({ code: EXPIRED_CLOSE_CODE, reason: EXPIRED_CLOSE_REASON, sendable: sendableCloseCode(EXPIRED_CLOSE_CODE) }).toEqual({ code: 4001, reason: 'session expired', sendable: 4001 });
  });
});

describe('deadlineOf: the deadline stored with a socket', () => {
  it.each<{ name: string; attachment: unknown; expected: number }>([
    { name: 'a stored deadline', attachment: { deadline: NOW }, expected: NOW },
    { name: 'none (accepted before deadlines existed): expired', attachment: null, expected: 0 },
    { name: 'another shape: expired', attachment: { deadline: 'soon' }, expected: 0 },
    { name: 'not a number: expired', attachment: { deadline: Number.NaN }, expected: 0 },
  ])('$name', ({ attachment, expected }) => {
    expect(deadlineOf(attachment)).toBe(expected);
  });
});
