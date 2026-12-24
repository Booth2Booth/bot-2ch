import type { ThreadID } from '@bot-2ch/domain/model';
import { type TopicDays, topicIDSchema } from '@bot-2ch/domain/thread-topic';
import { describe, expect, it } from 'vitest';
import { THREAD_ID } from '../../../server/domain.fixture';
import { type TopicEvent, type TopicFailure, type TopicInput, type TopicState, type TopicTarget, canSubmit, fx, initialTopic, transition } from './machine';

const threadID: ThreadID = THREAD_ID;
const topicID = topicIDSchema.parse(7);
const setTarget: TopicTarget = { kind: 'set', threadID };
const endTarget: TopicTarget = { kind: 'end', topicID };

const ready: TopicInput = { ask: ' 実測を聞きたい ', days: 7 };
const blank: TopicInput = { ask: '  ', days: 3 };
const long: TopicInput = { ask: 'a'.repeat(201), days: 3 };
const atLimit: TopicInput = { ask: 'a'.repeat(200), days: 1 };
const untouched: TopicInput = { ask: '', days: 3 };

const setRequest = { kind: 'set', threadID, ask: '実測を聞きたい', days: 7 } as const;
const endRequest = { kind: 'end', topicID } as const;

const editing = (input: TopicInput = ready, target: TopicTarget = setTarget): TopicState => ({ kind: 'editing', target, input });
const requested: TopicState = { kind: 'submitting', request: setRequest, input: ready, sent: 'requested' };
const sent: TopicState = { kind: 'submitting', request: setRequest, input: ready, sent: 'sent' };
const ending: TopicState = { kind: 'submitting', request: endRequest, input: untouched, sent: 'requested' };
const endSent: TopicState = { kind: 'submitting', request: endRequest, input: untouched, sent: 'sent' };
const failed = (failure: TopicFailure, input: TopicInput = ready, target: TopicTarget = setTarget, reread: 'requested' | 'none' = 'none'): TopicState => ({
  kind: 'failed',
  target,
  input,
  failure,
  reread,
});
const done: TopicState = { kind: 'done' };
const detached = (answer: 'waiting' | 'arrived' | 'settled'): TopicState => ({ kind: 'detached', answer });

const STATES = {
  idle: initialTopic,
  editing: editing(),
  atLimit: editing(atLimit),
  blank: editing(blank),
  long: editing(long),
  editingEnd: editing(untouched, endTarget),
  failed: failed('limit'),
  failedBlank: failed('invalid', blank),
  failedEnd: failed('unavailable', untouched, endTarget),
  lost: failed('unavailable', ready, setTarget, 'requested'),
  lostEnd: failed('unavailable', untouched, endTarget, 'requested'),
  requested,
  sent,
  ending,
  endSent,
  done,
  waiting: detached('waiting'),
  arrived: detached('arrived'),
  settled: detached('settled'),
} satisfies Record<string, TopicState>;

const EVENTS = {
  open: { kind: 'open', target: endTarget },
  cancel: { kind: 'cancel' },
  ask: { kind: 'askChanged', value: '別のこと' },
  days: { kind: 'daysChanged', days: 1 },
  submit: { kind: 'submit' },
  succeeded: { kind: 'succeeded' },
  forbidden: { kind: 'rejected', failure: 'forbidden' },
  invalid: { kind: 'rejected', failure: 'invalid' },
  threadGone: { kind: 'rejected', failure: 'threadGone' },
  threadClosed: { kind: 'rejected', failure: 'threadClosed' },
  limit: { kind: 'rejected', failure: 'limit' },
  unavailable: { kind: 'rejected', failure: 'unavailable' },
  issued: { kind: 'issued' },
  detached: { kind: 'detached' },
} satisfies Record<string, TopicEvent>;

type StateName = keyof typeof STATES;
type EventName = keyof typeof EVENTS;
type Changes = Partial<Record<EventName, TopicState>>;

const FAILURES = ['forbidden', 'invalid', 'threadGone', 'threadClosed', 'limit', 'unavailable'] as const;

/** A lost answer may have been a success: the topics are to be read again. */
const refused = (failure: TopicFailure, input: TopicInput, target: TopicTarget): TopicState => failed(failure, input, target, failure === 'unavailable' ? 'requested' : 'none');

