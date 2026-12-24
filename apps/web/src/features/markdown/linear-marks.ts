import type { Construct, ParseContext, TokenizeContext } from 'micromark-util-types';
import { MAX_DELIMITERS } from './pre-parse';

const BACKSLASH = 92;

/** A bare URL takes in the backslash that prepareMarkdown wrote before a mark at its end, so it escapes nothing there. */
const isAfterTakenBackslash = ({ previous, events }: TokenizeContext): boolean => previous === BACKSLASH && events.slice(-1).every(([, { type }]) => type !== 'characterEscape');

/** The emphasis marks each document has used. */
const used = new WeakMap<ParseContext, number>();

/** `attention` and `strikethrough`: once a document has used MAX_DELIMITERS marks, an escaped one stays text after a URL too. */
export const linearMarks = (construct: Construct): Construct => ({
  ...construct,
  tokenize(effects, ok, nok) {
    const before = used.get(this.parser) ?? 0;
    if (before >= MAX_DELIMITERS && isAfterTakenBackslash(this)) return nok;
    used.set(this.parser, before + 1);
    return construct.tokenize.call(this, effects, ok, nok);
  },
});
