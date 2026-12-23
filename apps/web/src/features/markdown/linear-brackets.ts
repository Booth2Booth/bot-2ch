import type { Construct, Event, Extension, Token, TokenizeContext } from 'micromark-util-types';
import type { Processor } from 'unified';

// remark-gfm asks "is there an open `[` before this?" at every word, and "is there a `![` before this?" at every `]`,
// by walking back over the paragraph. Here both walks go on from the last one, so a paragraph is read once.

/** The events that passed, nearest first. */
type Hit = { readonly index: number; readonly event: Event; readonly before: Hit | undefined };
type Seen = { readonly nearest: Hit | undefined; readonly length: number; readonly last: Event | undefined };

const NOTHING: Seen = { nearest: undefined, length: 0, last: undefined };

type Resumed = { readonly from: number; readonly nearest: Hit | undefined };

/** Where the walk goes on. A resolved link rewrites the events from its `[`, which is the first hit that moved. */
const resume = (events: readonly Event[], { nearest, length, last }: Seen): Resumed => {
  if (events[length - 1] === last) return { from: length, nearest };
  let hit = nearest;
  let from: number | undefined;
  while (hit !== undefined && events[hit.index] !== hit.event) {
    from = hit.index;
    hit = hit.before;
  }
  return { from: from ?? (hit?.index ?? -1) + 1, nearest: hit };
};

/** The nearest event before the cursor whose token passes. A token may stop passing later, but never start to. */
export const createNearest = (passes: (token: Token) => boolean): ((context: TokenizeContext) => Token | undefined) => {
  const contexts = new WeakMap<TokenizeContext, Seen>();
  return (context) => {
    const { events } = context;
    const resumed = resume(events, contexts.get(context) ?? NOTHING);
    let hit = resumed.nearest;
    for (const [offset, event] of events.slice(resumed.from).entries()) {
      if (passes(event[1])) hit = { index: resumed.from + offset, event, before: hit };
    }
    while (hit !== undefined && !passes(hit.event[1])) hit = hit.before;
    contexts.set(context, { nearest: hit, length: events.length, last: events.at(-1) });
    return hit?.event[1];
  };
};

const openLabel = createNearest((token) => (token.type === 'labelLink' || token.type === 'labelImage') && token._balanced !== true);

const CALL_ENDS: ReadonlySet<string> = new Set(['labelImage', 'gfmFootnoteCall', 'labelLink', 'label', 'image', 'link']);
const callStart = createNearest((token) => CALL_ENDS.has(token.type));
/** A footnote label holds at most 999 characters (micromark-extension-gfm-footnote); the `^` and slack on top. */
const MAX_CALL = 1024;

const mayAutolink = (context: TokenizeContext): boolean => openLabel(context) === undefined;

const mayEndCall = (context: TokenizeContext): boolean => {
  const start = callStart(context);
  return start?.type === 'labelImage' && start._balanced === true && context.now().offset - start.end.offset <= MAX_CALL;
};

type Guard = (context: TokenizeContext) => boolean;

const GUARDS: ReadonlyMap<string | undefined, Guard> = new Map([
  ['emailAutolink', mayAutolink],
  ['wwwAutolink', mayAutolink],
  ['protocolAutolink', mayAutolink],
  ['gfmPotentialFootnoteCall', mayEndCall],
]);

const guarded = (construct: Construct): Construct => {
  const allowed = GUARDS.get(construct.name);
  if (allowed === undefined) return construct;
  return {
    ...construct,
    tokenize(effects, ok, nok) {
      return allowed(this) ? construct.tokenize.call(this, effects, ok, nok) : nok;
    },
  };
};

export const linearBrackets = (extension: Extension): Extension =>
  extension.text === undefined ? extension : { ...extension, text: Object.fromEntries(Object.entries(extension.text).map(([code, value]) => [code, [value ?? []].flat().map(guarded)])) };

/** After remarkGfm: the same document, in time linear in a paragraph's length. */
export const remarkLinearBrackets = function (this: Processor): void {
  // remark-parse declares this field, and it is not a dependency of ours.
  const data = this.data() as { micromarkExtensions?: Extension[] };
  if (data.micromarkExtensions !== undefined) data.micromarkExtensions = data.micromarkExtensions.map(linearBrackets);
};
