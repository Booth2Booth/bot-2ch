import type { BoardSlug, ThreadID } from '@bot-2ch/domain/model';
import { describe, expect, it } from 'vitest';
import { THREAD_ID } from '../../../server/domain.fixture';
import { type MoveEvent, type MoveFailure, type MoveInput, type MoveState, canSubmit, fx, initialMove, transition } from './machine';

const threadID: ThreadID = THREAD_ID;
const from = 'news' as BoardSlug;
const to = 'tech' as BoardSlug;
const other = 'food' as BoardSlug;
const target = { threadID, from };
const ready = { to, reason: ' wrong board ' };
const move = { threadID, from, to, reason: 'wrong board' };

const editing = (input: MoveInput = ready): MoveState => ({ kind: 'editing', target, input });
const submitting = (request: 'requested' | 'sent'): MoveState => ({ kind: 'submitting', move, request });
const failed = (failure: MoveFailure, input: MoveInput = ready, reread: 'requested' | 'none' = 'none'): MoveState => ({ kind: 'failed', target, input, failure, reread });
const done: MoveState = { kind: 'done', move };
const waiting: MoveState = { kind: 'detached', answer: { kind: 'waiting', move } };
const movedLate: MoveState = { kind: 'detached', answer: { kind: 'moved', move } };
const settled: MoveState = { kind: 'detached', answer: { kind: 'settled' } };

const noDestination = { to: undefined, reason: 'wrong board' };
const sameBoard = { to: from, reason: 'wrong board' };
const noReason = { to, reason: '  ' };
const longReason = { to, reason: 'a'.repeat(501) };

const STATES = {
  idle: initialMove,
  editing: editing(),
  noDestination: editing(noDestination),
  sameBoard: editing(sameBoard),
  noReason: editing(noReason),
  longReason: editing(longReason),
  failed: failed('unavailable'),
  failedUnready: failed('boardGone', noDestination),
  rereading: failed('boardGone', ready, 'requested'),
  requested: submitting('requested'),
  sent: submitting('sent'),
  done,
  waiting,
  movedLate,
  settled,
} satisfies Record<string, MoveState>;

const EVENTS = {
  open: { kind: 'open', target: { threadID, from: other } },
  cancel: { kind: 'cancel' },
  submit: { kind: 'submit' },
  succeeded: { kind: 'succeeded' },
  issued: { kind: 'issued' },
  detached: { kind: 'detached' },
  destination: { kind: 'destinationChanged', to: other },
  reason: { kind: 'reasonChanged', value: 'moved on' },
  alreadyThere: { kind: 'rejected', failure: 'alreadyThere' },
  forbidden: { kind: 'rejected', failure: 'forbidden' },
  invalid: { kind: 'rejected', failure: 'invalid' },
  threadGone: { kind: 'rejected', failure: 'threadGone' },
  boardGone: { kind: 'rejected', failure: 'boardGone' },
  moved: { kind: 'rejected', failure: 'moved' },
  unavailable: { kind: 'rejected', failure: 'unavailable' },
} satisfies Record<string, MoveEvent>;

type StateName = keyof typeof STATES;
type EventName = keyof typeof EVENTS;

const FAILURES = ['forbidden', 'invalid', 'threadGone', 'boardGone', 'moved', 'unavailable'] as const;

/** A board that is gone is still in the list the admin chose from: it is read again. */
const answered = (failure: MoveFailure): MoveState => failed(failure, { to, reason: move.reason }, failure === 'boardGone' ? 'requested' : 'none');

/** editing and failed take the same input events. */
const inputs = (input: { to: BoardSlug | undefined; reason: string }): Partial<Record<EventName, MoveState>> => ({
  cancel: initialMove,
  detached: settled,
  destination: editing({ to: other, reason: input.reason }),
  reason: editing({ to: input.to as BoardSlug, reason: 'moved on' }),
});

const onSubmitting: Partial<Record<EventName, MoveState>> = {
  succeeded: done,
  alreadyThere: done,
  detached: waiting,
  ...Object.fromEntries(FAILURES.map((failure) => [failure, answered(failure)])),
};

/** What changes; every pair not listed keeps its state. */
const CHANGES: Record<StateName, Partial<Record<EventName, MoveState>>> = {
  idle: { open: { kind: 'editing', target: { threadID, from: other }, input: { to: undefined, reason: '' } }, detached: settled },
  editing: { ...inputs(ready), submit: submitting('requested') },
  noDestination: inputs(noDestination),
  sameBoard: inputs(sameBoard),
  noReason: inputs(noReason),
  longReason: inputs(longReason),
  failed: { ...inputs(ready), submit: submitting('requested') },
  failedUnready: inputs(noDestination),
  rereading: { ...inputs(ready), submit: submitting('requested'), issued: failed('boardGone') },
  requested: { ...onSubmitting, issued: submitting('sent') },
  sent: onSubmitting,
  done: { issued: initialMove, detached: settled },
  waiting: { succeeded: movedLate, alreadyThere: movedLate, ...Object.fromEntries(FAILURES.map((failure) => [failure, settled])) },
  movedLate: { issued: settled },
  settled: {},
};

const names = <T extends string>(record: Record<T, unknown>): readonly T[] => Object.keys(record) as T[];

describe('transition', () => {
  it('starts idle', () => {
    expect(initialMove).toEqual({ kind: 'idle' });
  });

  it.each(names(STATES).flatMap((state) => names(EVENTS).map((event) => [state, event] as const)))('%s on %s', (state, event) => {
    expect(transition(STATES[state], EVENTS[event])).toEqual(CHANGES[state][event] ?? STATES[state]);
  });

  const kept = names(STATES).flatMap((state) =>
    names(EVENTS)
      .filter((event) => CHANGES[state][event] === undefined)
      .map((event) => [state, event] as const),
  );

  it.each(kept)('%s on %s is the very same state', (state, event) => {
    expect(transition(STATES[state], EVENTS[event])).toBe(STATES[state]);
  });
});

describe('canSubmit', () => {
  it.each(names(STATES))('%s', (state) => {
    expect(canSubmit(STATES[state])).toBe(state === 'editing' || state === 'failed' || state === 'rereading');
  });

  it('takes a reason of exactly 500 characters', () => {
    expect(canSubmit(editing({ to, reason: 'a'.repeat(500) }))).toBe(true);
  });
});

describe('fx', () => {
  const effects: Partial<Record<StateName, unknown>> = {
    requested: [{ kind: 'move', move }],
    done: [
      { kind: 'relocate', move },
      { kind: 'follow', move },
    ],
    movedLate: [{ kind: 'relocate', move }],
    rereading: [{ kind: 'reread' }],
  };

  it.each(names(STATES))('%s', (state) => {
    expect(fx(STATES[state])).toEqual(effects[state] ?? []);
  });
});
