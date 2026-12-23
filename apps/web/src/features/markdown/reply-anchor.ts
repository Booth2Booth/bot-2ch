import { MAX_POSTS_PER_THREAD } from '@bot-2ch/domain/limits';
import { replyRefPattern } from '@bot-2ch/domain/markdown-policy';
import type { PostNo } from '@bot-2ch/domain/model';
import type { Nodes, Root, Text } from 'mdast';

// `>>N` reply anchors (design spec §7, 2ch extension). The domain markdown policy's pattern, split here with
// positions so the text around each anchor is kept.

export type ReplySegment = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'ref'; readonly no: PostNo; readonly raw: string };

/** The id of a post's element in the thread view; anchors link to it. */
export const postElementID = (no: number): string => `res-${no}`;

const inRange = (no: number): boolean => no >= 1 && no <= MAX_POSTS_PER_THREAD;

/** The post a `#res-N` location hash points at (a link to a post from outside); anything else is no post. */
export const postNoOfHash = (hash: string): number | undefined => {
  const match = /^#res-([1-9]\d*)$/.exec(hash);
  if (match === null) return undefined;
  const no = Number(match[1]);
  return inRange(no) ? no : undefined;
};

const textSegment = (text: string): readonly ReplySegment[] => (text === '' ? [] : [{ kind: 'text', text }]);

/** `>>N` a post links at most; the ones after them are shown as written. */
export const MAX_REPLY_LINKS = 256;

/** Splits text into plain runs and `>>N` refs; numbers outside 1..1000, and refs past the first `limit`, stay text. */
export const splitReplyRefs = (text: string, limit: number = Number.POSITIVE_INFINITY): readonly ReplySegment[] => {
  const refs = Array.from(text.matchAll(replyRefPattern()))
    .filter((match) => inRange(Number(match[1])))
    .slice(0, limit);
  let end = 0;
  const segments = refs.flatMap((match): readonly ReplySegment[] => {
    const before = textSegment(text.slice(end, match.index));
    end = match.index + match[0].length;
    return [...before, { kind: 'ref', no: Number(match[1]) as PostNo, raw: match[0] }];
  });
  return [...segments, ...textSegment(text.slice(end))];
};

const anchorNode = (no: PostNo, raw: string): Text => ({
  type: 'text',
  value: raw,
  data: { hName: 'a', hProperties: { href: `#${postElementID(no)}`, dataReplyNo: no } },
});

const toTextNode = (segment: ReplySegment): Text => {
  switch (segment.kind) {
    case 'text':
      return { type: 'text', value: segment.text };
    case 'ref':
      return anchorNode(segment.no, segment.raw);
    default: {
      const _exhaustive: never = segment;
      return _exhaustive;
    }
  }
};

/** Links already point somewhere; their text is left alone. Code has no children, so it is never visited. */
const KEEP_CHILDREN: ReadonlySet<string> = new Set(['link', 'linkReference']);

const linkRefs = (tree: Root): Root => {
  let left = MAX_REPLY_LINKS;
  const toTextNodes = (node: Text): readonly Text[] => {
    const segments = splitReplyRefs(node.value, left);
    left = left - segments.filter(({ kind }) => kind === 'ref').length;
    return segments.map(toTextNode);
  };
  const mapNode = (node: Nodes): Nodes => {
    if (!('children' in node) || KEEP_CHILDREN.has(node.type)) return node;
    const children = node.children.flatMap((child: Nodes): readonly Nodes[] => (child.type === 'text' ? toTextNodes(child) : [mapNode(child)]));
    // Text only becomes text, so every parent keeps the content model it had.
    return { ...node, children } as Nodes;
  };
  return mapNode(tree) as Root;
};

/** remark plugin: `>>N` in text becomes an anchor element (`a[data-reply-no]`) after remark-rehype. */
export const remarkReplyAnchors = () => linkRefs;
