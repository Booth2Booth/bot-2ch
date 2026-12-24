import type { Code, Construct, Effects, State, TokenizeContext } from 'micromark-util-types';

/** Before each code: go on asking, let the construct read on by itself, or refuse it here. */
export type Verdict = 'ask' | 'free' | 'refuse';

export type Watch = {
  readonly effects: Effects;
  readonly ask: (code: Code) => Verdict;
  /** The construct itself refused, at `code`. What it read is still in the events of the context. */
  readonly failed: (code: Code) => void;
};

/** The same construct, which `watch` may refuse before it reads to the end what cannot be closed. */
export const watched = (construct: Construct, watch: (context: TokenizeContext, effects: Effects) => Watch): Construct => ({
  ...construct,
  tokenize(effects, ok, nok) {
    const { effects: own, ask, failed } = watch(this, effects);
    let left = false;
    const done: State = (code) => {
      left = true;
      return ok(code);
    };
    const fail: State = (code) => {
      left = true;
      failed(code);
      return nok(code);
    };
    const step = (state: State, code: Code): State | undefined => {
      const next = state(code);
      return left || next === undefined ? next : read(next);
    };
    const read =
      (state: State): State =>
      (code) => {
        const verdict = ask(code);
        switch (verdict) {
          case 'ask':
            return step(state, code);
          case 'free':
            return state(code);
          case 'refuse':
            return nok(code);
          default: {
            const _exhaustive: never = verdict;
            return _exhaustive;
          }
        }
      };
    return read(construct.tokenize.call(this, own, done, fail));
  },
});
