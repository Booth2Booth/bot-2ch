import type { Construct, Event, Extension, TokenizeContext } from 'micromark-util-types';
import type { Processor } from 'unified';
import { linearLabelEnd } from './linear-label-end';
import { linearMarks } from './linear-marks';
import { linearCode, linearHTML } from './linear-unclosed';
import { changingConstructs, replaceNamed, type Replacements } from './parser-constructs';

// The constructs of the parser itself, each replaced by one that reads the same document in time linear in the text.

/** `setextUnderline`: rewrites the events of its own paragraph, not a copy of all before it. */
export const linearHeading = (construct: Construct): Construct => ({
  ...construct,
  resolveTo(events, context) {
    const from = events.findLastIndex(([kind, { type }]) => kind === 'enter' && type === 'content');
    const heading = events.splice(from);
    // oxlint-disable-next-line no-param-reassign -- the tokenizer's own list, too long to copy or to spread into a call
    for (const event of construct.resolveTo?.(heading, context) ?? heading) events[events.length] = event;
    return events;
  },
});

const REPEATABLE = { _repeatable: true };

/** `gfmFootnoteDefinition`: one that goes on and takes nothing speaks for those inside it (`patches/micromark.patch` reads the mark). */
export const linearFootnote = (construct: Construct): Construct => ({ ...construct, continuation: { ...(construct.continuation as Construct), ...REPEATABLE } });

const LINEAR: Replacements = new Map([
  ['gfmFootnoteDefinition', linearFootnote],
  ['htmlText', linearHTML],
  ['codeText', linearCode],
  ['labelEnd', linearLabelEnd],
  ['attention', linearMarks],
  ['strikethrough', linearMarks],
  ['setextUnderline', linearHeading],
]);

/** Text that no construct took becomes one token as it is read, not one for each try to be joined at the end. */
const joinText = ({ events }: TokenizeContext): void => {
  const before = events.at(-2);
  // Every construct leaves two events or more, so only text comes right after the end of text.
  if (before?.[1].type !== 'data') return;
  // Its start, and what remark-gfm noted on it about the brackets before it.
  const [, now] = events[events.length - 1] as Event;
  Object.assign(now, before[1]);
  events.splice(-3, 2);
};

/** Asked before anything is tried at a character, and never takes one. */
const joinedText: Construct = {
  previous() {
    joinText(this);
    return false;
  },
  tokenize: (_effects, _ok, nok) => nok,
};

const LINEAR_CONSTRUCTS: Extension = changingConstructs(({ document, flow, text, string }) => ({
  document: replaceNamed(document, LINEAR),
  flow: replaceNamed(flow, LINEAR),
  text: replaceNamed(text, LINEAR, [joinedText]),
  string: replaceNamed(string, LINEAR, [joinedText]),
}));

/** After remarkGfm. */
export const remarkLinearConstructs = function (this: Processor): void {
  // remark-parse declares this field, and it is not a dependency of ours.
  const data = this.data() as { micromarkExtensions?: Extension[] };
  data.micromarkExtensions = [...(data.micromarkExtensions ?? []), LINEAR_CONSTRUCTS];
};
