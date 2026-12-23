import { mentionPattern } from '@bot-2ch/domain/mention';
import type { Trip } from '@bot-2ch/domain/model';
import type { Nodes, Root, Text } from 'mdast';

// `@◆trip` mentions: the domain pattern (the one the write path records), split here with positions so the text
// around each mention is kept. Each becomes a link to the trip's page.

export type MentionSegment = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'mention'; readonly trip: Trip; readonly raw: string };

export const tripPagePath = (trip: string): string => `/trips/${trip}`;

const textSegment = (text: string): readonly MentionSegment[] => (text === '' ? [] : [{ kind: 'text', text }]);

/** Mentions a post links at most; the ones after them are shown as written. */
export const MAX_MENTION_LINKS = 256;

/** Splits text into plain runs and mentions; mentions past the first `limit` stay text. */
export const splitMentions = (text: string, limit: number = Number.POSITIVE_INFINITY): readonly MentionSegment[] => {
  const mentions = Array.from(text.matchAll(mentionPattern())).slice(0, limit);
  let end = 0;
  const segments = mentions.flatMap((match): readonly MentionSegment[] => {
    const before = textSegment(text.slice(end, match.index));
    end = match.index + match[0].length;
    return [...before, { kind: 'mention', trip: match[1] as Trip, raw: match[0] }];
  });
  return [...segments, ...textSegment(text.slice(end))];
};

const toTextNode = (segment: MentionSegment): Text => {
  switch (segment.kind) {
    case 'text':
      return { type: 'text', value: segment.text };
    case 'mention':
      return { type: 'text', value: segment.raw, data: { hName: 'a', hProperties: { href: tripPagePath(segment.trip), dataMentionTrip: segment.trip } } };
    default: {
      const _exhaustive: never = segment;
      return _exhaustive;
    }
  }
};

const KEEP_CHILDREN: ReadonlySet<string> = new Set(['link', 'linkReference']);

const linkMentions = (tree: Root): Root => {
  let left = MAX_MENTION_LINKS;
  const toTextNodes = (node: Text): readonly Text[] => {
    const segments = splitMentions(node.value, left);
    left = left - segments.filter(({ kind }) => kind === 'mention').length;
    return segments.map(toTextNode);
  };
  /** Text that another plugin already made an element (a `>>N` anchor) keeps its data. */
  const mapText = (node: Text): readonly Nodes[] => (node.data === undefined ? toTextNodes(node) : [node]);
  const mapNode = (node: Nodes): Nodes => {
    if (!('children' in node) || KEEP_CHILDREN.has(node.type)) return node;
    const children = node.children.flatMap((child: Nodes): readonly Nodes[] => (child.type === 'text' ? mapText(child) : [mapNode(child)]));
    return { ...node, children } as Nodes;
  };
  return mapNode(tree) as Root;
};

/** remark plugin: `@◆trip` in text becomes `a[data-mention-trip]` after remark-rehype. */
export const remarkMentions = () => linkMentions;
