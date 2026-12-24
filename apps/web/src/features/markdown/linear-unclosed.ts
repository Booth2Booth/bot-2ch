import type { Construct, TokenizeContext } from 'micromark-util-types';
import { type Verdict, watched } from './watched-construct';

// An opener without its closer is read to the end of the text before it is refused. What that read showed is kept, so
// the text is read once and not again from every opener after it.

const BACKTICK = 96;

/** `<?`, `<!-`, `<![` and `<!` with a letter: each is closed by marks of its own, and a tag ends at the next `<`. */
const HTML_OPENER = /<(?:\?|![-[]|!(?=.))/;
const HTML_OPENER_LENGTH = 3;

/** `htmlText`: an opener that found no closer ahead has none further on either. */
export const linearHTML = (construct: Construct): Construct => {
  const unclosed = new WeakMap<TokenizeContext, ReadonlySet<string | undefined>>();
  return watched(construct, (context, effects) => {
    let head = '';
    const openerOf = (): string | undefined => HTML_OPENER.exec(head)?.[0];
    return {
      effects,
      ask: (code): Verdict => {
        head = head + String.fromCharCode(Number(code));
        const opener = openerOf();
        if (opener !== undefined) return unclosed.get(context)?.has(opener) === true ? 'refuse' : 'free';
        return head.length < HTML_OPENER_LENGTH ? 'ask' : 'free';
      },
      failed: (code) => {
        if (code === null) unclosed.set(context, new Set(unclosed.get(context)).add(openerOf()));
      },
    };
  });
};

/** The last run of backticks of each length, by where it starts. */
type Runs = ReadonlyMap<number, number>;

/** A run of another length than the opener's becomes the head of a data token. */
const runsIn = (context: TokenizeContext): Runs =>
  new Map(context.events.filter(([, { type }]) => type === 'codeTextData').map(([, token]) => [context.sliceSerialize(token).search(/[^`]|$/), token.start.offset] as const));

/** `codeText`: the first opener that finds no closer shows where every run ahead is. */
export const linearCode = (construct: Construct): Construct => {
  const known = new WeakMap<TokenizeContext, Runs>();
  return watched(construct, (context, effects) => {
    const start = context.now().offset;
    let size = 0;
    return {
      effects,
      ask: (code): Verdict => {
        if (code === BACKTICK) {
          size = size + 1;
          return 'ask';
        }
        const runs = known.get(context);
        return runs === undefined || (runs.get(size) ?? start) > start ? 'free' : 'refuse';
      },
      failed: () => known.set(context, runsIn(context)),
    };
  });
};
