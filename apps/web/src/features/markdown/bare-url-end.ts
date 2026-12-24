import type { Code, Construct, Effects, Extension, State } from 'micromark-util-types';
import type { Processor } from 'unified';
import { linkBareURLs } from './bare-url-tree';
import { createLinearURLChecks } from './linear-url-checks';
import { URL_STOPS } from './url-stops';

// remark-gfm ends a bare URL only at a space or `<`, but Japanese puts none before `（` or `。`. Here a stop reads as a
// space while the tokenizer reads a URL, and what the tokenizer left as text is linked by a pass that knows the stops.

const SPACE = 32;
const STOP_CODES: ReadonlySet<Code> = new Set(Array.from(URL_STOPS, (stop) => stop.charCodeAt(0)));

/** Runs a construct that reads each stop as a space. What it hands over to, on ok or nok, gets the code as it is. */
const endedAtStops = (construct: Construct): Construct => ({
  ...construct,
  tokenize(effects, ok, nok) {
    let current: Code = null;
    let left = false;
    const handBack =
      (state: State): State =>
      () =>
        state(current);
    const leave =
      (state: State): State =>
      () => {
        left = true;
        return state(current);
      };
    const nested = (inner: Construct): Construct => ({
      ...inner,
      tokenize(_effects, innerOK, innerNOK) {
        return inner.tokenize.call(this, reading, handBack(innerOK), handBack(innerNOK));
      },
    });
    const reading: Effects = {
      ...effects,
      attempt: (inner, returnState, bogusState) => effects.attempt(nested(inner as Construct), returnState, bogusState),
      check: (inner, returnState, bogusState) => effects.check(nested(inner as Construct), returnState, bogusState),
    };
    const read =
      (state: State): State =>
      (code) => {
        current = code;
        const next = state(STOP_CODES.has(code) ? SPACE : code);
        return left || next === undefined ? next : read(next);
      };
    return read(construct.tokenize.call(this, reading, leave(ok), leave(nok)));
  },
});

const linear = createLinearURLChecks();

/** An e-mail address ends at anything but ASCII letters, digits, `-`, `_` and `.` already. */
const URL_CONSTRUCTS: ReadonlySet<string | undefined> = new Set(['wwwAutolink', 'protocolAutolink']);

const endConstruct = (construct: Construct): Construct => (URL_CONSTRUCTS.has(construct.name) ? endedAtStops(linear(construct)) : construct);

const endInTokenizer = (extension: Extension): Extension =>
  extension.text === undefined ? extension : { ...extension, text: Object.fromEntries(Object.entries(extension.text).map(([code, value]) => [code, [value ?? []].flat().map(endConstruct)])) };

/** The part of an mdast-util-from-markdown extension used here (that package is not a dependency of ours). */
type TreeExtension = { readonly enter?: Readonly<Record<string, unknown>>; readonly transforms?: readonly unknown[] };
type TreeExtensions = TreeExtension | readonly TreeExtensions[];

const isList = (extension: TreeExtensions): extension is readonly TreeExtensions[] => Array.isArray(extension);

const replaceTreePass = (extension: TreeExtensions): TreeExtensions => {
  if (isList(extension)) return extension.map(replaceTreePass);
  return extension.enter?.['literalAutolink'] === undefined ? extension : { ...extension, transforms: [linkBareURLs] };
};

/** After remarkGfm: a bare URL ends before Japanese punctuation and arrows, and what follows is read as Markdown. */
export const remarkBareURLEnd = function (this: Processor): void {
  // remark-parse declares these fields, and it is not a dependency of ours.
  const data = this.data() as { micromarkExtensions?: Extension[]; fromMarkdownExtensions?: TreeExtensions[] };
  if (data.micromarkExtensions !== undefined) data.micromarkExtensions = data.micromarkExtensions.map(endInTokenizer);
  if (data.fromMarkdownExtensions !== undefined) data.fromMarkdownExtensions = data.fromMarkdownExtensions.map(replaceTreePass);
};
