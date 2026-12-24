import type { Code, Effects, State, TokenizeContext } from 'micromark-util-types';
import { describe, expect, it, vi } from 'vitest';
import { linearHTML } from './linear-unclosed';
import { type Verdict, watched } from './watched-construct';

describe('watched', () => {
  const context = {} as TokenizeContext;
  const effects = {} as Effects;
  const after: State = () => undefined;
  const codes = (text: string): readonly Code[] => Array.from(text, (char) => char.charCodeAt(0));

  /** What is left to run after `text`, and what the construct read of it. */
  const run = (verdictOf: (code: Code) => Verdict, text: string, state: (ok: State, nok: State, read: (code: Code) => void) => State) => {
    const read = vi.fn<(code: Code) => void>();
    const failed = vi.fn<(code: Code) => void>();
    const ok = vi.fn<State>(() => after);
    const nok = vi.fn<State>(() => after);
    const construct = watched({ tokenize: (_effects, done, fail) => state(done, fail, read) }, () => ({ effects, ask: verdictOf, failed }));
    const start: State | undefined = construct.tokenize.call(context, effects, ok, nok);
    const last = codes(text).reduce<State | undefined>((next, code) => next?.(code) ?? undefined, start);
    return { last, read: read.mock.calls.length, failed: failed.mock.calls.flat(), ok: ok.mock.calls.length, nok: nok.mock.calls.flat() };
  };

  const reading = (_ok: State, _nok: State, read: (code: Code) => void): State => {
    const inside: State = (code) => {
      read(code);
      return inside;
    };
    return inside;
  };

  it('refuses at the code it is asked about, and the construct does not read it', () => {
    expect(run((code) => (code === 98 ? 'refuse' : 'ask'), 'ab', reading)).toEqual({ last: after, read: 1, failed: [], ok: 0, nok: [98] });
  });

  it('asks no more once the construct is free', () => {
    const ask = vi.fn<(code: Code) => Verdict>((code) => (code === 97 ? 'ask' : 'free'));
    expect(run(ask, 'abcd', reading).read).toBe(4);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('asks no more once the construct is left', () => {
    const ask = vi.fn<(code: Code) => Verdict>(() => 'ask');
    expect(run(ask, 'a', (ok) => (code) => ok(code))).toEqual({ last: after, read: 0, failed: [], ok: 1, nok: [] });
    expect(run(ask, 'a', (_ok, nok) => (code) => nok(code))).toEqual({ last: after, read: 0, failed: [97], ok: 0, nok: [97] });
  });

  it('ends where the construct has no more states', () => {
    expect(
      run(
        () => 'ask',
        'a',
        () => () => undefined,
      ).last,
    ).toBeUndefined();
  });

  it('lets a tag read on by itself from its third character', () => {
    const inside: State = () => inside;
    const stateAfter = (text: string): State | undefined => {
      const start: State | undefined = linearHTML({ tokenize: () => inside }).tokenize.call(context, effects, after, after);
      return codes(text).reduce<State | undefined>((next, code) => next?.(code) ?? undefined, start);
    };
    const states = ['<', '<a', '<ab'].map(stateAfter);
    expect(states.map((state) => state === inside)).toEqual([false, false, true]);
  });
});
