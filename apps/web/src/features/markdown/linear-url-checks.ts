import type { Construct, Effects, State, TokenizeContext } from 'micromark-util-types';

// Keeps the end-of-URL check linear: what a look ahead or a refused domain showed is kept, so a URL is read once.

const UNDERSCORE = 95;

/** `from` to `to`: where a look ahead found more than marks. A domain with `_` in its last two labels is refused, and
 * so is every one that starts before that `_`: `refused`. */
type Known = { readonly from: number; readonly to: number; readonly refused: number };
const NOTHING: Known = { from: 0, to: 0, refused: 0 };

const createMemory = () => {
  const contexts = new WeakMap<TokenizeContext, Known>();
  const recall = (context: TokenizeContext): Known => contexts.get(context) ?? NOTHING;
  const learn = (context: TokenizeContext, known: Partial<Known>): unknown => contexts.set(context, { ...recall(context), ...known });
  return { recall, learn };
};

/** The same URL construct of remark-gfm (`wwwAutolink`, `protocolAutolink`), in time linear in what it reads. */
export const createLinearURLChecks = (): ((construct: Construct) => Construct) => {
  const { recall, learn } = createMemory();

  const failingFrom = (from: number, inner: Construct): Construct => ({
    ...inner,
    tokenize(effects, ok, nok) {
      const fail: State = (code) => {
        learn(this, { from, to: this.now().offset });
        return nok(code);
      };
      return inner.tokenize.call(this, effects, ok, fail);
    },
  });

  return (construct) => ({
    ...construct,
    tokenize(effects, ok, nok) {
      const offset = (): number => this.now().offset;
      if (offset() < recall(this).refused) return nok;
      let underscore = 0;
      const reading: Effects = {
        ...effects,
        attempt: (inner, onOK, onNOK) =>
          effects.attempt({ ...(inner as Construct), tokenize: (_effects, done, failed) => (inner as Construct).tokenize.call(this, reading, done, failed) }, onOK, onNOK),
        check: (inner, onOK, onNOK) => {
          const at = offset();
          const { from, to } = recall(this);
          const goOn: State = (code) => {
            if (code === UNDERSCORE) underscore = at;
            return onNOK?.(code);
          };
          return from <= at && at < to ? goOn : effects.check(failingFrom(at, inner as Construct), onOK, goOn);
        },
      };
      const refuse: State = (code) => {
        learn(this, { refused: Math.max(underscore, recall(this).refused) });
        return nok(code);
      };
      return construct.tokenize.call(this, reading, ok, refuse);
    },
  });
};
