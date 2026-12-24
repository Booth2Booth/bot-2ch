import { describe, expect, it } from 'vitest';

import { sequenceKind } from './sequence';

const times = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index));
const participants = (count: number) => times(count, (index) => ({ id: `p${index}`, label: `P${index}` }));
const message = (over: object = {}) => ({ kind: 'message', from: 'p0', to: 'p1', label: 'm', ...over });
const note = (over: object = {}) => ({ kind: 'note', over: ['p0'], text: 'n', ...over });
const value = (over: object = {}) => ({ title: 't', participants: participants(2), steps: [message()], ...over });

const accepts = (input: unknown): boolean => sequenceKind.props.safeParse(input).success;
const issuesOf = (input: unknown) => sequenceKind.props.safeParse(input).error?.issues.map(({ path, message: text, code }) => ({ path: path.join('.'), message: text, code })) ?? [];
const summaryOf = (input: unknown): string => sequenceKind.summarize(sequenceKind.props.parse(input), []);

describe('Sequence props', () => {
  it.each([
    ['8 participants and 50 steps', value({ participants: participants(8), steps: times(50, () => message()) }), true],
    ['9 participants', value({ participants: participants(9) }), false],
    ['no participants', value({ participants: [] }), false],
    ['51 steps', value({ steps: times(51, () => message()) }), false],
    ['no steps', value({ steps: [] }), false],
    ['a title of 80 characters', value({ title: 'x'.repeat(80) }), true],
    ['a title of 81 characters', value({ title: 'x'.repeat(81) }), false],
    ['an empty title', value({ title: '' }), false],
    ['a participant label of 40 characters', value({ participants: [{ id: 'p0', label: 'x'.repeat(40) }], steps: [note()] }), true],
    ['a participant label of 41 characters', value({ participants: [{ id: 'p0', label: 'x'.repeat(41) }], steps: [note()] }), false],
    ['an empty participant label', value({ participants: [{ id: 'p0', label: '' }], steps: [note()] }), false],
    ['an id of 40 characters', value({ participants: [...participants(2), { id: 'x'.repeat(40), label: 'x' }] }), true],
    ['an id of 41 characters', value({ participants: [...participants(2), { id: 'x'.repeat(41), label: 'x' }] }), false],
    ['an empty id', value({ participants: [...participants(2), { id: '', label: 'x' }] }), false],
    ['a message label of 40 characters', value({ steps: [message({ label: 'x'.repeat(40) })] }), true],
    ['a message label of 41 characters', value({ steps: [message({ label: 'x'.repeat(41) })] }), false],
    ['an empty message label', value({ steps: [message({ label: '' })] }), false],
    ['a dashed line', value({ steps: [message({ line: 'dashed' })] }), true],
    ['a solid line', value({ steps: [message({ line: 'solid' })] }), true],
    ['a dotted line', value({ steps: [message({ line: 'dotted' })] }), false],
    ['a message to oneself', value({ steps: [message({ to: 'p0' })] }), true],
    ['a note over two', value({ steps: [note({ over: ['p1', 'p0'] })] }), true],
    ['a note over three', value({ participants: participants(3), steps: [note({ over: ['p0', 'p1', 'p2'] })] }), false],
    ['a note over none', value({ steps: [note({ over: [] })] }), false],
    ['a note of 120 characters', value({ steps: [note({ text: 'x'.repeat(120) })] }), true],
    ['a note of 121 characters', value({ steps: [note({ text: 'x'.repeat(121) })] }), false],
    ['an empty note', value({ steps: [note({ text: '' })] }), false],
    ['another kind of step', value({ steps: [{ kind: 'loop', label: 'x' }] }), false],
  ])('%s: accepted is as listed', (_name, input, accepted) => {
    expect(accepts(input)).toBe(accepted);
  });

  it.each([
    ['an id used twice', value({ participants: [...participants(2), { id: 'p0', label: 'x' }] }), 'participants.2.id', 'id "p0" is used twice'],
    ['a message from nobody', value({ steps: [message(), message({ from: 'x' })] }), 'steps.1.from', 'unknown participant "x"'],
    ['a message to nobody', value({ steps: [message({ to: 'x' })] }), 'steps.0.to', 'unknown participant "x"'],
    ['a message to a name every object has', value({ steps: [message({ to: 'constructor' })] }), 'steps.0.to', 'unknown participant "constructor"'],
    ['a note over nobody', value({ steps: [note({ over: ['p0', 'x'] })] }), 'steps.0.over.1', 'unknown participant "x"'],
    ['a note over one participant twice', value({ steps: [note({ over: ['p0', 'p0'] })] }), 'steps.0.over', 'name two different participants'],
  ])('refuses %s, and says where', (_name, input, path, text) => {
    expect(issuesOf(input)).toEqual([{ path, message: text, code: 'custom' }]);
  });

  it('takes ids that every object has as ordinary ids', () => {
    const named = [
      { id: '__proto__', label: 'a' },
      { id: 'constructor', label: 'b' },
    ];
    expect(accepts(value({ participants: named, steps: [message({ from: '__proto__', to: 'constructor' })] }))).toBe(true);
  });
});

describe('Sequence summary', () => {
  it('names the messages by the labels of their participants, and counts notes as steps', () => {
    expect(summaryOf(value({ steps: [message({ label: 'a' }), note(), message({ from: 'p1', to: 'p0', label: 'b' })] }))).toBe('Sequence「t」2 者, 3 手順: P0 → P1: a; P1 → P0: b');
  });

  it('lists six messages', () => {
    expect(summaryOf(value({ steps: times(6, (index) => message({ label: `m${index}` })) }))).toBe(
      'Sequence「t」2 者, 6 手順: P0 → P1: m0; P0 → P1: m1; P0 → P1: m2; P0 → P1: m3; P0 → P1: m4; P0 → P1: m5',
    );
  });

  it('counts the messages after the sixth, without the notes', () => {
    expect(summaryOf(value({ steps: [...times(8, (index) => message({ label: `m${index}` })), note()] }))).toMatch(/^Sequence「t」2 者, 9 手順: .*P0 → P1: m5; ほか 2 件$/);
  });

  it('ends after the counts when there are only notes', () => {
    expect(summaryOf(value({ steps: [note()] }))).toBe('Sequence「t」2 者, 1 手順');
  });
});

it('counts 10 values per participant and per step, notes included', () => {
  const parsed = sequenceKind.props.parse(value({ participants: participants(3), steps: [message(), note()] }));
  expect(sequenceKind.drawnValues?.(parsed)).toBe(50);
});
