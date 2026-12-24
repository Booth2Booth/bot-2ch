import type { Construct, State, TokenizeContext } from 'micromark-util-types';
import { describe, expect, it, vi } from 'vitest';
import { createLinearURLChecks } from './linear-url-checks';

// What it does to documents is covered by bare-url-end.test.ts; here: a refused start is not read again.
describe('createLinearURLChecks', () => {
  const OK: State = () => undefined;
  const NOK: State = () => undefined;
  const UNDERSCORE = 95;

  /** A construct that is refused after a `_` at `at`, started at `start`. */
  const refuseAt = (linear: (construct: Construct) => Construct, context: TokenizeContext, setOffset: (offset: number) => void, start: number, at: number): boolean => {
    const tokenize = vi.fn<Construct['tokenize']>((effects, _ok, nok) => {
      setOffset(at);
      effects.check({ tokenize: () => NOK }, OK, NOK)(UNDERSCORE);
      return nok;
    });
    setOffset(start);
    const effects = { check: (_inner: Construct, _ok: State, nok: State) => nok } as never;
    linear({ name: 'wwwAutolink', tokenize }).tokenize.call(context, effects, OK, NOK)(null);
    return tokenize.mock.calls.length === 1;
  };

  const setup = () => {
    let offset = 0;
    const createContext = () => ({ now: () => ({ offset }) }) as unknown as TokenizeContext;
    return { linear: createLinearURLChecks(), createContext, setOffset: (next: number) => (offset = next) };
  };

  it('refuses a start before the `_` that refused an earlier one, in the same text only', () => {
    const { linear, createContext, setOffset } = setup();
    const context = createContext();
    const asked = [
      [0, 10],
      [5, 10],
      [9, 10],
      [10, 4],
      [9, 10],
    ].map(([start = 0, at = 0]) => refuseAt(linear, context, setOffset, start, at));

    expect(asked).toEqual([true, false, false, true, false]);
    expect(refuseAt(linear, createContext(), setOffset, 5, 10)).toBe(true);
  });
});
