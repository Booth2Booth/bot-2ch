import type { Construct, Event, Extension, Token, TokenizeContext } from 'micromark-util-types';
import type { Processor } from 'unified';
import { changingConstructs, replaceNamed, type Replacements } from './parser-constructs';

// remark-gfm asks "is there an open `[` before this?" at every word, and "is there a `![` before this?" at every `]`,
// by walking back over the paragraph. Here both walks go on from the last one, so a paragraph is read once.

/** The events that passed, nearest first. */
type Hit = { readonly index: number; readonly token: Token; readonly before: Hit | undefined };
/** What the first `length` events hold. */
type Seen = { readonly nearest: Hit | undefined; readonly length: number };

const NOTHING: Seen = { nearest: undefined, length: 0 };

/** Without the text at the end: it may still be joined with the text after it (linear-constructs.ts). */
const settledLength = (events: readonly Event[]): number => (events.at(-1)?.[1].type === 'data' ? events.length - 2 : events.length);

type Nearest = {
  readonly find: (context: TokenizeContext) => Token | undefined;
  /** The events from `index` on are others now. */
  readonly rewritten: (context: TokenizeContext, index: number) => void;
};

/** The nearest event before the cursor whose token passes. A token may stop passing later, but never start to. */
export const createNearest = (passes: (token: Token) => boolean): Nearest => {
  const contexts = new WeakMap<TokenizeContext, Seen>();
  return {
    find: (context) => {
      const { events } = context;
      const seen = contexts.get(context) ?? NOTHING;
      let hit = seen.nearest;
      for (const [offset, [, token]] of events.slice(seen.length).entries()) {
        if (passes(token)) hit = { index: seen.length + offset, token, before: hit };
      }
      while (hit !== undefined && !passes(hit.token)) hit = hit.before;
      contexts.set(context, { nearest: hit, length: settledLength(events) });
      return hit?.token;
    },
    rewritten: (context, index) => {
      const seen = contexts.get(context) ?? NOTHING;
      let hit = seen.nearest;
      while (hit !== undefined && hit.index >= index) hit = hit.before;
      contexts.set(context, { nearest: hit, length: Math.min(seen.length, index) });
    },
  };
};

/**
 * `labelEnd` and `gfmPotentialFootnoteCall`: the only two in text that change events before their own, from the `[` or `![` on.
 * What they made is the last event; every event before the bracket starts before it.
 */
export const tellsRewrite =
  (tell: Nearest['rewritten']) =>
  (construct: Construct): Construct => ({
    ...construct,
    resolveTo(events, context) {
      const resolved = construct.resolveTo?.(events, context) ?? events;
      const [, made] = resolved[resolved.length - 1] as Event;
      // A call starts at its `[`, and the `!` before that is text now.
      tell(context, resolved.findLastIndex(([, { start }]) => start.offset < made.start.offset - 1) + 1);
      return resolved;
    },
  });

const openLabel = createNearest((token) => (token.type === 'labelLink' || token.type === 'labelImage') && token._balanced !== true);

const CALL_ENDS: ReadonlySet<string> = new Set(['labelImage', 'gfmFootnoteCall', 'labelLink', 'label', 'image', 'link']);
const callStart = createNearest((token) => CALL_ENDS.has(token.type));
/** A footnote label holds at most 999 characters (micromark-extension-gfm-footnote); the `^` and slack on top. */
const MAX_CALL = 1024;

const mayAutolink = (context: TokenizeContext): boolean => openLabel.find(context) === undefined;

const mayEndCall = (context: TokenizeContext): boolean => {
  const start = callStart.find(context);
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

const TELLING = tellsRewrite((context, index) => {
  openLabel.rewritten(context, index);
  callStart.rewritten(context, index);
});

const RESOLVERS: Replacements = new Map([
  ['labelEnd', TELLING],
  ['gfmPotentialFootnoteCall', TELLING],
]);

const TELLING_CONSTRUCTS = changingConstructs(({ text }) => ({ text: replaceNamed(text, RESOLVERS) }));

/** After remarkGfm: the same document, in time linear in a paragraph's length. */
export const remarkLinearBrackets = function (this: Processor): void {
  // remark-parse declares this field, and it is not a dependency of ours.
  const data = this.data() as { micromarkExtensions?: Extension[] };
  if (data.micromarkExtensions !== undefined) data.micromarkExtensions = [...data.micromarkExtensions.map(linearBrackets), TELLING_CONSTRUCTS];
};
