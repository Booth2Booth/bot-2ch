import type { Code, Construct, Effects, State, Token, TokenizeContext } from 'micromark-util-types';
import { type Verdict, watched } from './watched-construct';

// A `]` looks back over its label and ahead at `(…)`. Here a label with a pair of brackets inside is not looked up (no
// definition has such a name), and a title in parentheses is not read again to the end where another one was refused.

const PAREN = 40;

/** Images inside the text of each other; the ones around them are shown as written. */
export const MAX_IMAGE_DEPTH = 32;

/** `resource`, the `(…)` of a link: a title in parentheses inside one that was refused ends, and is refused, where that did. */
const createTitles = (): ((resource: Construct) => Construct) => {
  const refusedUntil = new WeakMap<TokenizeContext, number>();
  return (resource) =>
    watched(resource, (context, effects) => {
      let title: number | undefined;
      let opener: Code = null;
      return {
        effects: {
          ...effects,
          enter: (type, fields) => {
            if (type === 'resourceTitle') title = context.now().offset;
            return effects.enter(type, fields);
          },
        },
        ask: (): Verdict => {
          if (title === undefined) return 'ask';
          opener = context.previous;
          return opener === PAREN && title < (refusedUntil.get(context) ?? 0) ? 'refuse' : 'free';
        },
        failed: () => {
          if (opener === PAREN) refusedUntil.set(context, context.now().offset);
        },
      };
    });
};

/** `labelEnd`: the same links and images, in time linear in the text. */
export const linearLabelEnd = (construct: Construct): Construct => {
  const titled = createTitles();
  /** The labels with a pair of brackets inside, and how deep the images in them are. */
  const depths = new WeakMap<Token, number>();
  return {
    ...construct,
    tokenize(effects, ok, nok) {
      const attempt: Effects['attempt'] = (inner, onOK, onNOK) => effects.attempt(titled(inner as Construct), onOK, onNOK);
      const sliceSerialize: TokenizeContext['sliceSerialize'] = (token, expandTabs) => (inside === undefined ? this.sliceSerialize(token, expandTabs) : '');
      const done: State = (code) => {
        tellOuter(depth);
        return ok(code);
      };
      const start: State = construct.tokenize.call(Object.assign(Object.create(this) as TokenizeContext, { sliceSerialize }), { ...effects, attempt }, done, nok);
      // The construct has just dropped the labels that are closed.
      const label = this._labelStarts?.at(-1);
      const outer = this._labelStarts?.at(-2);
      if (label === undefined) return start;
      const inside = depths.get(label);
      const depth = (inside ?? 0) + (label.type === 'labelImage' ? 1 : 0);
      const tellOuter = (images: number): void => {
        if (outer !== undefined) depths.set(outer, Math.max(images, depths.get(outer) ?? 0));
      };
      tellOuter(inside ?? 0);
      if (depth <= MAX_IMAGE_DEPTH) return start;
      label._balanced = true;
      return nok;
    },
  };
};
