import type { Link, Nodes, PhrasingContent, Text } from 'mdast';
import { URL_STOPS } from './url-stops';

// Links the bare URLs and addresses that the tokenizer left as text, as the pass of remark-gfm does
// (mdast-util-gfm-autolink-literal), but a URL ends at URL_STOPS too, and the time is linear in the text.

/** `text` is what is linked; the next match starts at `next`, after what was trimmed off the text. */
type Found = { readonly url: string; readonly text: string; readonly next: number };
type Refused = { readonly url?: undefined; readonly next: number };
type Finder = { readonly pattern: RegExp; readonly read: (match: RegExpExecArray) => Found | Refused };

const URL_START = /(?<![\da-z])(https?:\/\/|www(?=\.))([\w-]*\.[\w\-.]*)/gi;
const URL_END = new RegExp(`[\\t\\n\\r ${URL_STOPS}]|$`);
const BEFORE_URL = /^$|[\p{P}\p{S}\s]/u;
const TRAIL = new Set(`!"&'),.:;<>?]}`);

const isLabel = (label: string): boolean => label === '' || (!label.includes('_') && /[\da-z]/i.test(label));

/** Where a URL ends once its trailing punctuation is off; a `)` that closes a `(` of the URL stays. */
const trimmedEnd = (url: string): number => {
  let end = url.length;
  while (TRAIL.has(url.charAt(end - 1))) end = end - 1;
  const kept = url.slice(0, end);
  let open = kept.split('(').length - kept.split(')').length;
  let close = url.indexOf(')', end);
  while (open > 0 && close !== -1) {
    open = open - 1;
    end = close + 1;
    close = url.indexOf(')', end);
  }
  return end;
};

const readURL = (match: RegExpExecArray): Found | Refused => {
  const { 0: start, index, input } = match;
  const domain = start.slice(start.lastIndexOf('/') + 1);
  if (!BEFORE_URL.test(input.charAt(index - 1)) || /^[-._]/.test(domain)) return { next: index + 1 };
  if (!domain.split('.').slice(-2).every(isLabel)) {
    // Every start before the last two labels is refused for the same two.
    const beforeLastTwo = start.lastIndexOf('.', start.lastIndexOf('.') - 1);
    return { next: Math.max(index, index + beforeLastTwo) + 1 };
  }
  const rest = input.slice(index);
  const full = rest.slice(0, rest.search(URL_END));
  const end = trimmedEnd(full);
  const text = full.slice(0, end);
  return { url: domain === start ? `http://${text}` : text, text, next: index + full.length };
};

/** An address reads the same with its scheme; the name of a host does not end in a digit, `-` or `_`. */
const readAddress =
  (scheme: string) =>
  ({ 0: text, index, input }: RegExpExecArray): Found | Refused => {
    const end = index + text.length;
    const refusedHost = /@[^/]*[\d\-_](?:\/|$)/.test(text);
    const refusedResource = text.includes('/') && (!/[a-z]$/i.test(text) || input.charAt(end) === '@');
    if (refusedHost || refusedResource) return { next: index + 1 };
    return { url: scheme + text, text, next: end };
  };

const FINDERS: readonly Finder[] = [
  { pattern: URL_START, read: readURL },
  { pattern: /(?<![\w+\-.@])xmpp:[\w+\-.]+@[\w-]+(?:\.[\w-]+)+(?:\/(?:[\w\-/]|\.(?=[\dA-Za-z]))*)?/g, read: readAddress('') },
  { pattern: /(?<![\w+\-.@])mailto:[\w+\-.]+@[\w-]+(?:\.[\w-]+)+/g, read: readAddress('') },
  { pattern: /(?<![\w+\-.]|(?:^|[^\d@A-Za-z])(?:mailto|xmpp):)[\w+\-.]+@[\w-]+(?:\.[\w-]+)+/g, read: readAddress('mailto:') },
];

const toText = (value: string): readonly Text[] => (value === '' ? [] : [{ type: 'text', value }]);
const toLink = ({ url, text }: Found): Link => ({ type: 'link', title: null, url, children: [{ type: 'text', value: text }] });

const splitAtLinks = function* (value: string, { pattern, read }: Finder): Generator<PhrasingContent> {
  const matcher = new RegExp(pattern);
  let written = 0;
  for (let match = matcher.exec(value); match !== null; match = matcher.exec(value)) {
    const found = read(match);
    matcher.lastIndex = found.next;
    if (found.url === undefined) continue;
    yield* toText(value.slice(written, match.index));
    yield toLink(found);
    written = match.index + found.text.length;
  }
  yield* toText(value.slice(written));
};

const splitText = (text: Text): readonly PhrasingContent[] => {
  const nodes = FINDERS.reduce<readonly PhrasingContent[]>((parts, finder) => parts.flatMap((part) => (part.type === 'text' ? Array.from(splitAtLinks(part.value, finder)) : [part])), [text]);
  return nodes.some(({ type }) => type === 'link') ? nodes : [text];
};

const LINKS: ReadonlySet<string> = new Set(['link', 'linkReference']);

export const linkBareURLs = <T extends Nodes>(node: T): T => {
  if (!('children' in node) || LINKS.has(node.type)) return node;
  const children = node.children.flatMap((child: Nodes): readonly Nodes[] => (child.type === 'text' ? splitText(child) : [linkBareURLs(child)]));
  return { ...node, children };
};