/** editing and failed take the same input events; an edit forgets the failure. */
const inputs = (input: TopicInput, target: TopicTarget = setTarget): Changes => ({
  cancel: initialTopic,
  detached: detached('settled'),
  ask: editing({ ...input, ask: '別のこと' }, target),
  days: editing({ ...input, days: 1 as TopicDays }, target),
});

const onSubmitting = (input: TopicInput, target: TopicTarget): Changes => ({
  succeeded: done,
  detached: detached('waiting'),
  ...Object.fromEntries(FAILURES.map((failure) => [failure, refused(failure, input, target)])),
});

/** What changes; every pair not listed keeps its state. */
const CHANGES: Record<StateName, Changes> = {
  idle: { open: editing(untouched, endTarget), detached: detached('settled') },
  editing: { ...inputs(ready), submit: requested },
  atLimit: { ...inputs(atLimit), submit: { kind: 'submitting', request: { kind: 'set', threadID, ask: atLimit.ask, days: 1 }, input: atLimit, sent: 'requested' } },
  blank: inputs(blank),
  long: inputs(long),
  editingEnd: { ...inputs(untouched, endTarget), submit: ending },
  failed: { ...inputs(ready), submit: requested },
  failedBlank: inputs(blank),
  failedEnd: { ...inputs(untouched, endTarget), submit: ending },
  lost: { ...inputs(ready), submit: requested, issued: failed('unavailable') },
  lostEnd: { ...inputs(untouched, endTarget), submit: ending, issued: failed('unavailable', untouched, endTarget) },
  requested: { ...onSubmitting(ready, setTarget), issued: sent },
  sent: onSubmitting(ready, setTarget),
  ending: { ...onSubmitting(untouched, endTarget), issued: endSent },
  endSent: onSubmitting(untouched, endTarget),
  done: { issued: initialTopic, detached: detached('settled') },
  // A lost answer may have been a success, so it reads the topics again like one.
  waiting: { succeeded: detached('arrived'), ...Object.fromEntries(FAILURES.map((failure) => [failure, detached('settled')])), unavailable: detached('arrived') },
  arrived: { issued: detached('settled') },
  settled: {},
};

const names = <T extends string>(record: Record<T, unknown>): readonly T[] => Object.keys(record) as T[];

describe('transition', () => {
  it('starts idle', () => {
    expect(initialTopic).toEqual({ kind: 'idle' });
  });

  it('opens the set form with no ask and three days', () => {
    expect(transition(initialTopic, { kind: 'open', target: setTarget })).toEqual(editing(untouched));
  });

  it.each(names(STATES).flatMap((state) => names(EVENTS).map((event) => [state, event] as const)))('%s on %s', (state, event) => {
    expect(transition(STATES[state], EVENTS[event])).toEqual(CHANGES[state][event] ?? STATES[state]);
  });

  const kept = names(STATES).flatMap((state) =>
    names(EVENTS)
      .filter((event) => CHANGES[state][event] === undefined)
      .map((event) => [state, event] as const),
  );

  it.each(kept)('%s on %s returns the same object, so nobody is told of a change', (state, event) => {
    expect(transition(STATES[state], EVENTS[event])).toBe(STATES[state]);
  });
});

describe('canSubmit', () => {
  const READY: readonly StateName[] = ['editing', 'atLimit', 'editingEnd', 'failed', 'failedEnd', 'lost', 'lostEnd'];

  it.each(names(STATES))('%s', (state) => {
    expect(canSubmit(STATES[state])).toBe(READY.includes(state));
  });
});

describe('fx', () => {
  const EFFECTS: Partial<Record<StateName, readonly unknown[]>> = {
    requested: [{ kind: 'request', request: setRequest }],
    ending: [{ kind: 'request', request: endRequest }],
    done: [{ kind: 'refresh' }],
    arrived: [{ kind: 'refresh' }],
    lost: [{ kind: 'refresh' }],
    lostEnd: [{ kind: 'refresh' }],
  };

  it.each(names(STATES))('%s', (state) => {
    expect(fx(STATES[state])).toEqual(EFFECTS[state] ?? []);
  });
});
